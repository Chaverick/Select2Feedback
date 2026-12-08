import { describe, expect, it } from "vitest";
import {
  DEFAULT_CATEGORIES,
  findBestQuoteIndex,
  formatPinForAIAgent,
  formatProjectReportMarkdown,
  parseCategoryString,
  resolveContextualCategories,
} from "../index.js";
import type { FeedbackPin, HelpfulnessSummary } from "../types.js";

describe("parseCategoryString", () => {
  it("parses id:Label pairs and infers tones", () => {
    const cats = parseCategoryString("bug:Bug Report, route:Route / Hub, ux:Design / UX, idea:Idea");
    expect(cats).toEqual([
      { id: "bug", label: "Bug Report", tone: "accent" },
      { id: "route", label: "Route / Hub", tone: "sage" },
      { id: "ux", label: "Design / UX", tone: "amber" },
      { id: "idea", label: "Idea", tone: "neutral" },
    ]);
  });

  it("parses JSON arrays of objects and strings", () => {
    const cats = parseCategoryString('[{"id":"pricing","label":"Pricing","tone":"sage"},"Typo"]');
    expect(cats).toEqual([
      { id: "pricing", label: "Pricing", tone: "sage" },
      { id: "typo", label: "Typo", tone: "amber" },
    ]);
  });
});

describe("resolveContextualCategories", () => {
  it("falls back to text prose heuristics for text selections", () => {
    const res = resolveContextualCategories({ anchorType: "text" });
    expect(res.source).toBe("heuristic");
    expect(res.categories.map((c) => c.id)).toContain("clarity");
    expect(res.categories.map((c) => c.id)).toContain("accuracy");
  });

  it("prioritizes widget/page categories over project categories", () => {
    const res = resolveContextualCategories({
      anchorType: "element",
      widgetCategories: [{ id: "route", label: "Route / Hub", tone: "sage" }],
      projectCategories: [{ id: "bug", label: "Bug", tone: "accent" }],
    });
    expect(res.source).toBe("page");
    expect(res.categories[0].id).toBe("route");
  });

  it("uses project categories when no page/element override exists", () => {
    const res = resolveContextualCategories({
      anchorType: "page",
      projectCategories: [{ id: "audio", label: "Audio / Voice", tone: "amber" }],
    });
    expect(res.source).toBe("project");
    expect(res.categories[0].id).toBe("audio");
  });

  it("uses default categories when no element or config exists", () => {
    const res = resolveContextualCategories({ anchorType: "page" });
    expect(res.source).toBe("heuristic");
    expect(res.categories).toEqual(DEFAULT_CATEGORIES);
  });
});

describe("findBestQuoteIndex", () => {
  it("disambiguates repeated words using prefix and suffix", () => {
    const haystack =
      "The price is $200 for economy class. Later, the price is $200 for business upgrade.";
    const idx = findBestQuoteIndex(haystack, {
      exact: "$200",
      prefix: "Later, the price is",
      suffix: "for business upgrade",
    });
    expect(idx).toBe(haystack.lastIndexOf("$200"));
  });

  it("returns -1 when text does not exist", () => {
    expect(findBestQuoteIndex("Hello world", { exact: "missing" })).toBe(-1);
  });
});

describe("markdown formatting", () => {
  const samplePin: FeedbackPin = {
    id: "pin-123",
    projectId: "corridor-flights",
    pageUrl: "/corridor-flights/?route=SFO-BOM",
    author: "Armaan",
    category: "clarity",
    categoryLabel: "Typo / Clarity",
    sentiment: "down",
    comment: "This sentence implies nonstop flights include baggage, which is false.",
    status: "open",
    anchor: {
      type: "text",
      selector: "[data-feedback-region=\"Fare Notes\"]",
      regionLabel: "Fare Notes · “all nonstop fares include checked”",
      textQuote: {
        exact: "all nonstop fares include checked",
        prefix: "Note that",
        suffix: "luggage automatically.",
      },
      docXPercent: 42,
      docY: 640,
      viewportWidth: 1440,
      viewportHeight: 900,
    },
    context: {
      route: "SFO → BOM",
      date: "2026-12-20",
    },
    theme: "light",
    upvotes: 3,
    replies: [
      {
        id: "rep-1",
        pinId: "pin-123",
        projectId: "corridor-flights",
        author: "Chaverick",
        body: "Good catch — will update copy to say 'most'.",
        isAdmin: true,
        createdAt: "2026-12-08T20:10:00.000Z",
      },
    ],
    createdAt: "2026-12-08T20:00:00.000Z",
    updatedAt: "2026-12-08T20:10:00.000Z",
  };

  it("formats a text-anchored pin for AI agents with quote, context, and replies", () => {
    const md = formatPinForAIAgent(samplePin, "https://chaverick.github.io");
    expect(md).toContain("### Feedback Pin — Typo / Clarity (open)");
    expect(md).toContain("https://chaverick.github.io/corridor-flights/?route=SFO-BOM#s2f=pin-123");
    expect(md).toContain("**all nonstop fares include checked**");
    expect(md).toContain("- `route`: SFO → BOM");
    expect(md).toContain("*(maintainer)*");
    expect(md).toContain("👎 Needs improvement · 3 upvotes");
  });

  it("formats a project report including helpfulness summary", () => {
    const summary: HelpfulnessSummary = {
      projectId: "corridor-flights",
      days: 30,
      totals: { up: 18, down: 2, total: 20, scorePercent: 90 },
      series: [{ date: "2026-12-08", up: 18, down: 2, total: 20, scorePercent: 90 }],
      byPage: [
        {
          projectId: "corridor-flights",
          pageUrl: "/corridor-flights/",
          up: 18,
          down: 2,
          total: 20,
          scorePercent: 90,
        },
      ],
    };
    const report = formatProjectReportMarkdown({
      title: "Corridor Feedback Report",
      pins: [samplePin],
      helpfulness: summary,
    });
    expect(report).toContain("# Corridor Feedback Report");
    expect(report).toContain("**90% helpful** (👍 18 / 👎 2 across 20 ratings)");
    expect(report).toContain("pin-123");
  });
});
