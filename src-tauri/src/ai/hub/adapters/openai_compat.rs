use serde_json::{json, Value};

use crate::ai::hub::types::{
    HubChatRequest, HubChatResponse, HubError, HubErrorKind, HubMessageRole, HubModelInfo,
    HubProviderId, HubTokenUsage, StreamChunkResult,
};

/// Builds the OpenAI-compatible `/models` endpoint URL from the provider base endpoint.
pub fn models_url(base_endpoint: &str) -> String {
    format!("{}/models", base_endpoint.trim_end_matches('/'))
}

/// Builds the OpenAI-compatible `/chat/completions` endpoint URL from the provider base endpoint.
pub fn chat_completions_url(base_endpoint: &str) -> String {
    format!("{}/chat/completions", base_endpoint.trim_end_matches('/'))
}

/// Parses an OpenAI-compatible model discovery JSON payload (`{ "data": [ ... ] }`).
pub fn parse_models_response(provider: HubProviderId, body: &Value) -> Result<Vec<HubModelInfo>, HubError> {
    let items = body
        .get("data")
        .and_then(|v| v.as_array())
        .ok_or_else(|| {
            HubError::new(
                HubErrorKind::MalformedResponse,
                format!(
                    "Malformed {} models response: missing 'data' array.",
                    provider.definition().display_name
                ),
            )
            .with_provider(provider.as_str())
        })?;

    let mut models = Vec::new();
    for item in items {
        let id = match item.get("id").and_then(|v| v.as_str()).map(str::trim) {
            Some(id) if !id.is_empty() => id.to_string(),
            _ => continue,
        };

        // Filter out non-chat media/audio endpoints when providers include them
        let lower = id.to_lowercase();
        if lower.contains("whisper") || lower.contains("tts-") || lower.contains("dall-e") {
            continue;
        }

        let display_name = item
            .get("name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&id)
            .to_string();

        let owned_by = item
            .get("owned_by")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        let context_length = item
            .get("context_length")
            .or_else(|| item.get("max_context_length"))
            .and_then(|v| v.as_u64());

        models.push(HubModelInfo {
            id,
            display_name,
            owned_by,
            context_length,
            size_bytes: None,
        });
    }

    models.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(models)
}

/// Builds an OpenAI-compatible chat completion JSON request body.
pub fn build_chat_body(req: &HubChatRequest, stream: bool) -> Value {
    let mut messages = Vec::new();

    if let Some(sys) = req.system_instruction.as_deref().map(str::trim)
        && !sys.is_empty()
    {
        messages.push(json!({
            "role": "system",
            "content": sys
        }));
    }

    for msg in &req.messages {
        let role = match msg.role {
            HubMessageRole::System => "system",
            HubMessageRole::User => "user",
            HubMessageRole::Assistant => "assistant",
        };
        messages.push(json!({
            "role": role,
            "content": msg.content
        }));
    }

    let mut body = json!({
        "model": req.model.trim(),
        "messages": messages,
        "stream": stream
    });

    if let Some(temp) = req.temperature {
        body["temperature"] = json!(temp);
    }

    if let Some(max_tokens) = req.max_output_tokens {
        body["max_tokens"] = json!(max_tokens);
    }

    if stream && matches!(
        HubProviderId::parse(&req.provider).ok(),
        Some(HubProviderId::OpenAi | HubProviderId::DeepSeek | HubProviderId::Xai)
    ) {
        body["stream_options"] = json!({ "include_usage": true });
    }

    body
}

/// Parses a non-streaming OpenAI-compatible chat completion response.
pub fn parse_chat_response(
    provider: HubProviderId,
    req: &HubChatRequest,
    body: &Value,
) -> Result<HubChatResponse, HubError> {
    let choice = body
        .get("choices")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .ok_or_else(|| {
            HubError::new(
                HubErrorKind::MalformedResponse,
                format!(
                    "Malformed {} response: missing choices.",
                    provider.definition().display_name
                ),
            )
            .with_provider(provider.as_str())
        })?;

    let content = choice
        .pointer("/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let finish_reason = choice
        .get("finish_reason")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let usage = parse_usage(body.get("usage"));

    let model = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or(&req.model)
        .to_string();

    Ok(HubChatResponse {
        request_id: req.request_id.clone(),
        provider: provider.as_str().to_string(),
        model,
        content,
        usage,
        finish_reason,
        cancelled: false,
    })
}

/// Parses a single SSE `data:` line payload from an OpenAI-compatible stream.
pub fn parse_sse_data(provider: HubProviderId, data: &str) -> StreamChunkResult {
    let trimmed = data.trim();
    if trimmed.is_empty() {
        return StreamChunkResult::Ignore;
    }

    if trimmed == "[DONE]" {
        return StreamChunkResult::Done {
            finish_reason: None,
            usage: None,
        };
    }

    let val: Value = match serde_json::from_str(trimmed) {
        Ok(v) => v,
        Err(e) => {
            return StreamChunkResult::Error(
                HubError::new(
                    HubErrorKind::MalformedResponse,
                    format!(
                        "Malformed SSE chunk from {}: {}",
                        provider.definition().display_name,
                        e
                    ),
                )
                .with_provider(provider.as_str()),
            );
        }
    };

    if let Some(err_msg) = val.pointer("/error/message").and_then(|v| v.as_str()) {
        return StreamChunkResult::Error(
            HubError::new(HubErrorKind::ProviderError, err_msg.to_string())
                .with_provider(provider.as_str()),
        );
    }

    let usage = parse_usage(val.get("usage"));
    let choices = val.get("choices").and_then(|v| v.as_array());

    let mut delta_text = String::new();
    let mut finish_reason: Option<String> = None;

    if let Some(first) = choices.and_then(|c| c.first()) {
        if let Some(content) = first.pointer("/delta/content").and_then(|v| v.as_str()) {
            delta_text.push_str(content);
        }
        if let Some(reason) = first.get("finish_reason").and_then(|v| v.as_str()) {
            finish_reason = Some(reason.to_string());
        }
    }

    match (delta_text.is_empty(), usage, finish_reason) {
        (false, Some(u), _) => StreamChunkResult::DeltaAndUsage {
            delta: delta_text,
            usage: u,
        },
        (false, None, _) => StreamChunkResult::Delta(delta_text),
        (true, Some(u), None) => StreamChunkResult::Usage(u),
        (true, u, Some(reason)) => StreamChunkResult::Done {
            finish_reason: Some(reason),
            usage: u,
        },
        (true, None, None) => StreamChunkResult::Ignore,
    }
}

fn parse_usage(val: Option<&Value>) -> Option<HubTokenUsage> {
    let obj = val?.as_object()?;
    let prompt_tokens = obj.get("prompt_tokens").and_then(|v| v.as_u64());
    let completion_tokens = obj.get("completion_tokens").and_then(|v| v.as_u64());
    let total_tokens = obj.get("total_tokens").and_then(|v| v.as_u64());

    if prompt_tokens.is_none() && completion_tokens.is_none() && total_tokens.is_none() {
        None
    } else {
        Some(HubTokenUsage {
            prompt_tokens,
            completion_tokens,
            total_tokens,
        })
    }
}
