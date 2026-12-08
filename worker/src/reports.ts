import { buildPinDeepLink, formatPinForAIAgent, getCategoryLabel } from "@select2feedback/core";
import type { FeedbackPin, ProjectConfig } from "@select2feedback/core";
import type { Env } from "./env.js";
import { getRatingsSummary, logNotification, markPinsNotified, updatePin } from "./db.js";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function resolvePageOrigin(project: ProjectConfig | null): string | undefined {
  const first = project?.allowedOrigins?.find((o) => o.startsWith("http"));
  return first ? first.replace(/\/+$/, "") : undefined;
}

function buildEmailHtml(
  pin: FeedbackPin,
  project: ProjectConfig | null,
  scoreSummary: string,
  dashboardUrl?: string
): string {
  const catLabel = getCategoryLabel(pin.category, project?.categories, pin.categoryLabel);
  const origin = resolvePageOrigin(project);
  const deepLink = buildPinDeepLink(pin, origin);
  const sentimentLine =
    pin.sentiment === "up"
      ? "👍 Positive"
      : pin.sentiment === "down"
      ? "👎 Needs work"
      : "No rating attached";

  const quoteBlock = pin.anchor.textQuote?.exact
    ? `<blockquote style="margin:10px 0;padding:10px 12px;border-left:3px solid #A96B29;background:#FAF6EE;border-radius:0 8px 8px 0;font-style:italic;color:#1F1E1C;">“${escapeHtml(pin.anchor.textQuote.exact)}”</blockquote>`
    : "";

  const ctxEntries = pin.context ? Object.entries(pin.context) : [];
  const ctxBlock =
    ctxEntries.length > 0
      ? `<div style="margin-top:10px;padding:8px 10px;background:#F5F2EB;border-radius:8px;font-size:12px;color:#5C5952;">${ctxEntries
          .map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}`)
          .join(" &nbsp;·&nbsp; ")}</div>`
      : "";

  return `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;background:#FAF9F5;padding:24px;color:#1F1E1C;">
    <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E8E4DC;border-radius:14px;padding:22px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#C96442;margin-bottom:6px;">
        Select2Feedback · ${escapeHtml(project?.name || pin.projectId)}
      </div>
      <h2 style="margin:0 0 12px;font-size:19px;font-weight:600;color:#1F1E1C;">
        New ${escapeHtml(catLabel)} feedback on ${escapeHtml(pin.anchor.regionLabel)}
      </h2>
      <div style="font-size:12.5px;color:#5C5952;margin-bottom:12px;">
        <strong>From:</strong> ${escapeHtml(pin.author)} &nbsp;·&nbsp;
        <strong>Type:</strong> ${escapeHtml(pin.anchor.type)} &nbsp;·&nbsp;
        <strong>Sentiment:</strong> ${escapeHtml(sentimentLine)}
      </div>
      ${quoteBlock}
      <div style="padding:14px;background:#FAF9F5;border:1px solid #ECE8DF;border-radius:10px;font-size:14px;line-height:1.55;white-space:pre-wrap;">${escapeHtml(pin.comment)}</div>
      ${ctxBlock}
      <div style="margin-top:14px;font-size:12px;color:#6E6A63;">
        <div><strong>Page:</strong> <code>${escapeHtml(pin.pageUrl)}</code></div>
        ${pin.anchor.selector ? `<div><strong>Selector:</strong> <code>${escapeHtml(pin.anchor.selector)}</code></div>` : ""}
        <div style="margin-top:6px;"><strong>30-day Helpfulness:</strong> ${escapeHtml(scoreSummary)}</div>
      </div>
      <div style="margin-top:18px;display:flex;gap:10px;">
        ${
          origin
            ? `<a href="${escapeHtml(deepLink)}" style="display:inline-block;padding:9px 14px;background:#C96442;color:#FFFFFF;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Locate on Page →</a>`
            : ""
        }
        ${
          dashboardUrl
            ? `<a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;padding:9px 14px;background:#1F1E1C;color:#FAF9F5;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Open Dashboard</a>`
            : ""
        }
      </div>
    </div>
  </div>`;
}

/**
 * Dispatches instant notifications asynchronously (`ctx.waitUntil`) when a new feedback pin arrives.
 * Supports:
 * 1. GitHub Actions `repository_dispatch` (triggers your Gmail SMTP report workflow immediately!)
 * 2. Native Cloudflare Email Service (`env.EMAIL` binding)
 * 3. Webhook (Slack / Discord / ntfy / custom JSON)
 * 4. Optional Resend fallback (if RESEND_API_KEY is provided)
 * 5. Optional auto-creation of a GitHub Issue
 */
export async function dispatchNewFeedbackNotifications(
  env: Env,
  pin: FeedbackPin,
  project: ProjectConfig | null
): Promise<void> {
  const notifyCfg = project?.notifyConfig;
  const origin = resolvePageOrigin(project);
  const markdown = formatPinForAIAgent(pin, origin);
  const summary = await getRatingsSummary(env.DB, { projectId: pin.projectId, days: 30 });
  const scoreSummary =
    summary.totals.total > 0
      ? `${summary.totals.scorePercent}% helpful (👍 ${summary.totals.up} / 👎 ${summary.totals.down})`
      : "No ratings yet";

  // 1. Trigger GitHub Actions Gmail report workflow (matches Chaverick/Still Gmail setup!)
  const dispatchEnabled = notifyCfg?.githubDispatch !== false;
  if (dispatchEnabled && env.GITHUB_DISPATCH_TOKEN && env.GITHUB_DISPATCH_REPO) {
    try {
      const res = await fetch(
        `https://api.github.com/repos/${env.GITHUB_DISPATCH_REPO}/dispatches`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "Select2Feedback-Worker/1.0",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            event_type: "new-feedback",
            client_payload: {
              pin_id: pin.id,
              project_id: pin.projectId,
              category: pin.category,
              author: pin.author,
            },
          }),
        }
      );
      if (!res.ok) {
        const text = await res.text();
        await logNotification(env.DB, {
          projectId: pin.projectId,
          pinId: pin.id,
          channel: "github_dispatch",
          status: "failed",
          error: `HTTP ${res.status}: ${text.slice(0, 200)}`,
        });
      } else {
        await logNotification(env.DB, {
          projectId: pin.projectId,
          pinId: pin.id,
          channel: "github_dispatch",
          status: "sent",
        });
      }
    } catch (err) {
      await logNotification(env.DB, {
        projectId: pin.projectId,
        pinId: pin.id,
        channel: "github_dispatch",
        status: "failed",
        error: err instanceof Error ? err.message : "Dispatch failed",
      });
    }
  }

  // 2. Native Cloudflare Email Service binding (env.EMAIL)
  const emailTo = notifyCfg?.emailTo || env.EMAIL_TO;
  const emailFrom = env.EMAIL_FROM || "feedback@select2feedback.local";
  const subject = `[${project?.name || pin.projectId}] New ${pin.categoryLabel || pin.category} feedback from ${pin.author}`;

  if (notifyCfg?.emailEnabled !== false && env.EMAIL && emailTo) {
    try {
      await env.EMAIL.send({
        from: emailFrom,
        to: emailTo,
        subject,
        text: `${markdown}\n\n30-day Helpfulness: ${scoreSummary}`,
        html: buildEmailHtml(pin, project, scoreSummary, env.DASHBOARD_URL),
      });
      await markPinsNotified(env.DB, [pin.id]);
      await logNotification(env.DB, {
        projectId: pin.projectId,
        pinId: pin.id,
        channel: "email",
        status: "sent",
      });
    } catch (err) {
      await logNotification(env.DB, {
        projectId: pin.projectId,
        pinId: pin.id,
        channel: "email",
        status: "failed",
        error: err instanceof Error ? err.message : "Cloudflare Email send failed",
      });
    }
  } else if (notifyCfg?.emailEnabled !== false && env.RESEND_API_KEY && emailTo) {
    // Optional Resend fallback
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM || "Select2Feedback <onboarding@resend.dev>",
          to: [emailTo],
          subject,
          text: `${markdown}\n\n30-day Helpfulness: ${scoreSummary}`,
          html: buildEmailHtml(pin, project, scoreSummary, env.DASHBOARD_URL),
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
      await markPinsNotified(env.DB, [pin.id]);
      await logNotification(env.DB, {
        projectId: pin.projectId,
        pinId: pin.id,
        channel: "email",
        status: "sent",
      });
    } catch (err) {
      await logNotification(env.DB, {
        projectId: pin.projectId,
        pinId: pin.id,
        channel: "email",
        status: "failed",
        error: err instanceof Error ? err.message : "Resend send failed",
      });
    }
  }

  // 3. Optional Webhook (Slack / Discord / ntfy / Generic JSON)
  const webhookUrl = notifyCfg?.webhookUrl || env.DEFAULT_WEBHOOK_URL;
  if (webhookUrl) {
    try {
      const isDiscord = webhookUrl.includes("discord.com/api/webhooks");
      const isSlack = webhookUrl.includes("hooks.slack.com");
      const payload = isDiscord
        ? {
            content: `**${subject}**\n> ${pin.comment.slice(0, 400)}\nRegion: \`${pin.anchor.regionLabel}\` · Helpfulness (30d): ${scoreSummary}`,
          }
        : isSlack
        ? {
            text: `*${subject}*\n>${pin.comment.slice(0, 400)}\n_Region: ${pin.anchor.regionLabel} · Helpfulness (30d): ${scoreSummary}_`,
          }
        : {
            event: "feedback.created",
            projectId: pin.projectId,
            pin,
            helpfulness30d: summary.totals,
            markdown,
          };

      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await logNotification(env.DB, {
        projectId: pin.projectId,
        pinId: pin.id,
        channel: "webhook",
        status: "sent",
      });
    } catch (err) {
      await logNotification(env.DB, {
        projectId: pin.projectId,
        pinId: pin.id,
        channel: "webhook",
        status: "failed",
        error: err instanceof Error ? err.message : "Webhook failed",
      });
    }
  }

  // 4. Optional auto-promote to GitHub Issue
  if (notifyCfg?.autoCreateGithubIssue && project?.githubRepo && env.GITHUB_TOKEN) {
    try {
      await createGitHubIssueForPin(env, pin, project, project.githubRepo);
    } catch (err) {
      await logNotification(env.DB, {
        projectId: pin.projectId,
        pinId: pin.id,
        channel: "github",
        status: "failed",
        error: err instanceof Error ? err.message : "GitHub issue auto-create failed",
      });
    }
  }
}

