use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, State};

use crate::ai::hub::{
    validate_endpoint, validate_timeout_seconds, AiHub, ConnectionTestResult, HubChatRequest,
    HubChatResponse, HubError, HubErrorKind, HubProviderId, HubProviderView, HubSettings,
    ModelDiscoveryResult, ProviderPreferences, UpdateProviderConfigInput,
    DEFAULT_TIMEOUT_SECONDS,
};
use crate::database::{self, AppStorage};
use crate::security;

const SETTING_HUB_ENABLED: &str = "ai_hub_enabled";
const SETTING_HUB_DEFAULT_PROVIDER: &str = "ai_hub_default_provider";
const SETTING_HUB_DEFAULT_TIMEOUT: &str = "ai_hub_default_timeout_seconds";

pub const AI_HUB_STREAM_EVENT: &str = "ai-hub:stream";

/// Lazily initializes the shared HTTP client on first explicit AI Hub operation.
pub struct AiHubState {
    inner: OnceLock<AiHub>,
}

impl Default for AiHubState {
    fn default() -> Self {
        Self::new()
    }
}

impl AiHubState {
    pub fn new() -> Self {
        Self {
            inner: OnceLock::new(),
        }
    }

    pub fn hub(&self) -> &AiHub {
        self.inner.get_or_init(AiHub::new)
    }
}

fn is_hub_enabled(conn: &rusqlite::Connection) -> bool {
    database::get_app_setting(conn, SETTING_HUB_ENABLED)
        .ok()
        .flatten()
        .map(|v| v == "true")
        .unwrap_or(false)
}

fn require_hub_enabled(conn: &rusqlite::Connection) -> Result<(), String> {
    if is_hub_enabled(conn) {
        Ok(())
    } else {
        Err(HubError::new(
            HubErrorKind::Disabled,
            "AI Hub is currently disabled. Enable it in Settings to perform AI actions.",
        )
        .into())
    }
}

fn load_hub_settings(conn: &rusqlite::Connection) -> Result<HubSettings, String> {
    let enabled = is_hub_enabled(conn);
    let default_provider = database::get_app_setting(conn, SETTING_HUB_DEFAULT_PROVIDER)
        .map_err(|e| e.to_string())?
        .unwrap_or_default();
    let default_timeout_seconds = database::get_app_setting(conn, SETTING_HUB_DEFAULT_TIMEOUT)
        .map_err(|e| e.to_string())?
        .and_then(|v| v.parse::<u64>().ok())
        .map(|t| t.clamp(5, 300))
        .unwrap_or(DEFAULT_TIMEOUT_SECONDS);

    let rows = database::list_ai_provider_configs(conn).map_err(|e| e.to_string())?;
    let mut providers = Vec::with_capacity(HubProviderId::ALL.len());

    for id in HubProviderId::ALL {
        let def = id.definition();
        let row = rows.iter().find(|r| r.provider_id == id.as_str());

        let (prov_enabled, base_endpoint, selected_model, timeout_seconds, preferences, updated_at) =
            match row {
                Some(r) => {
                    let prefs: ProviderPreferences =
                        serde_json::from_str(&r.preferences_json).unwrap_or_default();
                    (
                        r.enabled,
                        r.base_endpoint.clone(),
                        r.selected_model.clone(),
                        r.timeout_seconds,
                        prefs,
                        r.updated_at.clone(),
                    )
                }
                None => (
                    false,
                    def.default_endpoint.clone(),
                    String::new(),
                    default_timeout_seconds,
                    ProviderPreferences::default(),
                    String::new(),
                ),
            };

        let (has_api_key, masked_key_status) = if def.capabilities.requires_api_key {
            security::get_ai_hub_credential_status(id.as_str()).unwrap_or((false, None))
        } else {
            (false, None)
        };

        providers.push(HubProviderView {
            definition: def,
            enabled: prov_enabled,
            base_endpoint,
            selected_model,
            timeout_seconds,
            preferences,
            has_api_key,
            masked_key_status,
            updated_at,
        });
    }

    Ok(HubSettings {
        enabled,
        default_provider,
        default_timeout_seconds,
        providers,
    })
}

#[tauri::command]
pub fn ai_hub_get_settings(storage: State<AppStorage>) -> Result<HubSettings, String> {
    let conn = storage.conn.lock().map_err(|e| e.to_string())?;
    load_hub_settings(&conn)
}

#[tauri::command]
pub fn ai_hub_set_enabled(
    app: AppHandle,
    storage: State<AppStorage>,
    enabled: bool,
) -> Result<HubSettings, String> {
    let settings = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        database::set_app_setting(&conn, SETTING_HUB_ENABLED, if enabled { "true" } else { "false" })
            .map_err(|e| e.to_string())?;
        load_hub_settings(&conn)?
    };
    let _ = app.emit("ai-hub:settings_changed", ());
    Ok(settings)
}

