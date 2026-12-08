const STORAGE_API_KEY = "s2f:dashboard:apiUrl";
const STORAGE_TOKEN_KEY = "s2f:dashboard:adminToken";
const STORAGE_THEME_KEY = "s2f:dashboard:theme";

const DEFAULT_WORKER_API = "https://select2feedback-api.armaan-shahanshah.workers.dev";

const state = {
  apiUrl:
    new URLSearchParams(window.location.search).get("api") ||
    localStorage.getItem(STORAGE_API_KEY) ||
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
      ? window.location.origin
      : DEFAULT_WORKER_API),
  adminToken: localStorage.getItem(STORAGE_TOKEN_KEY) || "",
  tab: "inbox",
  loading: false,
  error: null,
  projects: [],
  recentNotifications: [],
  adminProtected: false,
  pins: [],
  summary: null,
  filters: {
    projectId: "",
    status: "open",
    anchorType: "",
    sentiment: "",
    q: "",
    days: 30,
  },
  embedProjectId: "corridor-flights",
};

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(msg) {
  const root = document.getElementById("toast-root");
  root.innerHTML = `<div class="toast">${esc(msg)}</div>`;
  window.setTimeout(() => {
    root.innerHTML = "";
  }, 2800);
}

function relTime(iso) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "Just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(STORAGE_THEME_KEY, theme);
  const btn = document.getElementById("theme-toggle-btn");
  if (btn) btn.textContent = theme === "dark" ? "Light mode" : "Dark mode";
}

async function api(path, init = {}) {
  if (!state.apiUrl) throw new Error("Enter your Select2Feedback Worker URL above.");
  const base = state.apiUrl.replace(/\/+$/, "");
  const headers = { Accept: "application/json", ...(init.headers || {}) };
  if (state.adminToken) headers["Authorization"] = `Bearer ${state.adminToken}`;
  const res = await fetch(`${base}${path}`, { ...init, headers });
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) {
    throw new Error(typeof data === "object" && data?.error ? data.error : `HTTP ${res.status}`);
  }
  return data;
}

function formatPinMarkdown(pin) {
  const proj = state.projects.find((p) => p.id === pin.projectId);
  const origin = proj?.allowedOrigins?.find((o) => o.startsWith("http"))?.replace(/\/+$/, "") || "";
  const link = `${origin}${pin.pageUrl.split("#")[0]}#s2f=${encodeURIComponent(pin.id)}`;
  const lines = [
    `### Feedback Pin — ${pin.categoryLabel || pin.category} (${pin.status})`,
    "",
    `- **Project:** \`${pin.projectId}\``,
    `- **Pin ID:** \`${pin.id}\``,
    `- **Page URL:** \`${pin.pageUrl}\``,
    `- **Deep Link:** ${link}`,
    `- **Author:** ${pin.author} · ${pin.createdAt}`,
    `- **Anchor:** \`${pin.anchor.type}\` — ${pin.anchor.regionLabel}`,
  ];
  if (pin.anchor.selector) lines.push(`- **Selector:** \`${pin.anchor.selector}\``);
  if (pin.anchor.textQuote?.exact) {
    lines.push("", "**Selected Text:**", `> ${pin.anchor.textQuote.exact}`);
  }
  if (pin.context && Object.keys(pin.context).length > 0) {
    lines.push("", "**App Context:**");
    for (const [k, v] of Object.entries(pin.context)) lines.push(`- \`${k}\`: ${v}`);
  }
  lines.push("", "**Comment:**", pin.comment);
  if (pin.replies?.length) {
    lines.push("", "**Replies:**");
    for (const r of pin.replies) lines.push(`- **${r.author}**: ${r.body}`);
  }
  return lines.join("\n");
}

async function refreshAll() {
  if (!state.apiUrl) {
    render();
    return;
  }
  state.loading = true;
  state.error = null;
  render();

  try {
    const queryParams = new URLSearchParams({
      ...(state.filters.projectId ? { project: state.filters.projectId } : {}),
      days: String(state.filters.days),
    }).toString();

    const [projData, pinsData, summaryData, pulseData] = await Promise.all([
      api("/api/projects").catch(() => ({ projects: [], recentNotifications: [], adminProtected: false })),
      api(buildPinsQuery()),
      api(`/api/ratings/summary?${queryParams}`),
      api(`/api/pulse/summary?${queryParams}`).catch(() => ({ summary: null })),
    ]);

    state.projects = projData.projects || [];
    state.recentNotifications = projData.recentNotifications || [];
    state.adminProtected = Boolean(projData.adminProtected);
    state.pins = pinsData.pins || [];
    state.summary = summaryData.summary || null;
    state.pulse = pulseData.summary || null;

    if (state.projects.length > 0 && !state.projects.some((p) => p.id === state.embedProjectId)) {
      state.embedProjectId = state.projects[0].id;
    }
  } catch (err) {
    state.error = err instanceof Error ? err.message : "Failed to connect to API.";
  } finally {
    state.loading = false;
    render();
  }
}