export async function createGitHubIssueForPin(
  env: Env,
  pin: FeedbackPin,
  project: ProjectConfig | null,
  repoOverride?: string,
  extraLabels?: string[]
): Promise<{ pin: FeedbackPin; issueUrl: string; issueNumber: number }> {
  if (!env.GITHUB_TOKEN) {
    throw new Error("GITHUB_TOKEN secret is not configured on the Worker.");
  }
  const repo = (repoOverride || project?.githubRepo || "").trim();
  if (!repo || !repo.includes("/")) {
    throw new Error("Target GitHub repository (owner/repo) is required.");
  }

  const origin = resolvePageOrigin(project);
  const body = formatPinForAIAgent(pin, origin);
  const catLabel = getCategoryLabel(pin.category, project?.categories, pin.categoryLabel);
  const shortComment =
    pin.comment.length > 72 ? `${pin.comment.slice(0, 72)}…` : pin.comment;
  const title = `[Feedback: ${catLabel}] ${shortComment}`;

  const labels = Array.from(
    new Set(["feedback", pin.category, ...(extraLabels ?? [])].filter(Boolean))
  );

  const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "Select2Feedback-Worker/1.0",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title, body, labels }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub API error (${res.status}): ${errText.slice(0, 240)}`);
  }

  const created = (await res.json()) as { html_url: string; number: number };
  const updatedPin = (await updatePin(env.DB, pin.id, { githubIssueUrl: created.html_url }))!;

  await logNotification(env.DB, {
    projectId: pin.projectId,
    pinId: pin.id,
    channel: "github",
    status: "sent",
  });

  return {
    pin: updatedPin,
    issueUrl: created.html_url,
    issueNumber: created.number,
  };
}
