import {
  DEFAULT_CATEGORIES,
  formatProjectReportMarkdown,
  normalizeCategories,
} from "@select2feedback/core";
import type {
  FeedbackAnchor,
  FeedbackSentiment,
  FeedbackStatus,
  ProjectConfig,
  PulseEventKind,
} from "@select2feedback/core";
import type { Env } from "./env.js";
import {
  checkRateLimit,
  clampNum,
  cleanProjectId,
  cleanText,
  deletePin,
  ensureProjectExists,
  getPinById,
  getProject,
  getPulseSummary,
  getRatingsSummary,
  insertPin,
  insertRating,
  insertReply,
  listPins,
  listProjects,
  listRecentNotifications,
  markPinsNotified,
  parseOriginsList,
  recordPulseVisit,
  updatePin,
  upsertProject,
  upvotePin,
} from "./db.js";
import { createGitHubIssueForPin, dispatchNewFeedbackNotifications } from "./reports.js";

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function getClientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "local"
  );
}

function extractAdminToken(request: Request): string | null {
  const auth = request.headers.get("Authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const alt = request.headers.get("X-Admin-Token");
  return alt ? alt.trim() : null;
}

function isAdminAuthorized(request: Request, env: Env): boolean {
  const expected = env.ADMIN_TOKEN?.trim();
  if (!expected) {
    // No ADMIN_TOKEN configured (local dev / open personal mode)
    return true;
  }
  const provided = extractAdminToken(request);
  return Boolean(provided && provided === expected);
}

function isOriginAllowed(
  origin: string | null,
  env: Env,
  project?: ProjectConfig | null
): boolean {
  if (!origin) return true;
  const globalOrigins = parseOriginsList(env.ALLOWED_ORIGINS);
  const projectOrigins = project?.allowedOrigins ?? [];
  const combined = [...globalOrigins, ...projectOrigins];
  if (combined.length === 0 || combined.includes("*")) return true;
  return combined.includes(origin);
}

function corsHeaders(request: Request, env: Env, project?: ProjectConfig | null): Record<string, string> {
  const origin = request.headers.get("Origin");
  const allowOrigin =
    origin && isOriginAllowed(origin, env, project)
      ? origin
      : parseOriginsList(env.ALLOWED_ORIGINS).includes("*") || !env.ALLOWED_ORIGINS
      ? "*"
      : parseOriginsList(env.ALLOWED_ORIGINS)[0] || "*";

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Token",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  request: Request,
  env: Env,
  project?: ProjectConfig | null
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(request, env, project),
    },
  });
}

function sanitizeAnchor(raw: Record<string, unknown> | undefined): FeedbackAnchor {
  const r = raw ?? {};
  const rawType = r.type;
  const type: FeedbackAnchor["type"] =
    rawType === "element" || rawType === "text" ? rawType : "page";

  const rawQuote = r.textQuote as Record<string, unknown> | undefined;
  const exact = rawQuote ? cleanText(rawQuote.exact, 320) : "";
  const textQuote = exact
    ? {
        exact,
        prefix: cleanText(rawQuote?.prefix, 80) || undefined,
        suffix: cleanText(rawQuote?.suffix, 80) || undefined,
      }
    : undefined;

  return {
    type,
    selector: cleanText(r.selector, 280) || undefined,
    regionLabel: cleanText(r.regionLabel, 140) || "Page",
    elementSnippet: cleanText(r.elementSnippet, 160) || undefined,
    textQuote,
    relX: r.relX !== undefined ? clampNum(r.relX, 0, 1, 0.5) : undefined,
    relY: r.relY !== undefined ? clampNum(r.relY, 0, 1, 0.5) : undefined,
    docXPercent: clampNum(r.docXPercent, 0, 100, 50),
    docY: Math.round(clampNum(r.docY, 0, 100000, 120)),
    viewportWidth: Math.round(clampNum(r.viewportWidth, 200, 8000, 1280)),
    viewportHeight: Math.round(clampNum(r.viewportHeight, 200, 8000, 800)),
  };
}

