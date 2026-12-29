use serde_json::{json, Value};

use crate::ai::hub::types::{
    HubChatRequest, HubChatResponse, HubError, HubErrorKind, HubMessageRole, HubModelInfo,
    HubProviderId, HubTokenUsage, StreamChunkResult,
};

pub fn models_url(base_endpoint: &str) -> String {
    format!("{}/v1beta/models", base_endpoint.trim_end_matches('/'))
}

pub fn generate_url(base_endpoint: &str, model: &str, stream: bool) -> String {
    let clean = model.trim().strip_prefix("models/").unwrap_or(model.trim());
    let base = base_endpoint.trim_end_matches('/');
    if stream {
        format!("{}/v1beta/models/{}:streamGenerateContent?alt=sse", base, clean)
    } else {
        format!("{}/v1beta/models/{}:generateContent", base, clean)
    }
}

pub fn parse_models_response(body: &Value) -> Result<Vec<HubModelInfo>, HubError> {
    let items = body
        .get("models")
        .and_then(|v| v.as_array())
        .ok_or_else(|| {
            HubError::new(
                HubErrorKind::MalformedResponse,
                "Malformed Gemini models response: missing 'models' array.",
            )
            .with_provider(HubProviderId::Gemini.as_str())
        })?;

    let mut models = Vec::new();
    for item in items {
        let methods = item
            .get("supportedGenerationMethods")
            .and_then(|v| v.as_array());
        let supports_gen = methods
            .map(|arr| {
                arr.iter()
                    .any(|m| m.as_str() == Some("generateContent"))
            })
            .unwrap_or(false);
        if !supports_gen {
            continue;
        }

        let raw_name = item.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let id = raw_name.trim().strip_prefix("models/").unwrap_or(raw_name.trim()).to_string();
        if id.is_empty() {
            continue;
        }

        let display_name = item
            .get("displayName")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&id)
            .to_string();

        let context_length = item.get("inputTokenLimit").and_then(|v| v.as_u64());

        models.push(HubModelInfo {
            id,
            display_name,
            owned_by: Some("google".to_string()),
            context_length,
            size_bytes: None,
        });
    }

    Ok(models)
}

pub fn build_generate_body(req: &HubChatRequest) -> Value {
    let mut system_parts = Vec::new();
    if let Some(sys) = req.system_instruction.as_deref().map(str::trim)
        && !sys.is_empty()
    {
        system_parts.push(sys.to_string());
    }

    let mut contents = Vec::new();
    for msg in &req.messages {
        match msg.role {
            HubMessageRole::System => {
                let trimmed = msg.content.trim();
                if !trimmed.is_empty() {
                    system_parts.push(trimmed.to_string());
                }
            }
            HubMessageRole::User => {
                contents.push(json!({
                    "role": "user",
                    "parts": [{ "text": msg.content }]
                }));
            }
            HubMessageRole::Assistant => {
                contents.push(json!({
                    "role": "model",
                    "parts": [{ "text": msg.content }]
                }));
            }
        }
    }

    let mut body = json!({
        "contents": contents
    });

    if !system_parts.is_empty() {
        body["system_instruction"] = json!({
            "parts": [{ "text": system_parts.join("\n\n") }]
        });
    }

    let mut gen_config = serde_json::Map::new();
    if let Some(temp) = req.temperature {
        gen_config.insert("temperature".to_string(), json!(temp));
    }
    if let Some(max_tokens) = req.max_output_tokens {
        gen_config.insert("maxOutputTokens".to_string(), json!(max_tokens));
    }
    if !gen_config.is_empty() {
        body["generationConfig"] = Value::Object(gen_config);
    }

    body
}

pub fn parse_generate_response(
    req: &HubChatRequest,
    body: &Value,
) -> Result<HubChatResponse, HubError> {
    let candidate = body
        .get("candidates")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .ok_or_else(|| {
            HubError::new(
                HubErrorKind::MalformedResponse,
                "Malformed Gemini response: missing 'candidates'.",
            )
            .with_provider(HubProviderId::Gemini.as_str())
        })?;

    let content = extract_candidate_text(candidate);
    let finish_reason = candidate
        .get("finishReason")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let usage = parse_usage(body.get("usageMetadata"));

    Ok(HubChatResponse {
        request_id: req.request_id.clone(),
        provider: HubProviderId::Gemini.as_str().to_string(),
        model: req.model.clone(),
        content,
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
                    format!("Malformed SSE chunk from Gemini: {}", e),
                )
                .with_provider(HubProviderId::Gemini.as_str()),
            );
        }
    };

    if let Some(err_msg) = val.pointer("/error/message").and_then(|v| v.as_str()) {
        return StreamChunkResult::Error(
            HubError::new(HubErrorKind::ProviderError, err_msg.to_string())
                .with_provider(HubProviderId::Gemini.as_str()),
        );
    }

    let usage = parse_usage(val.get("usageMetadata"));
    let candidate = val
        .get("candidates")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first());

    let text = candidate.map(extract_candidate_text).unwrap_or_default();
    let finish_reason = candidate
        .and_then(|c| c.get("finishReason"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    match (text.is_empty(), usage, finish_reason) {
        (false, Some(u), _) => StreamChunkResult::DeltaAndUsage {
            delta: text,
            usage: u,
        },
        (false, None, _) => StreamChunkResult::Delta(text),
        (true, Some(u), None) => StreamChunkResult::Usage(u),
        (true, u, Some(reason)) => StreamChunkResult::Done {
            finish_reason: Some(reason),
            usage: u,
        },
        (true, None, None) => StreamChunkResult::Ignore,
    }
}

fn extract_candidate_text(candidate: &Value) -> String {
    let mut out = String::new();
    if let Some(parts) = candidate.pointer("/content/parts").and_then(|v| v.as_array()) {
        for part in parts {
            if let Some(t) = part.get("text").and_then(|v| v.as_str()) {
                out.push_str(t);
            }
        }
    }
    out
}

fn parse_usage(val: Option<&Value>) -> Option<HubTokenUsage> {
    let obj = val?.as_object()?;
    let prompt_tokens = obj.get("promptTokenCount").and_then(|v| v.as_u64());
    let completion_tokens = obj.get("candidatesTokenCount").and_then(|v| v.as_u64());
    let total_tokens = obj.get("totalTokenCount").and_then(|v| v.as_u64());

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
