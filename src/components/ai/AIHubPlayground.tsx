import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Loader2,
  Send,
  Square,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AIHubService } from "@/services/ai/aiHubService";
import {
  parseHubError,
  type HubProviderId,
  type HubSettings,
  type HubStreamEvent,
  type HubTokenUsage,
} from "@/types/aiHub";

interface AIHubPlaygroundProps {
  settings: HubSettings;
}

export const AIHubPlayground: React.FC<AIHubPlaygroundProps> = ({ settings }) => {
  const enabledProviders = useMemo(
    () => settings.providers.filter((p) => p.enabled),
    [settings.providers]
  );

  const [selectedProvider, setSelectedProvider] = useState<HubProviderId | "">(() => {
    if (
      settings.default_provider &&
      enabledProviders.some((p) => p.definition.id === settings.default_provider)
    ) {
      return settings.default_provider as HubProviderId;
    }
    return enabledProviders[0]?.definition.id ?? "";
  });

  const activeProvider = useMemo(
    () => enabledProviders.find((p) => p.definition.id === selectedProvider) ?? null,
    [enabledProviders, selectedProvider]
  );

  const [modelInput, setModelInput] = useState<string>(activeProvider?.selected_model ?? "");
  const [systemPrompt, setSystemPrompt] = useState<string>("");
  const [prompt, setPrompt] = useState<string>("");
  const [temperature, setTemperature] = useState<string>("0.7");
  const [maxTokens, setMaxTokens] = useState<string>("1024");
  const [output, setOutput] = useState<string>("");
  const [usage, setUsage] = useState<HubTokenUsage | null>(null);
  const [finishReason, setFinishReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const activeRequestIdRef = useRef<string | null>(null);
  const unlistenRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enabledProviders.some((p) => p.definition.id === selectedProvider)) {
      const next =
        (enabledProviders.find((p) => p.definition.id === settings.default_provider)
          ?.definition.id ??
          enabledProviders[0]?.definition.id ??
          "") as HubProviderId | "";
      setSelectedProvider(next);
    }
  }, [enabledProviders, selectedProvider, settings.default_provider]);

  useEffect(() => {
    if (activeProvider) {
      setModelInput(activeProvider.selected_model || "");
    }
  }, [activeProvider?.definition.id, activeProvider?.selected_model]);

  useEffect(() => {
    let mounted = true;
    AIHubService.onStreamEvent((event: HubStreamEvent) => {
      if (!mounted) return;
      if (event.request_id !== activeRequestIdRef.current) return;

      if (event.event_type === "delta" && event.delta) {
        setOutput((prev) => prev + event.delta);
      }
      if (event.usage) {
        setUsage(event.usage);
      }
      if (event.finish_reason) {
        setFinishReason(event.finish_reason);
      }
      if (event.event_type === "error" && event.error) {
        setError(event.error.message);
        setIsStreaming(false);
        activeRequestIdRef.current = null;
      }
      if (event.event_type === "cancelled") {
        setFinishReason("cancelled");
        setIsStreaming(false);
        activeRequestIdRef.current = null;
      }
      if (event.event_type === "done") {
        setIsStreaming(false);
        activeRequestIdRef.current = null;
      }
    })
      .then((unlisten) => {
        if (mounted) {
          unlistenRef.current = unlisten;
        } else {
          unlisten();
        }
      })
      .catch(() => {
        // Event listener unavailable outside Tauri runtime
      });

    return () => {
      mounted = false;
      if (unlistenRef.current) {
        unlistenRef.current();
        unlistenRef.current = null;
      }
    };
  }, []);

  const handleSend = async () => {
    if (!settings.enabled || !activeProvider) return;
    const trimmedPrompt = prompt.trim();
    const trimmedModel = modelInput.trim();
    if (!trimmedPrompt) {
      setError("Enter a prompt before sending.");
      return;
    }
    if (!trimmedModel) {
      setError("Select or enter a model ID before sending.");
      return;
    }

    const requestId = `hub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    activeRequestIdRef.current = requestId;
    setOutput("");
    setUsage(null);
    setFinishReason(null);
    setError(null);
    setIsStreaming(true);

    const parsedTemp = temperature.trim() === "" ? null : Number(temperature);
    const parsedMax = maxTokens.trim() === "" ? null : Number(maxTokens);

    try {
      const response = await AIHubService.chatStream({
        request_id: requestId,
        provider: activeProvider.definition.id,
        model: trimmedModel,
        system_instruction: systemPrompt.trim() || null,
        messages: [{ role: "user", content: trimmedPrompt }],
        stream: true,
        temperature:
          parsedTemp !== null && Number.isFinite(parsedTemp) ? parsedTemp : null,
        max_output_tokens:
          parsedMax !== null && Number.isFinite(parsedMax) ? Math.round(parsedMax) : null,
      });

      if (activeRequestIdRef.current === requestId) {
        if (response.content) {
          setOutput(response.content);
        }
        if (response.usage) {
          setUsage(response.usage);
        }
        if (response.finish_reason) {
          setFinishReason(response.finish_reason);
        }
        setIsStreaming(false);
        activeRequestIdRef.current = null;
      }
    } catch (err) {
      if (activeRequestIdRef.current === requestId) {
        const hubErr = parseHubError(err);
        setError(hubErr.message);
        setIsStreaming(false);
        activeRequestIdRef.current = null;
      }
    }
  };

  const handleCancel = async () => {
    const reqId = activeRequestIdRef.current;
    if (!reqId) return;
    try {
      await AIHubService.cancelRequest(reqId);
    } catch {
      // Ignore cancel errors
    }
  };

  if (!settings.enabled) {
    return (
      <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
        Enable the Unified AI Hub above to test streaming prompts against a configured provider.
      </div>
    );
  }

  if (enabledProviders.length === 0) {
    return (
      <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
        No providers are enabled yet. Enable Ollama or a cloud provider above to test generation.
      </div>
    );
  }

  return (
    <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            Provider Test Console
          </span>
        </div>
        {activeProvider && (
          <span className="text-[11px] text-[var(--text-tertiary)]">
            Active:{" "}
            <strong className="text-[var(--text-primary)]">
              {activeProvider.definition.display_name}
            </strong>
            {modelInput.trim() ? (
              <>
                {" "}
                · <code className="font-mono text-[10px]">{modelInput.trim()}</code>
              </>
            ) : null}
            {" "}
            ({activeProvider.definition.kind === "local" ? "Local" : "Cloud"})
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label
            htmlFor="ai-hub-test-provider"
            className="text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Enabled Provider
          </label>
          <select
            id="ai-hub-test-provider"
            value={selectedProvider}
            onChange={(e) => setSelectedProvider(e.target.value as HubProviderId)}
            disabled={isStreaming}
            className="fluent-input text-xs py-1.5 bg-[var(--bg-default)] w-full"
          >
            {enabledProviders.map((p) => (
              <option key={p.definition.id} value={p.definition.id}>
                {p.definition.display_name}{" "}
                ({p.definition.kind === "local" ? "Local" : "Cloud"})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="ai-hub-test-model"
            className="text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Model ID
          </label>
          <input
            id="ai-hub-test-model"
            type="text"
            value={modelInput}
            onChange={(e) => setModelInput(e.target.value)}
            disabled={isStreaming}
            placeholder="Enter or select model ID"
            className="fluent-input text-xs py-1.5 font-mono bg-[var(--bg-default)] w-full"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="md:col-span-2 space-y-1">
          <label
            htmlFor="ai-hub-test-system"
            className="text-[11px] font-medium text-[var(--text-secondary)]"
          >
            System Instruction (optional)
          </label>
          <input
            id="ai-hub-test-system"
            type="text"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            disabled={isStreaming}
            placeholder="e.g., Answer concisely in bullet points."
            className="fluent-input text-xs py-1.5 bg-[var(--bg-default)] w-full"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label
              htmlFor="ai-hub-test-temp"
              className="text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Temp
            </label>
            <input
              id="ai-hub-test-temp"
              type="number"
              step="0.1"
              min="0"
              max="2"
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
              disabled={isStreaming}
              className="fluent-input text-xs py-1.5 bg-[var(--bg-default)] w-full"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="ai-hub-test-max"
              className="text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Max Tokens
            </label>
            <input
              id="ai-hub-test-max"
              type="number"
              min="1"
              max="128000"
              value={maxTokens}
              onChange={(e) => setMaxTokens(e.target.value)}
              disabled={isStreaming}
              className="fluent-input text-xs py-1.5 bg-[var(--bg-default)] w-full"
            />
          </div>
        </div>
      </div>

      <div className="space-y-1">
        <label
          htmlFor="ai-hub-test-prompt"
          className="text-[11px] font-medium text-[var(--text-secondary)]"
        >
          Prompt
        </label>
        <textarea
          id="ai-hub-test-prompt"
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !isStreaming) {
              e.preventDefault();
              void handleSend();
            }
          }}
          disabled={isStreaming}
          placeholder="Type a prompt to test streaming response (Ctrl+Enter to send)..."
          className="fluent-input text-xs py-2 bg-[var(--bg-default)] w-full resize-y"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!isStreaming ? (
          <button
            type="button"
            onClick={() => void handleSend()}
            className="fluent-button fluent-button-primary text-xs"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send Prompt</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleCancel()}
            className="fluent-button fluent-button-danger text-xs"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Cancel Generation</span>
          </button>
        )}

        {(output || error) && !isStreaming && (
          <button
            type="button"
            onClick={() => {
              setOutput("");
              setError(null);
              setUsage(null);
              setFinishReason(null);
            }}
            className="fluent-button text-xs"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        )}

        {isStreaming && (
          <span className="text-[11px] text-[var(--text-tertiary)] inline-flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin" />
            Streaming response...
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="p-2.5 rounded-[var(--radius-md)] bg-[var(--status-danger-subtle)] border border-[var(--status-danger)]/30 text-[var(--status-danger)] text-xs flex items-start gap-2"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {(output || finishReason || usage) && (
        <div className="space-y-2">
          <div
            className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-default)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] whitespace-pre-wrap break-words max-h-64 overflow-y-auto leading-relaxed"
            aria-live="polite"
          >
            {output || (isStreaming ? "" : "(No text content returned)")}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[10px] text-[var(--text-tertiary)]">
            {finishReason && (
              <span>
                Finish: <strong className="text-[var(--text-secondary)]">{finishReason}</strong>
              </span>
            )}
            {usage && (
              <>
                {usage.prompt_tokens != null && (
                  <span>
                    Prompt: <strong className="text-[var(--text-secondary)]">{usage.prompt_tokens}</strong>
                  </span>
                )}
                {usage.completion_tokens != null && (
                  <span>
                    Output: <strong className="text-[var(--text-secondary)]">{usage.completion_tokens}</strong>
                  </span>
                )}
                {usage.total_tokens != null && (
                  <span>
                    Total: <strong className="text-[var(--text-secondary)]">{usage.total_tokens}</strong>
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