#[tauri::command]
pub fn ai_hub_set_default_provider(
    app: AppHandle,
    storage: State<AppStorage>,
    provider: String,
) -> Result<HubSettings, String> {
    let trimmed = provider.trim().to_lowercase();
    if !trimmed.is_empty() {
        let _ = HubProviderId::parse(&trimmed).map_err(String::from)?;
    }

    let settings = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        database::set_app_setting(&conn, SETTING_HUB_DEFAULT_PROVIDER, &trimmed)
            .map_err(|e| e.to_string())?;
        load_hub_settings(&conn)?
    };
    let _ = app.emit("ai-hub:settings_changed", ());
    Ok(settings)
}

#[tauri::command]
pub fn ai_hub_update_provider_config(
    app: AppHandle,
    storage: State<AppStorage>,
    input: UpdateProviderConfigInput,
) -> Result<HubSettings, String> {
    let provider_id = HubProviderId::parse(&input.provider).map_err(String::from)?;
    let endpoint = validate_endpoint(provider_id, &input.base_endpoint).map_err(String::from)?;
    let timeout = validate_timeout_seconds(input.timeout_seconds).map_err(String::from)?;
    let selected_model = input.selected_model.trim().to_string();
    let prefs_json = serde_json::to_string(&input.preferences.unwrap_or_default())
        .map_err(|e| e.to_string())?;

    let settings = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        database::upsert_ai_provider_config(
            &conn,
            provider_id.as_str(),
            input.enabled,
            &endpoint,
            &selected_model,
            timeout,
            &prefs_json,
        )
        .map_err(|e| e.to_string())?;

        // Clear default provider if the user disables it
        if !input.enabled
            && let Ok(Some(current_default)) =
                database::get_app_setting(&conn, SETTING_HUB_DEFAULT_PROVIDER)
            && current_default == provider_id.as_str()
        {
            let _ = database::set_app_setting(&conn, SETTING_HUB_DEFAULT_PROVIDER, "");
        }

        load_hub_settings(&conn)?
    };

    let _ = app.emit("ai-hub:settings_changed", ());
    Ok(settings)
}

#[tauri::command]
pub fn ai_hub_save_provider_key(
    app: AppHandle,
    storage: State<AppStorage>,
    provider: String,
    api_key: String,
) -> Result<HubSettings, String> {
    let provider_id = HubProviderId::parse(&provider).map_err(String::from)?;
    security::store_ai_hub_api_key(provider_id.as_str(), &api_key)?;

    let settings = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        load_hub_settings(&conn)?
    };
    let _ = app.emit("ai-hub:settings_changed", ());
    if matches!(provider_id, HubProviderId::Gemini | HubProviderId::Groq) {
        let _ = app.emit("ai:provider_changed", ());
    }
    Ok(settings)
}

#[tauri::command]
pub fn ai_hub_remove_provider_key(
    app: AppHandle,
    storage: State<AppStorage>,
    provider: String,
) -> Result<HubSettings, String> {
    let provider_id = HubProviderId::parse(&provider).map_err(String::from)?;
    let _ = security::delete_ai_hub_api_key(provider_id.as_str())?;

    let settings = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        load_hub_settings(&conn)?
    };
    let _ = app.emit("ai-hub:settings_changed", ());
    if matches!(provider_id, HubProviderId::Gemini | HubProviderId::Groq) {
        let _ = app.emit("ai:provider_changed", ());
    }
    Ok(settings)
}

#[tauri::command]
pub fn ai_hub_reset_provider(
    app: AppHandle,
    storage: State<AppStorage>,
    provider: String,
) -> Result<HubSettings, String> {
    let provider_id = HubProviderId::parse(&provider).map_err(String::from)?;
    let def = provider_id.definition();

    if def.capabilities.requires_api_key {
        let _ = security::delete_ai_hub_api_key(provider_id.as_str())?;
    }

    let settings = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        database::upsert_ai_provider_config(
            &conn,
            provider_id.as_str(),
            false,
            &def.default_endpoint,
            "",
            DEFAULT_TIMEOUT_SECONDS,
            "{}",
        )
        .map_err(|e| e.to_string())?;

        if let Ok(Some(current_default)) =
            database::get_app_setting(&conn, SETTING_HUB_DEFAULT_PROVIDER)
            && current_default == provider_id.as_str()
        {
            let _ = database::set_app_setting(&conn, SETTING_HUB_DEFAULT_PROVIDER, "");
        }

        load_hub_settings(&conn)?
    };

    let _ = app.emit("ai-hub:settings_changed", ());
    Ok(settings)
}

