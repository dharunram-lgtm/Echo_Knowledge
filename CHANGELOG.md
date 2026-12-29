# Changelog

All notable changes to **ECHO Knowledge** are documented in this file.

## [1.5.1] — 2026-12-29

### ECHO Knowledge v1.5.1 — Multi-AI Integration
- **Unified AI Hub (`src-tauri/src/ai/hub/`):** Added optional multi-provider AI integration alongside existing RAG, embeddings, and tagging infrastructure.
- **Local Provider:** Added native Ollama support (`http://127.0.0.1:11434`) with `/api/tags` model discovery and `/api/chat` NDJSON streaming/non-streaming generation; no auto-start, auto-install, or automatic model downloads.
- **Cloud Providers (8):** Added OpenAI, Google Gemini, Anthropic Claude, DeepSeek, Groq, OpenRouter, xAI, and Mistral AI via a shared OpenAI-compatible adapter plus native Anthropic and Gemini adapters.
- **Secure Credential Management:** Stores API keys strictly in Windows Credential Manager (`keyring` crate) with a provider allowlist, masked UI previews, secret redaction in errors/diagnostics, and UI synchronization between legacy Gemini/Groq settings and the AI Hub.
- **Streaming, Cancellation & Hardening:** Byte-buffered UTF-8-safe streaming across fragmented TCP chunks, per-request cancellation registry rejecting empty and duplicate active `request_id` values, bounded request timeouts (including body-read timeout normalization), and HTTPS enforcement for cloud endpoints.
- **Privacy & Schema:** AI Hub defaults to disabled (`ai_hub_enabled = 'false'`) with zero startup network calls and no silent fallback between local and cloud providers. Migrated SQLite schema to v13 (`ai_provider_configs` non-secret table).
- **Fluent Settings UI:** Added `AIHubSettingsSection` and an expandable `AIHubPlayground` streaming test console inside Settings following existing Fluent Windows 11 design tokens.

## [1.5.0] — 2026-12-25

### Windows 11 Fluent Design
- Introduced a unified Fluent Design System (`src/styles/fluent.css`, `src/styles/theme.css`).
- Added adaptive Windows accent-color integration (`src-tauri/src/commands/system.rs`, `src/services/system/`, `src/hooks/useTheme.tsx`).
- Improved Light, Dark and System theme consistency.
- Refined application shell, navigation and shared UI components (`Dropdown`, `EmptyState`, `Skeleton`, `Tabs`, `Toast`, `Tooltip`, `Modal`).

### Visual Improvements
- Introduced subtle Acrylic-style navigation surfaces (`Sidebar`, `TitleBar`, `ReaderSidebar`, `ReaderToolbar`, `ReaderStatusBar`).
- Removed unnecessary sidebar separation lines.
- Improved application surface integration and corner geometry.
- Refined Dashboard, Collections, Activity, My Knowledge, Ask ECHO, Knowledge Graph and Settings presentation.
- Improved Immersive Reader interface consistency.

### Accessibility & Fixes
- Improved keyboard and screen-reader interaction states.
- Added improved High Contrast compatibility.
- Improved reduced-motion and reduced-transparency behavior.
- Improved loading and empty-state presentation.
- Fixed inconsistent visual styling and metadata separator rendering.

## [1.4.0] — 2026-11-30

### Native Word (`.docx`) Support
- **Pure-Rust DOCX Extraction Engine:** Added `commands::docx` using `zip` and `quick-xml` to extract main-body text from `.docx` files—preserving paragraphs, headings (levels 1–6), nested lists, Markdown-formatted tables, line breaks, tabs, Unicode, and XML entities.
- **Security & Error Handling:** Enforces a 50 MB uncompressed `word/document.xml` limit, detects encrypted/password-protected `.docx` files, and cleanly rejects corrupted or malformed archives without leaving orphaned files or partial database records.
- **Full Pipeline Reuse:** `.docx` documents flow through the existing SHA-256 duplicate detection, local vault storage, chunking, embeddings, tagging, semantic search, Ask ECHO citations, and cascade deletion.
- **UI & Picker Integration:** Added `.docx` to the native file picker, `SupportedFileType`, Collections (`Word Document` label and Developer Mode `docx` filter), and My Knowledge empty-state copy.
- **Known Limitations:** Legacy `.doc` binary files are not supported; headers, footers, comments, footnotes, and endnotes are excluded in this initial release.

### Knowledge Processing Indicator
- **Persistent My Knowledge Status Bar:** Added a compact, event-driven horizontal blue indicator (`indexing:status_changed` / `tagging:status_changed`) showing an animated Fluent indeterminate bar while indexing or tagging is active (`Processing documents...`), a full-width blue bar with subtle glow when idle (`All documents processed`), and a restrained danger state when permanent failures exist (`Some documents failed to process`).

### Automatic Retry Test Coverage
- Added unit and isolated SQLite integration tests for `ai::retry` (error classification, exponential backoff + jitter, `Retry-After` handling) and `ai::coordinator` (indexing/tagging retry lifecycles, restart recovery, deleted-document cascade safety, and duplicate-worker concurrency guards).

