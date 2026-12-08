import { describe, expect, it } from "vitest";
import { Select2FeedbackMcpServer } from "../server.js";

describe("Select2FeedbackMcpServer", () => {
  it("handles initialize and lists all 6 MCP tools", async () => {
    const server = new Select2FeedbackMcpServer({
      apiBase: "https://example.workers.dev",
      fetchImpl: async () => new Response(JSON.stringify({ ok: true, pins: [] }), {
        headers: { "Content-Type": "application/json" },
      }),
    });

    const initRes = await server.handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(initRes?.result).toMatchObject({
      serverInfo: { name: "select2feedback-mcp" },
    });

    const listRes = await server.handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = (listRes?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      "list_feedback_pins",
      "get_feedback_pin",
      "resolve_feedback_pin",
      "reply_to_feedback_pin",
      "get_helpfulness_stats",
      "promote_pin_to_github_issue",
    ]);
  });

  it("executes list_feedback_pins and formats AI markdown", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          ok: true,
          pins: [
            {
              id: "pin-1",
              projectId: "corridor-flights",
              pageUrl: "/",
              author: "Tester",
              category: "bug",
              comment: "Price badge overlaps on narrow screens",
              status: "open",
              anchor: {
                type: "element",
                selector: ".price-badge",
                regionLabel: "Flight Card",
                docXPercent: 50,
                docY: 200,
                viewportWidth: 390,
                viewportHeight: 844,
              },
              upvotes: 1,
              replies: [],
              createdAt: "2026-12-08T12:00:00.000Z",
              updatedAt: "2026-12-08T12:00:00.000Z",
            },
          ],
        }),
        { headers: { "Content-Type": "application/json" } }
      );

    const server = new Select2FeedbackMcpServer({
      apiBase: "https://example.workers.dev",
      defaultProject: "corridor-flights",
      fetchImpl: mockFetch,
    });

    const res = await server.handleMessage({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "list_feedback_pins", arguments: { status: "open" } },
    });

    const content = (res?.result as { content: Array<{ text: string }> }).content[0].text;
    expect(content).toContain("Price badge overlaps on narrow screens");
    expect(content).toContain(".price-badge");
  });
});
