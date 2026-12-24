# PreviewShip CLI

> Publish HTML, Markdown, PDF, and React/Vue/Vite/Next build output from the terminal to fixed PreviewShip preview URLs.

PreviewShip CLI publishes browser-ready frontend artifacts and documents to shareable preview links. Use it to deploy a `dist`, `build`, `out`, or `public` folder, upload a single HTML file, publish Markdown as a readable web page, open a PDF full screen, or let an AI coding agent return a live URL from a scriptable command.

It is built for frontend review workflows, AI-generated HTML previews, Claude/Cursor/Codex agent handoffs, client approval links, QA links, and static build sharing without Git or CI/CD setup.

Need to try before configuring an API key? Run `npx previewship deploy ./dist` directly (no signup or API key needed) to get a 24-hour temporary preview URL plus a browser claim link (`https://previewship.com/try#claim=...`). Re-running deploy from the same directory updates the same preview URL in place. Configure an API key whenever you want persistent projects, custom slugs, or password-protected previews.

For Codex and Claude Code users, PreviewShip also ships installable skills that turn coding conversations into high-fidelity share pages and deploy them with this CLI:

```bash
# Share Codex Chat: global install
npx skills add blockdancez/PreviewShip --skill share-codex-chat -a codex -g --yes

# Share Codex Chat: project-local install, run from the project root
npx skills add blockdancez/PreviewShip --skill share-codex-chat -a codex --yes

# Share Claude Code Chat: global install
npx skills add blockdancez/PreviewShip --skill share-claude-code-chat -a claude-code -g --yes

# Share Claude Code Chat: project-local install
npx skills add blockdancez/PreviewShip --skill share-claude-code-chat -a claude-code --yes
```

## Quick Start

```bash
# Zero-config 24h anonymous preview (no API key required)
npx previewship deploy ./dist
npx previewship deploy ./report.html
npx previewship deploy ./README.md
npx previewship deploy ./report.pdf

# Or configure an API Key for persistent projects, custom slugs, and password protection
# 1. Get an API Key at https://previewship.com
# 2. Set your API Key
npx previewship login

# 3. Deploy browser-ready output, a single HTML, Markdown, or PDF file
npx previewship deploy ./dist
npx previewship deploy ./build
npx previewship deploy ./out
```

Important: deploy static build output, not a raw source-code folder. For React, Vue, Vite, Next static export, Astro, Svelte, or similar framework projects, run the build command first and deploy `dist`, `build`, `out`, `public`, or the generated static folder that contains `index.html` and assets.

## Useful Deep Links

