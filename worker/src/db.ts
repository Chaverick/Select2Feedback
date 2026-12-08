import type {
  FeedbackAnchor,
  FeedbackCategoryOption,
  FeedbackPin,
  FeedbackReply,
  FeedbackSentiment,
  FeedbackStatus,
  HelpfulnessPageBreakdown,
  HelpfulnessRating,
  HelpfulnessSeriesPoint,
  HelpfulnessSummary,
  NotificationLogRecord,
  ProjectConfig,
  ProjectNotifyConfig,
  PulseEventKind,
  PulsePageBreakdown,
  PulseProjectBreakdown,
  PulseSeriesPoint,
  PulseSummary,
} from "@select2feedback/core";
import { normalizeCategories } from "@select2feedback/core";

export function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== "string") return "";
  return val.replace(/\r\n/g, "\n").trim().slice(0, maxLen);
}

export function cleanProjectId(val: unknown): string {
  if (typeof val !== "string") return "";
  return val
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  if (val === null || val === undefined || val === "") return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function parseOriginsList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    const arr = safeJsonParse<unknown[]>(trimmed, []);
    return arr.map((s) => String(s).trim()).filter(Boolean);
  }
  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

interface ProjectRow {
  id: string;
  name: string;
  allowed_origins: string;
  categories_json: string | null;
  notify_config_json: string | null;
  github_repo: string | null;
  created_at: string;
}

interface PinRow {
  id: string;
  project_id: string;
  page_url: string;
  author: string;
  category: string;
  category_label: string | null;
  sentiment: FeedbackSentiment | null;
  comment: string;
  status: FeedbackStatus;
  anchor_type: "element" | "text" | "page";
  anchor_json: string;
  context_json: string | null;
  theme: "light" | "dark" | null;
  upvotes: number;
  github_issue_url: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  notified_at: string | null;
}

interface ReplyRow {
  id: string;
  pin_id: string;
  project_id: string;
  author: string;
  body: string;
  is_admin: number;
  created_at: string;
}

function mapProjectRow(row: ProjectRow): ProjectConfig {
  const rawCats = safeJsonParse<unknown>(row.categories_json, []);
  const categories = normalizeCategories(rawCats);
  return {
    id: row.id,
    name: row.name,
    allowedOrigins: parseOriginsList(row.allowed_origins),
    categories: categories.length > 0 ? categories : undefined,
    notifyConfig: safeJsonParse<ProjectNotifyConfig | undefined>(
      row.notify_config_json,
      undefined
    ),
    githubRepo: row.github_repo || undefined,
    createdAt: row.created_at,
  };
}

function mapReplyRow(row: ReplyRow): FeedbackReply {
  return {
    id: row.id,
    pinId: row.pin_id,
    projectId: row.project_id,
    author: row.author,
    body: row.body,
    isAdmin: Boolean(row.is_admin),
    createdAt: row.created_at,
  };
}

function mapPinRow(row: PinRow, replies: FeedbackReply[]): FeedbackPin {
  const anchor = safeJsonParse<FeedbackAnchor>(row.anchor_json, {
    type: row.anchor_type,
    regionLabel: "Page",
    docXPercent: 50,
    docY: 120,
    viewportWidth: 1280,
    viewportHeight: 800,
  });
  const context = safeJsonParse<Record<string, string> | undefined>(row.context_json, undefined);
  return {
    id: row.id,
    projectId: row.project_id,
    pageUrl: row.page_url,
    author: row.author,
    category: row.category,
    categoryLabel: row.category_label || undefined,
    sentiment: row.sentiment || undefined,
    comment: row.comment,
    status: row.status,
    anchor,
    context,
    theme: row.theme || "light",
    upvotes: Number(row.upvotes) || 0,
    githubIssueUrl: row.github_issue_url || undefined,
    replies,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at || undefined,
    notifiedAt: row.notified_at || undefined,
  };
}

export async function getProject(db: D1Database, projectId: string): Promise<ProjectConfig | null> {
  const row = await db
    .prepare("SELECT * FROM projects WHERE id = ?")
    .bind(projectId)
    .first<ProjectRow>();
  return row ? mapProjectRow(row) : null;
}

export async function listProjects(db: D1Database): Promise<ProjectConfig[]> {
  const { results } = await db
    .prepare("SELECT * FROM projects ORDER BY created_at DESC")
    .all<ProjectRow>();
  return (results ?? []).map(mapProjectRow);
}

