use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::Client;
use serde_json::Value;

use super::adapters::{anthropic, gemini, ollama, openai_compat};
use super::types::{
    ConnectionTestResult, HubChatRequest, HubChatResponse, HubError, HubErrorKind,
    HubProviderId, HubStreamEvent, HubStreamEventType, HubTokenUsage, ModelDiscoveryResult,
    ProtocolKind, StreamChunkResult,
};
use super::validation::{
    normalize_http_error, normalize_network_error, validate_endpoint, validate_max_output_tokens,
    validate_temperature, validate_timeout_seconds, DEFAULT_TIMEOUT_SECONDS,
};
use crate::security::sanitize_secret_text;

/// Guards an active request ID in the cancellation registry and removes it on drop.
struct RequestGuard {
    registry: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    request_id: String,
    token: Arc<AtomicBool>,
}

impl RequestGuard {
    fn register(
        registry: &Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
        request_id: &str,
        provider: HubProviderId,
    ) -> Result<Self, HubError> {
        let token = Arc::new(AtomicBool::new(false));
        let mut map = registry.lock().map_err(|_| {
            HubError::new(
                HubErrorKind::ProviderError,
                "Failed to acquire request cancellation registry lock.",
            )
            .with_provider(provider.as_str())
        })?;
        if map.contains_key(request_id) {
            return Err(HubError::new(
                HubErrorKind::Unsupported,
                format!(
                    "A request with ID '{}' is already active. Use a unique request ID.",
                    request_id
                ),
            )
            .with_provider(provider.as_str()));
        }
        map.insert(request_id.to_string(), Arc::clone(&token));
        drop(map);
        Ok(Self {
            registry: Arc::clone(registry),
            request_id: request_id.to_string(),
            token,
        })
    }

    fn is_cancelled(&self) -> bool {
        self.token.load(Ordering::SeqCst)
    }
}

impl Drop for RequestGuard {
    fn drop(&mut self) {
        if let Ok(mut map) = self.registry.lock() {
            map.remove(&self.request_id);
        }
    }
}

/// Unified AI Hub engine with a shared HTTP client and request cancellation registry.
/// Lazily initialized; makes zero network requests until explicitly invoked.
#[derive(Clone)]
pub struct AiHub {
    client: Client,
    active_requests: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
}

impl Default for AiHub {
    fn default() -> Self {
        Self::new()
    }
}

impl AiHub {
    pub fn new() -> Self {
        let client = Client::builder()
            .pool_max_idle_per_host(4)
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(DEFAULT_TIMEOUT_SECONDS))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            client,
            active_requests: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Signals an active request to cancel and cleans up its entry when the task exits.
    pub fn cancel_request(&self, request_id: &str) -> bool {
        let trimmed = request_id.trim();
        if trimmed.is_empty() {
            return false;
        }
        if let Ok(map) = self.active_requests.lock()
            && let Some(flag) = map.get(trimmed)
        {
            flag.store(true, Ordering::SeqCst);
            return true;
        }
        false
    }