- [Share Claude HTML artifacts as live URLs](https://previewship.com/guides/share-claude-html-artifacts)
- [Netlify Drop alternative for one HTML file or ZIP](https://previewship.com/guides/netlify-drop-alternative-for-html-file)
- [Upload an HTML file to a website](https://previewship.com/guides/upload-html-file)
- [Share a Codex chat conversation](https://previewship.com/docs/share-codex-chat)
- [Share a Claude Code chat conversation](https://previewship.com/docs/share-claude-code-chat)
- [Compare PreviewShip with Netlify Drop](https://previewship.com/compare/previewship-vs-netlify-drop)

## Supported Inputs

| Input | Works? | Notes |
|-------|--------|-------|
| React/Vue/Vite/Svelte/Astro build output | Yes | Deploy `dist`, `build`, `out`, `public`, or a zip with `index.html` |
| Next.js static export | Yes | Deploy the exported static folder after build/export |
| Single `.html` file | Yes | Packaged as `index.html` automatically |
| Markdown `.md` / `.markdown` file | Yes | Rendered through a generated viewer page |
| PDF `.pdf` file | Yes | Displayed full screen through the browser's native PDF viewer |
| Raw source folder with `package.json` and `src/` | No | Build first, then deploy the generated output |
| `node_modules` or dependency folders | No | Excluded by default and should not be uploaded |

## Publishing Guides

- [Upload HTML, ZIP, or build output](https://previewship.com/guides/upload-html-file)
- [Share Claude HTML artifacts](https://previewship.com/guides/share-claude-html-artifacts)
- [Publish AI-generated HTML online](https://previewship.com/guides/publish-ai-generated-html)
- [Markdown to website](https://previewship.com/guides/markdown-to-website)
- [Upload and share a PDF](https://previewship.com/guides/upload-pdf-online)
- [Preview hosting vs production hosting](https://previewship.com/guides/free-static-website-hosting)
- [Netlify Drop alternative for one HTML file or ZIP](https://previewship.com/guides/netlify-drop-alternative-for-html-file)
- [Compare PreviewShip with Netlify Drop](https://previewship.com/compare/previewship-vs-netlify-drop)

## Installation

```bash
# Use with npx (no install needed)
npx previewship deploy

# Or install globally
npm install -g previewship
```

## Commands

### `previewship login` / `claim` / `logout`

Sign in with one-click Browser PKCE OAuth (30-day session, automatically claims active 24h guest previews in the current directory without rotating API keys) or configure an explicit API Key for CI:

```bash
previewship login                    # One-click Browser PKCE OAuth + auto-claim
previewship login --no-browser       # Headless / SSH: prints full authorize URL
previewship login --claim-all        # Auto-claim all active guest previews across directories
previewship login --key ps_live_xxx  # Explicit API Key (CI/automation)
previewship claim [path] [--all]     # Manually claim active 24h guest previews
previewship logout [--all]           # Revoke Browser OAuth session and clear local OAuth credentials
```

### `previewship deploy [path]`

With no path, the CLI selects the first output directory with a static entry, then falls back to a static working directory. For framework sources, export the site locally first. A single JSX or TSX component can import React, React DOM, Lucide React and Recharts. The bundle includes a fixed set of Tailwind utilities. Use complete class names and deploy your own static build for custom utilities or dependencies.

Deploy a directory, single HTML, Markdown, or PDF file to preview.

```bash
previewship deploy                   # Detect dist, build, out, then .output/public
previewship deploy ./Chart.tsx       # Compile a single default-exported component offline
previewship deploy ./dist            # Deploy specific directory
previewship deploy ./dist --worktree # Deterministic <repo>-<branch> project name from Git worktree
previewship deploy ./dist --gh-pr    # Post live preview link to the branch's GitHub PR (non-blocking)
previewship deploy ./report.html     # Deploy a single HTML file as index.html
previewship deploy ./README.md       # Render Markdown and deploy it as index.html
previewship deploy ./report.pdf      # Open a PDF full screen with the native viewer
previewship deploy -n my-project     # Set project name
previewship deploy ./dist --domain pvsh.net # Publish with Pro short domain (previewship.net | pvsh.net)
previewship deploy ./dist --public   # Publish as public
previewship deploy ./dist --password "review-pass" # Apply Pro password access before publish
previewship deploy --json            # JSON output (for scripting/agents; includes agentHint for guests)
previewship deploy --require-auth    # Require authentication (exit code 2 if missing; for strict CI)
previewship deploy --exclude "*.map" # Extra exclude patterns
```

### `previewship arena`

Deploy and compare 2–6 parallel agent worktrees or PreviewShip URLs side-by-side (Split View / Focus Tab, Desktop / Tablet 768px / Mobile 390px):

```bash
previewship arena --entry "Claude=../wt-a/dist" --entry "Codex=../wt-b/dist" -n billing-arena --domain pvsh.net --json
```

Existing URL entries are strictly restricted to `https://*.previewship.net`, `https://*.previewship.cc`, and `https://*.pvsh.net`. Local entries and the Arena page honor `--domain` or `PREVIEWSHIP_PREVIEW_DOMAIN`.

When no API key is configured (and neither `--require-auth` nor `--password` is passed), `previewship deploy` publishes a 24-hour anonymous preview and prints a `Claim URL` (`https://previewship.com/try#claim=...`). Anonymous session credentials are stored locally in `~/.previewship/guest-sessions.json` (`0600` permissions) so repeated deploys from the same path overwrite the same preview URL in place.

If you pass a directory, it should already be deployable static output. Do not point the CLI at an unbuilt React/Vue/Next source folder unless that folder itself contains the final `index.html` and browser assets.

Project names are display names inside PreviewShip. Use a short name you recognize; PreviewShip automatically creates a deployment-safe hosting slug.

Access is applied before the new deployment becomes available. Use either `--public` or `--password`, never both. Passwords must be 6–100 characters. If access is omitted, a new project is public and an existing project keeps its current setting.

Preview domains support `previewship.net` (default) and `pvsh.net` (Pro short domain, case-insensitive). When neither `--domain` nor `PREVIEWSHIP_PREVIEW_DOMAIN` is set, new projects default to `previewship.net` and existing projects keep their configured domain. Requesting `--domain pvsh.net` requires signing in with a Pro account (guest mode rejects it before upload).

### `previewship status <id>`

Check deployment status.

```bash
previewship status 42
previewship status 42 --json
```

### `previewship deployments list`

List deployment history with status, preview URL, source, current marker, and rollback availability.

```bash
previewship deployments list
previewship deployments --status READY --days 30
previewship deployments list --query landing --json
```

### `previewship projects list`

List projects owned by your API key user.

```bash
previewship projects list
previewship projects list --json
```

### `previewship projects get <project-id>`

Show project details, including fixed preview URL, latest deployment pointer, access mode, and redeploy state.

```bash
previewship projects get 42
```

### `previewship projects rename <project-id>` / `previewship projects domain <project-id> <domain>`

Rename a project's fixed preview slug, switch its preview domain (`previewship.net` or `pvsh.net`), or update both in a single command (`PATCH /v1/projects/{id}/slug`). Provide at least one of `--slug` or `--domain`.

```bash
previewship projects rename 42 --slug launch-demo
previewship projects rename 42 --domain pvsh.net --json
previewship projects rename 42 --slug launch-demo --domain pvsh.net
previewship projects domain 42 pvsh.net --json
```

### `previewship projects access <project-id>`

Show or update project access. PreviewShip currently supports public access and password access. Setting a project back to public clears its existing project password.

```bash
previewship projects access 42
previewship projects access 42 --password "review-pass"
previewship projects access 42 --public
```

Password access is a Pro capability. Public projects can be indexed and shared to Showcase; password-protected projects are excluded from Showcase and sitemap.

### `previewship projects versions <project-id> [--page <n>] [--size <n>]`

List retained project versions that can be used for rollback.

```bash
previewship projects versions 42 --page 0 --size 20
```

### `previewship projects rollback <project-id> <deployment-id>`

Queue a new deployment from a retained version. The source deployment remains unchanged; poll the returned deployment ID until it becomes ready.

```bash
previewship projects rollback 42 105 --confirm my-project
```

### `previewship projects redeploy <project-id>`

Redeploy from the latest retained artifact. This is useful when a fixed preview link has expired but the artifact is still retained.

```bash
previewship projects redeploy 42
```

### `previewship projects delete <project-id>`

Delete a project, its fixed preview URL, hosted project, and Showcase entry. This cannot be undone, so the CLI requires project-name confirmation.

```bash
previewship projects delete 42 --confirm my-project
```

### `previewship usage`

Show quota usage and account policy (`GET /v1/usage`).

```bash
previewship usage
previewship usage --json
```

When `businessLimitsApplied` is `false` (internal accounts), commercial limits (`projects.limit`, `daily.limit`, `monthly.limit`, `monthlyUpload.limitMb`) are `null` (unlimited) and only technical safety protections (`maxUploadMb`, `concurrentBuilds`) apply. Automated scripts should check `businessLimitsApplied === false` first, tolerate both legacy numeric placeholders and explicit `null`, and pass `--require-auth` on `previewship deploy` to ensure `PREVIEWSHIP_API_KEY` is loaded rather than falling back to a 24h anonymous deploy.

### `previewship whoami`

Verify active credentials against `GET /v1/usage` and show authentication mode (`Browser OAuth` or `API Key`), OAuth expiration time, and plan/quota snapshot.

## Environment Variables

| Variable | Description |
|----------|-------------|
| `PREVIEWSHIP_API_KEY` | Optional API Key (overrides config file; omit for 24h anonymous deploy) |
| `PREVIEWSHIP_SERVER_URL` | Server URL (overrides config file) |
| `PREVIEWSHIP_PREVIEW_DOMAIN` | Optional default preview domain (`previewship.net` or `pvsh.net`; overridden by `--domain`; omit to preserve existing project domains) |
| `CI` | Auto-enables JSON output |
| `NO_COLOR` | Disables colored output |

## Use with AI Agents

AI coding agents can use PreviewShip CLI to deploy previews. Tell the agent to build first, then deploy the browser-ready artifact:

```bash
# Agents should use --json for structured output
previewship deploy ./dist --json
previewship deploy ./report.html --json
previewship deploy ./README.md --json
previewship projects list --json
previewship projects access 42 --public --json
```

Example prompts:

- "Build the React app, deploy the generated dist folder with PreviewShip, and return the preview URL."
- "Deploy report.html with PreviewShip and paste the fixed preview link."
- "Publish this Markdown spec as a website preview and return JSON."
- "Do not deploy source code; run the framework build first and deploy the static output."
- "List my PreviewShip projects and tell me which ones are password protected."
- "Set project 42 back to public access."
- "Show rollbackable versions for project 42."

Codex users can install the repository skills and invoke them in chat:

```text
$share-codex-chat 分享当前 Codex 对话
$share-claude-code-chat 分享 Claude Code 对话
```

The skills render visible Codex or Claude Code conversation records into self-contained HTML pages, preserve safe tool activity summaries where supported, hide reasoning/raw tool outputs, and deploy the generated page through PreviewShip.

## Directory Listings

For MCP and agent directories such as Glama, Smithery, and mcp.so, describe PreviewShip as:

- **Name:** PreviewShip
- **Category:** Developer tools / deployment / static preview hosting
- **Short description:** Deploy browser-ready React/Vue/Vite/Next build output, HTML, Markdown, and static artifacts from CLI, MCP, VS Code, Cursor, or browser upload and get a fixed PreviewShip preview URL.
- **Install:** `npx previewship deploy ./dist` for CLI; `npx -y previewship-mcp` for MCP clients.
- **Management commands:** list projects, delete projects, set public/password access, list versions, roll back a fixed URL, redeploy expired links, list deployment history.
- **Best keywords:** publish HTML online, host HTML file online, HTML file hosting, upload HTML file to website, HTML to page, Netlify Drop alternative, Netlify Drop alternative for HTML file, React build deploy, Vue build deploy, Vite deploy, Next static export deploy, HTML to link, Markdown to website, AI-generated HTML preview, Claude HTML preview, Claude artifact URL, ChatGPT HTML website, Codex website preview, Claude Code chat sharing, Codex chat sharing, hostmyclaudehtml, project password preview, rollback static preview, static preview hosting.

## FAQ

### Can I deploy a React, Vue, Vite, or Next.js project?

Yes, after building it. Run the framework build command first, then deploy the generated `dist`, `build`, `out`, `public`, or static export folder. PreviewShip does not run `npm install` or `npm run build` after upload.

### Does each deploy create a new URL?

PreviewShip uses a fixed project preview URL and updates the latest deployment pointer for that project. This keeps review links stable across iterations.

### Can I switch a password-protected project back to public?

Yes. Run `previewship projects access <project-id> --public`. PreviewShip clears the stored project password and makes the fixed preview URL publicly accessible again.

### Can I delete old projects when the Free project limit is full?

Yes. Run `previewship projects list`, then `previewship projects delete <project-id> --confirm <project-name>`. Deleting removes the preview URL, hosted project, deployment association, and Showcase entry.

### Can Claude Code, Cursor, Codex, or another agent use the CLI?

Yes. Agents should call `previewship deploy <path> --json` so they can parse the deployment ID, status, and preview URL.

### Can I publish one HTML, Markdown, or PDF file without a zip?

Yes. A single `.html`, `.md`, `.markdown`, or `.pdf` file can be deployed directly.

## Plans

| | Free | Pro Monthly | Pro Yearly |
|------|------|------------|------------|
| Default price | $0 | $8.10/mo | $75.60/yr |
| Eligible BR/PT regional price | $0 | $5.40/mo | $50.40/yr |
| Daily Deploys | 20 | 100 | 200 |
| Monthly Deploys | 100 | 1,000 | 2,000 |
| Upload Limit | 15MB | 50MB | 80MB |
| Hosting | Expires after 3 days | Continuous while subscribed | Continuous while subscribed |
| Current Hosting Guarantee | 3 days | 1 month, rolling | 12 months, rolling |
| Version History | 3 retained versions | 10 retained versions | 40 retained versions |
| Project Password Access | Not included | Included | Included |
| Short Preview Domain (`pvsh.net`) | Not included | Included | Included |
| Public/Password Access Toggle | Public only | Included | Included |
| PreviewShip Watermark | Included | Removed | Removed |

[View verified pricing and eligibility](https://previewship.com/pricing.md) · [Read pricing and limits docs](https://previewship.com/docs/pricing-limits)

## License

MIT