export async function ensureProjectExists(
  db: D1Database,
  projectId: string,
  defaultOrigins: string
): Promise<ProjectConfig> {
  const existing = await getProject(db, projectId);
  if (existing) return existing;

  const now = new Date().toISOString();
  const displayName = projectId
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

  await db
    .prepare(
      `INSERT OR IGNORE INTO projects (id, name, allowed_origins, created_at)
       VALUES (?, ?, ?, ?)`
    )
    .bind(projectId, displayName || projectId, defaultOrigins || "*", now)
    .run();

  return (await getProject(db, projectId))!;
}

export async function upsertProject(
  db: D1Database,
  input: {
    id: string;
    name: string;
    allowedOrigins: string[];
    categories?: FeedbackCategoryOption[];
    notifyConfig?: ProjectNotifyConfig;
    githubRepo?: string;
  }
): Promise<ProjectConfig> {
  const now = new Date().toISOString();
  const originsStr = input.allowedOrigins.length > 0 ? input.allowedOrigins.join(",") : "*";
  const catsJson =
    input.categories && input.categories.length > 0 ? JSON.stringify(input.categories) : null;
  const notifyJson = input.notifyConfig ? JSON.stringify(input.notifyConfig) : null;
  const ghRepo = input.githubRepo ? cleanText(input.githubRepo, 140) : null;

  await db
    .prepare(
      `INSERT INTO projects (id, name, allowed_origins, categories_json, notify_config_json, github_repo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         allowed_origins = excluded.allowed_origins,
         categories_json = excluded.categories_json,
         notify_config_json = excluded.notify_config_json,
         github_repo = excluded.github_repo`
    )
    .bind(input.id, input.name, originsStr, catsJson, notifyJson, ghRepo, now)
    .run();

  return (await getProject(db, input.id))!;
}

