# ECHO Knowledge

ECHO Knowledge is a local-first, AI-powered personal knowledge management desktop application for Windows. It helps you organize documents, clip web articles, run fast local and semantic searches, generate grounded AI answers with source citations, and explore conceptual relationships across an interactive Knowledge Graph.

Built with **Tauri 2**, **Rust**, **React 19**, **TypeScript**, and **SQLite**, ECHO Knowledge combines native desktop performance and privacy with optional cloud intelligence via Bring Your Own Key (BYOK) support for **Google Gemini** and **Groq**.

> **Latest Release:** [v1.5.1-multiaiintegeration](https://github.com/dharunram-lgtm/Echo_Knowledge/releases/tag/v1.5.1-multiaiintegeration) · Windows 11 / 10 x64 · Tauri 2 + NSIS

---

## 1. Project Overview

Modern personal knowledge tools often force a trade-off: upload private documents to third-party cloud databases, or settle for basic desktop utilities without semantic retrieval.

**ECHO Knowledge** keeps you in control through a local-first architecture:
- Your files, extracted text, metadata, embeddings, collections, and chat histories stay on your machine in a local SQLite database and document vault.
- When you enable AI search or Q&A, ECHO communicates directly with your chosen provider using your personal API key.
- No developer-hosted proxy servers, no telemetry, no tracking, and no user accounts.

---

## 2. Key Features (v1.4.0)

- **Native Word (`.docx`) Support:** Import `.docx` documents alongside PDF, Markdown, and TXT with pure-Rust extraction of paragraphs, headings (1–6), lists, tables, and Unicode, plus full chunking, embeddings, Ask ECHO citations, and duplicate detection. *(Legacy `.doc` and headers/footers/footnotes are not included.)*
- **Knowledge Processing Indicator:** Persistent, event-driven horizontal status bar in My Knowledge showing active indexing/tagging, idle completion, and failure states.

- **Windows 11 Fluent Glass Design:** Mica-inspired ambient canvas, frosted-glass shell surfaces and dialogs, Light / Dark / System themes, and reduced-motion / reduced-transparency accessibility support.
- **Normal Mode & Developer Mode:** Clean, minimal default interface for everyday knowledge work, with an optional **Developer Mode** toggle in Settings that immediately reveals indexing pipelines, model selectors, port diagnostics, and system audit logs.
- **Local Knowledge Library:** Import PDF, Markdown (`.md`), and plain-text (`.txt`) documents with automatic SHA-256 deduplication and collapsible topic/concept filtering.
- **Ask ECHO (Grounded AI Q&A):** Conversational Q&A powered by local semantic chunk retrieval, returning grounded answers with clickable source citations and document previews.
- **Supported AI Providers:** Direct HTTPS integration with **Google Gemini** (generation + embeddings) and **Groq** (fast generation paired with Gemini embeddings).
- **Interactive Knowledge Graph:** Explore concepts, relationships, clusters (with a floating vertical cluster filter), hidden connection suggestions, knowledge evolution timelines, and insights powered by `@xyflow/react`.
- **Collections:** Group documents into persistent custom collections with document counts and quick previews.
- **Web Clipper Browser Extension:** Bundled Chromium Manifest V3 extension (Chrome, Edge, Brave) for clipping web pages directly into your local ECHO library over a secured `127.0.0.1` loopback bridge with Credential Manager pairing tokens.
- **Credential Isolation:** API keys and Web Clipper pairing tokens are stored in Windows Credential Manager (DPAPI), never in plaintext SQLite tables.

---

## 3. Application Screenshots

### Dashboard
![ECHO Knowledge Dashboard](docs/screenshots/dashboard.png)

### My Knowledge
![ECHO Knowledge Document Management](docs/screenshots/my-knowledge.png)

### Collections
![ECHO Knowledge Collections Workspace](docs/screenshots/collections.png)

### Knowledge Graph
![ECHO Knowledge Graph Exploration](docs/screenshots/knowledge-graph.png)

---

## 4. Download & Installation

### Official Windows Release (v1.3.0)

Download the Windows setup installer from the [GitHub Releases](https://github.com/dharunram-lgtm/Echo_Knowledge/releases/tag/v1.3.0) page:

- **Installer:** `ECHO Knowledge_1.3.0_x64-setup.exe`
- **Release:** [v1.3.0](https://github.com/dharunram-lgtm/Echo_Knowledge/releases/tag/v1.3.0)
- **SHA-256 Checksum:** `9CCDB015C7E907C8330604E356CD4A456FCC041B0F1A3DFAA41EB5162F2571D1`

### Installation Steps
1. Download `ECHO Knowledge_1.3.0_x64-setup.exe` from the release page and verify its SHA-256 checksum if desired.
2. Run the installer and follow the setup wizard (installs for the current user; upgrades existing installations in place while preserving your local library).
3. Launch **ECHO Knowledge** from the Start Menu or desktop shortcut.

---

## 5. Getting Started

1. **Configure an AI Provider (Optional):** Open **Settings → AI Assistant**, choose **Google Gemini** or **Groq**, and save your API key to enable semantic indexing and **Ask ECHO**.
2. **Import Documents:** Go to **My Knowledge → Import Documents** to add `.pdf`, `.md`, or `.txt` files.
3. **Search & Organize:** Use `Ctrl + K` for instant local search, filter by topic/concept, or organize documents in **Collections**.
4. **Ask ECHO:** Open **Ask ECHO** to ask questions grounded in your indexed documents with verifiable source citations.
5. **Explore the Knowledge Graph:** Open **Knowledge Graph** to inspect linked concepts, filter by cluster, or discover hidden connections.
6. **Set Up the Web Clipper:** Open **Settings → Web Clipper Integration → Install / Setup Guide**, click **Open Extension Folder in Explorer**, load the unpacked extension in Chrome/Edge/Brave, authorize the extension ID, and paste your pairing token.

---

## 6. Data & Privacy

- **Local Storage:** Imported documents, SQLite tables, vector embeddings, and conversations are stored locally on your Windows user profile.
- **Credential Protection:** API keys and Web Clipper pairing tokens are stored in Windows Credential Manager using DPAPI encryption and are never written to SQLite or logs.
- **Direct Provider Communication:** AI requests are sent directly from your machine to Google Gemini or Groq endpoints over HTTPS.
- **Zero Telemetry:** ECHO Knowledge contains no analytics, tracking, or telemetry.

For more details, see [PRIVACY.md](docs/PRIVACY.md) and [ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 7. Requirements

- **Operating System:** Windows 11 (64-bit) or Windows 10 (Build 19041+) 64-bit.
- **Runtimes:** Microsoft Edge WebView2 (included on Windows 11; bootstrapped automatically if missing).
- **AI Keys (Optional):** A personal API key from [Google AI Studio](https://aistudio.google.com/) or [Groq Console](https://console.groq.com/).

---

## 8. Development Setup

### Prerequisites
1. **Node.js:** v20.x or v24.x and `npm`
2. **Rust:** Stable Rust toolchain (`rustup`)
3. **C++ Build Tools:** Visual Studio 2022 Build Tools with "Desktop development with C++" workload (MSVC)

### Commands
```bash
# Clone the repository
git clone https://github.com/dharunram-lgtm/Echo_Knowledge.git
cd Echo_Knowledge

# Install frontend dependencies
npm install

# Type-check and build frontend bundle
npm run build

# Run desktop app in development mode
npm run tauri dev

# Build production Windows NSIS installer
npm run tauri -- build
```

For additional developer documentation, see [DEVELOPMENT.md](docs/DEVELOPMENT.md) and [CHANGELOG.md](CHANGELOG.md).

---

## 9. Support, Documentation & Contributing

- **Changelog:** [CHANGELOG.md](CHANGELOG.md)
- **Issues & Support:** [GitHub Issues](https://github.com/dharunram-lgtm/Echo_Knowledge/issues)
- **Architecture & Docs:** [ARCHITECTURE.md](docs/ARCHITECTURE.md) · [FEATURES.md](docs/FEATURES.md) · [FAQ.md](docs/FAQ.md)
- **License:** [MIT License](LICENSE)
