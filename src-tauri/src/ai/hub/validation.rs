use reqwest::Url;

use super::types::{HubError, HubErrorKind, HubProviderId, ProviderKind};
use crate::security::sanitize_secret_text;

pub const MIN_TIMEOUT_SECONDS: u64 = 5;
pub const MAX_TIMEOUT_SECONDS: u64 = 300;
pub const DEFAULT_TIMEOUT_SECONDS: u64 = 60;

/// Normalizes and validates a provider base endpoint URL.
/// - Cloud providers MUST use HTTPS.
/// - Ollama allows HTTP or HTTPS (intended for local loopback or configured LAN server).
/// - Rejects embedded credentials (`user:pass@host`), fragments, and non-HTTP schemes.
pub fn validate_endpoint(provider: HubProviderId, raw_endpoint: &str) -> Result<String, HubError> {
    let trimmed = raw_endpoint.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(HubError::new(
            HubErrorKind::InvalidEndpoint,
            "Endpoint URL cannot be empty.",
        )
        .with_provider(provider.as_str()));
    }

    let parsed = Url::parse(trimmed).map_err(|e| {
        HubError::new(
            HubErrorKind::InvalidEndpoint,
            format!("Invalid endpoint URL: {}", e),
        )
        .with_provider(provider.as_str())
    })?;

    let scheme = parsed.scheme();
    let def = provider.definition();

    match def.kind {
        ProviderKind::Cloud => {
            if scheme != "https" {
                return Err(HubError::new(
                    HubErrorKind::InvalidEndpoint,
                    format!(
                        "{} requires an HTTPS endpoint (received '{}://').",
                        def.display_name, scheme
                    ),
                )
                .with_provider(provider.as_str()));
            }
        }
        ProviderKind::Local => {
            if scheme != "http" && scheme != "https" {
                return Err(HubError::new(
                    HubErrorKind::InvalidEndpoint,
                    format!(
                        "Ollama endpoint must use http:// or https:// (received '{}://').",
                        scheme
                    ),
                )
                .with_provider(provider.as_str()));
            }
        }
    }

    if parsed.host_str().is_none() {
        return Err(HubError::new(
            HubErrorKind::InvalidEndpoint,
            "Endpoint URL must include a valid host.",
        )
        .with_provider(provider.as_str()));
    }

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(HubError::new(
            HubErrorKind::InvalidEndpoint,
            "Endpoint URL must not contain embedded username or password credentials.",
        )
        .with_provider(provider.as_str()));
    }

    if parsed.fragment().is_some() {
        return Err(HubError::new(
            HubErrorKind::InvalidEndpoint,
            "Endpoint URL must not contain a URL fragment (#...).",
        )
        .with_provider(provider.as_str()));
    }

    if parsed.query().is_some() {
        return Err(HubError::new(
            HubErrorKind::InvalidEndpoint,
            "Endpoint URL must not contain query parameters.",
        )
        .with_provider(provider.as_str()));
    }

    Ok(trimmed.to_string())
}

/// Validates and clamps request timeout into safe bounds.
pub fn validate_timeout_seconds(timeout_seconds: u64) -> Result<u64, HubError> {
    if !(MIN_TIMEOUT_SECONDS..=MAX_TIMEOUT_SECONDS).contains(&timeout_seconds) {
        return Err(HubError::new(
            HubErrorKind::Unsupported,
            format!(
                "Timeout must be between {} and {} seconds.",
                MIN_TIMEOUT_SECONDS, MAX_TIMEOUT_SECONDS
            ),
        ));
    }
    Ok(timeout_seconds)
}

/// Validates optional temperature parameter.
pub fn validate_temperature(temperature: Option<f32>) -> Result<Option<f32>, HubError> {
    match temperature {
        None => Ok(None),
        Some(t) if t.is_finite() && (0.0..=2.0).contains(&t) => Ok(Some(t)),
        Some(_) => Err(HubError::new(
            HubErrorKind::Unsupported,
            "Temperature must be a number between 0.0 and 2.0.",
        )),
    }
}

/// Validates optional max output tokens parameter.
pub fn validate_max_output_tokens(tokens: Option<u32>) -> Result<Option<u32>, HubError> {
    match tokens {
        None => Ok(None),
        Some(n) if (1..=128_000).contains(&n) => Ok(Some(n)),
        Some(_) => Err(HubError::new(
            HubErrorKind::Unsupported,
            "Max output tokens must be between 1 and 128000.",
        )),
    }
}

