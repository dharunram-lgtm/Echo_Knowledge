import React, { useState, useEffect, useCallback } from "react";
import {
  FileText,
  Cpu,
  CheckCircle2,
  ArrowRight,
  FileSpreadsheet,
  FileCode,
  Sparkles,
  Layers,
  AlertCircle,
  Clock,
  RefreshCw,
  Loader2,
  CloudOff,
  FolderTree,
  Network,
  Activity as ActivityIcon,
  Database,
  Settings as SettingsIcon,
} from "lucide-react";
import { DocumentService } from "@/services/documents/documentService";
import { AIService } from "@/services/ai/aiService";
import { RetryService } from "@/services/ai/retryService";
import {
  presentProviderStatus,
  type ProviderConnectionState,
} from "@/services/ai/providerPresentation";
import type { DocumentSummary, StorageInitResponse, StorageStats } from "@/types/documents";
import type { IndexingOverview, SafeProviderStatus } from "@/types/ai";
import type { RetryOverview } from "@/types/retry";
import { formatBytes } from "@/utils";
import { useRouter } from "@/router";
import { useDeveloperMode } from "@/hooks/useDeveloperMode";

const PROVIDER_STATUS_COLORS: Record<ProviderConnectionState, string> = {
  loading: "text-[var(--text-secondary)]",
  connected: "text-[var(--status-success)]",
  not_configured: "text-[var(--status-warning)]",
  disconnected: "text-[var(--text-tertiary)]",
  error: "text-[var(--status-danger)]",
};

const renderProviderStatusIcon = (state: ProviderConnectionState) => {
  switch (state) {
    case "loading":
      return <Loader2 className="h-3.5 w-3.5 animate-spin" />;
    case "connected":
      return <CheckCircle2 className="h-3.5 w-3.5" />;
    case "disconnected":
      return <CloudOff className="h-3.5 w-3.5" />;
    case "not_configured":
    case "error":
      return <AlertCircle className="h-3.5 w-3.5" />;
  }
};

