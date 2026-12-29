import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  Key,
  Loader2,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Switch } from "@/components/ui";
import { AIHubService } from "@/services/ai/aiHubService";
import { AIHubPlayground } from "@/components/ai/AIHubPlayground";
import {
  parseHubError,
  type ConnectionTestResult,
  type HubModelInfo,
  type HubProviderId,
  type HubProviderView,
  type HubSettings,
} from "@/types/aiHub";

export const AIHubSettingsSection: React.FC = () => {
  const [settings, setSettings] = useState<HubSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<HubProviderId>("ollama");
  const [showConsole, setShowConsole] = useState(false);

  // Per-provider form state
  const [endpointInput, setEndpointInput] = useState("");
  const [modelInput, setModelInput] = useState("");
  const [timeoutInput, setTimeoutInput] = useState("60");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);

  const [discoveredModels, setDiscoveredModels] = useState<
    Partial<Record<HubProviderId, HubModelInfo[]>>
  >({});
  const [discoveryNotice, setDiscoveryNotice] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const data = await AIHubService.getSettings();
      setSettings(data);
    } catch (err) {
      setFeedback({
        type: "error",
        message: `Failed to load AI Hub settings: ${parseHubError(err).message}`,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings();
    let active = true;
    let unlisten: (() => void) | null = null;
    import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen("ai:provider_changed", () => {
          if (active) void loadSettings();
        })
      )
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      });
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const activeProvider: HubProviderView | null = useMemo(
    () => settings?.providers.find((p) => p.definition.id === selectedId) ?? null,
    [settings, selectedId]
  );

  useEffect(() => {
    if (!activeProvider) return;
    setEndpointInput(activeProvider.base_endpoint);
    setModelInput(activeProvider.selected_model);
    setTimeoutInput(String(activeProvider.timeout_seconds));
    setApiKeyInput("");
    setShowApiKey(false);
    setDiscoveryNotice(null);
    setTestResult(null);
  }, [
    activeProvider?.definition.id,
    activeProvider?.base_endpoint,
    activeProvider?.selected_model,
    activeProvider?.timeout_seconds,
  ]);

  const localProviders = useMemo(
    () => settings?.providers.filter((p) => p.definition.kind === "local") ?? [],
    [settings]
  );
  const cloudProviders = useMemo(
    () => settings?.providers.filter((p) => p.definition.kind === "cloud") ?? [],
    [settings]
  );

  const handleToggleMaster = async () => {
    if (!settings) return;
    try {
      setBusyAction("master");
      setFeedback(null);
      const updated = await AIHubService.setEnabled(!settings.enabled);
      setSettings(updated);
      setFeedback({
        type: "info",
        message: `Unified AI Hub ${updated.enabled ? "enabled" : "disabled"}. No background network requests are made automatically.`,
      });
    } catch (err) {
      setFeedback({ type: "error", message: parseHubError(err).message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleProvider = async (prov: HubProviderView) => {
    try {
      setBusyAction(`toggle-${prov.definition.id}`);
      setFeedback(null);
      const updated = await AIHubService.updateProviderConfig({
        provider: prov.definition.id,
        enabled: !prov.enabled,
        base_endpoint: prov.base_endpoint,
        selected_model: prov.selected_model,
        timeout_seconds: prov.timeout_seconds,
        preferences: prov.preferences,
      });
      setSettings(updated);
    } catch (err) {
      setFeedback({ type: "error", message: parseHubError(err).message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetDefault = async (providerId: string) => {
    try {
      setBusyAction("default");
      setFeedback(null);
      const updated = await AIHubService.setDefaultProvider(providerId);
      setSettings(updated);
      setFeedback({
        type: "success",
        message: providerId
          ? `Default AI Hub provider set to ${providerId.toUpperCase()}.`
          : "Default AI Hub provider cleared.",
      });
    } catch (err) {
      setFeedback({ type: "error", message: parseHubError(err).message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveConfig = async () => {
    if (!activeProvider) return;
    const parsedTimeout = Number(timeoutInput);
    if (!Number.isFinite(parsedTimeout)) {
      setFeedback({ type: "error", message: "Timeout must be a valid number of seconds." });
      return;
    }

    try {
      setBusyAction("save-config");
      setFeedback(null);
      const updated = await AIHubService.updateProviderConfig({
        provider: activeProvider.definition.id,
        enabled: activeProvider.enabled,
        base_endpoint: endpointInput.trim(),
        selected_model: modelInput.trim(),
        timeout_seconds: Math.round(parsedTimeout),
        preferences: activeProvider.preferences,
      });
      setSettings(updated);
      setFeedback({
        type: "success",
        message: `Saved ${activeProvider.definition.display_name} configuration.`,
      });
    } catch (err) {
      setFeedback({ type: "error", message: parseHubError(err).message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveKey = async () => {
    if (!activeProvider || !apiKeyInput.trim()) return;
    try {
      setBusyAction("save-key");
      setFeedback(null);
      const updated = await AIHubService.saveProviderKey(
        activeProvider.definition.id,
        apiKeyInput.trim()
      );
      setSettings(updated);
      setApiKeyInput("");
      setFeedback({
        type: "success",
        message: `API key securely saved in Windows Credential Manager for ${activeProvider.definition.display_name}.`,
      });
    } catch (err) {
      setFeedback({ type: "error", message: parseHubError(err).message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveKey = async () => {
    if (!activeProvider) return;
    const confirmed = window.confirm(
      `Remove the stored API key for ${activeProvider.definition.display_name} from Windows Credential Manager?`
    );
    if (!confirmed) return;

    try {
      setBusyAction("remove-key");
      setFeedback(null);
      const updated = await AIHubService.removeProviderKey(activeProvider.definition.id);
      setSettings(updated);
      setApiKeyInput("");
      setFeedback({
        type: "info",
        message: `Removed ${activeProvider.definition.display_name} API key.`,
      });
    } catch (err) {
      setFeedback({ type: "error", message: parseHubError(err).message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetProvider = async () => {
    if (!activeProvider) return;
    const confirmed = window.confirm(
      `Reset ${activeProvider.definition.display_name} configuration to defaults and remove any stored API key?`
    );
    if (!confirmed) return;

    try {
      setBusyAction("reset");
      setFeedback(null);
      const updated = await AIHubService.resetProvider(activeProvider.definition.id);
      setSettings(updated);
      setDiscoveredModels((prev) => {
        const next = { ...prev };
        delete next[activeProvider.definition.id];
        return next;
      });
      setTestResult(null);
      setDiscoveryNotice(null);
      setFeedback({
        type: "info",
        message: `Reset ${activeProvider.definition.display_name} to default settings.`,
      });
    } catch (err) {
      setFeedback({ type: "error", message: parseHubError(err).message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDiscoverModels = async () => {
    if (!activeProvider) return;
    try {
      setBusyAction("discover");
      setFeedback(null);
      setDiscoveryNotice(null);
      const res = await AIHubService.discoverModels(
        activeProvider.definition.id,
        endpointInput.trim() || undefined,
        apiKeyInput.trim() || undefined
      );
      setDiscoveredModels((prev) => ({
        ...prev,
        [activeProvider.definition.id]: res.models,
      }));
      if (!res.discovery_supported) {
        setDiscoveryNotice(
          res.message ||
            "Model discovery is not supported by this endpoint. Enter a model ID manually."
        );
      } else {
        setFeedback({
          type: "success",
          message: `Discovered ${res.models.length} model(s) from ${activeProvider.definition.display_name}.`,
        });
        if (!modelInput.trim() && res.models.length > 0) {
          setModelInput(res.models[0].id);
        }
      }
    } catch (err) {
      setFeedback({ type: "error", message: parseHubError(err).message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestConnection = async () => {
    if (!activeProvider) return;
    const parsedTimeout = Number(timeoutInput);
    try {
      setBusyAction("test");
      setFeedback(null);
      setTestResult(null);
      const res = await AIHubService.testConnection(
        activeProvider.definition.id,
        endpointInput.trim() || undefined,
        apiKeyInput.trim() || undefined,
        Number.isFinite(parsedTimeout) ? Math.round(parsedTimeout) : undefined
      );
      setTestResult(res);
    } catch (err) {
      setFeedback({ type: "error", message: parseHubError(err).message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenExternalUrl = async (url: string) => {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const activeDiscovered = activeProvider
    ? discoveredModels[activeProvider.definition.id] ?? []
    : [];

  return (
    <div className="fluent-card p-5 space-y-5">
      {/* Header & Master Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />
            <h2 className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
              Unified AI Hub
            </h2>
            <span
              className={`fluent-badge text-[10px] ${
                settings?.enabled ? "fluent-badge-success" : "fluent-badge-warning"
              }`}
            >
              {settings?.enabled ? "Enabled" : "Disabled by Default"}
            </span>
          </div>
          <p className="text-[11px] text-[var(--text-tertiary)]">
            Optional local (Ollama) and cloud AI providers. Zero automatic network calls or silent fallbacks.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {settings && (
            <Switch
              checked={settings.enabled}
              onCheckedChange={() => void handleToggleMaster()}
              disabled={busyAction === "master"}
              aria-label="Enable or disable Unified AI Hub"
            />
          )}
        </div>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] py-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Loading AI Hub configuration...</span>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`p-3 rounded-[var(--radius-md)] flex items-start gap-2.5 text-xs ${
            feedback.type === "success"
              ? "bg-[var(--status-success-subtle)] border border-[var(--status-success)]/30 text-[var(--status-success)]"
              : feedback.type === "error"
                ? "bg-[var(--status-danger-subtle)] border border-[var(--status-danger)]/30 text-[var(--status-danger)]"
                : "bg-[var(--bg-subtle)] border border-[var(--border-default)] text-[var(--text-primary)]"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="flex-1 min-w-0 break-words">{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {settings && (
        <>
          {/* Default Provider Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
            <div className="space-y-0.5">
              <label
                htmlFor="ai-hub-default-provider"
                className="text-xs font-medium text-[var(--text-primary)]"
              >
                Default Provider
              </label>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                No automatic switching between local and cloud providers.
              </p>
            </div>
            <select
              id="ai-hub-default-provider"
              value={settings.default_provider}
              onChange={(e) => void handleSetDefault(e.target.value)}
              disabled={busyAction === "default"}
              className="fluent-input text-xs py-1.5 bg-[var(--bg-default)] min-w-[200px]"
            >
              <option value="">None selected</option>
              {settings.providers.map((p) => (
                <option key={p.definition.id} value={p.definition.id}>
                  {p.definition.display_name} (
                  {p.definition.kind === "local" ? "Local" : "Cloud"}
                  {p.enabled ? "" : " · disabled"})
                </option>
              ))}
            </select>
          </div>

          {/* Provider Catalog + Details */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Categorized Provider List */}
            <div className="lg:col-span-4 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] px-1">
                  <HardDrive className="w-3 h-3" />
                  <span>Local Provider</span>
                </div>
                {localProviders.map((prov) => {
                  const isSelected = prov.definition.id === selectedId;
                  return (
                    <button
                      key={prov.definition.id}
                      type="button"
                      onClick={() => setSelectedId(prov.definition.id)}
                      aria-pressed={isSelected}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-md)] border text-left text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-[var(--accent-subtle)] border-[var(--accent-primary)] text-[var(--text-primary)]"
                          : "bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-card-hover)]"
                      }`}
                    >
                      <span className="font-medium truncate">
                        {prov.definition.display_name}
                      </span>
                      <span
                        className={`text-[10px] shrink-0 ${
                          prov.enabled
                            ? "text-[var(--status-success)]"
                            : "text-[var(--text-tertiary)]"
                        }`}
                      >
                        {prov.enabled ? "On" : "Off"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] px-1">
                  <Cloud className="w-3 h-3" />
                  <span>Cloud Providers</span>
                </div>
                <div className="space-y-1">
                  {cloudProviders.map((prov) => {
                    const isSelected = prov.definition.id === selectedId;
                    return (
                      <button
                        key={prov.definition.id}
                        type="button"
                        onClick={() => setSelectedId(prov.definition.id)}
                        aria-pressed={isSelected}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-md)] border text-left text-xs transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-[var(--accent-subtle)] border-[var(--accent-primary)] text-[var(--text-primary)]"
                            : "bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-card-hover)]"
                        }`}
                      >
                        <span className="font-medium truncate">
                          {prov.definition.display_name}
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {prov.has_api_key && (
                            <Key
                              className="w-2.5 h-2.5 text-[var(--status-success)]"
                              aria-label="API key stored"
                            />
                          )}
                          <span
                            className={`text-[10px] ${
                              prov.enabled
                                ? "text-[var(--status-success)]"
                                : "text-[var(--text-tertiary)]"
                            }`}
                          >
                            {prov.enabled ? "On" : "Off"}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Provider Configuration Panel */}
            {activeProvider && (
              <div className="lg:col-span-8 p-4 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {activeProvider.definition.display_name}
                      </h3>
                      <span className="fluent-badge text-[10px]">
                        {activeProvider.definition.kind === "local" ? "Local" : "Cloud"}
                      </span>
                      {settings.default_provider === activeProvider.definition.id && (
                        <span className="fluent-badge fluent-badge-success text-[10px]">
                          Default
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
                      {activeProvider.definition.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {activeProvider.enabled ? "Enabled" : "Disabled"}
                    </span>
                    <Switch
                      checked={activeProvider.enabled}
                      onCheckedChange={() => void handleToggleProvider(activeProvider)}
                      disabled={busyAction === `toggle-${activeProvider.definition.id}`}
                      aria-label={`Enable or disable ${activeProvider.definition.display_name}`}
                    />
                  </div>
                </div>

                {/* API Key Management (Cloud Providers) */}
                {activeProvider.definition.capabilities.requires_api_key && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="ai-hub-api-key"
                        className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5"
                      >
                        <Key className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        <span>API Key</span>
                        {activeProvider.has_api_key && (
                          <span className="fluent-badge fluent-badge-success text-[9px] font-mono">
                            {activeProvider.masked_key_status || "Stored"}
                          </span>
                        )}
                      </label>
                      {activeProvider.definition.api_key_url && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleOpenExternalUrl(
                              activeProvider.definition.api_key_url!
                            )
                          }
                          className="text-[11px] text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Get API Key</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          id="ai-hub-api-key"
                          type={showApiKey ? "text" : "password"}
                          value={apiKeyInput}
                          onChange={(e) => setApiKeyInput(e.target.value)}
                          placeholder={
                            activeProvider.has_api_key
                              ? "Enter a new key to replace stored credential"
                              : `Enter ${activeProvider.definition.display_name} API key`
                          }
                          autoComplete="off"
                          spellCheck={false}
                          className="fluent-input text-xs pr-9 py-2 font-mono bg-[var(--bg-default)] w-full"
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          aria-label={showApiKey ? "Hide API key" : "Show API key"}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer p-0.5"
                        >
                          {showApiKey ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleSaveKey()}
                        disabled={busyAction === "save-key" || !apiKeyInput.trim()}
                        className="fluent-button fluent-button-primary text-xs shrink-0"
                      >
                        {busyAction === "save-key" && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        <span>Save Key</span>
                      </button>
                      {activeProvider.has_api_key && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveKey()}
                          disabled={busyAction === "remove-key"}
                          className="fluent-button fluent-button-danger text-xs shrink-0"
                          title="Remove API key from Windows Credential Manager"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <p className="text-[10px] text-[var(--text-tertiary)] flex items-center gap-1.5">
                      <Shield className="w-3 h-3 text-[var(--status-success)] shrink-0" />
                      <span>
                        Stored in Windows Credential Manager only. Never saved in SQLite or localStorage.
                      </span>
                    </p>
                  </div>
                )}

                {/* Endpoint & Timeout */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2 space-y-1">
                    <label
                      htmlFor="ai-hub-endpoint"
                      className="text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Base Endpoint
                    </label>
                    <input
                      id="ai-hub-endpoint"
                      type="url"
                      value={endpointInput}
                      onChange={(e) => setEndpointInput(e.target.value)}
                      placeholder={activeProvider.definition.default_endpoint}
                      className="fluent-input text-xs py-2 font-mono bg-[var(--bg-default)] w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="ai-hub-timeout"
                      className="text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Timeout (s)
                    </label>
                    <input
                      id="ai-hub-timeout"
                      type="number"
                      min="5"
                      max="300"
                      value={timeoutInput}
                      onChange={(e) => setTimeoutInput(e.target.value)}
                      className="fluent-input text-xs py-2 bg-[var(--bg-default)] w-full"
                    />
                  </div>
                </div>

                {/* Model Discovery & Manual Entry */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="ai-hub-model"
                      className="text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Selected Model
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleDiscoverModels()}
                      disabled={!settings.enabled || busyAction === "discover"}
                      className="fluent-button text-[11px] py-1 px-2.5"
                      title={
                        settings.enabled
                          ? "Fetch available models from provider API"
                          : "Enable AI Hub first"
                      }
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${
                          busyAction === "discover" ? "animate-spin" : ""
                        }`}
                      />
                      <span>Discover Models</span>
                    </button>
                  </div>

                  {activeDiscovered.length > 0 && (
                    <select
                      aria-label="Discovered models"
                      value={
                        activeDiscovered.some((m) => m.id === modelInput)
                          ? modelInput
                          : ""
                      }
                      onChange={(e) => {
                        if (e.target.value) setModelInput(e.target.value);
                      }}
                      className="fluent-input text-xs py-1.5 bg-[var(--bg-default)] w-full"
                    >
                      <option value="">Choose from discovered models...</option>
                      {activeDiscovered.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.display_name !== m.id
                            ? `${m.display_name} (${m.id})`
                            : m.id}
                        </option>
                      ))}
                    </select>
                  )}

                  <input
                    id="ai-hub-model"
                    type="text"
                    value={modelInput}
                    onChange={(e) => setModelInput(e.target.value)}
                    placeholder="Enter model ID manually or discover above"
                    className="fluent-input text-xs py-2 font-mono bg-[var(--bg-default)] w-full"
                  />

                  {discoveryNotice && (
                    <p className="text-[11px] text-[var(--status-warning)]">
                      {discoveryNotice}
                    </p>
                  )}
                </div>

                {/* Test Result */}
                {testResult && (
                  <div
                    role="status"
                    className={`p-2.5 rounded-[var(--radius-md)] text-xs flex items-start gap-2 ${
                      testResult.ok
                        ? "bg-[var(--status-success-subtle)] border border-[var(--status-success)]/30 text-[var(--status-success)]"
                        : "bg-[var(--status-danger-subtle)] border border-[var(--status-danger)]/30 text-[var(--status-danger)]"
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span className="break-words">{testResult.message}</span>
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSaveConfig()}
                    disabled={busyAction === "save-config"}
                    className="fluent-button fluent-button-primary text-xs"
                  >
                    {busyAction === "save-config" && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>Save Configuration</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleTestConnection()}
                    disabled={!settings.enabled || busyAction === "test"}
                    className="fluent-button text-xs"
                    title={
                      settings.enabled
                        ? "Test connectivity to this endpoint"
                        : "Enable AI Hub first"
                    }
                  >
                    {busyAction === "test" && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>Test Connection</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleResetProvider()}
                    disabled={busyAction === "reset"}
                    className="fluent-button text-xs"
                    title="Reset configuration and remove credentials for this provider"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Expandable Provider Test Console */}
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowConsole((v) => !v)}
                className="fluent-button text-xs"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{showConsole ? "Hide Test Console" : "Open Test Console"}</span>
              </button>
              <span className="text-[11px] text-[var(--text-tertiary)]">
                Stream a prompt directly to any enabled provider
              </span>
            </div>

            {showConsole && <AIHubPlayground settings={settings} />}
          </div>
        </>
      )}
    </div>
  );
};