    /// Discovers available models from the given provider endpoint.
    /// Gracefully returns `discovery_supported: false` if the endpoint returns 404/405/501.
    pub async fn discover_models(
        &self,
        provider: HubProviderId,
        base_endpoint: &str,
        api_key: Option<&str>,
        timeout_seconds: u64,
    ) -> Result<ModelDiscoveryResult, HubError> {
        let endpoint = validate_endpoint(provider, base_endpoint)?;
        let timeout = Duration::from_secs(validate_timeout_seconds(timeout_seconds)?);
        let def = provider.definition();

        let key = if def.capabilities.requires_api_key {
            let k = api_key.map(str::trim).filter(|s| !s.is_empty()).ok_or_else(|| {
                HubError::new(
                    HubErrorKind::MissingApiKey,
                    format!(
                        "{} API key is not configured. Save your API key before discovering models.",
                        def.display_name
                    ),
                )
                .with_provider(provider.as_str())
            })?;
            Some(k)
        } else {
            None
        };

        let url = match def.protocol {
            ProtocolKind::Ollama => ollama::tags_url(&endpoint),
            ProtocolKind::OpenAiCompatible => openai_compat::models_url(&endpoint),
            ProtocolKind::Anthropic => anthropic::models_url(&endpoint),
            ProtocolKind::Gemini => gemini::models_url(&endpoint),
        };

        let mut req = self.client.get(&url).timeout(timeout);
        req = apply_auth_headers(req, def.protocol, key);

        let resp = req
            .send()
            .await
            .map_err(|e| normalize_network_error(provider, &endpoint, &e, key))?;

        let status = resp.status();
        if !status.is_success() {
            let code = status.as_u16();
            if matches!(code, 404 | 405 | 501) && provider != HubProviderId::Ollama {
                return Ok(ModelDiscoveryResult {
                    provider: provider.as_str().to_string(),
                    models: Vec::new(),
                    discovery_supported: false,
                    message: Some(format!(
                        "{} endpoint does not support automatic model discovery (HTTP {}). Enter a model ID manually.",
                        def.display_name, code
                    )),
                });
            }
            let body = resp.text().await.unwrap_or_default();
            return Err(normalize_http_error(provider, code, &body, key));
        }

        let json_body: Value = resp.json().await.map_err(|e| {
            if e.is_timeout() || e.is_connect() {
                normalize_network_error(provider, &endpoint, &e, key)
            } else {
                HubError::new(
                    HubErrorKind::MalformedResponse,
                    format!(
                        "Failed to parse {} models response: {}",
                        def.display_name,
                        sanitize_secret_text(&e.to_string(), key)
                    ),
                )
                .with_provider(provider.as_str())
            }
        })?;

        let models = match def.protocol {
            ProtocolKind::Ollama => ollama::parse_tags_response(&json_body)?,
            ProtocolKind::OpenAiCompatible => openai_compat::parse_models_response(provider, &json_body)?,
            ProtocolKind::Anthropic => anthropic::parse_models_response(&json_body)?,
            ProtocolKind::Gemini => gemini::parse_models_response(&json_body)?,
        };

        Ok(ModelDiscoveryResult {
            provider: provider.as_str().to_string(),
            models,
            discovery_supported: true,
            message: None,
        })
    }

    /// Tests connectivity to a provider endpoint without making billable generation calls.
    pub async fn test_connection(
        &self,
        provider: HubProviderId,
        base_endpoint: &str,
        api_key: Option<&str>,
        timeout_seconds: u64,
    ) -> ConnectionTestResult {
        let start = Instant::now();
        let validated = match validate_endpoint(provider, base_endpoint) {
            Ok(ep) => ep,
            Err(err) => {
                return ConnectionTestResult {
                    ok: false,
                    provider: provider.as_str().to_string(),
                    endpoint: base_endpoint.to_string(),
                    latency_ms: start.elapsed().as_millis() as u64,
                    models_count: None,
                    message: err.message.clone(),
                    error: Some(err),
                };
            }
        };

        match self
            .discover_models(provider, &validated, api_key, timeout_seconds)
            .await
        {
            Ok(result) => {
                let latency_ms = start.elapsed().as_millis() as u64;
                let msg = if !result.discovery_supported {
                    format!(
                        "Connected to {} ({} ms). Model discovery is unsupported; enter a model ID manually.",
                        provider.definition().display_name,
                        latency_ms
                    )
                } else {
                    format!(
                        "Connected to {} ({} ms) — {} model(s) discovered.",
                        provider.definition().display_name,
                        latency_ms,
                        result.models.len()
                    )
                };
                ConnectionTestResult {
                    ok: true,
                    provider: provider.as_str().to_string(),
                    endpoint: validated,
                    latency_ms,
                    models_count: Some(result.models.len()),
                    message: msg,
                    error: None,
                }
            }
            Err(err) => ConnectionTestResult {
                ok: false,
                provider: provider.as_str().to_string(),
                endpoint: validated,
                latency_ms: start.elapsed().as_millis() as u64,
                models_count: None,
                message: err.message.clone(),
                error: Some(err),
            },
        }
    }

