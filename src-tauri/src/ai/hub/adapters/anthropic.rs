use serde_json::{json, Value};

use crate::ai::hub::types::{
    HubChatRequest, HubChatResponse, HubError, HubErrorKind, HubMessageRole, HubModelInfo,
    HubProviderId, HubTokenUsage, StreamChunkResult,
};

pub const ANTHROPIC_VERSION: &str = "2023-06-01";
const DEFAULT_MAX_TOKENS: u32 = 1024;

pub fn models_url(base_endpoint: &str) -> String {
    format!("{}/v1/models", base_endpoint.trim_end_matches('/'))
}

pub fn messages_url(base_endpoint: &str) -> String {
    format!("{}/v1/messages", base_endpoint.trim_end_matches('/'))
}

pub fn parse_models_response(body: &Value) -> Result<Vec<HubModelInfo>, HubError> {
    let items = body
        .get("data")
        .and_then(|v| v.as_array())
        .ok_or_else(|| {
            HubError::new(
                HubErrorKind::MalformedResponse,
                "Malformed Anthropic models response: missing 'data' array.",
            )
            .with_provider(HubProviderId::Anthropic.as_str())
        })?;

    let mut models = Vec::new();
    for item in items {
        let id = match item.get("id").and_then(|v| v.as_str()).map(str::trim) {
            Some(id) if !id.is_empty() => id.to_string(),
            _ => continue,
        };
        let display_name = item
            .get("display_name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&id)
            .to_string();

        models.push(HubModelInfo {
            id,
            display_name,
            owned_by: Some("anthropic".to_string()),
            context_length: None,
            size_bytes: None,
        });
    }

    Ok(models)
}

pub fn build_messages_body(req: &HubChatRequest, stream: bool) -> Value {
    let mut system_parts = Vec::new();
    if let Some(sys) = req.system_instruction.as_deref().map(str::trim)
        && !sys.is_empty()
    {
        system_parts.push(sys.to_string());
    }

    let mut messages = Vec::new();
    for msg in &req.messages {
        match msg.role {
            HubMessageRole::System => {
                let trimmed = msg.content.trim();
                if !trimmed.is_empty() {
                    system_parts.push(trimmed.to_string());
                }
            }
            HubMessageRole::User => {
                messages.push(json!({ "role": "user", "content": msg.content }));
            }
            HubMessageRole::Assistant => {
                messages.push(json!({ "role": "assistant", "content": msg.content }));
            }
        }
    }

    let max_tokens = req.max_output_tokens.unwrap_or(DEFAULT_MAX_TOKENS);
    let mut body = json!({
        "model": req.model.trim(),
        "max_tokens": max_tokens,
        "messages": messages,
        "stream": stream
    });

    if !system_parts.is_empty() {
        body["system"] = json!(system_parts.join("\n\n"));
    }

    if let Some(temp) = req.temperature {
        body["temperature"] = json!(temp);
    }

    body
}

pub fn parse_messages_response(
    req: &HubChatRequest,
    body: &Value,
) -> Result<HubChatResponse, HubError> {
    let content_arr = body
        .get("content")
        .and_then(|v| v.as_array())
        .ok_or_else(|| {
            HubError::new(
                HubErrorKind::MalformedResponse,
                "Malformed Anthropic response: missing 'content' array.",
            )
            .with_provider(HubProviderId::Anthropic.as_str())
        })?;

    let mut text = String::new();
    for block in content_arr {
        if block.get("type").and_then(|v| v.as_str()) == Some("text")
            && let Some(t) = block.get("text").and_then(|v| v.as_str())
        {
            text.push_str(t);
        }
    }

    let usage = parse_usage(body.get("usage"));
    let finish_reason = body
        .get("stop_reason")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let model = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or(&req.model)
        .to_string();

    Ok(HubChatResponse {
        request_id: req.request_id.clone(),
        provider: HubProviderId::Anthropic.as_str().to_string(),
        model,
        content: text,
        usage,
        finish_reason,
        cancelled: false,
    })
}

pub fn parse_sse_data(data: &str) -> StreamChunkResult {
    let trimmed = data.trim();
    if trimmed.is_empty() {
        return StreamChunkResult::Ignore;
    }

    let val: Value = match serde_json::from_str(trimmed) {
        Ok(v) => v,
        Err(e) => {
            return StreamChunkResult::Error(
                HubError::new(
                    HubErrorKind::MalformedResponse,
                    format!("Malformed SSE chunk from Anthropic: {}", e),
                )
                .with_provider(HubProviderId::Anthropic.as_str()),
            );
        }
    };

    let event_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
    match event_type {
        "content_block_delta" => {
            if let Some(delta) = val.pointer("/delta/text").and_then(|v| v.as_str())
                && !delta.is_empty()
            {
                return StreamChunkResult::Delta(delta.to_string());
            }
            StreamChunkResult::Ignore
        }
        "message_start" => {
            if let Some(usage) = parse_usage(val.pointer("/message/usage")) {
                StreamChunkResult::Usage(usage)
            } else {
                StreamChunkResult::Ignore
            }
        }
        "message_delta" => {
            let usage = parse_usage(val.get("usage"));
            let stop_reason = val
                .pointer("/delta/stop_reason")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            if stop_reason.is_some() || usage.is_some() {
                StreamChunkResult::Done {
                    finish_reason: stop_reason,
                    usage,
                }
            } else {
                StreamChunkResult::Ignore
            }
        }
        "message_stop" => StreamChunkResult::Done {
            finish_reason: None,
            usage: None,
        },
        "error" => {
            let msg = val
                .pointer("/error/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Anthropic streaming error");
            StreamChunkResult::Error(
                HubError::new(HubErrorKind::ProviderError, msg.to_string())
                    .with_provider(HubProviderId::Anthropic.as_str()),
            )
        }
        _ => StreamChunkResult::Ignore,
    }
}

fn parse_usage(val: Option<&Value>) -> Option<HubTokenUsage> {
    let obj = val?.as_object()?;
    let prompt_tokens = obj.get("input_tokens").and_then(|v| v.as_u64());
    let completion_tokens = obj.get("output_tokens").and_then(|v| v.as_u64());
    let total_tokens = match (prompt_tokens, completion_tokens) {
        (Some(p), Some(c)) => Some(p + c),
        _ => None,
    };

    if prompt_tokens.is_none() && completion_tokens.is_none() {
        None
    } else {
        Some(HubTokenUsage {
            prompt_tokens,
            completion_tokens,
            total_tokens,
        })
    }
}
