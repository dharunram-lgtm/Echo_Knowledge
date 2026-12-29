use serde::{Deserialize, Serialize};
use std::fmt;

/// The exact nine providers supported by the Unified AI Hub.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HubProviderId {
    Ollama,
    OpenAi,
    Gemini,
    Anthropic,
    DeepSeek,
    Groq,
    OpenRouter,
    Xai,
    Mistral,
}

impl HubProviderId {
    pub const ALL: &'static [HubProviderId] = &[
        Self::Ollama,
        Self::OpenAi,
        Self::Gemini,
        Self::Anthropic,
        Self::DeepSeek,
        Self::Groq,
        Self::OpenRouter,
        Self::Xai,
        Self::Mistral,
    ];

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Ollama => "ollama",
            Self::OpenAi => "openai",
            Self::Gemini => "gemini",
            Self::Anthropic => "anthropic",
            Self::DeepSeek => "deepseek",
            Self::Groq => "groq",
            Self::OpenRouter => "openrouter",
            Self::Xai => "xai",
            Self::Mistral => "mistral",
        }
    }

    pub fn parse(s: &str) -> Result<Self, HubError> {
        match s.trim().to_lowercase().as_str() {
            "ollama" => Ok(Self::Ollama),
            "openai" => Ok(Self::OpenAi),
            "gemini" => Ok(Self::Gemini),
            "anthropic" => Ok(Self::Anthropic),
            "deepseek" => Ok(Self::DeepSeek),
            "groq" => Ok(Self::Groq),
            "openrouter" => Ok(Self::OpenRouter),
            "xai" => Ok(Self::Xai),
            "mistral" => Ok(Self::Mistral),
            other => Err(HubError::new(
                HubErrorKind::InvalidProvider,
                format!("Unsupported AI provider: '{}'", other),
            )),
        }
    }

    pub fn definition(&self) -> ProviderDefinition {
        match self {
            Self::Ollama => ProviderDefinition {
                id: *self,
                display_name: "Ollama".to_string(),
                kind: ProviderKind::Local,
                protocol: ProtocolKind::Ollama,
                default_endpoint: "http://127.0.0.1:11434".to_string(),
                docs_url: "https://github.com/ollama/ollama/blob/main/docs/api.md".to_string(),
                api_key_url: None,
                description: "Local AI runtime on your machine. No API key required.".to_string(),
                capabilities: ProviderCapabilities {
                    supports_streaming: true,
                    supports_model_discovery: true,
                    supports_system_prompt: true,
                    supports_temperature: true,
                    supports_max_tokens: true,
                    supports_token_usage: true,
                    requires_api_key: false,
                    supports_custom_endpoint: true,
                },
            },
            Self::OpenAi => ProviderDefinition {
                id: *self,
                display_name: "OpenAI".to_string(),
                kind: ProviderKind::Cloud,
                protocol: ProtocolKind::OpenAiCompatible,
                default_endpoint: "https://api.openai.com/v1".to_string(),
                docs_url: "https://platform.openai.com/docs/api-reference/chat".to_string(),
                api_key_url: Some("https://platform.openai.com/api-keys".to_string()),
                description: "OpenAI Chat Completions API (HTTPS).".to_string(),
                capabilities: ProviderCapabilities::cloud_openai_compatible(true),
            },
            Self::Gemini => ProviderDefinition {
                id: *self,
                display_name: "Google Gemini".to_string(),
                kind: ProviderKind::Cloud,
                protocol: ProtocolKind::Gemini,
                default_endpoint: "https://generativelanguage.googleapis.com".to_string(),
                docs_url: "https://ai.google.dev/api/generate-content".to_string(),
                api_key_url: Some("https://aistudio.google.com/apikey".to_string()),
                description: "Google Gemini native REST API (HTTPS).".to_string(),
                capabilities: ProviderCapabilities {
                    supports_streaming: true,
                    supports_model_discovery: true,
                    supports_system_prompt: true,
                    supports_temperature: true,
                    supports_max_tokens: true,
                    supports_token_usage: true,
                    requires_api_key: true,
                    supports_custom_endpoint: true,
                },
            },
            Self::Anthropic => ProviderDefinition {
                id: *self,
                display_name: "Anthropic Claude".to_string(),
                kind: ProviderKind::Cloud,
                protocol: ProtocolKind::Anthropic,
                default_endpoint: "https://api.anthropic.com".to_string(),
                docs_url: "https://docs.anthropic.com/en/api/messages".to_string(),
                api_key_url: Some("https://console.anthropic.com/settings/keys".to_string()),
                description: "Anthropic Messages API (HTTPS).".to_string(),
                capabilities: ProviderCapabilities {
                    supports_streaming: true,
                    supports_model_discovery: true,
                    supports_system_prompt: true,
                    supports_temperature: true,
                    supports_max_tokens: true,
                    supports_token_usage: true,
                    requires_api_key: true,
                    supports_custom_endpoint: true,
                },
            },
            Self::DeepSeek => ProviderDefinition {
                id: *self,
                display_name: "DeepSeek".to_string(),
                kind: ProviderKind::Cloud,
                protocol: ProtocolKind::OpenAiCompatible,
                default_endpoint: "https://api.deepseek.com".to_string(),
                docs_url: "https://api-docs.deepseek.com/".to_string(),
                api_key_url: Some("https://platform.deepseek.com/api_keys".to_string()),
                description: "DeepSeek OpenAI-compatible API (HTTPS).".to_string(),
                capabilities: ProviderCapabilities::cloud_openai_compatible(true),
            },
            Self::Groq => ProviderDefinition {
                id: *self,
                display_name: "Groq".to_string(),
                kind: ProviderKind::Cloud,
                protocol: ProtocolKind::OpenAiCompatible,
                default_endpoint: "https://api.groq.com/openai/v1".to_string(),
                docs_url: "https://console.groq.com/docs/api-reference".to_string(),
                api_key_url: Some("https://console.groq.com/keys".to_string()),
                description: "Groq high-speed OpenAI-compatible API (HTTPS).".to_string(),
                capabilities: ProviderCapabilities::cloud_openai_compatible(true),
            },
            Self::OpenRouter => ProviderDefinition {
                id: *self,
                display_name: "OpenRouter".to_string(),
                kind: ProviderKind::Cloud,
                protocol: ProtocolKind::OpenAiCompatible,
                default_endpoint: "https://openrouter.ai/api/v1".to_string(),
                docs_url: "https://openrouter.ai/docs/api-reference/overview".to_string(),
                api_key_url: Some("https://openrouter.ai/keys".to_string()),
                description: "OpenRouter unified model gateway (HTTPS).".to_string(),
                capabilities: ProviderCapabilities::cloud_openai_compatible(true),
            },
            Self::Xai => ProviderDefinition {
                id: *self,
                display_name: "xAI".to_string(),
                kind: ProviderKind::Cloud,
                protocol: ProtocolKind::OpenAiCompatible,
                default_endpoint: "https://api.x.ai/v1".to_string(),
                docs_url: "https://docs.x.ai/docs/overview".to_string(),
                api_key_url: Some("https://console.x.ai/".to_string()),
                description: "xAI Grok OpenAI-compatible API (HTTPS).".to_string(),
                capabilities: ProviderCapabilities::cloud_openai_compatible(true),
            },
            Self::Mistral => ProviderDefinition {
                id: *self,
                display_name: "Mistral AI".to_string(),
                kind: ProviderKind::Cloud,
                protocol: ProtocolKind::OpenAiCompatible,
                default_endpoint: "https://api.mistral.ai/v1".to_string(),
                docs_url: "https://docs.mistral.ai/api/".to_string(),
                api_key_url: Some("https://console.mistral.ai/api-keys".to_string()),
                description: "Mistral AI OpenAI-compatible API (HTTPS).".to_string(),
                capabilities: ProviderCapabilities::cloud_openai_compatible(true),
            },
        }
    }
}

