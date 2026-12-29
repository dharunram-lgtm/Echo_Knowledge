use serde_json::{json, Value};

use crate::ai::hub::types::{
    HubChatRequest, HubChatResponse, HubError, HubErrorKind, HubMessageRole, HubModelInfo,
    HubProviderId, HubTokenUsage, StreamChunkResult,
};

pub fn tags_url(base_endpoint: &str) -> String {
    format!("{}/api/tags", base_endpoint.trim_end_matches('/'))
}

pub fn chat_url(base_endpoint: &str) -> String {
    format!("{}/api/chat", base_endpoint.trim_end_matches('/'))
}

pub fn parse_tags_response(body: &Value) -> Result<Vec<HubModelInfo>, HubError> {
    let items = body
        .get("models")
        .and_then(|v| v.as_array())
        .ok_or_else(|| {
            HubError::new(
                HubErrorKind::MalformedResponse,
                "Malformed Ollama /api/tags response: missing 'models' array.",
            )
            .with_provider(HubProviderId::Ollama.as_str())
        })?;

    let mut models = Vec::new();
    for item in items {
        let name = match item
            .get("name")
            .or_else(|| item.get("model"))
            .and_then(|v| v.as_str())
            .map(str::trim)
        {
            Some(n) if !n.is_empty() => n.to_string(),
            _ => continue,
        };
        let size_bytes = item.get("size").and_then(|v| v.as_u64());
        let family = item
            .pointer("/details/family")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        models.push(HubModelInfo {
            id: name.clone(),
            display_name: name,
            owned_by: family,
            context_length: None,
            size_bytes,
        });
    }

    models.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(models)
}

pub fn build_chat_body(req: &HubChatRequest, stream: bool) -> Value {
    let mut messages = Vec::new();

    if let Some(sys) = req.system_instruction.as_deref().map(str::trim)
        && !sys.is_empty()
    {
        messages.push(json!({ "role": "system", "content": sys }));
    }

    for msg in &req.messages {
        let role = match msg.role {
            HubMessageRole::System => "system",
            HubMessageRole::User => "user",
            HubMessageRole::Assistant => "assistant",
        };
        messages.push(json!({ "role": role, "content": msg.content }));
    }

    let mut body = json!({
        "model": req.model.trim(),
        "messages": messages,
        "stream": stream
    });

    let mut options = serde_json::Map::new();
    if let Some(temp) = req.temperature {
        options.insert("temperature".to_string(), json!(temp));
    }
    if let Some(max_tokens) = req.max_output_tokens {
        options.insert("num_predict".to_string(), json!(max_tokens));
    }
    if !options.is_empty() {
        body["options"] = Value::Object(options);
    }

    body
}

pub fn parse_chat_response(
    req: &HubChatRequest,
    body: &Value,
) -> Result<HubChatResponse, HubError> {
    if let Some(err_msg) = body.get("error").and_then(|v| v.as_str()) {
        return Err(
            HubError::new(HubErrorKind::ProviderError, err_msg.to_string())
                .with_provider(HubProviderId::Ollama.as_str()),
        );
    }

    let content = body
        .pointer("/message/content")
        .and_then(|v| v.as_str())
        .ok_or_else(|| {
            HubError::new(
                HubErrorKind::MalformedResponse,
                "Malformed Ollama /api/chat response: missing 'message.content'.",
            )
            .with_provider(HubProviderId::Ollama.as_str())
        })?
        .to_string();

    let usage = parse_usage(body);
    let finish_reason = body
        .get("done_reason")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let model = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or(&req.model)
        .to_string();

    Ok(HubChatResponse {
        request_id: req.request_id.clone(),
        provider: HubProviderId::Ollama.as_str().to_string(),
        model,
        content,
        usage,
        finish_reason,
        cancelled: false,
    })
}

/// Parses a single newline-delimited JSON chunk from Ollama's `/api/chat` stream.
pub fn parse_ndjson_line(line: &str) -> StreamChunkResult {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return StreamChunkResult::Ignore;
    }

    let val: Value = match serde_json::from_str(trimmed) {
        Ok(v) => v,
        Err(e) => {
            return StreamChunkResult::Error(
                HubError::new(
                    HubErrorKind::MalformedResponse,
                    format!("Malformed NDJSON chunk from Ollama: {}", e),
                )
                .with_provider(HubProviderId::Ollama.as_str()),
            );
        }
    };

    if let Some(err_msg) = val.get("error").and_then(|v| v.as_str()) {
        return StreamChunkResult::Error(
            HubError::new(HubErrorKind::ProviderError, err_msg.to_string())
                .with_provider(HubProviderId::Ollama.as_str()),
        );
    }

    let delta = val
        .pointer("/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let done = val.get("done").and_then(|v| v.as_bool()).unwrap_or(false);
    let usage = parse_usage(&val);
    let finish_reason = val
        .get("done_reason")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    if done {
        if !delta.is_empty() {
            StreamChunkResult::DeltaAndUsage {
                delta: delta.to_string(),
                usage: usage.unwrap_or_default(),
            }
        } else {
            StreamChunkResult::Done {
                finish_reason,
                usage,
            }
        }
    } else if !delta.is_empty() {
        StreamChunkResult::Delta(delta.to_string())
    } else {
        StreamChunkResult::Ignore
    }
}

fn parse_usage(val: &Value) -> Option<HubTokenUsage> {
    let prompt_tokens = val.get("prompt_eval_count").and_then(|v| v.as_u64());
    let completion_tokens = val.get("eval_count").and_then(|v| v.as_u64());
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