function buildPinsQuery() {
  const qs = new URLSearchParams();
  if (state.filters.projectId) qs.set("project", state.filters.projectId);
  if (state.filters.status) qs.set("status", state.filters.status);
  if (state.filters.anchorType) qs.set("anchorType", state.filters.anchorType);
  if (state.filters.sentiment) qs.set("sentiment", state.filters.sentiment);
  if (state.filters.q.trim()) qs.set("q", state.filters.q.trim());
  return `/api/pins?${qs.toString()}`;
}

function renderHelpfulnessChart(series) {
  if (!series || series.length === 0) {
    return `<div class="empty-state">No rating data for this window yet.</div>`;
  }
  const maxDay = Math.max(1, ...series.map((d) => d.total));
  const w = 720;
  const h = 210;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const step = plotW / series.length;
  const barW = Math.max(4, Math.min(20, step * 0.65));

  const bars = series
    .map((pt, i) => {
      const cx = padL + i * step + step / 2;
      const upH = (pt.up / maxDay) * plotH;
      const downH = (pt.down / maxDay) * plotH;
      const yDown = padT + plotH - downH;
      const yUp = yDown - upH;
      const labelEvery = series.length > 20 ? 5 : series.length > 10 ? 2 : 1;
      const showLabel = i % labelEvery === 0 || i === series.length - 1;
      return `
        <g>
          <title>${pt.date}: 👍 ${pt.up}, 👎 ${pt.down}${pt.scorePercent !== null ? ` (${pt.scorePercent}%)` : ""}</title>
          ${downH > 0 ? `<rect x="${(cx - barW / 2).toFixed(1)}" y="${yDown.toFixed(1)}" width="${barW.toFixed(1)}" height="${downH.toFixed(1)}" rx="2" fill="var(--accent)" />` : ""}
          ${upH > 0 ? `<rect x="${(cx - barW / 2).toFixed(1)}" y="${yUp.toFixed(1)}" width="${barW.toFixed(1)}" height="${upH.toFixed(1)}" rx="2" fill="var(--sage)" />` : ""}
          ${showLabel ? `<text x="${cx.toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10.5" fill="var(--ink-muted)">${pt.date.slice(5)}</text>` : ""}
        </g>
      `;
    })
    .join("");

  return `
    <div class="chart-wrap">
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:${w}px;height:auto;display:block">
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="var(--border-strong)" />
        <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${padT + 4}" text-anchor="end" font-size="10.5" fill="var(--ink-muted)">${maxDay}</text>
        <text x="${padL - 8}" y="${padT + plotH + 3}" text-anchor="end" font-size="10.5" fill="var(--ink-muted)">0</text>
        ${bars}
      </svg>
      <div class="meta-line" style="margin-top:6px">
        <span><strong style="color:var(--sage)">■</strong> Thumbs up (Helpful)</span>
        <span><strong style="color:var(--accent)">■</strong> Thumbs down (Needs work)</span>
      </div>
    </div>
  `;
}

