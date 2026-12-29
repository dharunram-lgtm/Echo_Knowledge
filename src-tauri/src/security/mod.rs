//! Security Module
//!
//! Enforces isolation, secret storage boundary (Windows Credential Manager via keyring),
//! and sandboxed IPC boundaries for ECHO.
//! API keys and provider tokens are handled strictly within the backend.
//! Keys are NEVER stored in SQLite, NEVER exposed to JavaScript, and NEVER logged.

use keyring::Entry;

pub const SERVICE_NAME: &str = "echo.knowledge.ai";

/// Stores an API key for the given provider in Windows Credential Manager
pub fn store_api_key(provider: &str, key: &str) -> Result<(), String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err("API key cannot be empty".to_string());
    }

    let entry = Entry::new(SERVICE_NAME, provider)
        .map_err(|e| format!("Failed to initialize credential entry: {}", e))?;
    entry
        .set_password(trimmed)
        .map_err(|e| format!("Failed to store secret in Windows Credential Manager: {}", e))?;
    Ok(())
}

/// Retrieves the raw API key for internal Rust backend use only.
/// Never send the return value of this function to the frontend.
pub fn get_api_key(provider: &str) -> Result<Option<String>, String> {
    let entry = Entry::new(SERVICE_NAME, provider)
        .map_err(|e| format!("Failed to initialize credential entry: {}", e))?;
    match entry.get_password() {
        Ok(pass) => {
            let trimmed = pass.trim().to_string();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed))
            }
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Failed to retrieve secret from credential store: {}", e)),
    }
}

/// Removes a saved API key from Windows Credential Manager
pub fn delete_api_key(provider: &str) -> Result<bool, String> {
    let entry = Entry::new(SERVICE_NAME, provider)
        .map_err(|e| format!("Failed to initialize credential entry: {}", e))?;
    match entry.delete_credential() {
        Ok(()) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(format!("Failed to remove secret from credential store: {}", e)),
    }
}

/// Checks whether an API key is configured for the given provider without exposing it
pub fn has_api_key(provider: &str) -> Result<bool, String> {
    match get_api_key(provider) {
        Ok(Some(_)) => Ok(true),
        Ok(None) => Ok(false),
        Err(e) => Err(e),
    }
}

/// Allowed credential targets for the Unified AI Hub.
pub const AI_HUB_ALLOWED_PROVIDERS: &[&str] = &[
    "ollama",
    "openai",
    "gemini",
    "anthropic",
    "deepseek",
    "groq",
    "openrouter",
    "xai",
    "mistral",
];

fn validate_ai_hub_provider(provider: &str) -> Result<String, String> {
    let normalized = provider.trim().to_lowercase();
    if AI_HUB_ALLOWED_PROVIDERS.contains(&normalized.as_str()) {
        Ok(normalized)
    } else {
        Err(format!("Unsupported AI provider identifier: {}", normalized))
    }
}

/// Stores an API key for a validated AI Hub provider in Windows Credential Manager.
/// Never falls back to plaintext storage.
pub fn store_ai_hub_api_key(provider: &str, key: &str) -> Result<(), String> {
    let valid = validate_ai_hub_provider(provider)?;
    if valid == "ollama" {
        return Err("Ollama local provider does not require an API key".to_string());
    }
    store_api_key(&valid, key)
}

/// Retrieves an API key for a validated AI Hub provider (internal Rust use only).
pub fn get_ai_hub_api_key(provider: &str) -> Result<Option<String>, String> {
    let valid = validate_ai_hub_provider(provider)?;
    if valid == "ollama" {
        return Ok(None);
    }
    get_api_key(&valid)
}

/// Deletes an API key for a validated AI Hub provider from Windows Credential Manager.
pub fn delete_ai_hub_api_key(provider: &str) -> Result<bool, String> {
    let valid = validate_ai_hub_provider(provider)?;
    if valid == "ollama" {
        return Ok(false);
    }
    delete_api_key(&valid)
}

/// Returns a masked status string for display without exposing the full credential.
pub fn mask_api_key(key: &str) -> String {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.len() <= 8 {
        return "••••••••".to_string();
    }
    let suffix: String = trimmed
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("••••••••{}", suffix)
}

/// Returns `(has_key, masked_preview)` for a validated AI Hub provider.
pub fn get_ai_hub_credential_status(provider: &str) -> Result<(bool, Option<String>), String> {
    let valid = validate_ai_hub_provider(provider)?;
    if valid == "ollama" {
        return Ok((false, None));
    }
    match get_api_key(&valid)? {
        Some(key) => Ok((true, Some(mask_api_key(&key)))),
        None => Ok((false, None)),
    }
}

/// Redacts secrets from HTTP errors, diagnostic strings, and logs.
pub fn sanitize_secret_text(text: &str, known_secret: Option<&str>) -> String {
    let mut sanitized = text.to_string();

    if let Some(secret) = known_secret {
        let trimmed = secret.trim();
        if trimmed.len() >= 4 {
            sanitized = sanitized.replace(trimmed, "[REDACTED]");
        }
    }

    // Redact common Authorization/API-key token patterns
    for prefix in &[
        "sk-ant-", "sk-proj-", "sk-or-v1-", "sk-", "gsk_", "AIza", "xai-", "Bearer ",
    ] {
        let mut search_from = 0usize;
        while let Some(rel) = sanitized[search_from..].find(prefix) {
            let start = search_from + rel;
            let val_start = start + prefix.len();
            let rest = &sanitized[val_start..];
            let end_rel = rest
                .find(|c: char| {
                    c.is_whitespace() || c == '"' || c == '\'' || c == ',' || c == ';' || c == '}' || c == ')'
                })
                .unwrap_or(rest.len());
            let end = val_start + end_rel;
            if end > val_start {
                if *prefix == "Bearer " {
                    sanitized.replace_range(val_start..end, "[REDACTED]");
                    search_from = val_start + "[REDACTED]".len();
                } else {
                    sanitized.replace_range(start..end, "[REDACTED]");
                    search_from = start + "[REDACTED]".len();
                }
            } else {
                search_from = val_start;
            }
        }
    }

    sanitized
}

pub const WEB_CLIPPER_SERVICE_TARGET: &str = "web_clipper_token";

/// Stores the Web Clipper pairing token in Windows Credential Manager
pub fn store_clipper_token(token: &str) -> Result<(), String> {
    store_api_key(WEB_CLIPPER_SERVICE_TARGET, token)
}

/// Retrieves the Web Clipper pairing token from Windows Credential Manager
pub fn get_clipper_token() -> Result<Option<String>, String> {
    get_api_key(WEB_CLIPPER_SERVICE_TARGET)
}

/// Deletes the Web Clipper pairing token from Windows Credential Manager
pub fn delete_clipper_token() -> Result<bool, String> {
    delete_api_key(WEB_CLIPPER_SERVICE_TARGET)
}

/// Timing-safe comparison of two strings to prevent timing attacks
pub fn constant_time_compare(a: &str, b: &str) -> bool {
    let a_bytes = a.as_bytes();
    let b_bytes = b.as_bytes();

    if a_bytes.len() != b_bytes.len() {
        return false;
    }

    let mut result = 0u8;
    for (x, y) in a_bytes.iter().zip(b_bytes.iter()) {
        result |= x ^ y;
    }
    result == 0
}
