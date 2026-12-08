import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, beforeEach } from "vitest";
import { handleRequest } from "../index.js";
import type { Env } from "../env.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATION_SQL = [
  readFileSync(resolve(__dirname, "../../migrations/0001_init.sql"), "utf-8"),
  readFileSync(resolve(__dirname, "../../migrations/0002_pulse_visits.sql"), "utf-8"),
].join("\n");

/**
 * Lightweight Cloudflare D1 adapter backed by Node 22's real SQLite engine (`node:sqlite`),
 * running the exact production SQL migration.
 */
function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(MIGRATION_SQL);

  const makeStmt = (sql: string, params: unknown[] = []) => ({
    bind(...nextParams: unknown[]) {
      return makeStmt(sql, nextParams);
    },
    async first<T = Record<string, unknown>>(): Promise<T | null> {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...(params as never[]));
      return (row as T | undefined) ?? null;
    },
    async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }> {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...(params as never[]));
      return { results: rows as T[], success: true };
    },
    async run(): Promise<{ success: boolean; meta: { changes: number } }> {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...(params as never[]));
      return { success: true, meta: { changes: Number(info.changes ?? 0) } };
    },
  });

  return {
    prepare(sql: string) {
      return makeStmt(sql);
    },
  } as unknown as D1Database;
}