    /// Executes a non-streaming chat completion request.
    pub async fn chat(
        &self,
        provider: HubProviderId,
        base_endpoint: &str,
        api_key: Option<&str>,
        req: &HubChatRequest,
        timeout_seconds: u64,
    ) -> Result<HubChatResponse, HubError> {
        let endpoint = validate_endpoint(provider, base_endpoint)?;
        let timeout = Duration::from_secs(validate_timeout_seconds(
            req.timeout_seconds.unwrap_or(timeout_seconds),
        )?);
        let validated_temp = validate_temperature(req.temperature)?;
        let validated_max_tokens = validate_max_output_tokens(req.max_output_tokens)?;
        let def = provider.definition();

        if req.model.trim().is_empty() {
            return Err(HubError::new(
                HubErrorKind::ModelNotFound,
                format!("No model selected for {}.", def.display_name),
            )
            .with_provider(provider.as_str()));
        }

        if req.request_id.trim().is_empty() {
            return Err(HubError::new(
                HubErrorKind::Unsupported,
                "Request ID cannot be empty.",
            )
            .with_provider(provider.as_str()));
        }

        let key = require_api_key(provider, api_key)?;
        let normalized_req = HubChatRequest {
            temperature: validated_temp,
            max_output_tokens: validated_max_tokens,
            stream: false,
            ..req.clone()
        };

        let guard = RequestGuard::register(&self.active_requests, &req.request_id, provider)?;
        let (url, body) = build_chat_request(def.protocol, &endpoint, &normalized_req, false);

        let mut http_req = self.client.post(&url).timeout(timeout).json(&body);
        http_req = apply_auth_headers(http_req, def.protocol, key);

        let resp = http_req
            .send()
            .await
            .map_err(|e| normalize_network_error(provider, &endpoint, &e, key))?;

        if guard.is_cancelled() {
            return Err(HubError::new(HubErrorKind::Cancelled, "Request cancelled.")
                .with_provider(provider.as_str()));
        }

        let status = resp.status();
        if !status.is_success() {
            let err_body = resp.text().await.unwrap_or_default();
            return Err(normalize_http_error(provider, status.as_u16(), &err_body, key));
        }

        let json_body: Value = resp.json().await.map_err(|e| {
            if e.is_timeout() || e.is_connect() {
                normalize_network_error(provider, &endpoint, &e, key)
            } else {
                HubError::new(
                    HubErrorKind::MalformedResponse,
                    format!(
                        "Failed to parse {} response: {}",
                        def.display_name,
                        sanitize_secret_text(&e.to_string(), key)
                    ),
                )
                .with_provider(provider.as_str())
            }
        })?;

        match def.protocol {
            ProtocolKind::Ollama => ollama::parse_chat_response(&normalized_req, &json_body),
            ProtocolKind::OpenAiCompatible => {
                openai_compat::parse_chat_response(provider, &normalized_req, &json_body)
            }
            ProtocolKind::Anthropic => anthropic::parse_messages_response(&normalized_req, &json_body),
            ProtocolKind::Gemini => gemini::parse_generate_response(&normalized_req, &json_body),
        }
    }

