# Select2Feedback

A reusable, zero-SaaS-fee **visual & text-selection feedback system** extracted and generalized from `Chaverick/corridor-flights`. Drop it into any website, GitHub Pages app, or Next.js/React project in one line to collect element-anchored and text-anchored feedback, track page helpfulness (👍 / 👎) over time, receive instant Gmail feedback reports, and feed structured briefs directly to AI coding agents.

---

## Features

- **Zero CSS Leakage Shadow-DOM Widget (`<select2-feedback>`):** Warm Paper & Editorial Dark design system with automatic light/dark detection (`theme="auto"`), mobile bottom sheet, hover region highlight (`data-feedback-region`), numbered pins tracking scroll/resize, `Locate` scroll + flash, threaded replies, and `#s2f=<id>` deep links.
- **Element + Text Selection Anchoring:** Click any UI element (stable CSS selector + `relX`/`relY` + page fallback) **or** highlight any text passage (W3C `TextQuote` anchor with prefix/suffix disambiguation).
- **4-Layer Contextual Feedback Categories:**
  1. Element/region attribute: `data-feedback-categories="route:Route / Hub,pricing:Pricing,bug:Bug"`
  2. Page declaration: `<meta name="select2feedback:categories" content="...">`, `<script data-categories="...">`, or React `categories` prop
  3. Project config stored in Cloudflare D1 (`/api/config`)
  4. Zero-config DOM heuristics (prose/text → `Typo / Clarity`, `Accuracy`; forms → `Bug`, `UX / Flow`; tables/charts → `Data / Accuracy`)
- **Helpfulness Rating Over Time (👍 / 👎):** Both a 1-click page-level rating bar in the floating launcher and optional per-selection sentiment inside the composer — plotted as a daily trend chart in the dashboard.
- **Multi-Project Cloudflare Workers + D1 Backend:** Concurrent SQLite storage across all your projects & pages, per-project CORS allowlist, IP-hashed rate limiting, and optional `ADMIN_TOKEN` protecting `PATCH`/`DELETE`/project admin endpoints.
- **Self-Serve Dashboard & Automated Feedback Reports:**
  - Filterable Inbox, Helpfulness Over Time chart, Project/Category editor, and 1-Line Embed Generator.
  - **Instant Gmail Reports** via GitHub Actions `repository_dispatch` + Python `smtplib` (reusing the exact `GMAIL_ADDRESS` / `GMAIL_APP_PASSWORD` pattern from `Chaverick/Still`) + daily catch-all digest, plus optional native Cloudflare Email Service (`send_email` binding) and Slack/Discord/ntfy webhooks.
- **AI-Agent & GitHub Friendly:** One-click **"Copy for AI Agent"** Markdown brief, 1-click **GitHub Issue promotion**, and a lightweight **MCP Server** (`@select2feedback/mcp`) so AI assistants can read, reply to, and resolve live feedback pins directly.

---

## Repository Structure

```text
Select2Feedback/
├── packages/
│   ├── core/          # Types, element + TextQuote anchoring, 4-layer categories, AI Markdown, API client
│   ├── widget/        # Shadow-DOM Web Component (<select2-feedback>) + 1-line IIFE <script> bundle
│   ├── react/         # React / Next.js wrapper (<FeedbackWidget />, useFeedback)
│   └── mcp/           # Model Context Protocol (MCP) stdio server for AI coding agents
├── worker/            # Cloudflare Worker REST API + D1 SQLite migrations + notification dispatcher
├── apps/
│   ├── dashboard/     # Self-serve Viewer, Helpfulness Analytics, & Embed Generator SPA
│   └── demo/          # Interactive local sandbox (light/dark, text + element pins, dynamic cards)
├── scripts/
│   ├── dev-server.mjs          # Full-stack local dev server (Demo + Dashboard + SQLite Worker API)
│   └── send_feedback_report.py # Gmail SMTP HTML + plain-text report script
├── .github/workflows/
│   └── feedback-email-report.yml
└── docs/
    └── migration-corridor.md
```

---

## Quick Start (Local Full-Stack Demo)

```bash
npm install
npm run build
npm test
npx tsx scripts/dev-server.mjs
```

