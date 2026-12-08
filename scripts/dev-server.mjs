#!/usr/bin/env node
/**
 * Zero-config local full-stack dev server for Select2Feedback.
 * Serves:
 *   - /demo/        -> apps/demo/index.html
 *   - /dashboard/   -> apps/dashboard/index.html
 *   - /dist/*       -> packages/widget/dist/*
 *   - /api/*        -> Actual Cloudflare Worker handler backed by Node 22 SQLite!
 */

import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";

// Allow importing TypeScript worker directly via tsx when run with `npx tsx scripts/dev-server.mjs`
// or compiled JS if available.
const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const port = Number(process.env.PORT || 4173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function createLocalD1(dbPath) {
  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec("PRAGMA foreign_keys = ON;");
  const migration1 = readFileSync(resolve(root, "worker/migrations/0001_init.sql"), "utf-8");
  const migration2 = readFileSync(resolve(root, "worker/migrations/0002_pulse_visits.sql"), "utf-8");
  sqlite.exec(migration1);
  sqlite.exec(migration2);

  // Seed sample project, pins, and 10-day helpfulness ratings if empty
  const existing = sqlite.prepare("SELECT COUNT(*) as c FROM projects").get();
  if (!existing || existing.c === 0) {
    const now = new Date();
    const iso = (daysAgo) => new Date(now.getTime() - daysAgo * 86400_000).toISOString();

    sqlite
      .prepare(
        `INSERT INTO projects (id, name, allowed_origins, categories_json, github_repo, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        "demo-sandbox",
        "Demo Sandbox",
        `http://localhost:${port},http://127.0.0.1:${port}`,
        JSON.stringify([
          { id: "idea", label: "Idea", tone: "neutral" },
          { id: "bug", label: "Bug", tone: "accent" },
          { id: "ux", label: "Design / UX", tone: "amber" },
          { id: "question", label: "Question", tone: "sage" },
        ]),
        "Chaverick/Select2Feedback",
        iso(10)
      );

    sqlite
      .prepare(
        `INSERT INTO projects (id, name, allowed_origins, categories_json, github_repo, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        "corridor-flights",
        "Corridor Flights",
        "https://chaverick.github.io,http://localhost:3000",
        JSON.stringify([
          { id: "idea", label: "Idea", tone: "neutral" },
          { id: "bug", label: "Bug", tone: "accent" },
          { id: "route", label: "Route / Hub", tone: "sage" },
          { id: "ux", label: "Design / UX", tone: "amber" },
        ]),
        "Chaverick/corridor-flights",
        iso(10)
      );

    sqlite
      .prepare(
        `INSERT INTO pins (
          id, project_id, page_url, author, category, category_label, sentiment, comment,
          status, anchor_type, anchor_json, context_json, theme, upvotes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, 'light', 2, ?, ?)`
      )
      .run(
        "demo-pin-text-1",
        "demo-sandbox",
        "/demo/",
        "Armaan",
        "clarity",
        "Typo / Clarity",
        "down",
        "We should clarify that baggage rules vary on Air India vs United basic economy.",
        "text",
        JSON.stringify({
          type: "text",
          selector: "#editorial-guide",
          regionLabel: "Fare Policy Guide · “All nonstop fares include one carry-on”",
          textQuote: {
            exact: "All nonstop fares include one carry-on bag",
            prefix: "",
            suffix: "and personal item",
          },
          relX: 0.35,
          relY: 0.6,
          docXPercent: 40,
          docY: 420,
          viewportWidth: 1280,
          viewportHeight: 800,
        }),
        JSON.stringify({ route: "SFO → BOM", cabin: "Economy" }),
        iso(2),
        iso(2)
      );

    sqlite
      .prepare(
        `INSERT INTO pins (
          id, project_id, page_url, author, category, category_label, sentiment, comment,
          status, anchor_type, anchor_json, context_json, theme, upvotes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, 'light', 1, ?, ?)`
      )
      .run(
        "demo-pin-el-2",
        "demo-sandbox",
        "/demo/",
        "Maya",
        "route",
        "Route / Hub",
        "up",
        "Love seeing nonstop duration right next to the price!",
        "element",
        JSON.stringify({
          type: "element",
          selector: "#row-sfo-bom",
          regionLabel: "Flight Corridor Table · SFO → BOM",
          elementSnippet: "SFO → BOM Air India Nonstop · 16h 10m $1,148",
          relX: 0.72,
          relY: 0.5,
          docXPercent: 60,
          docY: 640,
          viewportWidth: 1280,
          viewportHeight: 800,
        }),
        JSON.stringify({ route: "SFO → BOM", cabin: "Economy" }),
        iso(1),
        iso(1)
      );

    // Seed 10 days of realistic helpfulness ratings for the analytics trend chart
    const sampleVotes = [
      [9, 4, 1],
      [8, 3, 0],
      [7, 5, 2],
      [6, 6, 1],
      [5, 4, 1],
      [4, 7, 1],
      [3, 5, 0],
      [2, 6, 2],
      [1, 8, 1],
      [0, 5, 1],
    ];
    const insertRating = sqlite.prepare(
      `INSERT INTO ratings (id, project_id, page_url, value, created_at) VALUES (?, ?, ?, ?, ?)`
    );
    for (const [daysAgo, ups, downs] of sampleVotes) {
      for (let i = 0; i < ups; i++) {
        insertRating.run(`seed-up-${daysAgo}-${i}`, "demo-sandbox", "/demo/", "up", iso(daysAgo));
      }
      for (let i = 0; i < downs; i++) {
        insertRating.run(`seed-dn-${daysAgo}-${i}`, "demo-sandbox", "/demo/", "down", iso(daysAgo));
      }
    }
  }

  const makeStmt = (sql, params = []) => ({
    bind(...nextParams) {
      return makeStmt(sql, nextParams);
    },
    async first() {
      const row = sqlite.prepare(sql).get(...params);
      return row ?? null;
    },
    async all() {
      const rows = sqlite.prepare(sql).all(...params);
      return { results: rows, success: true };
    },
    async run() {
      const info = sqlite.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(info.changes ?? 0) } };
    },
  });

  return {
    prepare(sql) {
      return makeStmt(sql);
    },
  };
}

async function start() {
  const { handleRequest } = await import("../worker/src/index.ts");
  const db = createLocalD1(":memory:");
  const env = {
    DB: db,
    ALLOWED_ORIGINS: "*",
    AUTO_CREATE_PROJECTS: "true",
    DASHBOARD_URL: `http://localhost:${port}/dashboard/`,
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://localhost:${port}`);

    if (url.pathname === "/" || url.pathname === "") {
      res.writeHead(302, { Location: "/demo/" });
      res.end();
      return;
    }

    // Route /api/* and /health directly through the real Cloudflare Worker handler!
    if (url.pathname.startsWith("/api/") || url.pathname === "/health") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
      const webReq = new Request(url.toString(), {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
      });
      const webRes = await handleRequest(webReq, env);
      res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.end(buf);
      return;
    }

    // Serve static files for /demo/, /dashboard/, and /dist/
    let filePath = null;
    if (url.pathname.startsWith("/demo")) {
      const rel = url.pathname.replace(/^\/demo\/?/, "") || "index.html";
      filePath = resolve(root, "apps/demo", rel);
    } else if (url.pathname.startsWith("/dashboard")) {
      const rel = url.pathname.replace(/^\/dashboard\/?/, "") || "index.html";
      filePath = resolve(root, "apps/dashboard", rel);
    } else if (url.pathname.startsWith("/dist/")) {
      const rel = url.pathname.replace(/^\/dist\//, "");
      filePath = resolve(root, "packages/widget/dist", rel);
    }

    if (filePath && existsSync(filePath)) {
      const ext = extname(filePath);
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      res.end(readFileSync(filePath));
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`Select2Feedback local dev server running:`);
    console.log(`  Demo:      http://localhost:${port}/demo/`);
    console.log(`  Dashboard: http://localhost:${port}/dashboard/`);
    console.log(`  API:       http://localhost:${port}/api/pins?project=demo-sandbox`);
  });
}

void start();