    /// Executes a streaming chat completion request, invoking `on_event` for each normalized event.
    /// Automatically cleans up the cancellation registry entry on exit.
    pub async fn chat_stream<F>(
        &self,
        provider: HubProviderId,
        base_endpoint: &str,
        api_key: Option<&str>,
        req: &HubChatRequest,
        timeout_seconds: u64,
        mut on_event: F,
    ) -> Result<HubChatResponse, HubError>
    where
        F: FnMut(HubStreamEvent) + Send,
    {
        let endpoint = validate_endpoint(provider, base_endpoint)?;
        let timeout = Duration::from_secs(validate_timeout_seconds(
            req.timeout_seconds.unwrap_or(timeout_seconds),
        )?);
        let validated_temp = validate_temperature(req.temperature)?;
        let validated_max_tokens = validate_max_output_tokens(req.max_output_tokens)?;
        let def = provider.definition();

        if req.model.trim().is_empty() {
            return Err(HubError::new(
                HubErrorKind::ModelNotFound,
                format!("No model selected for {}.", def.display_name),
            )
            .with_provider(provider.as_str()));
        }

        if req.request_id.trim().is_empty() {
            return Err(HubError::new(
                HubErrorKind::Unsupported,
                "Request ID cannot be empty.",
            )
            .with_provider(provider.as_str()));
        }

        let key = require_api_key(provider, api_key)?;
        let normalized_req = HubChatRequest {
            temperature: validated_temp,
            max_output_tokens: validated_max_tokens,
            stream: true,
            ..req.clone()
        };

        let guard = RequestGuard::register(&self.active_requests, &req.request_id, provider)?;
        let (url, body) = build_chat_request(def.protocol, &endpoint, &normalized_req, true);

        let mut http_req = self.client.post(&url).timeout(timeout).json(&body);
        http_req = apply_auth_headers(http_req, def.protocol, key);

        let mut resp = http_req
            .send()
            .await
            .map_err(|e| normalize_network_error(provider, &endpoint, &e, key))?;

        if guard.is_cancelled() {
            emit_cancelled(&mut on_event, &normalized_req, provider);
            return Err(HubError::new(HubErrorKind::Cancelled, "Generation cancelled.")
                .with_provider(provider.as_str()));
        }

        let status = resp.status();
        if !status.is_success() {
            let err_body = resp.text().await.unwrap_or_default();
            let err = normalize_http_error(provider, status.as_u16(), &err_body, key);
            emit_error(&mut on_event, &normalized_req, provider, err.clone());
            return Err(err);
        }

        let mut buffer: Vec<u8> = Vec::new();
        let mut full_content = String::new();
        let mut aggregated_usage: Option<HubTokenUsage> = None;
        let mut finish_reason: Option<String> = None;
        let mut saw_done = false;

        loop {
            if guard.is_cancelled() {
                emit_cancelled(&mut on_event, &normalized_req, provider);
                return Ok(HubChatResponse {
                    request_id: normalized_req.request_id.clone(),
                    provider: provider.as_str().to_string(),
                    model: normalized_req.model.clone(),
                    content: full_content,
                    usage: aggregated_usage,
                    finish_reason: Some("cancelled".to_string()),
                    cancelled: true,
                });
            }

            let chunk = match resp.chunk().await {
                Ok(Some(bytes)) => bytes,
                Ok(None) => break,
                Err(e) => {
                    let err = normalize_network_error(provider, &endpoint, &e, key);
                    emit_error(&mut on_event, &normalized_req, provider, err.clone());
                    return Err(err);
                }
            };

            buffer.extend_from_slice(&chunk);

            // Process complete newline-delimited lines from raw bytes to avoid
            // corrupting multi-byte UTF-8 characters split across TCP chunks.
            while let Some(newline_pos) = buffer.iter().position(|&b| b == b'\n') {
                let line_bytes: Vec<u8> = buffer.drain(..=newline_pos).collect();
                let raw_line = String::from_utf8_lossy(&line_bytes)
                    .trim_end_matches(&['\r', '\n'][..])
                    .to_string();

                let parsed = parse_stream_line(def.protocol, provider, &raw_line);
                if handle_stream_result(
                    parsed,
                    &normalized_req,
                    provider,
                    key,
                    &mut full_content,
                    &mut aggregated_usage,
                    &mut finish_reason,
                    &mut saw_done,
                    &mut on_event,
                )? {
                    return Ok(HubChatResponse {
                        request_id: normalized_req.request_id.clone(),
                        provider: provider.as_str().to_string(),
                        model: normalized_req.model.clone(),
                        content: full_content,
                        usage: aggregated_usage,
                        finish_reason,
                        cancelled: false,
                    });
                }
            }
        }

        // Flush any remaining partial line at EOF
        let tail = String::from_utf8_lossy(&buffer).trim().to_string();
        if !tail.is_empty() && !saw_done {
            let parsed = parse_stream_line(def.protocol, provider, &tail);
            let _ = handle_stream_result(
                parsed,
                &normalized_req,
                provider,
                key,
                &mut full_content,
                &mut aggregated_usage,
                &mut finish_reason,
                &mut saw_done,
                &mut on_event,
            )?;
        }

        if !saw_done {
            on_event(HubStreamEvent {
                request_id: normalized_req.request_id.clone(),
                provider: provider.as_str().to_string(),
                model: normalized_req.model.clone(),
                event_type: HubStreamEventType::Done,
                delta: None,
                usage: aggregated_usage.clone(),
                finish_reason: finish_reason.clone(),
                error: None,
            });
        }

        Ok(HubChatResponse {
            request_id: normalized_req.request_id.clone(),
            provider: provider.as_str().to_string(),
            model: normalized_req.model.clone(),
            content: full_content,
            usage: aggregated_usage,
            finish_reason,
            cancelled: false,
        })
    }
}