export async function listPins(
  db: D1Database,
  filters: {
    projectId?: string;
    pageUrl?: string;
    status?: FeedbackStatus | "all";
    category?: string;
    anchorType?: string;
    sentiment?: string;
    q?: string;
    unnotifiedOnly?: boolean;
    limit?: number;
  }
): Promise<FeedbackPin[]> {
  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (filters.projectId) {
    clauses.push("project_id = ?");
    binds.push(filters.projectId);
  }
  if (filters.pageUrl) {
    clauses.push("page_url = ?");
    binds.push(filters.pageUrl);
  }
  if (filters.status && filters.status !== "all") {
    clauses.push("status = ?");
    binds.push(filters.status);
  }
  if (filters.category) {
    clauses.push("category = ?");
    binds.push(filters.category);
  }
  if (filters.anchorType) {
    clauses.push("anchor_type = ?");
    binds.push(filters.anchorType);
  }
  if (filters.sentiment) {
    clauses.push("sentiment = ?");
    binds.push(filters.sentiment);
  }
  if (filters.unnotifiedOnly) {
    clauses.push("notified_at IS NULL");
  }
  if (filters.q) {
    clauses.push("(comment LIKE ? OR author LIKE ? OR anchor_json LIKE ? OR page_url LIKE ?)");
    const like = `%${filters.q}%`;
    binds.push(like, like, like, like);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const limit = clampNum(filters.limit, 1, 500, 200);
  const sql = `SELECT * FROM pins ${where} ORDER BY created_at DESC LIMIT ?`;
  binds.push(limit);

  const { results: pinRows } = await db
    .prepare(sql)
    .bind(...binds)
    .all<PinRow>();

  const rows = pinRows ?? [];
  if (rows.length === 0) return [];

  const pinIds = rows.map((r) => r.id);
  const placeholders = pinIds.map(() => "?").join(",");
  const { results: replyRows } = await db
    .prepare(`SELECT * FROM replies WHERE pin_id IN (${placeholders}) ORDER BY created_at ASC`)
    .bind(...pinIds)
    .all<ReplyRow>();

  const repliesByPin = new Map<string, FeedbackReply[]>();
  for (const r of replyRows ?? []) {
    const list = repliesByPin.get(r.pin_id) ?? [];
    list.push(mapReplyRow(r));
    repliesByPin.set(r.pin_id, list);
  }

  return rows.map((row) => mapPinRow(row, repliesByPin.get(row.id) ?? []));
}

export async function getPinById(db: D1Database, id: string): Promise<FeedbackPin | null> {
  const row = await db.prepare("SELECT * FROM pins WHERE id = ?").bind(id).first<PinRow>();
  if (!row) return null;
  const { results: replyRows } = await db
    .prepare("SELECT * FROM replies WHERE pin_id = ? ORDER BY created_at ASC")
    .bind(id)
    .all<ReplyRow>();
  return mapPinRow(row, (replyRows ?? []).map(mapReplyRow));
}

export async function insertPin(
  db: D1Database,
  input: {
    projectId: string;
    pageUrl: string;
    author: string;
    category: string;
    categoryLabel?: string;
    sentiment?: FeedbackSentiment;
    comment: string;
    anchor: FeedbackAnchor;
    context?: Record<string, string>;
    theme: "light" | "dark";
    voterHash?: string;
  }
): Promise<FeedbackPin> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO pins (
        id, project_id, page_url, author, category, category_label, sentiment,
        comment, status, anchor_type, anchor_json, context_json, theme,
        upvotes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, 0, ?, ?)`
    )
    .bind(
      id,
      input.projectId,
      input.pageUrl,
      input.author,
      input.category,
      input.categoryLabel ?? null,
      input.sentiment ?? null,
      input.comment,
      input.anchor.type,
      JSON.stringify(input.anchor),
      input.context ? JSON.stringify(input.context) : null,
      input.theme,
      now,
      now
    )
    .run();

  // Also record a linked helpfulness rating when the user tagged thumbs up / thumbs down on the pin
  if (input.sentiment) {
    await insertRating(db, {
      projectId: input.projectId,
      pageUrl: input.pageUrl,
      regionLabel: input.anchor.regionLabel,
      value: input.sentiment,
      pinId: id,
      voterHash: input.voterHash,
    });
  }

  return (await getPinById(db, id))!;
}

export async function updatePin(
  db: D1Database,
  id: string,
  patch: {
    status?: FeedbackStatus;
    category?: string;
    categoryLabel?: string;
    githubIssueUrl?: string;
    notifiedAt?: string;
  }
): Promise<FeedbackPin | null> {
  const existing = await getPinById(db, id);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextStatus = patch.status ?? existing.status;
  const nextResolvedAt =
    patch.status === "resolved"
      ? now
      : patch.status === "open"
      ? null
      : existing.resolvedAt ?? null;
  const nextCat = patch.category ?? existing.category;
  const nextCatLabel = patch.categoryLabel ?? existing.categoryLabel ?? null;
  const nextGhUrl = patch.githubIssueUrl ?? existing.githubIssueUrl ?? null;
  const nextNotifiedAt = patch.notifiedAt ?? existing.notifiedAt ?? null;

  await db
    .prepare(
      `UPDATE pins
       SET status = ?, category = ?, category_label = ?, github_issue_url = ?,
           resolved_at = ?, notified_at = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(nextStatus, nextCat, nextCatLabel, nextGhUrl, nextResolvedAt, nextNotifiedAt, now, id)
    .run();

  return getPinById(db, id);
}

export async function markPinsNotified(db: D1Database, pinIds: string[]): Promise<number> {
  if (pinIds.length === 0) return 0;
  const now = new Date().toISOString();
  const placeholders = pinIds.map(() => "?").join(",");
  const res = await db
    .prepare(`UPDATE pins SET notified_at = ? WHERE id IN (${placeholders})`)
    .bind(now, ...pinIds)
    .run();
  return Number(res.meta?.changes ?? pinIds.length);
}

export async function deletePin(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare("DELETE FROM pins WHERE id = ?").bind(id).run();
  return Number(res.meta?.changes ?? 0) > 0;
}

export async function insertReply(
  db: D1Database,
  input: {
    pinId: string;
    projectId: string;
    author: string;
    body: string;
    isAdmin: boolean;
  }
): Promise<FeedbackReply> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO replies (id, pin_id, project_id, author, body, is_admin, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, input.pinId, input.projectId, input.author, input.body, input.isAdmin ? 1 : 0, now)
    .run();

  await db.prepare("UPDATE pins SET updated_at = ? WHERE id = ?").bind(now, input.pinId).run();

  return {
    id,
    pinId: input.pinId,
    projectId: input.projectId,
    author: input.author,
    body: input.body,
    isAdmin: input.isAdmin,
    createdAt: now,
  };
}