describe("Select2Feedback Cloudflare Worker API (SQLite D1 integration)", () => {
  let env: Env;

  beforeEach(() => {
    env = {
      DB: createTestD1(),
      ALLOWED_ORIGINS: "https://chaverick.github.io,http://localhost:4173",
      ADMIN_TOKEN: "secret-admin-token",
      AUTO_CREATE_PROJECTS: "true",
      DASHBOARD_URL: "https://chaverick.github.io/Select2Feedback/",
    };
  });

  async function req(
    path: string,
    init?: RequestInit & { origin?: string; admin?: boolean }
  ): Promise<{ status: number; json: any; text: string; headers: Headers }> {
    const headers = new Headers(init?.headers);
    if (init?.origin) headers.set("Origin", init.origin);
    if (init?.admin) headers.set("Authorization", `Bearer ${env.ADMIN_TOKEN}`);
    const response = await handleRequest(
      new Request(`https://api.example.com${path}`, { ...init, headers }),
      env
    );
    const text = await response.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json response (e.g. markdown)
    }
    return { status: response.status, json, text, headers: response.headers };
  }

  it("creates projects, posts element & text-selection pins, replies, upvotes, and enforces admin auth", async () => {
    // 1. Register project with custom contextual categories
    const projRes = await req("/api/projects", {
      method: "POST",
      admin: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "corridor-flights",
        name: "Corridor Flights",
        allowedOrigins: ["https://chaverick.github.io"],
        categories: [
          { id: "route", label: "Route / Hub", tone: "sage" },
          { id: "bug", label: "Bug", tone: "accent" },
        ],
        githubRepo: "Chaverick/corridor-flights",
      }),
    });
    expect(projRes.status).toBe(200);
    expect(projRes.json.project.categories).toHaveLength(2);

    // 2. Public config endpoint exposes categories
    const cfgRes = await req("/api/config?project=corridor-flights", {
      origin: "https://chaverick.github.io",
    });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.json.project.categories[0].id).toBe("route");
    expect(cfgRes.headers.get("Access-Control-Allow-Origin")).toBe("https://chaverick.github.io");

    // 3. Disallowed origin gets 403 on POST
    const badOrigin = await req("/api/pins", {
      method: "POST",
      origin: "https://evil.example.com",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: "corridor-flights",
        pageUrl: "/",
        category: "bug",
        comment: "Should be rejected",
        anchor: { type: "page", regionLabel: "Page", docXPercent: 50, docY: 100, viewportWidth: 1280, viewportHeight: 800 },
      }),
    });
    expect(badOrigin.status).toBe(403);

    // 4. Create a text-selection pin with sentiment='down' and custom app context
    const postRes = await req("/api/pins", {
      method: "POST",
      origin: "https://chaverick.github.io",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: "corridor-flights",
        pageUrl: "/corridor-flights/",
        author: "Armaan",
        category: "clarity",
        categoryLabel: "Typo / Clarity",
        sentiment: "down",
        comment: "Nonstop fare note is misleading.",
        anchor: {
          type: "text",
          selector: "#fare-notes",
          regionLabel: "Fare Notes · “all fares include”",
          textQuote: { exact: "all fares include", prefix: "Note:", suffix: "bags." },
          docXPercent: 40,
          docY: 500,
          viewportWidth: 1440,
          viewportHeight: 900,
        },
        context: { route: "SFO → BOM", date: "2026-12-20" },
      }),
    });
    expect(postRes.status).toBe(201);
    const pinId = postRes.json.pin.id;
    expect(postRes.json.pin.anchor.textQuote.exact).toBe("all fares include");
    expect(postRes.json.pin.sentiment).toBe("down");

    // 5. Public visitor can reply and upvote, but CANNOT resolve or delete without admin token
    const replyRes = await req(`/api/pins/${pinId}/replies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ author: "Visitor", body: "I noticed this too!" }),
    });
    expect(replyRes.status).toBe(201);
    expect(replyRes.json.reply.isAdmin).toBe(false);

    const upvoteRes = await req(`/api/pins/${pinId}/upvote`, { method: "POST" });
    expect(upvoteRes.status).toBe(200);
    expect(upvoteRes.json.pin.upvotes).toBe(1);

    const unauthPatch = await req(`/api/pins/${pinId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(unauthPatch.status).toBe(401);

    const unauthDel = await req(`/api/pins/${pinId}`, { method: "DELETE" });
    expect(unauthDel.status).toBe(401);

    // 6. Admin can reply (marked isAdmin=true) and resolve
    const adminReply = await req(`/api/pins/${pinId}/replies`, {
      method: "POST",
      admin: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "Fixed in latest deploy." }),
    });
    expect(adminReply.status).toBe(201);
    expect(adminReply.json.reply.isAdmin).toBe(true);

    const patchRes = await req(`/api/pins/${pinId}`, {
      method: "PATCH",
      admin: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.json.pin.status).toBe("resolved");
    expect(patchRes.json.pin.replies).toHaveLength(2);
  });

  it("tracks page & pin helpfulness ratings over time and generates pending/markdown reports", async () => {
    // 2 page-level thumbs up + 1 thumbs down
    await req("/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "still-rhythm", pageUrl: "/", value: "up" }),
    });
    await req("/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "still-rhythm", pageUrl: "/", value: "up" }),
    });
    // Also create a pin with sentiment='down' (should auto-record a rating too!)
    const pinRes = await req("/api/pins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: "still-rhythm",
        pageUrl: "/",
        author: "Alex",
        category: "ux",
        sentiment: "down",
        comment: "Audio alert volume slider is hard to spot on mobile.",
        anchor: { type: "element", selector: "#vol", regionLabel: "Settings", docXPercent: 50, docY: 300, viewportWidth: 390, viewportHeight: 844 },
      }),
    });
    expect(pinRes.status).toBe(201);

    const summaryRes = await req("/api/ratings/summary?project=still-rhythm&days=7");
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.json.summary.totals).toEqual({
      up: 2,
      down: 1,
      total: 3,
      scorePercent: 67,
    });
    expect(summaryRes.json.summary.series).toHaveLength(7);

    // Pending report includes the unnotified pin
    const pendingRes = await req("/api/reports/pending", { admin: true });
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.json.pins).toHaveLength(1);

    // Mark notified clears pending queue
    const markRes = await req("/api/reports/mark-notified", {
      method: "POST",
      admin: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinIds: [pinRes.json.pin.id] }),
    });
    expect(markRes.status).toBe(200);
    expect(markRes.json.updated).toBe(1);

    const pendingAfter = await req("/api/reports/pending", { admin: true });
    expect(pendingAfter.json.pins).toHaveLength(0);

    // Markdown report contains helpfulness score and pin details
    const mdRes = await req("/api/reports/markdown?project=still-rhythm&status=open", {
      admin: true,
    });
    expect(mdRes.status).toBe(200);
    expect(mdRes.text).toContain("67% helpful");
    expect(mdRes.text).toContain("Audio alert volume slider");
  });

  it("tracks privacy-first GoodVisits pulse funnel and exposes summary in reports", async () => {
    const vid = "visit_test_123456";
    // 1. Bot user-agent is silently ignored (204)
    const botRes = await req("/api/pulse", {
      method: "POST",
      headers: { "User-Agent": "Googlebot/2.1" },
      body: JSON.stringify({ projectId: "corridor-flights", vid: "bot_visit_9999", event: "visit" }),
    });
    expect(botRes.status).toBe(204);

    // 2. Real visitor progresses visit -> explorer -> good_visit
    for (const ev of ["visit", "explorer", "good_visit"]) {
      const r = await req("/api/pulse", {
        method: "POST",
        headers: { "User-Agent": "Mozilla/5.0 Chrome/130.0", "Content-Type": "text/plain" },
        body: JSON.stringify({
          projectId: "corridor-flights",
          pageUrl: "/corridor-flights/",
          vid,
          event: ev,
          referrer: "reddit.com",
          device: "desktop",
          activeSec: ev === "good_visit" ? 125 : 10,
        }),
      });
      expect(r.status).toBe(204);
    }

    const summaryRes = await req("/api/pulse/summary?project=corridor-flights&days=7");
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.json.summary.totals).toEqual({
      visits: 1,
      explorers: 1,
      goodVisits: 1,
      retained: 0,
    });
    expect(summaryRes.json.summary.byProject[0].topReferrers[0]).toEqual({
      name: "reddit.com",
      count: 1,
    });

    const pendingRes = await req("/api/reports/pending", { admin: true });
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.json.pulse.totals.goodVisits).toBe(1);
  });
});
