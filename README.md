<div align="center">

<h1>CortexMD</h1>

<p>
  <strong>Minimalist, monochrome AI writing studio &amp; local-first Markdown knowledge platform.</strong>
</p>

[![Build & Release](https://img.shields.io/github/actions/workflow/status/LukaG712/CortexMD/release.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=build)](https://github.com/LukaG712/CortexMD/actions/workflows/release.yml)
[![Latest Release](https://img.shields.io/github/v/release/LukaG712/CortexMD?style=flat-square&color=111111&label=release)](https://github.com/LukaG712/CortexMD/releases)
![Next.js 15](https://img.shields.io/badge/Next.js-15-0a0a0a?style=flat-square&logo=next.js)
![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-111111?style=flat-square&logo=node.js&logoColor=white)
![SQLite FTS5](https://img.shields.io/badge/SQLite-FTS5-18181b?style=flat-square&logo=sqlite&logoColor=white)

<p>
  CortexMD blends a <strong>calm, Zen-inspired monochrome AI writing canvas</strong> (Carbon Black &amp; Pure White, OS-adaptive) with <strong>plain Markdown vaults</strong>, <strong>inline tracked-changes AI diffs</strong>, <strong>editorial margin critique</strong>, and a <strong>zero-key local AI studio</strong> — deployable on your homelab or as a native offline desktop app.
</p>

<p>
  <a href="#zen-writing-studio"><strong>Zen Writing Studio</strong></a> &nbsp;·&nbsp;
  <a href="#platform-pillars"><strong>Features</strong></a> &nbsp;·&nbsp;
  <a href="#architecture"><strong>Architecture</strong></a> &nbsp;·&nbsp;
  <a href="#grounded-ai-studio"><strong>AI Studio</strong></a> &nbsp;·&nbsp;
  <a href="#quick-start"><strong>Quick Start</strong></a> &nbsp;·&nbsp;
  <a href="#security--privacy"><strong>Security</strong></a>
</p>

</div>

---

> [!TIP]
> **Zero API Keys Required:** CortexMD ships with a built-in **`local-hybrid`** writing &amp; RAG engine (offline proofreader, editorial critique analyzer, SQLite FTS5 BM25 + 384-dimension semantic embeddings). Your notes stay on your disk and never leave your machine unless you explicitly enable an external LLM provider.

---

## Zen Writing Studio

Designed for deep, distraction-free writing with restrained **Carbon Black** (`#0a0a0a` / `#111111`) and **Pure White** (`#ffffff` / `#fafafa`) aesthetics:

- **Automatic Windows / OS Theme Sync:** Defaults to **`Auto`** (`prefers-color-scheme` + Electron `nativeTheme`), switching live between Carbon Black and Pure White whenever you toggle OS dark/light mode — including the **native frameless Windows `titleBarOverlay`**.
- **6 Self-Hosted Minimalist Brutalist &amp; Editorial Fonts** *(bundled offline via `next/font/google`)*:
  - **Space Grotesk** *(Neo-Brutalist Sans)* · **IBM Plex Sans** *(Swiss Editorial)* · **IBM Plex Mono** *(Technical Mono)* · **Space Mono** *(Architectural Brutalist)* · **JetBrains Mono** *(Crisp Code Mono)* · **Newsreader** *(Optical Literary Serif)*
- **Live Markdown Typography While Typing:** Headings, `**bold**`, `*italic*`, `` `code` ``, `> quotes`, links, `[[WikiLinks]]`, and `---` dividers style live in the editor with dimmed syntax markers and zero caret drift.
- **True Paragraph Focus &amp; Typewriter Centering:** Dim surrounding prose to 25% opacity while keeping your active paragraph razor-sharp, and optionally lock the cursor line vertically centered as you type.
- **Inline Tracked-Changes AI Diffing:** Review streaming AI rewrites at **word**, **sentence**, or **character** granularity directly in prose with per-change Accept/Reject (`Tab` / `Y` / `N`), inline code/WikiLink/URL protection, and a quick **AI Engine Switcher** inside the `AI Edit` menu.
- **Editorial Critique / Margin Comments:** Run an editorial pass (`POST /api/ai/critique`) to surface concise margin notes on wordiness, passive voice, repeated words, long sentences, and glossary violations — each with a 1-click **`Fix Inline`** button that opens directly into tracked diff review.
- **In-Note Find &amp; Replace (`Ctrl+F` / `Ctrl+H`):** Floating monochrome bar with live match highlights, counter, case sensitivity (`Aa`), regular expressions (`.*`), Replace, and Replace All.
- **Version History Visual Diff &amp; Note Compare:** Compare your live draft against any past snapshot or any other workspace note using the same word/sentence/char tracked-changes viewer to cherry-pick edits.
- **Writing Targets Hairline &amp; Focus Sprint Timer:** Set a word target (`500` / `1000` / `2000`) to display a razor-thin `2px` monochrome progress hairline across the top of the canvas, paired with a discreet `15m` / `25m` sprint timer in the footer.
- **Open Any Local `.md` File Directly (Desktop):** Open and save standalone `.md` / `.markdown` files anywhere on disk via `Ctrl+Shift+O`, sidebar button, or OS *"Open with CortexMD"* file association without importing into a vault.

---

## Platform Pillars

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Monochrome Zen Canvas</h3>
      <ul>
        <li><strong>Carbon Black &amp; Pure White:</strong> Live OS dark/light auto-switching with zero distracting color noise and native Electron frameless window chrome.</li>
        <li><strong>Brutalist Typography &amp; Focus:</strong> 6 bundled fonts, adjustable size/leading/measure, Live Markdown styling, Paragraph Focus dimming, Typewriter Centering, and fullscreen Zen mode (<code>Ctrl+Shift+Z</code>).</li>
        <li><strong>Flow Utilities:</strong> Floating selection toolbar, in-note Find &amp; Replace (<code>Ctrl+F</code>/<code>Ctrl+H</code>), 2px word target hairline, and <code>15m</code>/<code>25m</code> writing sprint timer.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>AI Editing, Critique &amp; RAG Studio</h3>
      <ul>
        <li><strong>Streaming Inline Tracked Diffs:</strong> Word, sentence, and character diff granularities with per-hunk Accept/Reject and instant provider switching inside <code>AI Edit</code>.</li>
        <li><strong>Editorial Margin Critique:</strong> Actionable margin comments with 1-click <strong>Fix Inline</strong>, plus custom pinned prompts, style guides, writing memory, and terminology glossaries.</li>
        <li><strong>Grounded Knowledge RAG:</strong> Streaming SSE answers with <code>#Lstart-Lend</code> citations, Study Guides, Two-Host Audio Briefings, and approval-gated Vault Gardener.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Plain-Text Vaults &amp; Connected Knowledge</h3>
      <ul>
        <li><strong>PARA-Ready Local Vaults:</strong> Standard <code>.md</code> files organized in <code>Inbox/</code>, <code>Projects/</code>, <code>Areas/</code>, <code>Resources/</code>, <code>Archive/</code>, <code>Templates/</code>, <code>journals/</code>, and <code>assets/</code>.</li>
        <li><strong>Graph, Canvas &amp; Transclusions:</strong> <code>[[WikiLinks]]</code>, backlink refactoring on rename, unlinked mention discovery, <code>![[Note#Heading]]</code> transclusions, and <strong>JSON Canvas 1.0</strong> boards (tucked cleanly under <strong>Tools</strong>).</li>
        <li><strong>Structured PKM Views:</strong> Live embedded <code>cortex-query</code> tables/lists, Kanban task boards, activity calendar heatmaps, and inline SM-2 flashcards.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>Google Docs Sync, Export &amp; Conflict Safety</h3>
      <ul>
        <li><strong>Two-Way Google Docs / Drive Sync:</strong> Push polished Markdown to Google Docs, pull upstream edits back, or import existing Docs into your vault.</li>
        <li><strong>Rich Document Export:</strong> One-click export to clean Word (<code>.docx</code>), print-ready PDF, standalone styled HTML, and frontmatter-stripped Markdown.</li>
        <li><strong>Diffable History &amp; Offline-First Sync:</strong> Visual diff on every version snapshot, Compare with Another Note, 3-way hunk conflict resolver, IndexedDB PWA mirror, and per-vault Git commits.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Why CortexMD?

| Capability | Local-First Sync Tools | Cloud SaaS Editors | **CortexMD** |
| :--- | :--- | :--- | :--- |
| **Data Ownership** | Plain `.md` on disk | Proprietary cloud DB | **Plain `.md` + direct local file opening** |
| **AI Editing UX** | Chat sidebar copy/paste | Opaque full-doc rewrites | **Streaming inline word/sentence/char diffs + margin critique** |
| **AI &amp; RAG** | Paid plugins &amp; API keys | Cloud-only | **Zero-key `local-hybrid` built-in + BYO LLM** |
| **AI Access Control** | Unrestricted file reads | Vendor-managed | **Per-folder ACLs (`allow`/`deny`) + diff approval** |
| **Export &amp; Collab** | Community plugins | Locked formats | **Native `.docx`/PDF/HTML export + two-way Google Docs sync** |
| **Deployment** | Desktop only | Hosted only | **Offline Desktop + Docker / Proxmox + PWA** |

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients & Capture"]
        Web["Web & Mobile PWA\n(Carbon/White · IndexedDB Mirror)"]
        Desktop["Electron Desktop App\n(Frameless Titlebar · Direct .md Open)"]
        Webhook["Quick Capture API\nPOST /api/capture"]
    end

    subgraph Core["CortexMD Monolith (Next.js 15 + Node 22/24)"]
        API["REST + SSE Layer\n(RBAC · CSRF · SHA-256 Sync)"]
        Zen["Zen Writing Engine\n(Prose Diff · Critique · Export · GDrive)"]
        Index["Indexer & Graph Engine\n(WikiLinks · Transclusions · Queries)"]
        AI["Grounded AI Studio\n(FTS5 BM25 + 384-dim Vectors + ACLs)"]
    end

    subgraph Storage["Local-First Storage"]
        Vaults["Plain Markdown Vaults\n(Inbox · Projects · Areas · Resources · Archive)"]
        SQLite["SQLite WAL Index\n(FTS5 · Embeddings · Versions · Prompts)"]
    end

    Clients --> API
    API --> Zen
    API --> Index
    API --> AI
    Index <--> Vaults
    Index <--> SQLite
    Zen <--> SQLite
    AI --> SQLite
```

---

## Grounded AI Studio

Choose **zero-key offline intelligence** by default, or switch engines anytime right inside the **`AI Edit`** dropdown or **Settings**:

| Provider | Execution | Requirements |
| :--- | :--- | :--- |
| **`local-hybrid`** *(Default)* | Embedded proofreader, editorial critique, FTS5 + 384-dim vectors | **None** — 100% offline, zero API keys |
| **`ollama`** | Self-hosted local models | `OLLAMA_BASE_URL`, `OLLAMA_MODEL` |
| **`gemini-cli`** | Local CLI (Google OAuth 2.0) | Local Gemini CLI login |
| **`github-copilot`** | GitHub OAuth pass-through | `COPILOT_GITHUB_TOKEN` |
| **`jetbrains-junie`** | Headless CLI / BYOK | `JUNIE_API_KEY` |
| **`gemini-api`** | Google Gemini Cloud API | `GEMINI_API_KEY` |

---

## Security & Privacy

> [!IMPORTANT]
> CortexMD is engineered with defense-in-depth for both self-hosted homelabs and agentic AI workflows.

- **Pre-Retrieval Folder ACLs:** Restricted directories (such as `Private/`) are filtered *before* chunks ever enter RAG retrieval, inline rewrites, critique passes, or external LLM prompts.
- **Prompt Injection Isolation:** Indexed note content is wrapped in `<untrusted_note_data>` boundaries before being forwarded to any external model.
- **Human-in-the-Loop Mutations:** AI edits and agent proposals open as reviewable diffs — no file on disk is ever modified without explicit user approval.
- **Encrypted Credentials &amp; Hardened Auth:** Google Drive OAuth tokens and provider API keys are encrypted at rest with `APP_SECRET`; `scrypt` per-user salted password hashing, `HttpOnly` sessions, CSRF tokens, optional reverse-proxy SSO (`TRUSTED_PROXY_AUTH_HEADER`), and workspace `admin` / `editor` / `viewer` roles.

---

## Quick Start

### Option 1 — Standalone Desktop App (Windows · macOS · Linux)

Run CortexMD 100% offline with zero Docker, automatic single-user login, native Carbon/White window chrome, direct `.md` file opening, and vaults stored in `Documents/CortexMD/vaults/`.

- **Pre-built Installers:** Download `.exe` / `.zip` (Windows), `.dmg` / `.zip` (macOS Apple Silicon &amp; Intel), or `.AppImage` / `.deb` / `.tar.gz` (Linux) from **[GitHub Releases](https://github.com/LukaG712/CortexMD/releases)**.
- **Run or package from source:**
  ```bash
  git clone https://github.com/LukaG712/CortexMD.git
  cd CortexMD
  npm install

  npm run desktop      # Launch desktop app locally
  npm run dist:win     # Build Windows (.exe, .zip)
  npm run dist:mac     # Build macOS (.dmg, .zip x64 + arm64)
  npm run dist:linux   # Build Linux (.AppImage, .deb, .tar.gz)
  ```

---

### Option 2 — Docker Compose (Homelab / Proxmox LXC)

```bash
git clone https://github.com/LukaG712/CortexMD.git
cd CortexMD
cp .env.example .env
# Edit .env to set strong ADMIN_PASSWORD and APP_SECRET (32+ chars)
docker compose -f docker/docker-compose.yml up -d --build
```

Open **`http://localhost:3000`** (default `.env.example` credentials: `admin` / `cortex-admin-change-me`).  
Persistent vaults and SQLite data live outside the container at `./data` and `./backups`.

---

### Option 3 — Local Development (Node.js 22+ / 24+)

```bash
git clone https://github.com/LukaG712/CortexMD.git
cd CortexMD
cp .env.example .env
npm install
npm run dev
```

<details>
<summary><strong>Verification Scripts &amp; Mobile PWA Setup</strong></summary>

```bash
npm run dev    # Start Next.js development server
npm run lint   # Run TypeScript compiler check (tsc --noEmit)
npm test       # Run Vitest end-to-end platform & Zen Studio suites (27 tests)
npm run build  # Build production Next.js bundle
npm start      # Serve production build
```

**Mobile PWA:** Open your CortexMD URL in Chrome/Firefox (Android) or Safari (iOS) and tap **Install App / Add to Home Screen** for full-screen offline access via IndexedDB and native Web Share Target support.

</details>

---

## Reference & Configuration

<details>
<summary><strong>Keyboard Shortcuts, Live Queries &amp; Flashcard Syntax</strong></summary>

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+K` / `Cmd+K` | Faceted Command Palette (Hybrid FTS5 + semantic search) |
| `Ctrl+I` / `Cmd+I` | Inline AI Rewrite (opens streaming tracked-changes diff) |
| `Ctrl+F` / `Cmd+F` | In-Note Find (highlights, case-sensitive `Aa`, regex `.*`) |
| `Ctrl+H` / `Cmd+H` | In-Note Find &amp; Replace |
| `Ctrl+S` / `Cmd+S` | Save current vault note or standalone local `.md` file |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` | Toggle distraction-free fullscreen Zen Mode |
| `Tab` / `Y` / `N` | *(In Inline Diff Review)* Jump hunk / Accept / Reject |
| `Ctrl+Shift+O` / `Cmd+Shift+O` | *(Desktop)* Open any local `.md` file directly from disk |
| `Ctrl+O` / `Cmd+O` | *(Desktop)* Open Vault directory in OS File Explorer / Finder |

**Live Embedded Queries (`cortex-query`):**
````markdown
```cortex-query
tag: #homelab
status: active
sort: updated desc
view: table
limit: 10
```
````

**SM-2 Flashcards:**
```markdown
Q: What isolates Proxmox LXC backups?
A: Separate HDD dataset and incremental snapshots.

SM-2 :: SuperMemo-2 spaced repetition algorithm.

### Default Hash Algorithm #card
scryptSync with per-user 16-byte random salt.
```

</details>

<details>
<summary><strong>Quick Capture Webhook (<code>POST /api/capture</code>)</strong></summary>

Set `CORTEX_CAPTURE_TOKEN` in `.env` to append notes from mobile shortcuts, Home Assistant, or cron jobs:

```bash
curl -X POST http://localhost:3000/api/capture \
  -H "Authorization: Bearer YOUR_CAPTURE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "workspaceSlug": "personal",
    "title": "Homelab Alert",
    "text": "Proxmox nightly backup completed.",
    "url": "https://pve.local:8006",
    "tags": ["homelab", "backup"],
    "target": "inbox"
  }'
```

Set `"target": "daily"` to append to `journals/YYYY-MM-DD.md` instead of `Inbox/Quick Captures.md`.

</details>

<details>
<summary><strong>Environment Variables (<code>.env</code>)</strong></summary>

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `CORTEX_DATA_DIR` | Directory holding vaults &amp; SQLite index | `./data` (`/data` in Docker) |
| `ADMIN_USERNAME` | Initial administrator username | `admin` |
| `ADMIN_PASSWORD` | Initial administrator password | `cortex-admin-change-me` |
| `APP_SECRET` | Session signing &amp; encrypted key secret (32+ chars) | *(set in `.env`)* |
| `CORTEX_CAPTURE_TOKEN` | Bearer token for `POST /api/capture` | *(empty = disabled)* |
| `GEMINI_API_KEY` | Optional Gemini API key | *(optional)* |
| `COPILOT_GITHUB_TOKEN` | Optional GitHub Copilot token | *(optional)* |
| `JUNIE_API_KEY` | Optional JetBrains Junie API key | *(optional)* |
| `OLLAMA_BASE_URL` | Ollama server endpoint | `http://127.0.0.1:11434` |
| `OLLAMA_MODEL` | Default Ollama model name | `llama3.2` |
| `TRUSTED_PROXY_AUTH_HEADER` | Reverse-proxy OAuth username header | *(empty = disabled)* |

</details>

---

## Repository Structure

```text
CortexMD/
├── .github/workflows/   # Automated Windows, macOS & Linux release builds
├── docker/              # Dockerfile & Docker Compose deployment config
├── docs/                # Architecture, Proxmox deployment, research & plans
├── electron/            # Electron desktop shell, frameless chrome & .md file associations
├── scripts/             # Standalone packaging helpers
├── src/
│   ├── app/             # Next.js App Router pages, fonts & REST/SSE API routes
│   ├── components/      # Zen Editor, Inline Diff, Critique, Export/GDrive & PKM views
│   └── lib/             # Prose diff, editor backdrop, DOCX/HTML export, GDrive, RAG & SQLite
└── tests/               # Vitest config & end-to-end platform + Zen Studio test suites (27 tests)
```

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Proxmox &amp; Docker Deployment Guide](docs/PROXMOX_DEPLOYMENT.md)
- [Research &amp; Ecosystem Comparison](docs/RESEARCH.md)
- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [Implementation Status](docs/IMPLEMENTATION_STATUS.md)

---

<div align="center">
  <sub>Built for calm, local-first writers and thinkers. Plain Markdown forever.</sub>
</div>