export async function upvotePin(db: D1Database, id: string): Promise<FeedbackPin | null> {
  const res = await db
    .prepare("UPDATE pins SET upvotes = upvotes + 1, updated_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), id)
    .run();
  if (Number(res.meta?.changes ?? 0) === 0) return null;
  return getPinById(db, id);
}

export async function insertRating(
  db: D1Database,
  input: {
    projectId: string;
    pageUrl: string;
    regionLabel?: string;
    value: FeedbackSentiment;
    pinId?: string;
    voterHash?: string;
  }
): Promise<HelpfulnessRating> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO ratings (id, project_id, page_url, region_label, value, pin_id, voter_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      input.projectId,
      input.pageUrl,
      input.regionLabel ?? null,
      input.value,
      input.pinId ?? null,
      input.voterHash ?? null,
      now
    )
    .run();

  return {
    id,
    projectId: input.projectId,
    pageUrl: input.pageUrl,
    regionLabel: input.regionLabel,
    value: input.value,
    pinId: input.pinId,
    createdAt: now,
  };
}

export async function getRatingsSummary(
  db: D1Database,
  options: { projectId?: string; pageUrl?: string; days?: number }
): Promise<HelpfulnessSummary> {
  const days = clampNum(options.days, 1, 365, 30);
  const since = new Date(Date.now() - days * 86400 * 1000).toISOString();

  const clauses: string[] = ["created_at >= ?"];
  const binds: unknown[] = [since];
  if (options.projectId) {
    clauses.push("project_id = ?");
    binds.push(options.projectId);
  }
  if (options.pageUrl) {
    clauses.push("page_url = ?");
    binds.push(options.pageUrl);
  }
  const where = `WHERE ${clauses.join(" AND ")}`;

  const { results } = await db
    .prepare(`SELECT project_id, page_url, value, created_at FROM ratings ${where} ORDER BY created_at ASC`)
    .bind(...binds)
    .all<{ project_id: string; page_url: string; value: FeedbackSentiment; created_at: string }>();

  let up = 0;
  let down = 0;
  const byDay = new Map<string, { up: number; down: number }>();
  const byPageMap = new Map<string, { projectId: string; pageUrl: string; up: number; down: number }>();

  for (const row of results ?? []) {
    const isUp = row.value === "up";
    if (isUp) up += 1;
    else down += 1;

    const dayKey = row.created_at.slice(0, 10);
    const dayBucket = byDay.get(dayKey) ?? { up: 0, down: 0 };
    if (isUp) dayBucket.up += 1;
    else dayBucket.down += 1;
    byDay.set(dayKey, dayBucket);

    const pageKey = `${row.project_id}::${row.page_url}`;
    const pageBucket = byPageMap.get(pageKey) ?? {
      projectId: row.project_id,
      pageUrl: row.page_url,
      up: 0,
      down: 0,
    };
    if (isUp) pageBucket.up += 1;
    else pageBucket.down += 1;
    byPageMap.set(pageKey, pageBucket);
  }

  // Fill daily time series so charts render smooth continuous days
  const series: HelpfulnessSeriesPoint[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400 * 1000);
    const key = d.toISOString().slice(0, 10);
    const b = byDay.get(key) ?? { up: 0, down: 0 };
    const total = b.up + b.down;
    series.push({
      date: key,
      up: b.up,
      down: b.down,
      total,
      scorePercent: total > 0 ? Math.round((b.up / total) * 100) : null,
    });
  }

  const byPage: HelpfulnessPageBreakdown[] = Array.from(byPageMap.values())
    .map((b) => {
      const total = b.up + b.down;
      return {
        projectId: b.projectId,
        pageUrl: b.pageUrl,
        up: b.up,
        down: b.down,
        total,
        scorePercent: total > 0 ? Math.round((b.up / total) * 100) : null,
      };
    })
    .sort((a, b) => b.total - a.total);

  const total = up + down;
  return {
    projectId: options.projectId ?? null,
    days,
    totals: {
      up,
      down,
      total,
      scorePercent: total > 0 ? Math.round((up / total) * 100) : null,
    },
    series,
    byPage,
  };
}

export async function logNotification(
  db: D1Database,
  entry: {
    projectId: string;
    pinId?: string;
    channel: NotificationLogRecord["channel"];
    status: NotificationLogRecord["status"];
    error?: string;
  }
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO notification_logs (id, project_id, pin_id, channel, status, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID(),
      entry.projectId,
      entry.pinId ?? null,
      entry.channel,
      entry.status,
      entry.error ? entry.error.slice(0, 400) : null,
      new Date().toISOString()
    )
    .run();
}