fn require_api_key(provider: HubProviderId, api_key: Option<&str>) -> Result<Option<&str>, HubError> {
    let def = provider.definition();
    if def.capabilities.requires_api_key {
        let trimmed = api_key.map(str::trim).filter(|s| !s.is_empty()).ok_or_else(|| {
            HubError::new(
                HubErrorKind::MissingApiKey,
                format!(
                    "{} API key is not configured. Save your API key in Settings.",
                    def.display_name
                ),
            )
            .with_provider(provider.as_str())
        })?;
        Ok(Some(trimmed))
    } else {
        Ok(None)
    }
}

fn apply_auth_headers(
    mut req: reqwest::RequestBuilder,
    protocol: ProtocolKind,
    api_key: Option<&str>,
) -> reqwest::RequestBuilder {
    if let Some(key) = api_key {
        match protocol {
            ProtocolKind::OpenAiCompatible => {
                req = req.header("Authorization", format!("Bearer {}", key));
            }
            ProtocolKind::Anthropic => {
                req = req
                    .header("x-api-key", key)
                    .header("anthropic-version", anthropic::ANTHROPIC_VERSION);
            }
            ProtocolKind::Gemini => {
                req = req.header("x-goog-api-key", key);
            }
            ProtocolKind::Ollama => {}
        }
    }
    req
}

fn build_chat_request(
    protocol: ProtocolKind,
    endpoint: &str,
    req: &HubChatRequest,
    stream: bool,
) -> (String, Value) {
    match protocol {
        ProtocolKind::Ollama => (
            ollama::chat_url(endpoint),
            ollama::build_chat_body(req, stream),
        ),
        ProtocolKind::OpenAiCompatible => (
            openai_compat::chat_completions_url(endpoint),
            openai_compat::build_chat_body(req, stream),
        ),
        ProtocolKind::Anthropic => (
            anthropic::messages_url(endpoint),
            anthropic::build_messages_body(req, stream),
        ),
        ProtocolKind::Gemini => (
            gemini::generate_url(endpoint, &req.model, stream),
            gemini::build_generate_body(req),
        ),
    }
}