/// Returns true if an Ollama endpoint points to a loopback address.
pub fn is_loopback_endpoint(endpoint: &str) -> bool {
    if let Ok(url) = Url::parse(endpoint) {
        matches!(
            url.host_str(),
            Some("127.0.0.1") | Some("localhost") | Some("::1") | Some("[::1]")
        )
    } else {
        false
    }
}

/// Normalizes an HTTP error response body and status code into a safe `HubError`
/// with any secret credentials redacted.
pub fn normalize_http_error(
    provider: HubProviderId,
    status_code: u16,
    body: &str,
    secret: Option<&str>,
) -> HubError {
    let provider_name = provider.definition().display_name;
    let extracted_msg = extract_error_message_from_body(body);
    let safe_detail = sanitize_secret_text(&extracted_msg, secret);
    let safe_detail = truncate_chars(&safe_detail, 320);

    let (kind, message) = match status_code {
        401 => (
            HubErrorKind::Authentication,
            if safe_detail.is_empty() {
                format!("Authentication failed for {} (HTTP 401). Check your API key.", provider_name)
            } else {
                format!("{} authentication failed (401): {}", provider_name, safe_detail)
            },
        ),
        403 => (
            HubErrorKind::Authentication,
            if safe_detail.is_empty() {
                format!("Access forbidden by {} (HTTP 403). Check API key permissions.", provider_name)
            } else {
                format!("{} access forbidden (403): {}", provider_name, safe_detail)
            },
        ),
        404 => (
            HubErrorKind::ModelNotFound,
            if safe_detail.is_empty() {
                format!("{} endpoint or model was not found (HTTP 404).", provider_name)
            } else {
                format!("{} resource not found (404): {}", provider_name, safe_detail)
            },
        ),
        408 | 504 => (
            HubErrorKind::Timeout,
            format!("{} request timed out (HTTP {}).", provider_name, status_code),
        ),
        429 => (
            HubErrorKind::RateLimit,
            if safe_detail.is_empty() {
                format!("{} rate limit or quota exceeded (HTTP 429). Please retry later.", provider_name)
            } else {
                format!("{} rate limit exceeded (429): {}", provider_name, safe_detail)
            },
        ),
        500..=599 => (
            HubErrorKind::ProviderError,
            if safe_detail.is_empty() {
                format!("{} server error (HTTP {}).", provider_name, status_code)
            } else {
                format!("{} server error ({}): {}", provider_name, status_code, safe_detail)
            },
        ),
        _ => (
            HubErrorKind::ProviderError,
            if safe_detail.is_empty() {
                format!("{} returned HTTP {}.", provider_name, status_code)
            } else {
                format!("{} error ({}): {}", provider_name, status_code, safe_detail)
            },
        ),
    };

    HubError::new(kind, message)
        .with_status(status_code)
        .with_provider(provider.as_str())
}

/// Normalizes a `reqwest::Error` without leaking secrets.
pub fn normalize_network_error(
    provider: HubProviderId,
    endpoint: &str,
    err: &reqwest::Error,
    secret: Option<&str>,
) -> HubError {
    let provider_name = provider.definition().display_name;
    let raw = sanitize_secret_text(&err.to_string(), secret);

    if err.is_timeout() {
        return HubError::new(
            HubErrorKind::Timeout,
            format!("Request to {} timed out.", provider_name),
        )
        .with_provider(provider.as_str());
    }

    if provider == HubProviderId::Ollama && err.is_connect() {
        return HubError::new(
            HubErrorKind::Network,
            format!(
                "Ollama server is not reachable at {}. Make sure Ollama is running locally.",
                endpoint
            ),
        )
        .with_provider(provider.as_str());
    }

    if err.is_connect() {
        return HubError::new(
            HubErrorKind::Network,
            format!("Unable to connect to {} ({}). Check your network or endpoint.", provider_name, truncate_chars(&raw, 180)),
        )
        .with_provider(provider.as_str());
    }

    HubError::new(
        HubErrorKind::Network,
        format!("Network error communicating with {}: {}", provider_name, truncate_chars(&raw, 220)),
    )
    .with_provider(provider.as_str())
}

fn extract_error_message_from_body(body: &str) -> String {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
        if let Some(msg) = val.pointer("/error/message").and_then(|v| v.as_str()) {
            return msg.trim().to_string();
        }
        if let Some(msg) = val.get("error").and_then(|v| v.as_str()) {
            return msg.trim().to_string();
        }
        if let Some(msg) = val.get("message").and_then(|v| v.as_str()) {
            return msg.trim().to_string();
        }
        if let Some(msg) = val.get("detail").and_then(|v| v.as_str()) {
            return msg.trim().to_string();
        }
    }

    trimmed.to_string()
}

fn truncate_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push_str("...");
        out
    }
}