export async function listRecentNotifications(
  db: D1Database,
  limit = 30
): Promise<NotificationLogRecord[]> {
  const { results } = await db
    .prepare("SELECT * FROM notification_logs ORDER BY created_at DESC LIMIT ?")
    .bind(limit)
    .all<{
      id: string;
      project_id: string;
      pin_id: string | null;
      channel: NotificationLogRecord["channel"];
      status: NotificationLogRecord["status"];
      error: string | null;
      created_at: string;
    }>();

  return (results ?? []).map((r) => ({
    id: r.id,
    projectId: r.project_id,
    pinId: r.pin_id ?? undefined,
    channel: r.channel,
    status: r.status,
    error: r.error ?? undefined,
    createdAt: r.created_at,
  }));
}

export async function checkRateLimit(
  db: D1Database,
  ipHash: string,
  action: string,
  maxPerHour: number
): Promise<{ allowed: boolean; remaining: number }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const hourBucket = Math.floor(nowSec / 3600);
  const key = `${ipHash}:${action}:${hourBucket}`;
  const expiresAt = (hourBucket + 2) * 3600;

  const existing = await db
    .prepare("SELECT count FROM rate_limits WHERE bucket_key = ?")
    .bind(key)
    .first<{ count: number }>();

  const nextCount = (existing?.count ?? 0) + 1;
  if (nextCount > maxPerHour) {
    return { allowed: false, remaining: 0 };
  }

  await db
    .prepare(
      `INSERT INTO rate_limits (bucket_key, count, expires_at) VALUES (?, 1, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET count = count + 1`
    )
    .bind(key, expiresAt)
    .run();

  return { allowed: true, remaining: Math.max(0, maxPerHour - nextCount) };
}

