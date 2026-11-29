# Changelog

All notable changes to **ECHO Knowledge** are documented in this file.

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