#[tauri::command]
pub async fn ai_hub_discover_models(
    storage: State<'_, AppStorage>,
    hub_state: State<'_, AiHubState>,
    provider: String,
    endpoint_override: Option<String>,
    api_key_override: Option<String>,
) -> Result<ModelDiscoveryResult, String> {
    let provider_id = HubProviderId::parse(&provider).map_err(String::from)?;
    let (base_endpoint, timeout_seconds) = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        require_hub_enabled(&conn)?;
        let row = database::get_ai_provider_config(&conn, provider_id.as_str())
            .map_err(|e| e.to_string())?;
        match row {
            Some(r) => (r.base_endpoint, r.timeout_seconds),
            None => (provider_id.definition().default_endpoint, DEFAULT_TIMEOUT_SECONDS),
        }
    };

    let endpoint = endpoint_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(base_endpoint);

    let key = match api_key_override.filter(|k| !k.trim().is_empty()) {
        Some(k) => Some(k),
        None if provider_id.definition().capabilities.requires_api_key => {
            security::get_ai_hub_api_key(provider_id.as_str())?
        }
        None => None,
    };

    hub_state
        .hub()
        .discover_models(provider_id, &endpoint, key.as_deref(), timeout_seconds)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn ai_hub_test_connection(
    storage: State<'_, AppStorage>,
    hub_state: State<'_, AiHubState>,
    provider: String,
    endpoint_override: Option<String>,
    api_key_override: Option<String>,
    timeout_override: Option<u64>,
) -> Result<ConnectionTestResult, String> {
    let provider_id = HubProviderId::parse(&provider).map_err(String::from)?;
    let (base_endpoint, saved_timeout) = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        require_hub_enabled(&conn)?;
        let row = database::get_ai_provider_config(&conn, provider_id.as_str())
            .map_err(|e| e.to_string())?;
        match row {
            Some(r) => (r.base_endpoint, r.timeout_seconds),
            None => (provider_id.definition().default_endpoint, DEFAULT_TIMEOUT_SECONDS),
        }
    };

    let endpoint = endpoint_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(base_endpoint);
    let timeout = timeout_override.unwrap_or(saved_timeout);

    let key = match api_key_override.filter(|k| !k.trim().is_empty()) {
        Some(k) => Some(k),
        None if provider_id.definition().capabilities.requires_api_key => {
            security::get_ai_hub_api_key(provider_id.as_str())?
        }
        None => None,
    };

    Ok(hub_state
        .hub()
        .test_connection(provider_id, &endpoint, key.as_deref(), timeout)
        .await)
}

#[tauri::command]
pub async fn ai_hub_chat(
    storage: State<'_, AppStorage>,
    hub_state: State<'_, AiHubState>,
    request: HubChatRequest,
) -> Result<HubChatResponse, String> {
    let provider_id = HubProviderId::parse(&request.provider).map_err(String::from)?;
    let (enabled, base_endpoint, timeout_seconds) = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        require_hub_enabled(&conn)?;
        let row = database::get_ai_provider_config(&conn, provider_id.as_str())
            .map_err(|e| e.to_string())?;
        match row {
            Some(r) => (r.enabled, r.base_endpoint, r.timeout_seconds),
            None => (false, provider_id.definition().default_endpoint, DEFAULT_TIMEOUT_SECONDS),
        }
    };

    if !enabled {
        return Err(HubError::new(
            HubErrorKind::Disabled,
            format!(
                "{} is disabled. Enable it in Settings before sending requests.",
                provider_id.definition().display_name
            ),
        )
        .with_provider(provider_id.as_str())
        .into());
    }

    let key = if provider_id.definition().capabilities.requires_api_key {
        security::get_ai_hub_api_key(provider_id.as_str())?
    } else {
        None
    };

    hub_state
        .hub()
        .chat(provider_id, &base_endpoint, key.as_deref(), &request, timeout_seconds)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn ai_hub_chat_stream(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    hub_state: State<'_, AiHubState>,
    request: HubChatRequest,
) -> Result<HubChatResponse, String> {
    let provider_id = HubProviderId::parse(&request.provider).map_err(String::from)?;
    let (enabled, base_endpoint, timeout_seconds) = {
        let conn = storage.conn.lock().map_err(|e| e.to_string())?;
        require_hub_enabled(&conn)?;
        let row = database::get_ai_provider_config(&conn, provider_id.as_str())
            .map_err(|e| e.to_string())?;
        match row {
            Some(r) => (r.enabled, r.base_endpoint, r.timeout_seconds),
            None => (false, provider_id.definition().default_endpoint, DEFAULT_TIMEOUT_SECONDS),
        }
    };

    if !enabled {
        return Err(HubError::new(
            HubErrorKind::Disabled,
            format!(
                "{} is disabled. Enable it in Settings before sending requests.",
                provider_id.definition().display_name
            ),
        )
        .with_provider(provider_id.as_str())
        .into());
    }

    let key = if provider_id.definition().capabilities.requires_api_key {
        security::get_ai_hub_api_key(provider_id.as_str())?
    } else {
        None
    };

    let app_handle = app.clone();
    hub_state
        .hub()
        .chat_stream(
            provider_id,
            &base_endpoint,
            key.as_deref(),
            &request,
            timeout_seconds,
            move |event| {
                let _ = app_handle.emit(AI_HUB_STREAM_EVENT, event);
            },
        )
        .await
        .map_err(String::from)
}

#[tauri::command]
pub fn ai_hub_cancel_request(
    hub_state: State<'_, AiHubState>,
    request_id: String,
) -> Result<bool, String> {
    Ok(hub_state.hub().cancel_request(&request_id))
}