impl fmt::Display for HubProviderId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProviderKind {
    Local,
    Cloud,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProtocolKind {
    Ollama,
    OpenAiCompatible,
    Anthropic,
    Gemini,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderCapabilities {
    pub supports_streaming: bool,
    pub supports_model_discovery: bool,
    pub supports_system_prompt: bool,
    pub supports_temperature: bool,
    pub supports_max_tokens: bool,
    pub supports_token_usage: bool,
    pub requires_api_key: bool,
    pub supports_custom_endpoint: bool,
}

impl ProviderCapabilities {
    fn cloud_openai_compatible(supports_model_discovery: bool) -> Self {
        Self {
            supports_streaming: true,
            supports_model_discovery,
            supports_system_prompt: true,
            supports_temperature: true,
            supports_max_tokens: true,
            supports_token_usage: true,
            requires_api_key: true,
            supports_custom_endpoint: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderDefinition {
    pub id: HubProviderId,
    pub display_name: String,
    pub kind: ProviderKind,
    pub protocol: ProtocolKind,
    pub default_endpoint: String,
    pub docs_url: String,
    pub api_key_url: Option<String>,
    pub description: String,
    pub capabilities: ProviderCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ProviderPreferences {
    #[serde(default)]
    pub default_temperature: Option<f32>,
    #[serde(default)]
    pub default_max_output_tokens: Option<u32>,
    #[serde(default)]
    pub feature_preferences: serde_json::Map<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HubProviderView {
    pub definition: ProviderDefinition,
    pub enabled: bool,
    pub base_endpoint: String,
    pub selected_model: String,
    pub timeout_seconds: u64,
    pub preferences: ProviderPreferences,
    pub has_api_key: bool,
    pub masked_key_status: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HubSettings {
    pub enabled: bool,
    pub default_provider: String,
    pub default_timeout_seconds: u64,
    pub providers: Vec<HubProviderView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateProviderConfigInput {
    pub provider: String,
    pub enabled: bool,
    pub base_endpoint: String,
    pub selected_model: String,
    pub timeout_seconds: u64,
    #[serde(default)]
    pub preferences: Option<ProviderPreferences>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HubModelInfo {
    pub id: String,
    pub display_name: String,
    pub owned_by: Option<String>,
    pub context_length: Option<u64>,
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelDiscoveryResult {
    pub provider: String,
    pub models: Vec<HubModelInfo>,
    pub discovery_supported: bool,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub provider: String,
    pub endpoint: String,
    pub latency_ms: u64,
    pub models_count: Option<usize>,
    pub message: String,
    pub error: Option<HubError>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HubMessageRole {
    System,
    User,
    Assistant,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HubMessage {
    pub role: HubMessageRole,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HubChatRequest {
    pub request_id: String,
    pub provider: String,
    pub model: String,
    #[serde(default)]
    pub system_instruction: Option<String>,
    pub messages: Vec<HubMessage>,
    #[serde(default)]
    pub stream: bool,
    #[serde(default)]
    pub temperature: Option<f32>,
    #[serde(default)]
    pub max_output_tokens: Option<u32>,
    #[serde(default)]
    pub timeout_seconds: Option<u64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct HubTokenUsage {
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HubChatResponse {
    pub request_id: String,
    pub provider: String,
    pub model: String,
    pub content: String,
    pub usage: Option<HubTokenUsage>,
    pub finish_reason: Option<String>,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HubStreamEventType {
    Delta,
    Done,
    Error,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HubStreamEvent {
    pub request_id: String,
    pub provider: String,
    pub model: String,
    pub event_type: HubStreamEventType,
    pub delta: Option<String>,
    pub usage: Option<HubTokenUsage>,
    pub finish_reason: Option<String>,
    pub error: Option<HubError>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HubErrorKind {
    Disabled,
    InvalidProvider,
    InvalidEndpoint,
    MissingApiKey,
    Authentication,
    RateLimit,
    Timeout,
    Network,
    ModelNotFound,
    Unsupported,
    MalformedResponse,
    Cancelled,
    ProviderError,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HubError {
    pub kind: HubErrorKind,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_code: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
}

impl HubError {
    pub fn new(kind: HubErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            status_code: None,
            provider: None,
        }
    }

    pub fn with_status(mut self, status: u16) -> Self {
        self.status_code = Some(status);
        self
    }

    pub fn with_provider(mut self, provider: impl Into<String>) -> Self {
        self.provider = Some(provider.into());
        self
    }
}

impl fmt::Display for HubError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for HubError {}

impl From<HubError> for String {
    fn from(err: HubError) -> Self {
        serde_json::to_string(&err).unwrap_or(err.message)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StreamChunkResult {
    Delta(String),
    Usage(HubTokenUsage),
    DeltaAndUsage {
        delta: String,
        usage: HubTokenUsage,
    },
    Done {
        finish_reason: Option<String>,
        usage: Option<HubTokenUsage>,
    },
    Error(HubError),
    Ignore,
}