Then open:
- **Interactive Demo:** `http://localhost:4173/demo/`
- **Self-Serve Dashboard:** `http://localhost:4173/dashboard/`

---

## Embedding on Your Websites

### 1-Line Static HTML / GitHub Pages Embed
```html
<script
  src="https://chaverick.github.io/Select2Feedback/select2feedback.iife.js"
  data-project="my-site"
  data-api="https://select2feedback-api.yourname.workers.dev"
  data-theme="auto"
></script>
```

### React / Next.js Wrapper
```tsx
import { FeedbackWidget } from "@select2feedback/react";

export function AppFeedback({ route, date }: { route: string; date: string }) {
  return (
    <FeedbackWidget
      projectId="corridor-flights"
      apiBase="https://select2feedback-api.yourname.workers.dev"
      theme="auto"
      getContext={() => ({ route, date })}
    />
  );
}
```

### Region-Specific Contextual Categories
Attach `data-feedback-categories` to any section or card:
```html
<section
  data-feedback-region="Pricing Table"
  data-feedback-categories="pricing:Pricing Quirk,data:Data Accuracy,bug:Bug,ux:Design / UX"
>
  ...
</section>
```

---

## Deploying Cloudflare Worker + D1

1. Create the D1 database and paste the `database_id` into `worker/wrangler.toml`:
   ```bash
   cd worker
   npx wrangler d1 create select2feedback-db
   npx wrangler d1 migrations apply select2feedback-db --remote
   ```
2. Set your secrets (only `ADMIN_TOKEN` is required to lock down resolve/delete/admin endpoints):
   ```bash
   npx wrangler secret put ADMIN_TOKEN
   # Optional: trigger instant Gmail reports via GitHub Actions
   npx wrangler secret put GITHUB_DISPATCH_TOKEN
   # Optional: 1-click "Create GitHub Issue" from pins
   npx wrangler secret put GITHUB_TOKEN
   ```
3. Deploy:
   ```bash
   npx wrangler deploy
   ```

---

## Setting Up Automated Gmail Feedback Reports

The included workflow (`.github/workflows/feedback-email-report.yml`) uses the exact same zero-cost Gmail App Password setup as `Chaverick/Still`. Add these repository secrets in `Chaverick/Select2Feedback → Settings → Secrets and variables → Actions`:

| Secret | Value |
| --- | --- |
| `S2F_WORKER_URL` | Your deployed Worker URL (e.g. `https://select2feedback-api.yourname.workers.dev`) |
| `S2F_ADMIN_TOKEN` | Same `ADMIN_TOKEN` set on the Worker |
| `GMAIL_ADDRESS` | Your Gmail sender address |
| `GMAIL_APP_PASSWORD` | Your Gmail App Password |
| `REPORT_TO_EMAIL` | Destination email address |

- **Instant alerts:** Set `GITHUB_DISPATCH_TOKEN` (a GitHub PAT with `Contents: Read & Write` on `Chaverick/Select2Feedback`) as a Worker secret and every new pin fires an email within ~30 seconds.
- **Daily catch-all:** Even without `GITHUB_DISPATCH_TOKEN`, the workflow runs daily at 8:00 AM PT and only emails when new un-notified feedback exists.

---

## Using the MCP Server with AI Coding Agents

Build the repo (`npm run build`), then register `select2feedback-mcp` in Claude Desktop, Cursor, or Antigravity:

```json
{
  "mcpServers": {
    "select2feedback": {
      "command": "node",
      "args": ["/path/to/Select2Feedback/packages/mcp/dist/cli.js"],
      "env": {
        "SELECT2FEEDBACK_API_URL": "https://select2feedback-api.yourname.workers.dev",
        "SELECT2FEEDBACK_ADMIN_TOKEN": "your-admin-token",
        "SELECT2FEEDBACK_PROJECT": "corridor-flights"
      }
    }
  }
}
```

Available MCP tools: `list_feedback_pins`, `get_feedback_pin`, `resolve_feedback_pin`, `reply_to_feedback_pin`, `get_helpfulness_stats`, `promote_pin_to_github_issue`.

---

## Migrating `Chaverick/corridor-flights`

See [docs/migration-corridor.md](docs/migration-corridor.md).
