# PreviewShip Agent Skills

PreviewShip skills help AI coding agents deploy browser-ready builds, compare parallel worktrees, and share sanitized coding sessions as live HTTPS URLs without leaving the chat.

**Zero-Key Instant Previews**: Every PreviewShip skill works out of the box without an API Key—publishing a 24-hour guest preview URL plus a browser `Claim URL` (`https://previewship.com/try#claim=...`). Run `npx previewship login` anytime for one-click Browser PKCE OAuth (30-day session) that automatically claims active 24h guest previews from your workspace.

---

## PreviewShip Universal Skill (`previewship`)

The flagship universal skill for **Orca, T3Code, Google Antigravity, Conductor, Superset, Claude Code, OpenAI Codex, Cursor, and OpenCode**.

### Install

Global install (works across all ADEs and coding agents):

```bash
npx skills add blockdancez/PreviewShip --skill previewship -g --yes
```

Project-local install:

```bash
npx skills add blockdancez/PreviewShip --skill previewship --yes
```

### Capabilities

- Deploy static build directories (`dist`, `build`, `out`, `.output/public`) and single `.tsx`, `.jsx`, `.html`, `.md`, `.pdf` files with zero API Key required.
- Deterministic multi-worktree naming via `npx previewship deploy --worktree`.
- Side-by-side parallel agent comparison via `npx previewship arena --entry "Claude=../wt-a/dist" --entry "Codex=../wt-b/dist"`.
- Non-blocking GitHub PR preview comments via `npx previewship deploy --worktree --gh-pr`.
- One-click browser sign-in & automatic guest claiming via `npx previewship login`.

---

## Share Antigravity Session (`share-antigravity-session`)

Export a Google Antigravity session (`<appDataDir>/brain/<conversation-id>/` Markdown Artifacts like `plan.md` / `walkthrough.md` plus visible user/assistant turns from `transcript.jsonl`) into a sanitized, self-contained HTML page and deploy it with PreviewShip.

### Install

```bash
npx skills add blockdancez/PreviewShip --skill share-antigravity-session -g --yes
```

Also bundled inside the native Antigravity plugin at [`plugins/previewship/`](../plugins/previewship/).

### Highlights

- Strips system prompts (`<system>`, `AGENTS.md`, `SOUL.md`, `<user_rules>`), internal reasoning (`thought`), raw tool environment output, and secret patterns (`ps_live_...`, `sk-...`, `ghp_...`, `Bearer ...`, `*_API_KEY=...`) before export.
- Renders a 100% self-contained zero-CDN HTML page and publishes via PreviewShip CLI (zero-key 24h guest preview or logged-in persistent URL).

---

## Share Codex Chat (`share-codex-chat`)

`share-codex-chat` lets Codex export the current conversation as a high-fidelity, self-contained HTML page and deploy it with PreviewShip. It preserves the visible Codex chat UI: user bubbles, assistant replies, processing rows, uploaded image thumbnails, plugin mentions, file cards, and edited-file summaries.

### Install

Global install:

```bash
npx skills add blockdancez/PreviewShip --skill share-codex-chat -a codex -g --yes
```

Project-local install, run from the project root:

```bash
npx skills add blockdancez/PreviewShip --skill share-codex-chat -a codex --yes
```

### Use In Codex

```text
$share-codex-chat 分享当前 Codex 对话
```

---

## Share Claude Code Chat (`share-claude-code-chat`)

`share-claude-code-chat` exports a local Claude Code session from `~/.claude/projects` into a polished, self-contained HTML page and deploys it with PreviewShip. It is designed for debugging notes, implementation records, review handoffs, and other conversations where the Claude Code chat itself is the artifact.

### Install

Global install:

```bash
npx skills add blockdancez/PreviewShip --skill share-claude-code-chat -a claude-code -g --yes
```

Project-local install, run from the project root:

```bash
npx skills add blockdancez/PreviewShip --skill share-claude-code-chat -a claude-code --yes
```

### Use In Claude Code

```text
/share-claude-code-chat 分享 Claude Code 对话
```

---

## Authentication & Claiming

No API Key is required to start: unauthenticated deploys publish a **24-hour guest preview** and return a `Claim URL`.

To keep projects permanently (`Free`: 1 permanent project / 15 MB, `$3.90` 30-Day Single Project Pass, or `$8.10/mo` Pro with 20 projects / 50 MB / password protection & review feedback):

```bash
# Recommended: one-click Browser PKCE OAuth (auto-claims active guest previews in current directory)
npx previewship login

# Or explicit API Key for CI / headless scripts
npx previewship login --key ps_live_YOUR_KEY
```