export const Dashboard: React.FC = () => {
  const { navigate } = useRouter();
  const { isDeveloperMode } = useDeveloperMode();

  const [stats, setStats] = useState<StorageStats>({
    total_documents: 0,
    total_size_bytes: 0,
    pdf_count: 0,
    md_count: 0,
    txt_count: 0,
    last_imported_at: null,
  });
  const [indexing, setIndexing] = useState<IndexingOverview | null>(null);
  const [retryOverview, setRetryOverview] = useState<RetryOverview | null>(null);
  const [aiStatus, setAiStatus] = useState<SafeProviderStatus | null>(null);
  const [aiStatusError, setAiStatusError] = useState<string | null>(null);
  const [recentDocs, setRecentDocs] = useState<DocumentSummary[]>([]);
  const [initInfo, setInitInfo] = useState<StorageInitResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRetryingFailed, setIsRetryingFailed] = useState(false);
  const [isPausingResuming, setIsPausingResuming] = useState(false);

      const loadDashboardData = useCallback(async () => {
        try {
          setAiStatusError(null);
          const [storageStats, indexOverview, providerStatus, retryStats, docs, initRes] = await Promise.all([
            DocumentService.getStorageStats(),
            AIService.getIndexingStatus().catch(() => null),
            AIService.getProviderStatus().catch((err) => {
              setAiStatusError(String(err));
              return null;
            }),
            RetryService.getRetryOverview().catch(() => null),
            DocumentService.getDocuments(),
            DocumentService.initializeStorage().catch(() => null),
          ]);

          setStats(storageStats);
          setIndexing(indexOverview);
          setAiStatus(providerStatus);
          setRetryOverview(retryStats);
          setRecentDocs(docs.slice(0, 5));
          setInitInfo(initRes);
        } catch (err) {
          console.error("Failed to load dashboard storage data:", err);
        } finally {
          setIsLoading(false);
        }
      }, []);

      useEffect(() => {
        loadDashboardData();

        let unlistenIdx: (() => void) | undefined;
        let unlistenTag: (() => void) | undefined;
        let unlistenProvider: (() => void) | undefined;

          import("@tauri-apps/api/event").then(({ listen }) => {
            listen("indexing:status_changed", () => {
              loadDashboardData();
            }).then((unlisten) => {
              unlistenIdx = unlisten;
            }).catch(() => { });

            listen("tagging:status_changed", () => {
              loadDashboardData();
            }).then((unlisten) => {
              unlistenTag = unlisten;
            }).catch(() => { });

            listen("ai:provider_changed", () => {
              loadDashboardData();
            }).then((unlisten) => {
              unlistenProvider = unlisten;
            }).catch(() => { });
          }).catch(() => { });

        return () => {
          if (unlistenIdx) unlistenIdx();
          if (unlistenTag) unlistenTag();
          if (unlistenProvider) unlistenProvider();
        };
      }, [loadDashboardData]);

      const handleRetryFailed = async () => {
        try {
          setIsRetryingFailed(true);
          await RetryService.retryAllFailed();
          await loadDashboardData();
        } catch (err) {
          console.error("Failed to retry indexing:", err);
        } finally {
          setIsRetryingFailed(false);
        }
      };

            const handleTogglePauseRetries = async () => {
              try {
                setIsPausingResuming(true);
                if (retryOverview?.is_globally_paused) {
                  await RetryService.resumeAllRetries();
                } else {
                  await RetryService.pauseAllRetries();
                }
                await loadDashboardData();
              } catch (err) {
                console.error("Failed to toggle retries:", err);
              } finally {
                setIsPausingResuming(false);
              }
        };

        const renderFileIcon = (fileType: string) => {
          switch (fileType.toLowerCase()) {
            case "pdf":
              return <FileSpreadsheet className="w-4 h-4 text-[var(--status-danger)]" />;
            case "md":
              return <FileCode className="w-4 h-4 text-[var(--status-info)]" />;
            default:
              return <FileText className="w-4 h-4 text-[var(--accent-primary)]" />;
          }
        };

        const providerSummary = presentProviderStatus(
          aiStatus,
          isLoading,
          aiStatusError,
        );

  // =========================================================================
            // NORMAL USER INTERFACE (Calm, Spacious, Everyday Knowledge Overview)
            // =========================================================================
            if (!isDeveloperMode) {
    const isProcessing = (indexing?.currently_processing_documents ?? 0) > 0 || (indexing?.pending_documents ?? 0) > 0;

                  return (
                  <div className="p-6 sm:p-8 space-y-7 max-w-5xl mx-auto">
                    {/* Welcome Header */}
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                      <div className="space-y-1">
                        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
                          Welcome to ECHO
                        </h1>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Your private, local-first personal knowledge library and AI assistant.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate("ask-echo")}
                        className="fluent-button fluent-button-primary px-4 py-2 text-xs self-start sm:self-auto"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Ask ECHO</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                      {/* Minimal Overview Cards */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div
                          onClick={() => navigate("my-knowledge")}
                          className="fluent-card p-5 space-y-2.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-[var(--text-secondary)]">
                              Your Library
                            </span>
                            <div className="p-1.5 rounded-[var(--radius-md)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
                              <FileText className="w-4 h-4" />
                            </div>
                          </div>
                          <div className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                            {isLoading ? "…" : stats.total_documents}
                          </div>
                          <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1.5">
                            <span>{formatBytes(stats.total_size_bytes)}</span>
                            <span>•</span>
                            <span>{stats.pdf_count} PDF, {stats.md_count} MD, {stats.txt_count} TXT</span>
                          </div>
                        </div>

                        <div className="fluent-card p-5 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-[var(--text-secondary)]">
                              Searchable Knowledge
                            </span>
                            <div className="p-1.5 rounded-[var(--radius-md)] bg-[var(--status-success-subtle)] text-[var(--status-success)]">
                              {isProcessing ? (
                                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4" />
                              )}
                            </div>
                          </div>
                          <div className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                            {isLoading ? "…" : `${indexing?.indexed_documents ?? 0} / ${stats.total_documents}`}
                          </div>
                          <p className="text-[11px] text-[var(--text-tertiary)]">
                            {isProcessing ? "Preparing new documents for Q&A…" : "Documents ready for questions"}
                          </p>
                        </div>

                        <div
                          onClick={() => navigate(providerSummary.state === "connected" ? "ask-echo" : "settings")}
                          className="fluent-card p-5 space-y-2.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-[var(--text-secondary)]">
                              AI Assistant
                            </span>
                            <div className="p-1.5 rounded-[var(--radius-md)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
                              <Sparkles className="w-4 h-4" />
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 pt-1">
                            <span className={`flex items-center gap-1.5 text-sm font-semibold ${PROVIDER_STATUS_COLORS[providerSummary.state]}`}>
                              {renderProviderStatusIcon(providerSummary.state)}
                              <span>{providerSummary.state === "connected" ? "Ready" : providerSummary.label}</span>
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--text-tertiary)] truncate">
                            {providerSummary.state === "connected"
                              ? "Ask questions grounded in your documents"
                              : "Connect an AI key in Settings to begin"}
                          </p>
                        </div>
                      </div>

                        {/* Quick Actions */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <button
                            type="button"
                            onClick={() => navigate("my-knowledge")}
                            className="fluent-card p-4 flex items-center justify-between text-left cursor-pointer group"
                          >
                            <div className="flex items-center gap-3">
                              <div className="p-2 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] text-[var(--accent-primary)]">
                                <FileText className="w-4 h-4" />
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-[var(--text-primary)]">Browse & Import</div>
                                <div className="text-[11px] text-[var(--text-tertiary)]">Manage your saved files</div>
                              </div>
                            </div>
                            <ArrowRight className="w-3.5 h-3.5 text-[var(--text-tertiary)] group-hover:text-[var(--accent-primary)] transition-colors" />
                          </button>

                          <button
                            type="button"
                            onClick={() => navigate("collections")}
                            className="fluent-card p-4 flex items-center justify-between text-left cursor-pointer group"
                          >
                            <div className="flex items-center gap-3">
                              <div className="p-2 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] text-[var(--accent-primary)]">
                                <FolderTree className="w-4 h-4" />
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-[var(--text-primary)]">Collections</div>
                                <div className="text-[11px] text-[var(--text-tertiary)]">Organize notes by topic</div>
                              </div>
                            </div>
                            <ArrowRight className="w-3.5 h-3.5 text-[var(--text-tertiary)] group-hover:text-[var(--accent-primary)] transition-colors" />
                          </button>

                          <button
                            type="button"
                            onClick={() => navigate("knowledge-graph")}
                            className="fluent-card p-4 flex items-center justify-between text-left cursor-pointer group"
                          >
                            <div className="flex items-center gap-3">
                              <div className="p-2 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] text-[var(--accent-primary)]">
                                <Network className="w-4 h-4" />
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-[var(--text-primary)]">Knowledge Graph</div>
                                <div className="text-[11px] text-[var(--text-tertiary)]">Explore linked concepts</div>
                              </div>
                            </div>
                            <ArrowRight className="w-3.5 h-3.5 text-[var(--text-tertiary)] group-hover:text-[var(--accent-primary)] transition-colors" />
                          </button>
                        </div>

                          {/* Recent Documents */}
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <h2 className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                                Recent Documents
                              </h2>
                              <button
                                type="button"
                                onClick={() => navigate("my-knowledge")}
                                className="text-xs text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <span>View all</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            </div>

                            {recentDocs.length === 0 ? (
                              <div className="fluent-card p-10 text-center space-y-3">
                                <FileText className="w-8 h-8 text-[var(--text-tertiary)] mx-auto" />
                                <div className="space-y-1">
                                  <p className="text-xs font-medium text-[var(--text-primary)]">Your library is empty</p>
                                  <p className="text-[11px] text-[var(--text-tertiary)]">
                                    Import PDF, Markdown, or text files to start building your knowledge base.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => navigate("my-knowledge")}
                                  className="fluent-button fluent-button-primary text-xs"
                                >
                                  Import Documents
                                </button>
                              </div>
                            ) : (
                              <div className="fluent-card divide-y divide-[var(--border-subtle)] overflow-hidden">
                                {recentDocs.map((doc) => (
                                  <div
                                    key={doc.id}
                                    onClick={() => navigate("my-knowledge", { previewDocumentId: doc.id })}
                                    className="p-3.5 flex items-center justify-between hover:bg-[var(--bg-card-hover)] transition-colors cursor-pointer"
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div className="p-2 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] shrink-0">
                                        {renderFileIcon(doc.file_type)}
                                      </div>
                                      <div className="min-w-0">
                                        <span className="text-xs font-medium text-[var(--text-primary)] truncate block">
                                          {doc.filename}
                                        </span>
                                        <span className="text-[11px] text-[var(--text-tertiary)]">
                                          {formatBytes(doc.file_size)}
                                        </span>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2.5 shrink-0">
                                      <span className="fluent-badge text-[10px] uppercase font-mono">
                                        {doc.file_type}
                                      </span>
                                      <ArrowRight className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                        );
  }

  // =========================================================================
                            // DEVELOPER USER INTERFACE (High Density Telemetry, Indexing & Paths)
                            // =========================================================================
                            return (
                            <div className="p-6 space-y-6 max-w-6xl mx-auto">
                              {/* Header Overview + Developer Shortcuts */}
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border-subtle)]">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2">
                                    <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                                      System Overview
                                    </h1>
                                    <span className="fluent-badge fluent-badge-info text-[10px]">Developer</span>
                                  </div>
                                  <p className="text-xs text-[var(--text-secondary)]">
                                    Local SQLite vector storage, background indexing pipeline, and BYOK provider telemetry.
                                  </p>
                                </div>

                                  <div className="flex items-center gap-2 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => navigate("activity")}
                                      className="fluent-button text-xs py-1 px-2.5"
                                    >
                                      <ActivityIcon className="w-3.5 h-3.5" />
                                      <span>Activity Log</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => navigate("settings")}
                                      className="fluent-button text-xs py-1 px-2.5"
                                    >
                                      <SettingsIcon className="w-3.5 h-3.5" />
                                      <span>Models & Clipper</span>
                                    </button>
                                  </div>
                                </div>

                                    {/* Metric Cards Grid */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                      <div className="fluent-card p-4 space-y-2">
                                        <div className="flex items-center justify-between">
                                          <span className="text-xs text-[var(--text-secondary)] font-medium">
                                            Total Documents
                                          </span>
                                          <FileText className="w-4 h-4 text-[var(--accent-primary)]" />
                                        </div>
                                        <div className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                                          {isLoading ? "..." : stats.total_documents}
                                        </div>
                                        <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1.5">
                                          <span>{stats.pdf_count} PDF</span>
                                          <span>•</span>
                                          <span>{stats.md_count} MD</span>
                                          <span>•</span>
                                          <span>{stats.txt_count} TXT</span>
                                          <span>•</span>
                                          <span>{formatBytes(stats.total_size_bytes)}</span>
                                        </div>
                                      </div>

                                        <div className="fluent-card p-4 space-y-2">
                                          <div className="flex items-center justify-between">
                                            <span className="text-xs text-[var(--text-secondary)] font-medium">
                                              AI Indexed Documents
                                            </span>
                                            <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />
                                          </div>
                                          <div className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                                            {isLoading ? "..." : `${indexing?.indexed_documents || 0} / ${stats.total_documents}`}
                                          </div>
                                          <p className="text-[11px] text-[var(--text-tertiary)]">
                                            {indexing?.total_chunks || 0} chunks extracted
                                          </p>
                                        </div>

                                          <div className="fluent-card p-4 space-y-2">
                                            <div className="flex items-center justify-between">
                                              <span className="text-xs text-[var(--text-secondary)] font-medium">
                                                Vector Embeddings
                                              </span>
                                              <Layers className="w-4 h-4 text-[var(--accent-primary)]" />
                                            </div>
                                            <div className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                                              {isLoading ? "..." : indexing?.total_embeddings || 0}
                                            </div>
                                            <p className="text-[11px] text-[var(--text-tertiary)]">
                                              Stored locally in SQLite (768-dim)
                                            </p>
                                          </div>

                                                <div className="fluent-card p-4 space-y-2">
                                                  <div className="flex items-center justify-between">
                                                    <span className="text-xs text-[var(--text-secondary)] font-medium">
                                                      AI Provider (BYOK)
                                                    </span>
                                                      <Cpu className="w-4 h-4 text-[var(--accent-primary)]" />
                                                  </div>
                                                  <div className="flex items-center gap-1.5 pt-1">
                                                    <span
                                                      className={`flex items-center gap-1 text-xs font-semibold ${PROVIDER_STATUS_COLORS[providerSummary.state]}`}
                                                    >
                                                      {renderProviderStatusIcon(providerSummary.state)}
                                                      <span>{providerSummary.label}</span>
                                                    </span>
                                                  </div>
                                                  <p
                                                    className="truncate text-[11px] text-[var(--text-tertiary)]"
                                                    title={providerSummary.detailTitle}
                                                  >
                                                    {providerSummary.detail}
                                                  </p>
                                                </div>
                                              </div>

      {/* Automatic Knowledge Indexing Card */}
                                            <div className="fluent-card p-5 space-y-4">
                                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                                                <div className="flex items-center gap-2">
                                                  <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />
                                                  <h2 className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                                                    Automatic Knowledge Indexing
                                                  </h2>
                                                </div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  {indexing?.currently_processing_documents ? (
                                                    <span className="fluent-badge fluent-badge-info text-[10px]">
                                                      <Loader2 className="w-3 h-3 animate-spin" />
                                                      <span>Indexing {indexing.currently_processing_documents} doc(s)...</span>
                                                    </span>
                                                  ) : indexing?.pending_documents ? (
                                                    <span className="fluent-badge fluent-badge-warning text-[10px]">
                                                      <Clock className="w-3 h-3" />
                                                      <span>{indexing.pending_documents} pending</span>
                                                    </span>
                                                  ) : (
                                                    <span className="fluent-badge fluent-badge-success text-[10px]">
                                                      <CheckCircle2 className="w-3 h-3" />
                                                      <span>Up to date</span>
                                                    </span>
                                                  )}

                                                  <button
                                                    type="button"
                                                    onClick={handleTogglePauseRetries}
                                                    disabled={isPausingResuming}
                                                    className={`fluent-button text-xs py-1 px-2.5 ${retryOverview?.is_globally_paused
                                                        ? "bg-[var(--status-warning-subtle)] text-[var(--status-warning)] border-[var(--status-warning)]"
                                                        : ""
                                                      }`}
                                                    title={retryOverview?.is_globally_paused ? "Resume automatic background retries" : "Pause automatic retries"}
                                                  >
                                                    {isPausingResuming ? (
                                                      <Loader2 className="w-3 h-3 animate-spin" />
                                                    ) : retryOverview?.is_globally_paused ? (
                                                      <RefreshCw className="w-3 h-3" />
                                                    ) : (
                                                      <Clock className="w-3 h-3" />
                                                    )}
                                                    <span>{retryOverview?.is_globally_paused ? "Resume Retries" : "Pause Retries"}</span>
                                                  </button>

                                                  {((indexing && indexing.failed_documents > 0) ||
                                                    (retryOverview &&
                                                      (retryOverview.failed_indexing_count > 0 ||
                                                        retryOverview.failed_tagging_count > 0 ||
                                                        retryOverview.retry_wait_indexing_count > 0 ||
                                                        retryOverview.retry_wait_tagging_count > 0))) && (
                                                      <button
                                                        type="button"
                                                        onClick={handleRetryFailed}
                                                        disabled={isRetryingFailed}
                                                        className="fluent-button fluent-button-danger text-xs py-1 px-2.5"
                                                        title="Force immediate retry for all failed or waiting operations"
                                                      >
                                                        {isRetryingFailed ? (
                                                          <Loader2 className="w-3 h-3 animate-spin" />
                                                        ) : (
                                                          <RefreshCw className="w-3 h-3" />
                                                        )}
                                                        <span>Retry All Failed</span>
                                                      </button>
                                                    )}
                                                </div>
                                              </div>

                                                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                                    <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
                                                      <span className="text-[10px] text-[var(--text-tertiary)] uppercase font-semibold">Total</span>
                                                      <div className="text-base font-bold text-[var(--text-primary)]">
                                                        {indexing?.total_documents ?? stats.total_documents}
                                                      </div>
                                                      <span className="text-[10px] text-[var(--text-tertiary)]">Documents</span>
                                                    </div>

                                                      <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
                                                        <span className="text-[10px] text-[var(--status-success)] uppercase font-semibold">Indexed</span>
                                                        <div className="text-base font-bold text-[var(--status-success)]">
                                                          {indexing?.indexed_documents ?? 0}
                                                        </div>
                                                        <span className="text-[10px] text-[var(--text-tertiary)]">Ready for Q&A</span>
                                                      </div>

                                                        <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
                                                          <span className="text-[10px] text-[var(--status-warning)] uppercase font-semibold">Pending</span>
                                                          <div className="text-base font-bold text-[var(--status-warning)]">
                                                            {indexing?.pending_documents ?? 0}
                                                          </div>
                                                          <span className="text-[10px] text-[var(--text-tertiary)]">Queued</span>
                                                        </div>

                                                          <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
                                                            <span className="text-[10px] text-[var(--status-info)] uppercase font-semibold">Indexing</span>
                                                            <div className="text-base font-bold text-[var(--status-info)]">
                                                              {indexing?.currently_processing_documents ?? 0}
                                                            </div>
                                                            <span className="text-[10px] text-[var(--text-tertiary)]">In progress</span>
                                                          </div>

                                                            <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
                                                              <span className="text-[10px] text-[var(--status-danger)] uppercase font-semibold">Failed</span>
                                                              <div className="text-base font-bold text-[var(--status-danger)]">
                                                                {indexing?.failed_documents ?? 0}
                                                              </div>
                                                              <span className="text-[10px] text-[var(--text-tertiary)]">Errors</span>
                                                            </div>

                                                              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
                                                                <span className="text-[10px] text-[var(--text-secondary)] uppercase font-semibold">Awaiting Key</span>
                                                                <div className="text-base font-bold text-[var(--text-primary)]">
                                                                  {indexing?.awaiting_key_documents ?? 0}
                                                                </div>
                                                                <span className="text-[10px] text-[var(--text-tertiary)]">Need API key</span>
                                                              </div>
                                                            </div>

                                                                <div className="flex flex-wrap items-center justify-between text-[11px] text-[var(--text-tertiary)] pt-1 gap-2">
                                                                  <span className="flex items-center gap-1.5">
                                                                    <Clock className="w-3.5 h-3.5" />
                                                                    <span>
                                                                      Last successful index:{" "}
                                                                      <strong className="text-[var(--text-secondary)]">
                                                                        {indexing?.last_successful_indexing_time
                                                                          ? new Date(indexing.last_successful_indexing_time).toLocaleString()
                                                                          : "Never"}
                                                                      </strong>
                                                                    </span>
                                                                  </span>
                                                              <span>Automatic startup indexing inspects and embeds modified/new files asynchronously.</span>
                                                            </div>
                                                          </div>

                                                                {/* Local Storage & Runtime Paths */}
                                                                <div className="fluent-card p-5 space-y-3 border-l-4 border-l-[var(--accent-primary)]">
                                                                  <div className="flex items-center justify-between gap-2">
                                                                    <div className="flex items-center gap-2">
                                                                      <Database className="w-4 h-4 text-[var(--accent-primary)]" />
                                                                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                                                                        Local SQLite Vector Search & Storage Paths
                                                                      </h2>
                                                                    </div>
                                                                      <span className="fluent-badge fluent-badge-info text-[10px]">
                                                                        Local SQLite Vector Search
                                                                      </span>
                                                                    </div>
                                                                    {initInfo && (
                                                                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 text-[11px] text-[var(--text-secondary)] font-mono">
                                                                        <div className="p-2.5 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] truncate" title={initInfo.db_path}>
                                                                          Database: {initInfo.db_path}
                                                                        </div>
                                                                        <div className="p-2.5 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] truncate" title={initInfo.documents_dir}>
                                                                          Documents: {initInfo.documents_dir}
                                                                        </div>
                                                                      </div>
        )}
                                                                  </div>

                                                                      {/* Recent Documents Section */}
                                                                      <div className="space-y-3">
                                                                        <div className="flex items-center justify-between">
                                                                          <h2 className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                                                                            Recently Imported Documents
                                                                          </h2>
                                                                          <button
                                                                            type="button"
                                                                            onClick={() => navigate("my-knowledge")}
                                                                            className="text-xs text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                                                          >
                                                                            <span>View All Knowledge</span>
                                                                            <ArrowRight className="w-3 h-3" />
                                                                          </button>
                                                                        </div>

                                                                              {recentDocs.length === 0 ? (
                                                                                <div className="fluent-card p-8 text-center space-y-2">
                                                                                  <FileText className="w-8 h-8 text-[var(--text-tertiary)] mx-auto" />
                                                                                  <p className="text-xs text-[var(--text-secondary)]">No documents imported yet.</p>
                                                                                  <button
                                                                                    type="button"
                                                                                    onClick={() => navigate("my-knowledge")}
                                                                                    className="fluent-button fluent-button-primary text-xs"
                                                                                  >
                                                                                        Import Documents
                                                                                      </button>
                                                                                    </div>
                                                                                    ) : (
                                                                                    <div className="fluent-card divide-y divide-[var(--border-subtle)] overflow-hidden">
                                                                                      {recentDocs.map((doc) => (
                                                                                        <div
                                                                                          key={doc.id}
                                                                                          onClick={() => navigate("my-knowledge", { previewDocumentId: doc.id })}
                                                                                          className="p-3 flex items-center justify-between hover:bg-[var(--bg-card-hover)] transition-colors cursor-pointer"
                                                                                        >
                                                                                          <div className="flex items-center gap-3 min-w-0">
                                                                                            <div className="p-2 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] shrink-0">
                                                                                              {renderFileIcon(doc.file_type)}
                                                                                            </div>
                                                                                            <div className="min-w-0">
                                                                                              <span className="text-xs font-medium text-[var(--text-primary)] truncate block">
                                                                                                {doc.filename}
                                                                                              </span>
                                                                                              <span className="text-[10px] text-[var(--text-tertiary)]">
                                                                                                {formatBytes(doc.file_size)} • {doc.text_length.toLocaleString()} characters
                                                                                              </span>
                                                                                            </div>
                                                                                          </div>
                                                                                              <div className="flex items-center gap-2">
                                                                                                <span className="fluent-badge text-[10px] uppercase font-mono">
                                                                                                  {doc.file_type}
                                                                                                </span>
                                                                                                <ArrowRight className="w-3 h-3 text-[var(--text-tertiary)]" />
                                                                                              </div>
                                                                                          </div>
            ))}
                                                                                </div>
                                                                              )}
      </div>
                                                                      </div>
                                                                  );
};

                                                                  export default Dashboard;