function renderInbox() {
  const openCount = state.pins.filter((p) => p.status === "open").length;
  const totals = state.summary?.totals || { up: 0, down: 0, total: 0, scorePercent: null };

  return `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Matching Feedback Pins</div>
        <div class="kpi-value">${state.pins.length}</div>
        <div class="kpi-sub">${openCount} open in current filter</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">30-Day Helpfulness</div>
        <div class="kpi-value">${totals.scorePercent !== null ? `${totals.scorePercent}%` : "—"}</div>
        <div class="kpi-sub">👍 ${totals.up} / 👎 ${totals.down} (${totals.total} votes)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Tracked Projects</div>
        <div class="kpi-value">${state.projects.length}</div>
        <div class="kpi-sub">${state.adminProtected ? "Admin token enforced" : "Open local/personal mode"}</div>
      </div>
    </div>

    <div class="filters-bar">
      <select id="filter-project" class="select">
        <option value="">All projects</option>
        ${state.projects
          .map(
            (p) =>
              `<option value="${esc(p.id)}" ${state.filters.projectId === p.id ? "selected" : ""}>${esc(p.name)}</option>`
          )
          .join("")}
      </select>
      <select id="filter-status" class="select">
        <option value="open" ${state.filters.status === "open" ? "selected" : ""}>Open</option>
        <option value="resolved" ${state.filters.status === "resolved" ? "selected" : ""}>Resolved</option>
        <option value="all" ${state.filters.status === "all" ? "selected" : ""}>All statuses</option>
      </select>
      <select id="filter-anchor" class="select">
        <option value="">All anchor types</option>
        <option value="element" ${state.filters.anchorType === "element" ? "selected" : ""}>Element pin</option>
        <option value="text" ${state.filters.anchorType === "text" ? "selected" : ""}>Text selection</option>
        <option value="page" ${state.filters.anchorType === "page" ? "selected" : ""}>General page</option>
      </select>
      <select id="filter-sentiment" class="select">
        <option value="">Any rating</option>
        <option value="up" ${state.filters.sentiment === "up" ? "selected" : ""}>👍 Positive</option>
        <option value="down" ${state.filters.sentiment === "down" ? "selected" : ""}>👎 Needs work</option>
      </select>
      <input id="filter-q" class="input" style="flex:1;min-width:180px" placeholder="Search comments, authors, selectors…" value="${esc(state.filters.q)}" />
      <button id="export-md-btn" class="btn" type="button">Export Markdown Report</button>
    </div>

    ${
      state.loading
        ? `<div class="empty-state">Loading feedback…</div>`
        : state.pins.length === 0
        ? `<div class="empty-state">No feedback pins match these filters yet.</div>`
        : `<div class="pin-list">
            ${state.pins
              .map((pin) => {
                const proj = state.projects.find((p) => p.id === pin.projectId);
                const origin = proj?.allowedOrigins?.find((o) => o.startsWith("http"))?.replace(/\/+$/, "");
                const deepLink = origin ? `${origin}${pin.pageUrl.split("#")[0]}#s2f=${encodeURIComponent(pin.id)}` : "";
                return `
                  <article class="pin-card">
                    <div class="pin-card-head">
                      <div class="badge-group">
                        <span class="badge">${esc(proj?.name || pin.projectId)}</span>
                        <span class="badge badge--accent">${esc(pin.categoryLabel || pin.category)}</span>
                        <span class="badge ${pin.anchor.type === "text" ? "badge--amber" : ""}">${esc(pin.anchor.type)} · ${esc(pin.anchor.regionLabel)}</span>
                        ${
                          pin.sentiment === "up"
                            ? `<span class="badge badge--sage">👍 Helpful</span>`
                            : pin.sentiment === "down"
                            ? `<span class="badge badge--accent">👎 Needs work</span>`
                            : ""
                        }
                        <span class="badge ${pin.status === "resolved" ? "badge--sage" : ""}">${esc(pin.status)}</span>
                      </div>
                      <span class="meta-line">${esc(pin.author)} · ${esc(relTime(pin.createdAt))}</span>
                    </div>

                    ${
                      pin.anchor.textQuote?.exact
                        ? `<blockquote class="quote-box">“${esc(pin.anchor.textQuote.exact)}”</blockquote>`
                        : ""
                    }

                    <p class="pin-comment">${esc(pin.comment)}</p>

                    <div class="meta-line">
                      <span><strong>Page:</strong> <code>${esc(pin.pageUrl)}</code></span>
                      ${pin.anchor.selector ? `<span><strong>Selector:</strong> <code>${esc(pin.anchor.selector)}</code></span>` : ""}
                      <span><strong>Viewport:</strong> ${pin.anchor.viewportWidth}×${pin.anchor.viewportHeight}</span>
                      ${pin.upvotes > 0 ? `<span><strong>Upvotes:</strong> 👍 ${pin.upvotes}</span>` : ""}
                      ${pin.githubIssueUrl ? `<a href="${esc(pin.githubIssueUrl)}" target="_blank" rel="noreferrer" style="color:var(--accent);font-weight:600">GitHub Issue ↗</a>` : ""}
                    </div>

                    ${
                      pin.context && Object.keys(pin.context).length > 0
                        ? `<div class="ctx-box">${Object.entries(pin.context)
                            .map(([k, v]) => `<span><strong>${esc(k)}:</strong> ${esc(v)}</span>`)
                            .join("")}</div>`
                        : ""
                    }

                    ${
                      pin.replies && pin.replies.length > 0
                        ? `<div class="replies-list">${pin.replies
                            .map(
                              (r) =>
                                `<div class="reply-row"><strong>${esc(r.author)}</strong>${
                                  r.isAdmin ? ` <span class="badge badge--sage">Maintainer</span>` : ""
                                } · <span style="color:var(--ink-muted);font-size:11.5px">${esc(relTime(r.createdAt))}</span><div style="margin-top:3px">${esc(r.body)}</div></div>`
                            )
                            .join("")}</div>`
                        : ""
                    }

                    <form class="reply-inline-form" data-reply-pin="${esc(pin.id)}" style="display:flex;gap:6px">
                      <input class="input" style="flex:1;height:30px;font-size:12.5px" name="replyBody" placeholder="Write a maintainer reply…" />
                      <button class="btn btn-sm" type="submit">Reply</button>
                    </form>

                    <div class="pin-foot">
                      <div class="badge-group">
                        <button class="btn btn-sm" data-copy-ai="${esc(pin.id)}" type="button">Copy for AI Agent</button>
                        ${
                          deepLink
                            ? `<a class="btn btn-sm" href="${esc(deepLink)}" target="_blank" rel="noreferrer" style="text-decoration:none">Locate on page ↗</a>`
                            : ""
                        }
                        ${
                          !pin.githubIssueUrl
                            ? `<button class="btn btn-sm" data-gh-issue="${esc(pin.id)}" type="button">Create GitHub Issue</button>`
                            : ""
                        }
                      </div>
                      <div class="badge-group">
                        <button class="btn btn-sm" data-toggle-status="${esc(pin.id)}" type="button">${
                          pin.status === "open" ? "Mark Resolved" : "Reopen"
                        }</button>
                        <button class="btn btn-sm btn-danger" data-delete-pin="${esc(pin.id)}" type="button">Delete</button>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join("")}
          </div>`
    }
  `;
}

function renderAnalytics() {
  const s = state.summary;
  const totals = s?.totals || { up: 0, down: 0, total: 0, scorePercent: null };
  return `
    <div class="filters-bar">
      <select id="analytics-project" class="select">
        <option value="">All projects</option>
        ${state.projects
          .map(
            (p) =>
              `<option value="${esc(p.id)}" ${state.filters.projectId === p.id ? "selected" : ""}>${esc(p.name)}</option>`
          )
          .join("")}
      </select>
      <select id="analytics-days" class="select">
        <option value="7" ${state.filters.days === 7 ? "selected" : ""}>Last 7 days</option>
        <option value="30" ${state.filters.days === 30 ? "selected" : ""}>Last 30 days</option>
        <option value="90" ${state.filters.days === 90 ? "selected" : ""}>Last 90 days</option>
      </select>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Helpfulness Score</div>
        <div class="kpi-value">${totals.scorePercent !== null ? `${totals.scorePercent}%` : "—"}</div>
        <div class="kpi-sub">Across last ${state.filters.days} days</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Thumbs Up</div>
        <div class="kpi-value" style="color:var(--sage)">${totals.up}</div>
        <div class="kpi-sub">Helpful ratings</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Thumbs Down</div>
        <div class="kpi-value" style="color:var(--accent)">${totals.down}</div>
        <div class="kpi-sub">Needs improvement</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Ratings</div>
        <div class="kpi-value">${totals.total}</div>
        <div class="kpi-sub">Page-level + element ratings</div>
      </div>
    </div>

    <section class="panel">
      <h2 class="panel-title">Daily Helpfulness Trend</h2>
      <p class="panel-sub">Hover any bar to inspect daily thumbs-up vs thumbs-down breakdown.</p>
      ${renderHelpfulnessChart(s?.series || [])}
    </section>

    <section class="panel">
      <h2 class="panel-title">Breakdown by Project &amp; Page</h2>
      <p class="panel-sub">Spot which pages delight visitors and which pages need attention.</p>
      ${
        !s?.byPage?.length
          ? `<div class="empty-state">No page ratings recorded yet.</div>`
          : `<table class="table">
              <thead>
                <tr><th>Project</th><th>Page URL</th><th>👍 Up</th><th>👎 Down</th><th>Helpful %</th></tr>
              </thead>
              <tbody>
                ${s.byPage
                  .map(
                    (row) => `
                    <tr>
                      <td><strong>${esc(row.projectId)}</strong></td>
                      <td><code>${esc(row.pageUrl)}</code></td>
                      <td>${row.up}</td>
                      <td>${row.down}</td>
                      <td><span class="badge ${row.scorePercent >= 70 ? "badge--sage" : "badge--accent"}">${row.scorePercent ?? "—"}%</span></td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>`
      }
    </section>
  `;
}

function renderProjects() {
  const apiUrlDisplay = state.apiUrl || "https://select2feedback-api.yourname.workers.dev";
  const selectedProj = state.projects.find((p) => p.id === state.embedProjectId);
  const catsAttr = selectedProj?.categories?.length
    ? `\n  data-categories="${selectedProj.categories.map((c) => `${c.id}:${c.label}`).join(",")}"`
    : "";

  const scriptSnippet = `<script\n  src="https://chaverick.github.io/Select2Feedback/select2feedback.iife.js"\n  data-project="${state.embedProjectId}"\n  data-api="${apiUrlDisplay}"\n  data-theme="auto"${catsAttr}\n></script>`;

  const reactSnippet = `import { FeedbackWidget } from "@select2feedback/react";\n\n<FeedbackWidget\n  projectId="${state.embedProjectId}"\n  apiBase="${apiUrlDisplay}"\n  theme="auto"\n  getContext={() => ({ page: document.title })}\n/>`;

  return `
    <section class="panel">
      <h2 class="panel-title">Register or Configure a Project</h2>
      <p class="panel-sub">Configure allowed origins, page-contextual default categories, GitHub repo, and instant alert webhooks.</p>
      <form id="project-form">
        <div class="form-grid">
          <div class="field">
            <label for="proj-id">Project ID (slug)</label>
            <input id="proj-id" class="input" required placeholder="e.g. corridor-flights" value="${esc(selectedProj?.id || "")}" />
          </div>
          <div class="field">
            <label for="proj-name">Display Name</label>
            <input id="proj-name" class="input" required placeholder="e.g. Corridor Flights" value="${esc(selectedProj?.name || "")}" />
          </div>
          <div class="field">
            <label for="proj-origins">Allowed Origins (comma-separated)</label>
            <input id="proj-origins" class="input" placeholder="https://chaverick.github.io,http://localhost:3000" value="${esc((selectedProj?.allowedOrigins || ["https://chaverick.github.io"]).join(","))}" />
          </div>
          <div class="field">
            <label for="proj-gh">GitHub Repo (for Issue promotion)</label>
            <input id="proj-gh" class="input" placeholder="Chaverick/corridor-flights" value="${esc(selectedProj?.githubRepo || "")}" />
          </div>
          <div class="field">
            <label for="proj-cats">Default Contextual Categories (id:Label,...)</label>
            <input id="proj-cats" class="input" placeholder="idea:Idea,bug:Bug,route:Route / Hub,ux:Design / UX" value="${esc(
              selectedProj?.categories?.map((c) => `${c.id}:${c.label}`).join(",") || ""
            )}" />
          </div>
          <div class="field">
            <label for="proj-webhook">Optional Webhook URL (Slack / Discord / ntfy)</label>
            <input id="proj-webhook" class="input" placeholder="https://ntfy.sh/my-feedback-topic" value="${esc(selectedProj?.notifyConfig?.webhookUrl || "")}" />
          </div>
        </div>
        <div style="margin-top:14px;display:flex;gap:8px;align-items:center">
          <button class="btn btn-primary" type="submit">Save Project</button>
        </div>
      </form>
    </section>

    <section class="panel">
      <h2 class="panel-title">1-Line Embed Generator</h2>
      <p class="panel-sub">Drop into any static HTML page, GitHub Pages site, or React/Next.js app.</p>
      <div class="filters-bar">
        <label style="font-size:12.5px;font-weight:600">Project:</label>
        <select id="embed-project-select" class="select">
          ${
            state.projects.length
              ? state.projects
                  .map(
                    (p) =>
                      `<option value="${esc(p.id)}" ${state.embedProjectId === p.id ? "selected" : ""}>${esc(p.name)} (${esc(p.id)})</option>`
                  )
                  .join("")
              : `<option value="${esc(state.embedProjectId)}">${esc(state.embedProjectId)}</option>`
          }
        </select>
      </div>

      <div style="display:grid;gap:14px">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <strong style="font-size:13px">Static HTML / Any Website (&lt;script&gt; tag)</strong>
            <button id="copy-script-snippet" class="btn btn-sm" type="button">Copy HTML</button>
          </div>
          <pre class="code-block"><code>${esc(scriptSnippet)}</code></pre>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <strong style="font-size:13px">React / Next.js Wrapper</strong>
            <button id="copy-react-snippet" class="btn btn-sm" type="button">Copy JSX</button>
          </div>
          <pre class="code-block"><code>${esc(reactSnippet)}</code></pre>
        </div>
      </div>
    </section>

    <section class="panel">
      <h2 class="panel-title">Recent Notification Delivery Log</h2>
      <p class="panel-sub">Tracks GitHub Actions Gmail dispatches, Cloudflare Emails, webhooks, and GitHub Issues.</p>
      ${
        !state.recentNotifications.length
          ? `<div class="empty-state">No outbound notifications dispatched yet.</div>`
          : `<table class="table">
              <thead><tr><th>Time</th><th>Project</th><th>Channel</th><th>Status</th><th>Details</th></tr></thead>
              <tbody>
                ${state.recentNotifications
                  .map(
                    (n) => `
                    <tr>
                      <td>${esc(relTime(n.createdAt))}</td>
                      <td><code>${esc(n.projectId)}</code></td>
                      <td>${esc(n.channel)}</td>
                      <td><span class="badge ${n.status === "sent" ? "badge--sage" : "badge--accent"}">${esc(n.status)}</span></td>
                      <td style="font-size:12px;color:var(--ink-muted)">${esc(n.error || "Delivered")}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>`
      }
    </section>
  `;
}

function renderPulseChart(series) {
  if (!series || series.length === 0) {
    return `<div class="empty-state">No visit data recorded for this window yet.</div>`;
  }
  const maxDay = Math.max(1, ...series.map((d) => d.visits));
  const w = 720;
  const h = 210;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const step = plotW / series.length;
  const barW = Math.max(4, Math.min(20, step * 0.65));

  const bars = series
    .map((pt, i) => {
      const cx = padL + i * step + step / 2;
      const visitH = (pt.visits / maxDay) * plotH;
      const goodH = (pt.goodVisits / maxDay) * plotH;
      const yVisit = padT + plotH - visitH;
      const yGood = padT + plotH - goodH;
      const labelEvery = series.length > 20 ? 5 : series.length > 10 ? 2 : 1;
      const showLabel = i % labelEvery === 0 || i === series.length - 1;
      return `
        <g>
          <title>${pt.date}: ${pt.visits} visits · ${pt.explorers} explorers · ${pt.goodVisits} good (2m+) · ${pt.retained} retained</title>
          ${visitH > 0 ? `<rect x="${(cx - barW / 2).toFixed(1)}" y="${yVisit.toFixed(1)}" width="${barW.toFixed(1)}" height="${visitH.toFixed(1)}" rx="2" fill="var(--border-strong)" />` : ""}
          ${goodH > 0 ? `<rect x="${(cx - barW / 2).toFixed(1)}" y="${yGood.toFixed(1)}" width="${barW.toFixed(1)}" height="${goodH.toFixed(1)}" rx="2" fill="var(--sage)" />` : ""}
          ${showLabel ? `<text x="${cx.toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10.5" fill="var(--ink-muted)">${pt.date.slice(5)}</text>` : ""}
        </g>
      `;
    })
    .join("");

  return `
    <div class="chart-wrap">
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:${w}px;height:auto;display:block">
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="var(--border-strong)" />
        <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${padT + 4}" text-anchor="end" font-size="10.5" fill="var(--ink-muted)">${maxDay}</text>
        <text x="${padL - 8}" y="${padT + plotH + 3}" text-anchor="end" font-size="10.5" fill="var(--ink-muted)">0</text>
        ${bars}
      </svg>
      <div class="meta-line" style="margin-top:6px">
        <span><strong style="color:var(--ink-muted)">■</strong> All visits</span>
        <span><strong style="color:var(--sage)">■</strong> Good visits (2m+ active)</span>
      </div>
    </div>
  `;
}

function fmtTopList(items) {
  if (!items || items.length === 0) return "—";
  return items.map((i) => `${i.name} (${i.count})`).join(", ");
}

function renderPulseTab() {
  const p = state.pulse;
  const totals = p?.totals || { visits: 0, explorers: 0, goodVisits: 0, retained: 0 };
  return `
    <div class="filters-bar">
      <select id="pulse-project" class="select">
        <option value="">All projects</option>
        ${state.projects
          .map(
            (proj) =>
              `<option value="${esc(proj.id)}" ${state.filters.projectId === proj.id ? "selected" : ""}>${esc(proj.name)}</option>`
          )
          .join("")}
      </select>
      <select id="pulse-days" class="select">
        <option value="7" ${state.filters.days === 7 ? "selected" : ""}>Last 7 days</option>
        <option value="30" ${state.filters.days === 30 ? "selected" : ""}>Last 30 days</option>
        <option value="90" ${state.filters.days === 90 ? "selected" : ""}>Last 90 days</option>
      </select>
      <span style="font-size:12px;color:var(--ink-muted)">Privacy-first · zero cookies/IPs · append <code>?me=1</code> on any site to exclude yourself</span>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Visits</div>
        <div class="kpi-value">${totals.visits}</div>
        <div class="kpi-sub">All non-bot sessions (${state.filters.days}d)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Explorers</div>
        <div class="kpi-value">${totals.explorers}</div>
        <div class="kpi-sub">Interacted with ≥2 controls/scroll</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Good Visits (2m+)</div>
        <div class="kpi-value" style="color:var(--accent)">${totals.goodVisits}</div>
        <div class="kpi-sub">Active ≥2 min on visible tab</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Retained (2m+ ×2)</div>
        <div class="kpi-value" style="color:var(--sage)">${totals.retained}</div>
        <div class="kpi-sub">Returned ≥30m later for 2nd+ good session</div>
      </div>
    </div>

    <section class="panel">
      <h2 class="panel-title">Daily Visits &amp; GoodVisits Trend</h2>
      <p class="panel-sub">Hover any bar to inspect daily funnel counts across your selected projects.</p>
      ${renderPulseChart(p?.series || [])}
    </section>

    <section class="panel">
      <h2 class="panel-title">Funnel by Project</h2>
      <p class="panel-sub">Unified GoodVisits breakdown across every site running Select2Feedback.</p>
      ${
        !p?.byProject?.length
          ? `<div class="empty-state">No visits recorded yet. Visits from your live sites appear automatically (localhost and <code>?me=1</code> visits are excluded).</div>`
          : `<table class="table">
              <thead>
                <tr><th>Project</th><th>Visits</th><th>Explorers</th><th>Good (2m+)</th><th>Retained</th><th>Top Referrers</th><th>Countries</th></tr>
              </thead>
              <tbody>
                ${p.byProject
                  .map(
                    (row) => `
                    <tr>
                      <td><strong>${esc(row.projectId)}</strong></td>
                      <td>${row.visits}</td>
                      <td>${row.explorers}</td>
                      <td><span class="badge badge--accent">${row.goodVisits}</span></td>
                      <td><span class="badge badge--sage">${row.retained}</span></td>
                      <td style="font-size:12px;color:var(--ink-secondary)">${esc(fmtTopList(row.topReferrers))}</td>
                      <td style="font-size:12px;color:var(--ink-secondary)">${esc(fmtTopList(row.topCountries))}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>`
      }
    </section>
  `;
}

function render() {
  document.querySelectorAll(".nav-tab").forEach((el) => {
    el.classList.toggle("nav-tab--on", el.getAttribute("data-tab") === state.tab);
  });

  const banner = document.getElementById("status-banner");
  banner.innerHTML = state.error
    ? `<div class="panel" style="border-color:var(--accent);color:var(--accent)"><strong>Connection error:</strong> ${esc(state.error)}</div>`
    : "";

  const root = document.getElementById("app-root");
  if (!state.apiUrl) {
    root.innerHTML = `<div class="empty-state">Enter your Select2Feedback Cloudflare Worker URL in the header and click <strong>Connect</strong>.</div>`;
    return;
  }

  if (state.tab === "inbox") root.innerHTML = renderInbox();
  else if (state.tab === "pulse") root.innerHTML = renderPulseTab();
  else if (state.tab === "analytics") root.innerHTML = renderAnalytics();
  else root.innerHTML = renderProjects();

  wireEvents();
}

function wireEvents() {
  // Pulse tab filter listeners
  document.getElementById("pulse-project")?.addEventListener("change", (e) => {
    state.filters.projectId = e.target.value;
    void refreshAll();
  });
  document.getElementById("pulse-days")?.addEventListener("change", (e) => {
    state.filters.days = Number(e.target.value) || 30;
    void refreshAll();
  });

  // Inbox filter listeners
  document.getElementById("filter-project")?.addEventListener("change", (e) => {
    state.filters.projectId = e.target.value;
    void refreshAll();
  });
  document.getElementById("filter-status")?.addEventListener("change", (e) => {
    state.filters.status = e.target.value;
    void refreshAll();
  });
  document.getElementById("filter-anchor")?.addEventListener("change", (e) => {
    state.filters.anchorType = e.target.value;
    void refreshAll();
  });
  document.getElementById("filter-sentiment")?.addEventListener("change", (e) => {
    state.filters.sentiment = e.target.value;
    void refreshAll();
  });
  document.getElementById("filter-q")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      state.filters.q = e.target.value;
      void refreshAll();
    }
  });
  document.getElementById("export-md-btn")?.addEventListener("click", async () => {
    try {
      const qs = new URLSearchParams({
        ...(state.filters.projectId ? { project: state.filters.projectId } : {}),
        status: state.filters.status,
      });
      const md = await api(`/api/reports/markdown?${qs.toString()}`, {
        headers: { Accept: "text/markdown" },
      });
      await navigator.clipboard.writeText(md);
      showToast("Copied Markdown report to clipboard");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Export failed");
    }
  });

  // Pin card actions
  document.querySelectorAll("[data-copy-ai]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pin = state.pins.find((p) => p.id === btn.getAttribute("data-copy-ai"));
      if (!pin) return;
      await navigator.clipboard.writeText(formatPinMarkdown(pin));
      showToast("Copied AI agent Markdown brief");
    });
  });

  document.querySelectorAll("[data-toggle-status]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pin = state.pins.find((p) => p.id === btn.getAttribute("data-toggle-status"));
      if (!pin) return;
      const next = pin.status === "open" ? "resolved" : "open";
      try {
        await api(`/api/pins/${encodeURIComponent(pin.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: next }),
        });
        showToast(next === "resolved" ? "Marked resolved" : "Reopened pin");
        void refreshAll();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Update failed");
      }
    });
  });

  document.querySelectorAll("[data-delete-pin]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-delete-pin");
      if (!id) return;
      try {
        await api(`/api/pins/${encodeURIComponent(id)}`, { method: "DELETE" });
        showToast("Feedback deleted");
        void refreshAll();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Delete failed");
      }
    });
  });

  document.querySelectorAll("[data-gh-issue]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-gh-issue");
      if (!id) return;
      try {
        const res = await api(`/api/pins/${encodeURIComponent(id)}/github-issue`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        showToast(`Created GitHub Issue #${res.issueNumber}`);
        void refreshAll();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not create GitHub issue");
      }
    });
  });

  document.querySelectorAll(".reply-inline-form").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const pinId = form.getAttribute("data-reply-pin");
      const input = form.querySelector("input[name='replyBody']");
      const body = input?.value?.trim();
      if (!pinId || !body) return;
      try {
        await api(`/api/pins/${encodeURIComponent(pinId)}/replies`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body, author: "Maintainer" }),
        });
        showToast("Reply posted");
        void refreshAll();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Reply failed");
      }
    });
  });

  // Analytics filters
  document.getElementById("analytics-project")?.addEventListener("change", (e) => {
    state.filters.projectId = e.target.value;
    void refreshAll();
  });
  document.getElementById("analytics-days")?.addEventListener("change", (e) => {
    state.filters.days = Number(e.target.value) || 30;
    void refreshAll();
  });

  // Projects form & embed generator
  document.getElementById("embed-project-select")?.addEventListener("change", (e) => {
    state.embedProjectId = e.target.value;
    render();
  });

  document.getElementById("project-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("proj-id").value.trim();
    const name = document.getElementById("proj-name").value.trim();
    const origins = document
      .getElementById("proj-origins")
      .value.split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const githubRepo = document.getElementById("proj-gh").value.trim();
    const rawCats = document.getElementById("proj-cats").value.trim();
    const webhookUrl = document.getElementById("proj-webhook").value.trim();

    const categories = rawCats
      ? rawCats
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => {
            const [cid, ...rest] = p.split(":");
            const label = rest.join(":").trim() || cid.trim();
            return { id: cid.trim().toLowerCase(), label };
          })
      : undefined;

    try {
      await api("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          name,
          allowedOrigins: origins,
          githubRepo: githubRepo || undefined,
          categories,
          notifyConfig: {
            emailEnabled: true,
            githubDispatch: true,
            webhookUrl: webhookUrl || undefined,
          },
        }),
      });
      state.embedProjectId = id;
      showToast(`Saved project "${name}"`);
      void refreshAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save project");
    }
  });

  document.getElementById("copy-script-snippet")?.addEventListener("click", async () => {
    const code = document.querySelectorAll(".code-block code")[0]?.textContent || "";
    await navigator.clipboard.writeText(code);
    showToast("Copied 1-line HTML embed");
  });

  document.getElementById("copy-react-snippet")?.addEventListener("click", async () => {
    const code = document.querySelectorAll(".code-block code")[1]?.textContent || "";
    await navigator.clipboard.writeText(code);
    showToast("Copied React JSX snippet");
  });
}

// Bootstrap top bar controls
document.getElementById("api-url-input").value = state.apiUrl;
document.getElementById("admin-token-input").value = state.adminToken;

document.getElementById("connect-btn").addEventListener("click", () => {
  state.apiUrl = document.getElementById("api-url-input").value.trim();
  state.adminToken = document.getElementById("admin-token-input").value.trim();
  localStorage.setItem(STORAGE_API_KEY, state.apiUrl);
  localStorage.setItem(STORAGE_TOKEN_KEY, state.adminToken);
  void refreshAll();
});

document.querySelectorAll(".nav-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.tab = btn.getAttribute("data-tab") || "inbox";
    render();
  });
});

const savedTheme =
  localStorage.getItem(STORAGE_THEME_KEY) ||
  (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
applyTheme(savedTheme);

document.getElementById("theme-toggle-btn").addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  applyTheme(cur === "dark" ? "light" : "dark");
});

void refreshAll();
