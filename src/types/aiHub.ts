export type HubProviderId =
  | "ollama"
  | "openai"
  | "gemini"
  | "anthropic"
  | "deepseek"
  | "groq"
  | "openrouter"
  | "xai"
  | "mistral";

export type ProviderKind = "local" | "cloud";

export type ProtocolKind =
  | "ollama"
  | "open_ai_compatible"
  | "anthropic"
  | "gemini";

export interface ProviderCapabilities {
  supports_streaming: boolean;
  supports_model_discovery: boolean;
  supports_system_prompt: boolean;
  supports_temperature: boolean;
  supports_max_tokens: boolean;
  supports_token_usage: boolean;
  requires_api_key: boolean;
  supports_custom_endpoint: boolean;
}

export interface ProviderDefinition {
  id: HubProviderId;
  display_name: string;
  kind: ProviderKind;
  protocol: ProtocolKind;
  default_endpoint: string;
  docs_url: string;
  api_key_url?: string | null;
  description: string;
  capabilities: ProviderCapabilities;
}

export interface ProviderPreferences {
  default_temperature?: number | null;
  default_max_output_tokens?: number | null;
  feature_preferences?: Record<string, unknown>;
}

export interface HubProviderView {
  definition: ProviderDefinition;
  enabled: boolean;
  base_endpoint: string;
  selected_model: string;
  timeout_seconds: number;
  preferences: ProviderPreferences;
  has_api_key: boolean;
  masked_key_status?: string | null;
  updated_at: string;
}

export interface HubSettings {
  enabled: boolean;
  default_provider: string;
  default_timeout_seconds: number;
  providers: HubProviderView[];
}

export interface UpdateProviderConfigInput {
  provider: HubProviderId;
  enabled: boolean;
  base_endpoint: string;
  selected_model: string;
  timeout_seconds: number;
  preferences?: ProviderPreferences | null;
}

export interface HubModelInfo {
  id: string;
  display_name: string;
  owned_by?: string | null;
  context_length?: number | null;
  size_bytes?: number | null;
}

export interface ModelDiscoveryResult {
  provider: string;
  models: HubModelInfo[];
  discovery_supported: boolean;
  message?: string | null;
}

export type HubErrorKind =
  | "disabled"
  | "invalid_provider"
  | "invalid_endpoint"
  | "missing_api_key"
  | "authentication"
  | "rate_limit"
  | "timeout"
  | "network"
  | "model_not_found"
  | "unsupported"
  | "malformed_response"
  | "cancelled"
  | "provider_error";

export interface HubError {
  kind: HubErrorKind;
  message: string;
  status_code?: number | null;
  provider?: string | null;
}

export interface ConnectionTestResult {
  ok: boolean;
  provider: string;
  endpoint: string;
  latency_ms: number;
  models_count?: number | null;
  message: string;
  error?: HubError | null;
}

export type HubMessageRole = "system" | "user" | "assistant";

export interface HubMessage {
  role: HubMessageRole;
  content: string;
}

export interface HubChatRequest {
  request_id: string;
  provider: HubProviderId;
  model: string;
  system_instruction?: string | null;
  messages: HubMessage[];
  stream: boolean;
  temperature?: number | null;
  max_output_tokens?: number | null;
  timeout_seconds?: number | null;
}

export interface HubTokenUsage {
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  total_tokens?: number | null;
}

export interface HubChatResponse {
  request_id: string;
  provider: string;
  model: string;
  content: string;
  usage?: HubTokenUsage | null;
  finish_reason?: string | null;
  cancelled: boolean;
}

export type HubStreamEventType = "delta" | "done" | "error" | "cancelled";

export interface HubStreamEvent {
  request_id: string;
  provider: string;
  model: string;
  event_type: HubStreamEventType;
  delta?: string | null;
  usage?: HubTokenUsage | null;
  finish_reason?: string | null;
  error?: HubError | null;
}

export function parseHubError(err: unknown): HubError {
  if (typeof err === "string") {
    try {
      const parsed = JSON.parse(err) as Partial<HubError>;
      if (parsed && typeof parsed.message === "string" && typeof parsed.kind === "string") {
        return parsed as HubError;
      }
    } catch {
      // plain error string
    }
    return { kind: "provider_error", message: err };
  }
  if (err && typeof err === "object" && "message" in err) {
    return { kind: "provider_error", message: String((err as { message: unknown }).message) };
  }
  return { kind: "provider_error", message: String(err) };
}
