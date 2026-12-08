import {
  formatPinForAIAgent,
  formatProjectReportMarkdown,
  Select2FeedbackClient,
} from "@select2feedback/core";
import type { FeedbackStatus } from "@select2feedback/core";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export const MCP_TOOLS = [
  {
    name: "list_feedback_pins",
    description:
      "List visual and text-selection feedback pins from Select2Feedback. Filter by projectId, status ('open' | 'resolved' | 'all'), pageUrl, category, or search query.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID (e.g. 'corridor-flights')" },
        status: {
          type: "string",
          enum: ["open", "resolved", "all"],
          description: "Filter by pin status (default: 'open')",
        },
        pageUrl: { type: "string", description: "Optional page URL path filter" },
        category: { type: "string", description: "Optional category ID filter" },
        q: { type: "string", description: "Optional full-text search query" },
        limit: { type: "number", description: "Maximum pins to return (default: 50)" },
      },
    },
  },
  {
    name: "get_feedback_pin",
    description:
      "Fetch full details of a single feedback pin formatted as an AI-ready Markdown brief (including selector, quoted text, custom context, and threaded replies).",
    inputSchema: {
      type: "object",
      required: ["pinId"],
      properties: {
        pinId: { type: "string", description: "Feedback pin ID" },
        projectId: { type: "string", description: "Optional project ID" },
      },
    },
  },
  {
    name: "resolve_feedback_pin",
    description:
      "Mark a feedback pin as 'resolved' (or 'open' to reopen it), optionally posting a maintainer reply explaining what changed.",
    inputSchema: {
      type: "object",
      required: ["pinId"],
      properties: {
        pinId: { type: "string", description: "Feedback pin ID" },
        status: {
          type: "string",
          enum: ["resolved", "open"],
          description: "Target status (default: 'resolved')",
        },
        reply: {
          type: "string",
          description: "Optional reply to post on the pin thread (e.g. commit/fix explanation)",
        },
        author: { type: "string", description: "Author name for optional reply (default: 'Maintainer')" },
      },
    },
  },
  {
    name: "reply_to_feedback_pin",
    description: "Add a threaded reply to an existing Select2Feedback pin.",
    inputSchema: {
      type: "object",
      required: ["pinId", "body"],
      properties: {
        pinId: { type: "string", description: "Feedback pin ID" },
        body: { type: "string", description: "Reply text" },
        author: { type: "string", description: "Author name (default: 'Maintainer')" },
      },
    },
  },
  {
    name: "get_helpfulness_stats",
    description:
      "Retrieve thumbs-up / thumbs-down helpfulness scores and daily trends over time for a project or across all projects.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID" },
        pageUrl: { type: "string", description: "Optional page URL path" },
        days: { type: "number", description: "Lookback window in days (default: 30)" },
      },
    },
  },
  {
    name: "promote_pin_to_github_issue",
    description:
      "Create a tracked GitHub Issue from a feedback pin and attach the issue URL back to the pin.",
    inputSchema: {
      type: "object",
      required: ["pinId"],
      properties: {
        pinId: { type: "string", description: "Feedback pin ID" },
        repo: {
          type: "string",
          description: "Optional GitHub repo in 'owner/repo' format (uses project default if omitted)",
        },
        labels: {
          type: "array",
          items: { type: "string" },
          description: "Optional extra GitHub issue labels",
        },
      },
    },
  },
] as const;

export class Select2FeedbackMcpServer {
  private client: Select2FeedbackClient;
  private defaultProject?: string;

  constructor(options: {
    apiBase: string;
    adminToken?: string;
    defaultProject?: string;
    fetchImpl?: typeof fetch;
  }) {
    this.client = new Select2FeedbackClient({
      apiBase: options.apiBase,
      adminToken: options.adminToken,
      fetchImpl: options.fetchImpl,
    });
    this.defaultProject = options.defaultProject;
  }

  async handleMessage(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    // Notifications have no id and expect no response
    if (msg.method === "notifications/initialized" || msg.id === undefined) {
      return null;
    }

    const id = msg.id ?? null;

    try {
      if (msg.method === "initialize") {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: {
              name: "select2feedback-mcp",
              version: "1.0.0",
            },
          },
        };
      }