## [1.4.0] — 2026-11-30

### DOCX Support
- **Native Word (`.docx`) Import & Extraction:** Added pure-Rust `.docx` ZIP + WordprocessingML (`word/document.xml`) extraction (`zip` + `quick-xml`) supporting paragraphs, heading levels 1–6, bulleted/numbered lists, Markdown-formatted tables, line breaks, tabs, and Unicode/XML entities.
- **Pipeline & UI Integration:** `.docx` files reuse the existing managed vault, SHA-256 duplicate detection, SQLite storage, chunking, embedding, RAG retrieval, citations, `DocumentPreviewModal`, and `Collections` Developer Mode filters.
- **Safety & Error Handling:** Enforces a 50 MB uncompressed XML limit and cleanly rejects corrupted, missing-XML, and encrypted/password-protected `.docx` files without leaving orphaned files or partial database records.
- **Known Limitations:** Main document body only (headers, footers, comments, footnotes, and endnotes are not extracted); legacy `.doc` is not supported.

### Processing Visibility & Reliability
- **Knowledge Processing Indicator:** Added a persistent horizontal Fluent indicator bar in **My Knowledge** showing `"Processing documents..."` (animated blue bar) while indexing or tagging jobs are active or in retry wait, `"All documents processed"` (subtle blue glow) when idle, and `"Some documents failed to process"` on permanent failure.
- **Automatic Retry Test Coverage:** Added unit and isolated SQLite integration tests covering error classification, exponential backoff + jitter, indexing/tagging retry lifecycles, restart recovery, deleted-document cascade safety, and duplicate-worker concurrency guards.

## [1.3.0] — 2026-11-29

### UI Improvements & Fluent Design

- **Windows 11 Mica-Inspired Fluent Glass Redesign:**
  - Introduced translucent Mica-inspired shell surfaces (`AppShell`, `Sidebar`, `TitleBar`, `StatusBar`, `GlobalSearch`), frosted-glass flyouts, and `.fluent-glass-modal` dialogs with semantic Light, Dark, and System theme tokens.
  - Added `prefers-reduced-motion` and `prefers-reduced-transparency` accessibility support and consistent keyboard focus indicators.
- **Dual-Interface Experience (Normal Mode & Developer Mode):**
  - Added a persistent **Developer Mode** toggle in Settings (`echo_developer_mode`, off by default) allowing everyday users to enjoy a clean, minimal workspace while developers can reveal technical diagnostics, indexing pipelines, model selectors, and audit logs without restarting.
- **Redesigned Core Workspace Pages:**
  - **Dashboard:** Calm overview and quick actions in Normal Mode; full indexing pipeline metrics, retry controls, and local storage paths in Developer Mode.
  - **My Knowledge:** Clean document library with collapsible topic/concept filters (collapsed by default) in Normal Mode; full indexing/tagging status and retry controls in Developer Mode.
  - **Ask ECHO:** Frosted conversation sidebar, clean grounded Q&A and citations in Normal Mode; detailed RAG chunk/similarity metadata in Developer Mode.
  - **Collections:** Polished glass sidebar, fixed undefined CSS variable references, unified Fluent modals, and developer-mode collection metadata & file-type filters.
  - **Knowledge Graph:** Theme-aware canvas background dots, clean human-readable edge labels in Normal Mode, floating vertical **Clusters** selection popup with hidden scrollbar, and upgraded Fluent Glass inspector & exploration/evolution/insights/hidden-connections modals.
  - **Settings & Web Clipper UI:** Windows 11 Settings-style layout, shared Fluent `Switch` controls for Auto-Indexing and Windows Autostart, responsive Web Clipper header, and polished Setup Guide & confirmation dialogs.

### Web Clipper & Desktop Features Included in v1.3.0

- **ECHO Web Clipper (Chromium Manifest V3 Extension):**
  - Bundled Chromium extension (`extensions/web-clipper/`) with Readability & Turndown extraction, local loopback sync (`127.0.0.1:23119`), DPAPI/Credential Manager pairing token security, multi-browser authorization, and in-app Setup Guide (`Open Extension Folder`).
- **Windows Autostart & System Tray:**
  - Optional background startup on Windows login (`--autostart`) with system tray minimize/restore support.

---

## [1.2.1] — 2026-11-13

- Knowledge Graph integrity improvements: automatic orphan concept cleanup on document deletion and shared concept preservation.

## [1.2.0] — 2026-11-12

- Document safety, duplicate detection, and reliability improvements.

## [1.1.0] — 2026-11-11

- Persistent document collections, preview drawer, and desktop experience enhancements.

## [1.0.0] — 2026-11-11

- First stable local-first release with SQLite WAL storage, PDF/MD/TXT ingestion, DPAPI Credential Manager integration, Gemini/Groq BYOK RAG, and Knowledge Graph exploration.
