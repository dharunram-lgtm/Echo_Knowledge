import type {
  ConnectionTestResult,
  HubChatRequest,
  HubChatResponse,
  HubProviderId,
  HubSettings,
  HubStreamEvent,
  ModelDiscoveryResult,
  UpdateProviderConfigInput,
} from "@/types/aiHub";

export const AI_HUB_STREAM_EVENT = "ai-hub:stream";

export class AIHubService {
  public static async getSettings(): Promise<HubSettings> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HubSettings>("ai_hub_get_settings");
  }

  public static async setEnabled(enabled: boolean): Promise<HubSettings> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HubSettings>("ai_hub_set_enabled", { enabled });
  }

  public static async setDefaultProvider(provider: string): Promise<HubSettings> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HubSettings>("ai_hub_set_default_provider", { provider });
  }

  public static async updateProviderConfig(
    input: UpdateProviderConfigInput
  ): Promise<HubSettings> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HubSettings>("ai_hub_update_provider_config", { input });
  }

  public static async saveProviderKey(
    provider: HubProviderId,
    apiKey: string
  ): Promise<HubSettings> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HubSettings>("ai_hub_save_provider_key", { provider, apiKey });
  }

  public static async removeProviderKey(
    provider: HubProviderId
  ): Promise<HubSettings> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HubSettings>("ai_hub_remove_provider_key", { provider });
  }

  public static async resetProvider(provider: HubProviderId): Promise<HubSettings> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HubSettings>("ai_hub_reset_provider", { provider });
  }

  public static async discoverModels(
    provider: HubProviderId,
    endpointOverride?: string,
    apiKeyOverride?: string
  ): Promise<ModelDiscoveryResult> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<ModelDiscoveryResult>("ai_hub_discover_models", {
      provider,
      endpointOverride: endpointOverride || null,
      apiKeyOverride: apiKeyOverride || null,
    });
  }

  public static async testConnection(
    provider: HubProviderId,
    endpointOverride?: string,
    apiKeyOverride?: string,
    timeoutOverride?: number
  ): Promise<ConnectionTestResult> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<ConnectionTestResult>("ai_hub_test_connection", {
      provider,
      endpointOverride: endpointOverride || null,
      apiKeyOverride: apiKeyOverride || null,
      timeoutOverride: timeoutOverride ?? null,
    });
  }

  public static async chat(request: HubChatRequest): Promise<HubChatResponse> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HubChatResponse>("ai_hub_chat", { request });
  }

  public static async chatStream(request: HubChatRequest): Promise<HubChatResponse> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HubChatResponse>("ai_hub_chat_stream", { request });
  }

  public static async cancelRequest(requestId: string): Promise<boolean> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<boolean>("ai_hub_cancel_request", { requestId });
  }

  public static async onStreamEvent(
    handler: (event: HubStreamEvent) => void
  ): Promise<() => void> {
    const { listen } = await import("@tauri-apps/api/event");
    return listen<HubStreamEvent>(AI_HUB_STREAM_EVENT, (ev) => {
      handler(ev.payload);
    });
  }
}

export default AIHubService;