function sanitizeContext(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 16) break;
    const key = cleanText(k, 48);
    if (!key || v === undefined || v === null || v === "") continue;
    out[key] = cleanText(String(v), 160);
    count += 1;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export async function handleRequest(
  request: Request,
  env: Env,
  ctx?: ExecutionContext
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (request.method === "OPTIONS") {
    const projectId = cleanProjectId(url.searchParams.get("project"));
    const project = projectId ? await getProject(env.DB, projectId) : null;
    return new Response(null, { status: 204, headers: corsHeaders(request, env, project) });
  }

  // Health check
  if (request.method === "GET" && (path === "/" || path === "/health")) {
    return jsonResponse(
      {
        ok: true,
        service: "select2feedback-api",
        adminProtected: Boolean(env.ADMIN_TOKEN?.trim()),
      },
      200,
      request,
      env
    );
  }

  // Public project config (contextual categories, name)
  if (request.method === "GET" && path === "/api/config") {
    const projectId = cleanProjectId(url.searchParams.get("project"));
    if (!projectId) {
      return jsonResponse({ ok: false, error: "Query param 'project' is required." }, 400, request, env);
    }
    const project = await getProject(env.DB, projectId);
    return jsonResponse(
      {
        ok: true,
        project: project
          ? {
              id: project.id,
              name: project.name,
              categories: project.categories ?? DEFAULT_CATEGORIES,
              githubRepo: project.githubRepo,
            }
          : null,
      },
      200,
      request,
      env,
      project
    );
  }

  // List & create pins
  if (path === "/api/pins") {
    if (request.method === "GET") {
      const projectId = cleanProjectId(url.searchParams.get("project")) || undefined;
      const project = projectId ? await getProject(env.DB, projectId) : null;

      // Listing across all projects requires admin authorization when ADMIN_TOKEN is set
      if (!projectId && !isAdminAuthorized(request, env)) {
        return jsonResponse({ ok: false, error: "Admin token required for multi-project listing." }, 401, request, env);
      }

      const rawStatus = url.searchParams.get("status") || "all";
      const status: FeedbackStatus | "all" =
        rawStatus === "open" || rawStatus === "resolved" ? rawStatus : "all";

      const pins = await listPins(env.DB, {
        projectId,
        pageUrl: url.searchParams.get("pageUrl") || undefined,
        status,
        category: cleanText(url.searchParams.get("category"), 40) || undefined,
        anchorType: cleanText(url.searchParams.get("anchorType"), 20) || undefined,
        sentiment: cleanText(url.searchParams.get("sentiment"), 10) || undefined,
        q: cleanText(url.searchParams.get("q"), 100) || undefined,
        unnotifiedOnly: url.searchParams.get("unnotified") === "1",
        limit: Number(url.searchParams.get("limit") || 200),
      });

      return jsonResponse({ ok: true, pins }, 200, request, env, project);
    }

    if (request.method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400, request, env);
      }

      const projectId = cleanProjectId(body.projectId ?? body.project);
      if (!projectId) {
        return jsonResponse({ ok: false, error: "Valid projectId is required." }, 400, request, env);
      }

      let project = await getProject(env.DB, projectId);
      const autoCreate = env.AUTO_CREATE_PROJECTS !== "false";
      if (!project) {
        if (!autoCreate) {
          return jsonResponse({ ok: false, error: "Unknown projectId." }, 404, request, env);
        }
        project = await ensureProjectExists(env.DB, projectId, env.ALLOWED_ORIGINS || "*");
      }

      const origin = request.headers.get("Origin");
      if (origin && !isOriginAllowed(origin, env, project)) {
        return jsonResponse({ ok: false, error: "Origin not allowed for this project." }, 403, request, env, project);
      }

      const ipHash = await sha256Hex(getClientIp(request));
      const rl = await checkRateLimit(env.DB, ipHash, "create_pin", 30);
      if (!rl.allowed) {
        return jsonResponse({ ok: false, error: "Rate limit exceeded. Please try again later." }, 429, request, env, project);
      }

      const comment = cleanText(body.comment, 2000);
      if (!comment) {
        return jsonResponse({ ok: false, error: "Please write a feedback comment before posting." }, 400, request, env, project);
      }

      const author = cleanText(body.author, 60) || "Anonymous";
      const category = cleanProjectId(body.category) || "idea";
      const categoryLabel = cleanText(body.categoryLabel, 48) || undefined;
      const sentiment: FeedbackSentiment | undefined =
        body.sentiment === "up" || body.sentiment === "down" ? body.sentiment : undefined;
      const pageUrl = cleanText(body.pageUrl, 300) || "/";
      const anchor = sanitizeAnchor(body.anchor as Record<string, unknown> | undefined);
      const context = sanitizeContext(body.context);
      const theme: "light" | "dark" = body.theme === "dark" ? "dark" : "light";

      const pin = await insertPin(env.DB, {
        projectId,
        pageUrl,
        author,
        category,
        categoryLabel,
        sentiment,
        comment,
        anchor,
        context,
        theme,
        voterHash: ipHash.slice(0, 16),
      });

      const notifyPromise = dispatchNewFeedbackNotifications(env, pin, project);
      if (ctx) {
        ctx.waitUntil(notifyPromise);
      } else {
        await notifyPromise;
      }

      return jsonResponse({ ok: true, pin }, 201, request, env, project);
    }
  }

  // Pin item routes: /api/pins/:id[/replies|/upvote|/github-issue]
  const pinMatch = path.match(/^\/api\/pins\/([^/]+)(?:\/([^/]+))?$/);
  if (pinMatch) {
    const pinId = decodeURIComponent(pinMatch[1]);
    const subAction = pinMatch[2];

    if (!subAction && request.method === "GET") {
      const pin = await getPinById(env.DB, pinId);
      if (!pin) return jsonResponse({ ok: false, error: "Feedback pin not found." }, 404, request, env);
      const project = await getProject(env.DB, pin.projectId);
      return jsonResponse({ ok: true, pin }, 200, request, env, project);
    }

    if (!subAction && request.method === "PATCH") {
      if (!isAdminAuthorized(request, env)) {
        return jsonResponse({ ok: false, error: "Admin token required to update pins." }, 401, request, env);
      }
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400, request, env);
      }

      const nextStatus =
        body.status === "open" || body.status === "resolved" ? body.status : undefined;
      const nextCategory = body.category ? cleanProjectId(body.category) : undefined;
      const nextCategoryLabel = body.categoryLabel ? cleanText(body.categoryLabel, 48) : undefined;

      const updated = await updatePin(env.DB, pinId, {
        status: nextStatus,
        category: nextCategory,
        categoryLabel: nextCategoryLabel,
      });
      if (!updated) {
        return jsonResponse({ ok: false, error: "Feedback pin not found." }, 404, request, env);
      }
      const project = await getProject(env.DB, updated.projectId);
      return jsonResponse({ ok: true, pin: updated }, 200, request, env, project);
    }

    if (!subAction && request.method === "DELETE") {
      if (!isAdminAuthorized(request, env)) {
        return jsonResponse({ ok: false, error: "Admin token required to delete pins." }, 401, request, env);
      }
      const deleted = await deletePin(env.DB, pinId);
      if (!deleted) {
        return jsonResponse({ ok: false, error: "Feedback pin not found." }, 404, request, env);
      }
      return jsonResponse({ ok: true }, 200, request, env);
    }

    if (subAction === "replies" && request.method === "POST") {
      const pin = await getPinById(env.DB, pinId);
      if (!pin) return jsonResponse({ ok: false, error: "Feedback pin not found." }, 404, request, env);
      const project = await getProject(env.DB, pin.projectId);

      const ipHash = await sha256Hex(getClientIp(request));
      const rl = await checkRateLimit(env.DB, ipHash, "create_reply", 40);
      if (!rl.allowed) {
        return jsonResponse({ ok: false, error: "Rate limit exceeded." }, 429, request, env, project);
      }

      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400, request, env, project);
      }

      const replyText = cleanText(body.body ?? body.comment, 1200);
      if (!replyText) {
        return jsonResponse({ ok: false, error: "Reply body is required." }, 400, request, env, project);
      }

      const hasValidAdminToken = Boolean(env.ADMIN_TOKEN?.trim()) && isAdminAuthorized(request, env);
      const reply = await insertReply(env.DB, {
        pinId: pin.id,
        projectId: pin.projectId,
        author: cleanText(body.author, 60) || (hasValidAdminToken ? "Maintainer" : "Anonymous"),
        body: replyText,
        isAdmin: hasValidAdminToken,
      });

      return jsonResponse({ ok: true, reply }, 201, request, env, project);
    }

    if (subAction === "upvote" && request.method === "POST") {
      const ipHash = await sha256Hex(getClientIp(request));
      const rl = await checkRateLimit(env.DB, ipHash, "upvote_pin", 60);
      if (!rl.allowed) {
        return jsonResponse({ ok: false, error: "Rate limit exceeded." }, 429, request, env);
      }
      const updated = await upvotePin(env.DB, pinId);
      if (!updated) {
        return jsonResponse({ ok: false, error: "Feedback pin not found." }, 404, request, env);
      }
      const project = await getProject(env.DB, updated.projectId);
      return jsonResponse({ ok: true, pin: updated }, 200, request, env, project);
    }

    if (subAction === "github-issue" && request.method === "POST") {
      if (!isAdminAuthorized(request, env)) {
        return jsonResponse({ ok: false, error: "Admin token required." }, 401, request, env);
      }
      const pin = await getPinById(env.DB, pinId);
      if (!pin) return jsonResponse({ ok: false, error: "Feedback pin not found." }, 404, request, env);
      const project = await getProject(env.DB, pin.projectId);

      let body: Record<string, unknown> = {};
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        // empty body allowed
      }
      const repoOverride = cleanText(body.repo, 140) || undefined;
      const labels = Array.isArray(body.labels)
        ? body.labels.map((l) => cleanText(l, 40)).filter(Boolean)
        : undefined;

      try {
        const result = await createGitHubIssueForPin(env, pin, project, repoOverride, labels);
        return jsonResponse({ ok: true, ...result }, 201, request, env, project);
      } catch (err) {
        return jsonResponse(
          { ok: false, error: err instanceof Error ? err.message : "Failed to create GitHub issue" },
          400,
          request,
          env,
          project
        );
      }
    }
  }

  // Helpfulness ratings
  if (path === "/api/ratings" && request.method === "POST") {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400, request, env);
    }

    const projectId = cleanProjectId(body.projectId ?? body.project);
    const value: FeedbackSentiment | null =
      body.value === "up" || body.value === "down" ? body.value : null;
    if (!projectId || !value) {
      return jsonResponse({ ok: false, error: "Valid projectId and value ('up' | 'down') required." }, 400, request, env);
    }

    let project = await getProject(env.DB, projectId);
    if (!project) {
      if (env.AUTO_CREATE_PROJECTS === "false") {
        return jsonResponse({ ok: false, error: "Unknown projectId." }, 404, request, env);
      }
      project = await ensureProjectExists(env.DB, projectId, env.ALLOWED_ORIGINS || "*");
    }

    const ipHash = await sha256Hex(getClientIp(request));
    const rl = await checkRateLimit(env.DB, ipHash, "create_rating", 60);
    if (!rl.allowed) {
      return jsonResponse({ ok: false, error: "Rate limit exceeded." }, 429, request, env, project);
    }

    const rating = await insertRating(env.DB, {
      projectId,
      pageUrl: cleanText(body.pageUrl, 300) || "/",
      regionLabel: cleanText(body.regionLabel, 140) || undefined,
      value,
      pinId: cleanText(body.pinId, 80) || undefined,
      voterHash: ipHash.slice(0, 16),
    });

    return jsonResponse({ ok: true, rating }, 201, request, env, project);
  }

  if (path === "/api/ratings/summary" && request.method === "GET") {
    const projectId = cleanProjectId(url.searchParams.get("project")) || undefined;
    const project = projectId ? await getProject(env.DB, projectId) : null;
    const summary = await getRatingsSummary(env.DB, {
      projectId,
      pageUrl: url.searchParams.get("pageUrl") || undefined,
      days: Number(url.searchParams.get("days") || 30),
    });
    return jsonResponse({ ok: true, summary }, 200, request, env, project);
  }

  // Privacy-first GoodVisits Pulse endpoints (zero IP storage, zero cookies)
  if (path === "/api/pulse" && request.method === "POST") {
    const botRe =
      /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|discordbot|headlesschrome|lighthouse|pagespeed|curl|wget|python-requests|go-http-client|uptime|pingdom|datadog/i;
    const ua = request.headers.get("User-Agent") || "";
    if (!ua || botRe.test(ua)) {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    let body: Record<string, unknown>;
    try {
      const rawText = await request.text();
      if (!rawText || rawText.length > 2048) {
        return jsonResponse({ ok: false, error: "Invalid payload size." }, 400, request, env);
      }
      body = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400, request, env);
    }

    const projectId = cleanProjectId(body.projectId ?? body.app);
    const vid = cleanText(body.vid, 64);
    const rawEvent = String(body.event ?? "");
    const validEvents: PulseEventKind[] = ["visit", "explorer", "good_visit", "retained"];
    if (
      !projectId ||
      !/^[a-zA-Z0-9_-]{8,64}$/.test(vid) ||
      !validEvents.includes(rawEvent as PulseEventKind)
    ) {
      return jsonResponse({ ok: false, error: "Invalid pulse event." }, 400, request, env);
    }

    const project = await getProject(env.DB, projectId);
    const origin = request.headers.get("Origin");
    if (origin && !isOriginAllowed(origin, env, project)) {
      return jsonResponse({ ok: false, error: "Origin not allowed." }, 403, request, env, project);
    }

    const rawRef = cleanText(body.referrer, 64).toLowerCase().replace(/^www\./, "");
    const referrer =
      !rawRef || rawRef === "chaverick.github.io"
        ? "direct"
        : /^[a-z0-9.-]+$/.test(rawRef)
        ? rawRef
        : "other";
    const device: "desktop" | "mobile" = body.device === "mobile" ? "mobile" : "desktop";
    const cfCountry = ((request as Request & { cf?: { country?: string } }).cf?.country ?? "unknown");
    const country = /^[A-Z]{2}$/.test(cfCountry) ? cfCountry : "unknown";
    const activeSec = Math.round(clampNum(body.activeSec, 0, 86400, 0));

    await recordPulseVisit(env.DB, {
      projectId,
      visitId: vid,
      pageUrl: cleanText(body.pageUrl, 240) || "/",
      event: rawEvent as PulseEventKind,
      referrer,
      country,
      device,
      activeSec,
      timeZone: env.REPORT_TIMEZONE || "America/Los_Angeles",
    });

    return new Response(null, { status: 204, headers: corsHeaders(request, env, project) });
  }

  if (path === "/api/pulse/summary" && request.method === "GET") {
    const projectId = cleanProjectId(url.searchParams.get("project")) || undefined;
    const project = projectId ? await getProject(env.DB, projectId) : null;
    const days = clampNum(url.searchParams.get("days"), 1, 365, 30);
    const summary = await getPulseSummary(env.DB, {
      projectId,
      days,
      timeZone: env.REPORT_TIMEZONE || "America/Los_Angeles",
    });
    return jsonResponse({ ok: true, summary }, 200, request, env, project);
  }

  // Reports endpoints (Markdown report + pending email report sync for GitHub Actions Gmail script)
  if (path === "/api/reports/markdown" && request.method === "GET") {
    if (!isAdminAuthorized(request, env)) {
      return jsonResponse({ ok: false, error: "Admin token required." }, 401, request, env);
    }
    const projectId = cleanProjectId(url.searchParams.get("project")) || undefined;
    const project = projectId ? await getProject(env.DB, projectId) : null;
    const rawStatus = url.searchParams.get("status") || "open";
    const status: FeedbackStatus | "all" =
      rawStatus === "open" || rawStatus === "resolved" ? rawStatus : "all";
    const days = clampNum(url.searchParams.get("days"), 1, 365, 30);

    const [pins, helpfulness] = await Promise.all([
      listPins(env.DB, { projectId, status, limit: 200 }),
      getRatingsSummary(env.DB, { projectId, days }),
    ]);

    const origin = project?.allowedOrigins?.find((o) => o.startsWith("http"));
    const md = formatProjectReportMarkdown({
      title: project ? `${project.name} — Feedback Report` : "Select2Feedback — All Projects Report",
      pins,
      helpfulness,
      pageOrigin: origin,
    });

    return new Response(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Cache-Control": "no-store",
        ...corsHeaders(request, env, project),
      },
    });
  }

  if (path === "/api/reports/pending" && request.method === "GET") {
    if (!isAdminAuthorized(request, env)) {
      return jsonResponse({ ok: false, error: "Admin token required." }, 401, request, env);
    }
    const projectId = cleanProjectId(url.searchParams.get("project")) || undefined;
    const includeNotified = url.searchParams.get("all") === "1";
    const days = clampNum(url.searchParams.get("days"), 1, 90, 30);

    const [pins, projects, helpfulness, pulse] = await Promise.all([
      listPins(env.DB, {
        projectId,
        unnotifiedOnly: !includeNotified,
        limit: 100,
      }),
      listProjects(env.DB),
      getRatingsSummary(env.DB, { projectId, days }),
      getPulseSummary(env.DB, {
        projectId,
        days: 7,
        timeZone: env.REPORT_TIMEZONE || "America/Los_Angeles",
      }),
    ]);

    return jsonResponse(
      {
        ok: true,
        generatedAt: new Date().toISOString(),
        dashboardUrl: env.DASHBOARD_URL || null,
        pins,
        projects,
        helpfulness,
        pulse,
      },
      200,
      request,
      env
    );
  }

  if (path === "/api/reports/mark-notified" && request.method === "POST") {
    if (!isAdminAuthorized(request, env)) {
      return jsonResponse({ ok: false, error: "Admin token required." }, 401, request, env);
    }
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400, request, env);
    }
    const pinIds = Array.isArray(body.pinIds)
      ? body.pinIds.map((id) => cleanText(id, 80)).filter(Boolean)
      : [];
    const updated = await markPinsNotified(env.DB, pinIds);
    return jsonResponse({ ok: true, updated }, 200, request, env);
  }

  // Self-serve project registry
  if (path === "/api/projects") {
    if (!isAdminAuthorized(request, env)) {
      return jsonResponse({ ok: false, error: "Admin token required." }, 401, request, env);
    }

    if (request.method === "GET") {
      const [projects, recentNotifications] = await Promise.all([
        listProjects(env.DB),
        listRecentNotifications(env.DB, 30),
      ]);
      return jsonResponse(
        {
          ok: true,
          projects,
          recentNotifications,
          adminProtected: Boolean(env.ADMIN_TOKEN?.trim()),
        },
        200,
        request,
        env
      );
    }

    if (request.method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400, request, env);
      }

      const id = cleanProjectId(body.id);
      const name = cleanText(body.name, 80) || id;
      if (!id) {
        return jsonResponse({ ok: false, error: "Valid project id required (letters, numbers, hyphens)." }, 400, request, env);
      }

      const allowedOrigins = Array.isArray(body.allowedOrigins)
        ? body.allowedOrigins.map((o) => cleanText(o, 200)).filter(Boolean)
        : parseOriginsList(typeof body.allowedOrigins === "string" ? body.allowedOrigins : "*");
      const categories = normalizeCategories(body.categories);
      const rawNotify = body.notifyConfig as Record<string, unknown> | undefined;
      const notifyConfig = rawNotify
        ? {
            emailEnabled: rawNotify.emailEnabled !== false,
            emailTo: cleanText(rawNotify.emailTo, 160) || undefined,
            webhookUrl: cleanText(rawNotify.webhookUrl, 400) || undefined,
            githubDispatch: rawNotify.githubDispatch !== false,
            autoCreateGithubIssue: Boolean(rawNotify.autoCreateGithubIssue),
          }
        : undefined;

      const project = await upsertProject(env.DB, {
        id,
        name,
        allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : ["*"],
        categories: categories.length > 0 ? categories : undefined,
        notifyConfig,
        githubRepo: cleanText(body.githubRepo, 140) || undefined,
      });

      return jsonResponse({ ok: true, project }, 200, request, env, project);
    }
  }

  return jsonResponse({ ok: false, error: "Not found." }, 404, request, env);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await handleRequest(request, env, ctx);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: err instanceof Error ? err.message : "Internal server error" },
        500,
        request,
        env
      );
    }
  },
};
