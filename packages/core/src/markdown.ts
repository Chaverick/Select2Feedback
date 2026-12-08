import type { FeedbackPin, HelpfulnessSummary } from "./types.js";
import { getCategoryLabel } from "./categories.js";

export function buildPinDeepLink(pin: FeedbackPin, origin?: string): string {
  const base = origin ? origin.replace(/\/+$/, "") : "";
  const path = pin.pageUrl.startsWith("http")
    ? pin.pageUrl
    : `${base}${pin.pageUrl.startsWith("/") ? "" : "/"}${pin.pageUrl}`;
  const clean = path.split("#")[0];
  return `${clean}#s2f=${encodeURIComponent(pin.id)}`;
}

/**
 * Generates a structured, copy-ready Markdown brief optimized for AI coding agents
 * (Claude, Cursor, Antigravity, Codex, etc.) and GitHub Issues.
 */
export function formatPinForAIAgent(pin: FeedbackPin, pageOrigin?: string): string {
  const categoryLabel = getCategoryLabel(pin.category, undefined, pin.categoryLabel);
  const sentimentBadge =
    pin.sentiment === "up"
      ? "👍 Positive"
      : pin.sentiment === "down"
      ? "👎 Needs improvement"
      : "—";
  const deepLink = buildPinDeepLink(pin, pageOrigin);

  const lines: string[] = [
    `### Feedback Pin — ${categoryLabel} (${pin.status})`,
    "",
    `- **Project:** \`${pin.projectId}\``,
    `- **Pin ID:** \`${pin.id}\``,
    `- **Page URL:** \`${pin.pageUrl}\``,
    `- **Deep Link:** ${deepLink}`,
    `- **Author:** ${pin.author} · ${pin.createdAt}`,
    `- **Sentiment:** ${sentimentBadge}${pin.upvotes > 0 ? ` · ${pin.upvotes} upvotes` : ""}`,
    `- **Anchor Type:** \`${pin.anchor.type}\``,
    `- **Region:** ${pin.anchor.regionLabel}`,
  ];

  if (pin.anchor.selector) {
    lines.push(`- **CSS Selector:** \`${pin.anchor.selector}\``);
  }
  lines.push(
    `- **Viewport:** ${pin.anchor.viewportWidth}×${pin.anchor.viewportHeight} (${pin.theme || "light"} mode)`
  );

  if (pin.anchor.textQuote?.exact) {
    lines.push("");
    lines.push("**Selected Text:**");
    const pre = pin.anchor.textQuote.prefix ? `…${pin.anchor.textQuote.prefix} ` : "";
    const suf = pin.anchor.textQuote.suffix ? ` ${pin.anchor.textQuote.suffix}…` : "";
    lines.push(`> ${pre}**${pin.anchor.textQuote.exact}**${suf}`);
  } else if (pin.anchor.elementSnippet) {
    lines.push(`- **Element Snippet:** "${pin.anchor.elementSnippet}"`);
  }

  if (pin.context && Object.keys(pin.context).length > 0) {
    lines.push("");
    lines.push("**App Context:**");
    for (const [k, v] of Object.entries(pin.context)) {
      lines.push(`- \`${k}\`: ${v}`);
    }
  }

  lines.push("");
  lines.push("**Feedback Comment:**");
  lines.push(pin.comment);

  if (pin.replies && pin.replies.length > 0) {
    lines.push("");
    lines.push("**Thread Replies:**");
    for (const reply of pin.replies) {
      const role = reply.isAdmin ? " *(maintainer)*" : "";
      lines.push(`- **${reply.author}**${role} (${reply.createdAt}): ${reply.body}`);
    }
  }

  if (pin.githubIssueUrl) {
    lines.push("");
    lines.push(`**GitHub Issue:** ${pin.githubIssueUrl}`);
  }

  return lines.join("\n");
}

/**
 * Generates a complete Markdown report combining open/recent feedback pins and
 * helpfulness rating trends for a project (or all projects).
 */
export function formatProjectReportMarkdown(options: {
  title?: string;
  pins: FeedbackPin[];
  helpfulness?: HelpfulnessSummary | null;
  pageOrigin?: string;
}): string {
  const { title = "Select2Feedback Report", pins, helpfulness, pageOrigin } = options;
  const openCount = pins.filter((p) => p.status === "open").length;
  const resolvedCount = pins.filter((p) => p.status === "resolved").length;

  const lines: string[] = [
    `# ${title}`,
    "",
    `_Generated ${new Date().toISOString()} · ${pins.length} pins (${openCount} open, ${resolvedCount} resolved)_`,
    "",
  ];

  if (helpfulness) {
    const { up, down, total, scorePercent } = helpfulness.totals;
    lines.push("## Helpfulness Summary");
    lines.push("");
    lines.push(
      total > 0
        ? `- **Last ${helpfulness.days} days:** **${scorePercent}% helpful** (👍 ${up} / 👎 ${down} across ${total} ratings)`
        : `- **Last ${helpfulness.days} days:** No helpfulness ratings yet.`
    );
    if (helpfulness.byPage.length > 0) {
      lines.push("");
      lines.push("| Page | 👍 | 👎 | Helpful % |");
      lines.push("| --- | ---: | ---: | ---: |");
      for (const row of helpfulness.byPage.slice(0, 15)) {
        lines.push(
          `| \`${row.pageUrl}\` | ${row.up} | ${row.down} | ${row.scorePercent ?? "—"}% |`
        );
      }
    }
    lines.push("");
  }

  lines.push("## Feedback Pins");
  lines.push("");

  if (pins.length === 0) {
    lines.push("_No matching feedback pins._");
  } else {
    pins.forEach((pin, idx) => {
      if (idx > 0) lines.push("\n---\n");
      lines.push(formatPinForAIAgent(pin, pageOrigin));
    });
  }

  return lines.join("\n");
}