fn parse_stream_line(
    protocol: ProtocolKind,
    provider: HubProviderId,
    raw_line: &str,
) -> StreamChunkResult {
    let trimmed = raw_line.trim();
    if trimmed.is_empty() || trimmed.starts_with(':') {
        return StreamChunkResult::Ignore;
    }

    match protocol {
        ProtocolKind::Ollama => ollama::parse_ndjson_line(trimmed),
        ProtocolKind::OpenAiCompatible => {
            if let Some(data) = trimmed.strip_prefix("data:") {
                openai_compat::parse_sse_data(provider, data)
            } else {
                StreamChunkResult::Ignore
            }
        }
        ProtocolKind::Anthropic => {
            if let Some(data) = trimmed.strip_prefix("data:") {
                anthropic::parse_sse_data(data)
            } else {
                StreamChunkResult::Ignore
            }
        }
        ProtocolKind::Gemini => {
            if let Some(data) = trimmed.strip_prefix("data:") {
                gemini::parse_sse_data(data)
            } else {
                StreamChunkResult::Ignore
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn handle_stream_result<F>(
    parsed: StreamChunkResult,
    req: &HubChatRequest,
    provider: HubProviderId,
    secret: Option<&str>,
    full_content: &mut String,
    aggregated_usage: &mut Option<HubTokenUsage>,
    finish_reason: &mut Option<String>,
    saw_done: &mut bool,
    on_event: &mut F,
) -> Result<bool, HubError>
where
    F: FnMut(HubStreamEvent) + Send,
{
    match parsed {
        StreamChunkResult::Ignore => Ok(false),
        StreamChunkResult::Delta(delta) => {
            full_content.push_str(&delta);
            on_event(HubStreamEvent {
                request_id: req.request_id.clone(),
                provider: provider.as_str().to_string(),
                model: req.model.clone(),
                event_type: HubStreamEventType::Delta,
                delta: Some(delta),
                usage: None,
                finish_reason: None,
                error: None,
            });
            Ok(false)
        }
        StreamChunkResult::Usage(usage) => {
            merge_usage(aggregated_usage, usage);
            Ok(false)
        }
        StreamChunkResult::DeltaAndUsage { delta, usage } => {
            merge_usage(aggregated_usage, usage.clone());
            full_content.push_str(&delta);
            on_event(HubStreamEvent {
                request_id: req.request_id.clone(),
                provider: provider.as_str().to_string(),
                model: req.model.clone(),
                event_type: HubStreamEventType::Delta,
                delta: Some(delta),
                usage: Some(usage),
                finish_reason: None,
                error: None,
            });
            Ok(false)
        }
        StreamChunkResult::Done {
            finish_reason: reason,
            usage,
        } => {
            if let Some(u) = usage {
                merge_usage(aggregated_usage, u);
            }
            if reason.is_some() {
                *finish_reason = reason;
            }
            // Note: do not terminate early on OpenAI finish_reason before possible usage chunk;
            // only mark done on explicit EOF or emit final done once.
            if !*saw_done {
                *saw_done = true;
                on_event(HubStreamEvent {
                    request_id: req.request_id.clone(),
                    provider: provider.as_str().to_string(),
                    model: req.model.clone(),
                    event_type: HubStreamEventType::Done,
                    delta: None,
                    usage: aggregated_usage.clone(),
                    finish_reason: finish_reason.clone(),
                    error: None,
                });
            }
            Ok(false)
        }
        StreamChunkResult::Error(mut err) => {
            err.message = sanitize_secret_text(&err.message, secret);
            emit_error(on_event, req, provider, err.clone());
            Err(err)
        }
    }
}

fn merge_usage(target: &mut Option<HubTokenUsage>, incoming: HubTokenUsage) {
    match target {
        None => *target = Some(incoming),
        Some(existing) => {
            if incoming.prompt_tokens.is_some() {
                existing.prompt_tokens = incoming.prompt_tokens;
            }
            if incoming.completion_tokens.is_some() {
                existing.completion_tokens = incoming.completion_tokens;
            }
            if incoming.total_tokens.is_some() {
                existing.total_tokens = incoming.total_tokens;
            } else if let (Some(p), Some(c)) = (existing.prompt_tokens, existing.completion_tokens) {
                existing.total_tokens = Some(p + c);
            }
        }
    }
}

fn emit_error<F>(on_event: &mut F, req: &HubChatRequest, provider: HubProviderId, err: HubError)
where
    F: FnMut(HubStreamEvent) + Send,
{
    on_event(HubStreamEvent {
        request_id: req.request_id.clone(),
        provider: provider.as_str().to_string(),
        model: req.model.clone(),
        event_type: HubStreamEventType::Error,
        delta: None,
        usage: None,
        finish_reason: None,
        error: Some(err),
    });
}

fn emit_cancelled<F>(on_event: &mut F, req: &HubChatRequest, provider: HubProviderId)
where
    F: FnMut(HubStreamEvent) + Send,
{
    on_event(HubStreamEvent {
        request_id: req.request_id.clone(),
        provider: provider.as_str().to_string(),
        model: req.model.clone(),
        event_type: HubStreamEventType::Cancelled,
        delta: None,
        usage: None,
        finish_reason: Some("cancelled".to_string()),
        error: None,
    });
}
