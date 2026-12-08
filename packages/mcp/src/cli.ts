#!/usr/bin/env node
import readline from "node:readline";
import { Select2FeedbackMcpServer } from "./server.js";
import type { JsonRpcRequest } from "./server.js";

const apiBase = process.env.SELECT2FEEDBACK_API_URL || process.env.S2F_API_URL || "";
const adminToken = process.env.SELECT2FEEDBACK_ADMIN_TOKEN || process.env.S2F_ADMIN_TOKEN || "";
const defaultProject = process.env.SELECT2FEEDBACK_PROJECT || process.env.S2F_PROJECT || undefined;

if (!apiBase) {
  process.stderr.write(
    "Error: Set SELECT2FEEDBACK_API_URL (e.g. https://select2feedback-api.yourname.workers.dev) before running select2feedback-mcp.\n"
  );
  process.exit(1);
}

const server = new Select2FeedbackMcpServer({
  apiBase,
  adminToken: adminToken || undefined,
  defaultProject,
});

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const req = JSON.parse(trimmed) as JsonRpcRequest;
    const res = await server.handleMessage(req);
    if (res) {
      process.stdout.write(`${JSON.stringify(res)}\n`);
    }
  } catch (err) {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: err instanceof Error ? err.message : "Parse error",
        },
      })}\n`
    );
  }
});