export function formatDateInTimezone(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value ?? "2026";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export async function recordPulseVisit(
  db: D1Database,
  input: {
    projectId: string;
    visitId: string;
    pageUrl: string;
    event: PulseEventKind;
    referrer: string;
    country: string;
    device: "desktop" | "mobile";
    activeSec: number;
    timeZone: string;
  }
): Promise<void> {
  const nowMs = Date.now();
  const dayKey = formatDateInTimezone(new Date(nowMs), input.timeZone);
  const isExplorer = input.event === "explorer" ? 1 : 0;
  const isGood = input.event === "good_visit" || input.event === "retained" ? 1 : 0;
  const isRetained = input.event === "retained" ? 1 : 0;

  await db
    .prepare(
      `INSERT INTO visits (
         project_id, visit_id, page_url, day_key, started_at,
         referrer, country, device, is_explorer, is_good, is_retained, active_sec
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, visit_id) DO UPDATE SET
         is_explorer = MAX(visits.is_explorer, excluded.is_explorer),
         is_good = MAX(visits.is_good, excluded.is_good),
         is_retained = MAX(visits.is_retained, excluded.is_retained),
         active_sec = MAX(visits.active_sec, excluded.active_sec),
         referrer = CASE WHEN visits.referrer = 'direct' AND excluded.referrer != 'direct' THEN excluded.referrer ELSE visits.referrer END`
    )
    .bind(
      input.projectId,
      input.visitId,
      input.pageUrl,
      dayKey,
      nowMs,
      input.referrer,
      input.country,
      input.device,
      isExplorer,
      isGood,
      isRetained,
      input.activeSec
    )
    .run();
}

interface VisitRow {
  project_id: string;
  page_url: string;
  day_key: string;
  referrer: string;
  country: string;
  is_explorer: number;
  is_good: number;
  is_retained: number;
}

function summarizeProjectBuckets(rows: VisitRow[]): PulseProjectBreakdown[] {
  const map = new Map<
    string,
    {
      projectId: string;
      visits: number;
      explorers: number;
      goodVisits: number;
      retained: number;
      referrers: Map<string, number>;
      countries: Map<string, number>;
    }
  >();

  for (const r of rows) {
    const b = map.get(r.project_id) ?? {
      projectId: r.project_id,
      visits: 0,
      explorers: 0,
      goodVisits: 0,
      retained: 0,
      referrers: new Map<string, number>(),
      countries: new Map<string, number>(),
    };
    b.visits += 1;
    b.explorers += Number(r.is_explorer) || 0;
    b.goodVisits += Number(r.is_good) || 0;
    b.retained += Number(r.is_retained) || 0;
    b.referrers.set(r.referrer, (b.referrers.get(r.referrer) ?? 0) + 1);
    if (r.country && r.country !== "unknown") {
      b.countries.set(r.country, (b.countries.get(r.country) ?? 0) + 1);
    }
    map.set(r.project_id, b);
  }

  return Array.from(map.values())
    .map((b) => ({
      projectId: b.projectId,
      visits: b.visits,
      explorers: b.explorers,
      goodVisits: b.goodVisits,
      retained: b.retained,
      topReferrers: Array.from(b.referrers.entries())
        .sort((a, c) => c[1] - a[1])
        .slice(0, 5)
        .map(([name, count]) => ({ name, count })),
      topCountries: Array.from(b.countries.entries())
        .sort((a, c) => c[1] - a[1])
        .slice(0, 5)
        .map(([name, count]) => ({ name, count })),
    }))
    .sort((a, b) => b.goodVisits - a.goodVisits || b.visits - a.visits);
}

export async function getPulseSummary(
  db: D1Database,
  options: { projectId?: string; days?: number; timeZone?: string }
): Promise<PulseSummary> {
  const days = clampNum(options.days, 1, 365, 30);
  const tz = options.timeZone || "America/Los_Angeles";
  const todayKey = formatDateInTimezone(new Date(), tz);
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const startKey = shiftDateKey(todayKey, -(days - 1));

  const clauses = ["day_key >= ?"];
  const binds: unknown[] = [startKey];
  if (options.projectId) {
    clauses.push("project_id = ?");
    binds.push(options.projectId);
  }

  const { results } = await db
    .prepare(
      `SELECT project_id, page_url, day_key, referrer, country, is_explorer, is_good, is_retained
       FROM visits WHERE ${clauses.join(" AND ")}`
    )
    .bind(...binds)
    .all<VisitRow>();

  const rows = results ?? [];
  const totals = { visits: 0, explorers: 0, goodVisits: 0, retained: 0 };
  const byDay = new Map<string, PulseSeriesPoint>();
  const byPageMap = new Map<string, PulsePageBreakdown>();
  const yesterdayRows: VisitRow[] = [];

  for (const r of rows) {
    totals.visits += 1;
    totals.explorers += Number(r.is_explorer) || 0;
    totals.goodVisits += Number(r.is_good) || 0;
    totals.retained += Number(r.is_retained) || 0;

    if (r.day_key === yesterdayKey) {
      yesterdayRows.push(r);
    }

    const dayPt = byDay.get(r.day_key) ?? {
      date: r.day_key,
      visits: 0,
      explorers: 0,
      goodVisits: 0,
      retained: 0,
    };
    dayPt.visits += 1;
    dayPt.explorers += Number(r.is_explorer) || 0;
    dayPt.goodVisits += Number(r.is_good) || 0;
    dayPt.retained += Number(r.is_retained) || 0;
    byDay.set(r.day_key, dayPt);

    const pKey = `${r.project_id}::${r.page_url}`;
    const pBucket = byPageMap.get(pKey) ?? {
      projectId: r.project_id,
      pageUrl: r.page_url,
      visits: 0,
      explorers: 0,
      goodVisits: 0,
      retained: 0,
    };
    pBucket.visits += 1;
    pBucket.explorers += Number(r.is_explorer) || 0;
    pBucket.goodVisits += Number(r.is_good) || 0;
    pBucket.retained += Number(r.is_retained) || 0;
    byPageMap.set(pKey, pBucket);
  }

  const series: PulseSeriesPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const dk = shiftDateKey(todayKey, -i);
    series.push(
      byDay.get(dk) ?? { date: dk, visits: 0, explorers: 0, goodVisits: 0, retained: 0 }
    );
  }

  const yByProject = summarizeProjectBuckets(yesterdayRows);
  const yTotals = yesterdayRows.reduce(
    (acc, r) => ({
      visits: acc.visits + 1,
      explorers: acc.explorers + (Number(r.is_explorer) || 0),
      goodVisits: acc.goodVisits + (Number(r.is_good) || 0),
      retained: acc.retained + (Number(r.is_retained) || 0),
    }),
    { visits: 0, explorers: 0, goodVisits: 0, retained: 0 }
  );

  return {
    projectId: options.projectId ?? null,
    days,
    timezone: tz,
    totals,
    yesterday: {
      date: yesterdayKey,
      ...yTotals,
      byProject: yByProject,
    },
    series,
    byProject: summarizeProjectBuckets(rows),
    byPage: Array.from(byPageMap.values()).sort(
      (a, b) => b.goodVisits - a.goodVisits || b.visits - a.visits
    ),
  };
}

