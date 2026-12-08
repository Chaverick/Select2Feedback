#!/usr/bin/env python3
"""
Select2Feedback — Unified Automated Gmail Feedback + GoodVisits Report
Reuses the same zero-cost Gmail SMTP App Password workflow as Chaverick/Still.

Sends a Warm Paper HTML + plain-text email whenever:
  1. At least 1 new un-notified feedback pin exists across any project, OR
  2. (On scheduled daily runs) at least 1 Good Visit (2m+ active) happened yesterday, OR
  3. FORCE_SEND=true (manual test).

Marks emailed feedback pins as `notified_at` in D1 so nothing is ever double-emailed.
"""

import html
import json
import os
import smtplib
import sys
import urllib.parse
import urllib.request
from email.message import EmailMessage


def api_request(url: str, token: str, method: str = "GET", payload: dict | None = None) -> dict:
    headers = {
        "Accept": "application/json",
        "User-Agent": "Select2Feedback-Email-Reporter/1.1",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fmt_list(items: list) -> str:
    if not items:
        return "None"
    return ", ".join(f"{item['name']} ({item['count']})" for item in items)


def build_deep_link(pin: dict, projects_by_id: dict) -> str:
    proj = projects_by_id.get(pin.get("projectId", ""), {})
    origins = proj.get("allowedOrigins") or []
    origin = next((o.rstrip("/") for o in origins if o.startswith("http")), "")
    page_url = pin.get("pageUrl") or "/"
    base = (
        page_url
        if page_url.startswith("http")
        else f"{origin}{page_url if page_url.startswith('/') else '/' + page_url}"
    )
    return f"{base.split('#')[0]}#s2f={urllib.parse.quote(pin['id'])}"


def build_plain_text(
    pins: list,
    helpfulness: dict,
    pulse: dict,
    projects_by_id: dict,
    dashboard_url: str,
) -> str:
    totals = helpfulness.get("totals", {})
    score_line = (
        f"{totals.get('scorePercent')}% helpful (👍 {totals.get('up', 0)} / 👎 {totals.get('down', 0)} across {totals.get('total', 0)} votes)"
        if totals.get("total", 0) > 0
        else "No helpfulness votes recorded yet."
    )

    y_pulse = (pulse or {}).get("yesterday") or {}
    p7 = (pulse or {}).get("totals") or {}

    lines = [
        f"Select2Feedback & GoodVisits Report",
        "=" * 54,
        f"New Feedback Pins:  {len(pins)}",
        f"30-day Helpfulness: {score_line}",
        f"Yesterday ({y_pulse.get('date', '—')}): {y_pulse.get('visits', 0)} visits · {y_pulse.get('explorers', 0)} explorers · {y_pulse.get('goodVisits', 0)} good (2m+) · {y_pulse.get('retained', 0)} retained",
        f"Last 7 Days:        {p7.get('visits', 0)} visits · {p7.get('explorers', 0)} explorers · {p7.get('goodVisits', 0)} good (2m+) · {p7.get('retained', 0)} retained",
        "",
    ]

    if pins:
        lines.append("NEW FEEDBACK PINS")
        lines.append("-" * 54)
        for idx, pin in enumerate(pins, 1):
            proj_name = projects_by_id.get(pin["projectId"], {}).get("name", pin["projectId"])
            anchor = pin.get("anchor") or {}
            cat = pin.get("categoryLabel") or pin.get("category") or "feedback"
            sentiment = " 👍" if pin.get("sentiment") == "up" else " 👎" if pin.get("sentiment") == "down" else ""
            lines.append(f"{idx}. [{proj_name}] {cat}{sentiment} — by {pin.get('author', 'Anonymous')}")
            lines.append(f"   Region: {anchor.get('regionLabel', 'Page')} ({anchor.get('type', 'page')})")
            if anchor.get("textQuote", {}).get("exact"):
                lines.append(f"   Quoted: \"{anchor['textQuote']['exact']}\"")
            lines.append(f"   Note:   {pin.get('comment', '')}")
            if anchor.get("selector"):
                lines.append(f"   CSS:    {anchor['selector']}")
            lines.append(f"   Link:   {build_deep_link(pin, projects_by_id)}")
            lines.append("")

    by_proj_7d = (pulse or {}).get("byProject") or []
    if by_proj_7d:
        lines.append("GOODVISITS BY PROJECT (LAST 7 DAYS)")
        lines.append("-" * 54)
        for row in by_proj_7d:
            proj_name = projects_by_id.get(row["projectId"], {}).get("name", row["projectId"])
            lines.append(
                f"  {proj_name}: {row['visits']} visits · {row['explorers']} explorers · {row['goodVisits']} good (2m+) · {row['retained']} retained"
            )
            lines.append(
                f"    Referrers: {fmt_list(row.get('topReferrers', []))} | Countries: {fmt_list(row.get('topCountries', []))}"
            )
        lines.append("")

    if dashboard_url:
        lines.append(f"Open Select2Feedback Dashboard: {dashboard_url}")
    return "\n".join(lines)


def build_html(
    pins: list,
    helpfulness: dict,
    pulse: dict,
    projects_by_id: dict,
    dashboard_url: str,
) -> str:
    totals = helpfulness.get("totals", {})
    total_votes = totals.get("total", 0)
    score_pct = f"{totals.get('scorePercent')}%" if total_votes > 0 else "—"

    y_pulse = (pulse or {}).get("yesterday") or {}
    p7 = (pulse or {}).get("totals") or {}

    pin_cards = []
    for pin in pins:
        proj_name = projects_by_id.get(pin["projectId"], {}).get("name", pin["projectId"])
        anchor = pin.get("anchor") or {}
        cat = pin.get("categoryLabel") or pin.get("category") or "feedback"
        deep_link = build_deep_link(pin, projects_by_id)
        sentiment_badge = ""
        if pin.get("sentiment") == "up":
            sentiment_badge = '<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#EEF5EF;color:#2F6644;font-size:11px;font-weight:600;margin-left:6px;">👍 Helpful</span>'
        elif pin.get("sentiment") == "down":
            sentiment_badge = '<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#FDF3EC;color:#B65636;font-size:11px;font-weight:600;margin-left:6px;">👎 Needs work</span>'

        quote_html = ""
        quote_exact = (anchor.get("textQuote") or {}).get("exact")
        if quote_exact:
            quote_html = (
                f'<blockquote style="margin:8px 0;padding:8px 11px;border-left:3px solid #A96B29;'
                f'background:#FAF6EE;border-radius:0 8px 8px 0;font-size:12.5px;font-style:italic;color:#1F1E1C;">'
                f'“{html.escape(quote_exact)}”</blockquote>'
            )

        ctx = pin.get("context") or {}
        ctx_html = ""
        if ctx:
            items = " &nbsp;·&nbsp; ".join(
                f"<strong>{html.escape(str(k))}:</strong> {html.escape(str(v))}"
                for k, v in ctx.items()
            )
            ctx_html = f'<div style="margin-top:8px;padding:7px 9px;background:#F5F2EB;border-radius:6px;font-size:11.5px;color:#5C5952;">{items}</div>'

        selector_html = (
            f'<div style="margin-top:6px;font-size:11.5px;color:#7A756C;">Selector: <code>{html.escape(anchor["selector"])}</code></div>'
            if anchor.get("selector")
            else ""
        )

        link_html = (
            f'<a href="{html.escape(deep_link)}" style="display:inline-block;margin-top:10px;padding:6px 12px;'
            f'background:#C96442;color:#FFFFFF;text-decoration:none;border-radius:7px;font-size:12px;font-weight:600;">Locate on page →</a>'
            if deep_link.startswith("http")
            else ""
        )

        pin_cards.append(f"""
        <div style="background:#FFFFFF;border:1px solid #E8E4DC;border-radius:12px;padding:16px 18px;margin-bottom:12px;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#8A857C;margin-bottom:4px;">
            {html.escape(proj_name)} &nbsp;·&nbsp; {html.escape(pin.get("pageUrl", "/"))}
          </div>
          <div style="margin-bottom:8px;">
            <span style="display:inline-block;padding:2px 9px;border-radius:999px;background:#F3F1EA;color:#1F1E1C;font-size:11.5px;font-weight:600;">{html.escape(cat)}</span>
            <span style="display:inline-block;padding:2px 9px;border-radius:999px;background:#FDF3EC;color:#C96442;font-size:11px;font-weight:600;margin-left:4px;">{html.escape(anchor.get("regionLabel", "Page"))}</span>
            {sentiment_badge}
          </div>
          {quote_html}
          <div style="font-size:14px;line-height:1.55;color:#1F1E1C;white-space:pre-wrap;">{html.escape(pin.get("comment", ""))}</div>
          {ctx_html}
          {selector_html}
          <div style="margin-top:10px;font-size:12px;color:#6E6A63;">
            Posted by <strong>{html.escape(pin.get("author", "Anonymous"))}</strong> · {html.escape(pin.get("createdAt", "")[:16].replace("T", " "))} UTC
          </div>
          {link_html}
        </div>
        """)

    pulse_blocks = []
    for row in (pulse or {}).get("byProject") or []:
        proj_name = projects_by_id.get(row["projectId"], {}).get("name", row["projectId"])
        pulse_blocks.append(f"""
        <div style="background:#FFFFFF;border:1px solid #E8E4DC;border-radius:12px;padding:14px 16px;margin-bottom:10px;">
          <div style="font-size:14px;font-weight:600;color:#1F1E1C;margin-bottom:10px;">{html.escape(proj_name)} <span style="font-size:11.5px;font-weight:400;color:#8A857C;">(last 7 days)</span></div>
          <table style="width:100%;border-collapse:collapse;text-align:center;margin-bottom:8px;">
            <tr>
              <td style="background:#F5F2EB;border-radius:8px;padding:8px 4px;"><div style="font-size:18px;font-weight:600;">{row['visits']}</div><div style="font-size:10.5px;color:#6E6A63;">Visits</div></td>
              <td style="width:6px;"></td>
              <td style="background:#F5F2EB;border-radius:8px;padding:8px 4px;"><div style="font-size:18px;font-weight:600;">{row['explorers']}</div><div style="font-size:10.5px;color:#6E6A63;">Explorers</div></td>
              <td style="width:6px;"></td>
              <td style="background:#FDF3EC;border-radius:8px;padding:8px 4px;"><div style="font-size:18px;font-weight:600;color:#A6522B;">{row['goodVisits']}</div><div style="font-size:10.5px;color:#8E4A29;">Good (2m+)</div></td>
              <td style="width:6px;"></td>
              <td style="background:#EEF5EF;border-radius:8px;padding:8px 4px;"><div style="font-size:18px;font-weight:600;color:#2F6644;">{row['retained']}</div><div style="font-size:10.5px;color:#2F6644;">Retained</div></td>
            </tr>
          </table>
          <div style="font-size:12px;color:#5C5952;">
            <strong>Referrers:</strong> {html.escape(fmt_list(row.get('topReferrers', [])))} &nbsp;·&nbsp;
            <strong>Countries:</strong> {html.escape(fmt_list(row.get('topCountries', [])))}
          </div>
        </div>
        """)

    pulse_section = (
        f'<h2 style="margin:20px 0 10px;font-size:15px;font-weight:600;color:#5C5952;text-transform:uppercase;letter-spacing:0.05em;">GoodVisits Across Projects (7 Days)</h2>{"".join(pulse_blocks)}'
        if pulse_blocks
        else ""
    )

    feedback_section = (
        f'<h2 style="margin:18px 0 10px;font-size:15px;font-weight:600;color:#5C5952;text-transform:uppercase;letter-spacing:0.05em;">New Feedback ({len(pins)})</h2>{"".join(pin_cards)}'
        if pin_cards
        else ""
    )

    dashboard_cta = (
        f'<div style="text-align:center;margin-top:20px;"><a href="{html.escape(dashboard_url)}" '
        f'style="display:inline-block;padding:10px 18px;background:#1F1E1C;color:#FAF9F5;text-decoration:none;'
        f'border-radius:999px;font-size:13px;font-weight:600;">Open Select2Feedback Dashboard</a></div>'
        if dashboard_url
        else ""
    )

    return f"""<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#FAF9F5;font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;color:#1F1E1C;">
  <div style="max-width:620px;margin:0 auto;">
    <div style="margin-bottom:16px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#C96442;">Select2Feedback &amp; GoodVisits</div>
      <h1 style="margin:4px 0 6px;font-size:22px;font-weight:600;">{len(pins)} New Feedback · {y_pulse.get('goodVisits', 0)} Good Visits Yesterday</h1>
    </div>

    <table style="width:100%;border-collapse:collapse;text-align:center;margin-bottom:16px;">
      <tr>
        <td style="background:#FFFFFF;border:1px solid #E8E4DC;border-radius:10px;padding:11px 6px;">
          <div style="font-size:20px;font-weight:600;color:#1F1E1C;">{len(pins)}</div>
          <div style="font-size:11px;color:#6E6A63;">New Pins</div>
        </td>
        <td style="width:8px;"></td>
        <td style="background:#FDF3EC;border:1px solid #F0D9CC;border-radius:10px;padding:11px 6px;">
          <div style="font-size:20px;font-weight:600;color:#A6522B;">{p7.get('goodVisits', 0)}</div>
          <div style="font-size:11px;color:#8E4A29;">7d GoodVisits</div>
        </td>
        <td style="width:8px;"></td>
        <td style="background:#EEF5EF;border:1px solid #D8E7DC;border-radius:10px;padding:11px 6px;">
          <div style="font-size:20px;font-weight:600;color:#2F6644;">{score_pct}</div>
          <div style="font-size:11px;color:#2F6644;">30d Helpful</div>
        </td>
      </tr>
    </table>

    {feedback_section}
    {pulse_section}
    {dashboard_cta}
  </div>
</body>
</html>"""


def main() -> int:
    worker_url = os.environ.get("S2F_WORKER_URL", "").strip().rstrip("/")
    admin_token = os.environ.get("S2F_ADMIN_TOKEN", "").strip()
    gmail_address = os.environ.get("GMAIL_ADDRESS", "").strip()
    gmail_password = os.environ.get("GMAIL_APP_PASSWORD", "").strip()
    to_email = os.environ.get("REPORT_TO_EMAIL", "").strip() or gmail_address
    force_send = os.environ.get("FORCE_SEND", "false").lower() == "true"
    dry_run = os.environ.get("DRY_RUN", "false").lower() == "true"
    event_name = os.environ.get("GITHUB_EVENT_NAME", "").strip()

    if not worker_url:
        print("Error: S2F_WORKER_URL is required.", file=sys.stderr)
        return 1

    query = "?all=1" if force_send else ""
    data = api_request(f"{worker_url}/api/reports/pending{query}", admin_token)
    pins = data.get("pins") or []
    projects_by_id = {p["id"]: p for p in (data.get("projects") or [])}
    helpfulness = data.get("helpfulness") or {}
    pulse = data.get("pulse") or {}
    dashboard_url = os.environ.get("DASHBOARD_URL", "").strip() or (data.get("dashboardUrl") or "")

    yesterday_good = int((pulse.get("yesterday") or {}).get("goodVisits") or 0)
    is_scheduled_good_visits = event_name == "schedule" and yesterday_good > 0

    if not pins and not is_scheduled_good_visits and not force_send:
        print("No new feedback pins and 0 good visits yesterday. Skipping email.")
        return 0

    parts = []
    if pins:
        parts.append(f"{len(pins)} new feedback")
    if yesterday_good > 0:
        parts.append(f"{yesterday_good} good visits")
    headline = " · ".join(parts) if parts else "Test Report"
    subject = f"[Select2Feedback] {headline}"

    plain_body = build_plain_text(pins, helpfulness, pulse, projects_by_id, dashboard_url)
    html_body = build_html(pins, helpfulness, pulse, projects_by_id, dashboard_url)

    if dry_run:
        print(f"DRY RUN — Subject: {subject}\n")
        print(plain_body)
        return 0

    if not gmail_address or not gmail_password or not to_email:
        print("Error: GMAIL_ADDRESS, GMAIL_APP_PASSWORD, and REPORT_TO_EMAIL are required.", file=sys.stderr)
        return 1

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"Select2Feedback <{gmail_address}>"
    msg["To"] = to_email
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=20) as smtp:
        smtp.login(gmail_address, gmail_password)
        smtp.send_message(msg)

    print(f"Sent unified report email to {to_email} ({len(pins)} pin(s), {yesterday_good} good visits yesterday).")

    unnotified_ids = [p["id"] for p in pins if not p.get("notifiedAt")]
    if unnotified_ids:
        api_request(
            f"{worker_url}/api/reports/mark-notified",
            admin_token,
            method="POST",
            payload={"pinIds": unnotified_ids},
        )
        print(f"Marked {len(unnotified_ids)} pin(s) as notified.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