      if (msg.method === "ping") {
        return { jsonrpc: "2.0", id, result: {} };
      }

      if (msg.method === "tools/list") {
        return {
          jsonrpc: "2.0",
          id,
          result: { tools: MCP_TOOLS },
        };
      }

      if (msg.method === "tools/call") {
        const params = msg.params ?? {};
        const name = String(params.name ?? "");
        const args = (params.arguments as Record<string, unknown> | undefined) ?? {};
        const text = await this.executeTool(name, args);
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text }],
          },
        };
      }

      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${msg.method}` },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : "Tool execution failed",
            },
          ],
        },
      };
    }
  }

  private async executeTool(name: string, args: Record<string, unknown>): Promise<string> {
    switch (name) {
      case "list_feedback_pins": {
        const projectId =
          typeof args.projectId === "string" && args.projectId.trim()
            ? args.projectId.trim()
            : this.defaultProject;
        const status =
          args.status === "open" || args.status === "resolved" || args.status === "all"
            ? (args.status as FeedbackStatus | "all")
            : "open";
        const pins = await this.client.listPins({
          projectId,
          status,
          pageUrl: typeof args.pageUrl === "string" ? args.pageUrl : undefined,
          category: typeof args.category === "string" ? args.category : undefined,
          q: typeof args.q === "string" ? args.q : undefined,
          limit: typeof args.limit === "number" ? args.limit : 50,
        });
        return formatProjectReportMarkdown({
          title: projectId ? `${projectId} — Feedback Pins (${status})` : `Feedback Pins (${status})`,
          pins,
        });
      }

      case "get_feedback_pin": {
        const pinId = String(args.pinId ?? "").trim();
        if (!pinId) throw new Error("pinId is required.");
        const projectId =
          typeof args.projectId === "string" ? args.projectId.trim() : this.defaultProject;
        const pins = await this.client.listPins({ projectId, status: "all", limit: 200 });
        const pin = pins.find((p) => p.id === pinId);
        if (!pin) throw new Error(`Pin '${pinId}' not found.`);
        return formatPinForAIAgent(pin);
      }

      case "resolve_feedback_pin": {
        const pinId = String(args.pinId ?? "").trim();
        if (!pinId) throw new Error("pinId is required.");
        const status: FeedbackStatus = args.status === "open" ? "open" : "resolved";
        if (typeof args.reply === "string" && args.reply.trim()) {
          await this.client.addReply(pinId, {
            body: args.reply.trim(),
            author: typeof args.author === "string" ? args.author : "Maintainer",
          });
        }
        const updated = await this.client.updatePin(pinId, { status });
        return `Pin \`${updated.id}\` is now **${updated.status}**.\n\n${formatPinForAIAgent(updated)}`;
      }

      case "reply_to_feedback_pin": {
        const pinId = String(args.pinId ?? "").trim();
        const body = String(args.body ?? "").trim();
        if (!pinId || !body) throw new Error("pinId and body are required.");
        const reply = await this.client.addReply(pinId, {
          body,
          author: typeof args.author === "string" ? args.author : "Maintainer",
        });
        return `Posted reply \`${reply.id}\` by ${reply.author}: "${reply.body}"`;
      }

      case "get_helpfulness_stats": {
        const projectId =
          typeof args.projectId === "string" && args.projectId.trim()
            ? args.projectId.trim()
            : this.defaultProject;
        const days = typeof args.days === "number" ? args.days : 30;
        const summary = await this.client.getRatingsSummary({
          projectId,
          pageUrl: typeof args.pageUrl === "string" ? args.pageUrl : undefined,
          days,
        });
        return JSON.stringify(summary, null, 2);
      }

      case "promote_pin_to_github_issue": {
        const pinId = String(args.pinId ?? "").trim();
        if (!pinId) throw new Error("pinId is required.");
        const result = await this.client.promoteToGitHubIssue(pinId, {
          repo: typeof args.repo === "string" ? args.repo : undefined,
          labels: Array.isArray(args.labels) ? args.labels.map(String) : undefined,
        });
        return `Created GitHub Issue #${result.issueNumber}: ${result.issueUrl}`;
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }
}
