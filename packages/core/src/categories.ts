import type { FeedbackAnchorType, FeedbackCategoryOption } from "./types.js";

export const DEFAULT_CATEGORIES: FeedbackCategoryOption[] = [
  { id: "idea", label: "Idea", tone: "neutral" },
  { id: "bug", label: "Bug", tone: "accent" },
  { id: "ux", label: "Design / UX", tone: "amber" },
  { id: "question", label: "Question", tone: "sage" },
];

const TEXT_PROSE_CATEGORIES: FeedbackCategoryOption[] = [
  { id: "clarity", label: "Typo / Clarity", tone: "amber" },
  { id: "accuracy", label: "Accuracy", tone: "accent" },
  { id: "idea", label: "Idea", tone: "neutral" },
  { id: "question", label: "Question", tone: "sage" },
];

const DATA_TABLE_CATEGORIES: FeedbackCategoryOption[] = [
  { id: "data", label: "Data / Accuracy", tone: "sage" },
  { id: "bug", label: "Bug", tone: "accent" },
  { id: "ux", label: "Design / UX", tone: "amber" },
  { id: "idea", label: "Idea", tone: "neutral" },
];

const INTERACTIVE_FORM_CATEGORIES: FeedbackCategoryOption[] = [
  { id: "bug", label: "Bug", tone: "accent" },
  { id: "ux", label: "UX / Flow", tone: "amber" },
  { id: "idea", label: "Feature Idea", tone: "neutral" },
  { id: "question", label: "Question", tone: "sage" },
];

const MEDIA_CATEGORIES: FeedbackCategoryOption[] = [
  { id: "visual", label: "Visual / Media", tone: "amber" },
  { id: "bug", label: "Bug", tone: "accent" },
  { id: "idea", label: "Idea", tone: "neutral" },
  { id: "accessibility", label: "Accessibility", tone: "sage" },
];

function slugify(label: string): string {
  return (
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "general"
  );
}

function inferTone(id: string): FeedbackCategoryOption["tone"] {
  const lower = id.toLowerCase();
  if (lower.includes("bug") || lower.includes("error") || lower.includes("broken") || lower.includes("accuracy")) {
    return "accent";
  }
  if (lower.includes("ux") || lower.includes("design") || lower.includes("clarity") || lower.includes("typo") || lower.includes("visual")) {
    return "amber";
  }
  if (lower.includes("data") || lower.includes("route") || lower.includes("question") || lower.includes("access") || lower.includes("pricing")) {
    return "sage";
  }
  return "neutral";
}

/**
 * Parses category definitions from:
 * - JSON array: `[{"id":"bug","label":"Bug"}]` or `["Bug","Idea"]`
 * - Compact string: `"bug:Bug,route:Route / Hub,ux:Design / UX"` or `"Bug, Idea, UX"`
 */
export function parseCategoryString(raw: string | null | undefined): FeedbackCategoryOption[] {
  if (!raw || typeof raw !== "string") return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return normalizeCategories(parsed);
      }
    } catch {
      // fall through to CSV parser
    }
  }

  const out: FeedbackCategoryOption[] = [];
  const seen = new Set<string>();
  for (const part of trimmed.split(",")) {
    const clean = part.trim();
    if (!clean) continue;
    const colonIdx = clean.indexOf(":");
    let id: string;
    let label: string;
    if (colonIdx > 0) {
      id = slugify(clean.slice(0, colonIdx));
      label = clean.slice(colonIdx + 1).trim() || id;
    } else {
      label = clean;
      id = slugify(clean);
    }
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label: label.slice(0, 40), tone: inferTone(id) });
  }
  return out;
}

export function normalizeCategories(input: unknown): FeedbackCategoryOption[] {
  if (!Array.isArray(input)) return [];
  const out: FeedbackCategoryOption[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (typeof item === "string") {
      const label = item.trim().slice(0, 40);
      if (!label) continue;
      const id = slugify(label);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, label, tone: inferTone(id) });
    } else if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const rawLabel = typeof rec.label === "string" ? rec.label.trim() : "";
      const rawId = typeof rec.id === "string" ? rec.id.trim() : "";
      const label = (rawLabel || rawId).slice(0, 40);
      if (!label) continue;
      const id = slugify(rawId || label);
      if (seen.has(id)) continue;
      seen.add(id);
      const tone =
        rec.tone === "accent" || rec.tone === "sage" || rec.tone === "amber" || rec.tone === "neutral"
          ? rec.tone
          : inferTone(id);
      out.push({ id, label, tone });
    }
  }
  return out;
}

/**
 * Layer 2 helper: reads page-declared categories from:
 * - `<meta name="select2feedback:categories" content="bug:Bug,pricing:Pricing">`
 * - `<script type="application/json" data-select2feedback-categories>[...]</script>`
 */
export function readPageDeclaredCategories(doc: Document): FeedbackCategoryOption[] {
  const jsonScript = doc.querySelector('script[data-select2feedback-categories]');
  if (jsonScript?.textContent) {
    const parsed = parseCategoryString(jsonScript.textContent);
    if (parsed.length > 0) return parsed;
  }

  const meta = doc.querySelector('meta[name="select2feedback:categories"]');
  const content = meta?.getAttribute("content");
  if (content) {
    const parsed = parseCategoryString(content);
    if (parsed.length > 0) return parsed;
  }

  return [];
}

/**
 * Layer 4 helper: Zero-config DOM heuristic inference when neither element,
 * page, nor project explicitly specifies categories.
 */
export function inferHeuristicCategories(
  el: HTMLElement | null,
  anchorType: FeedbackAnchorType,
  doc?: Document
): FeedbackCategoryOption[] {
  if (anchorType === "text") {
    return TEXT_PROSE_CATEGORIES;
  }

  if (el) {
    if (
      el.closest("table, [role='table'], [role='grid'], canvas, svg[role='img'], [data-chart]") ||
      el.matches("table, canvas")
    ) {
      return DATA_TABLE_CATEGORIES;
    }

    if (el.closest("img, video, audio, picture, figure") || el.matches("img, video, audio")) {
      return MEDIA_CATEGORIES;
    }

    if (
      el.closest("form, [role='form']") ||
      el.matches("button, input, select, textarea, [role='button'], [role='combobox']")
    ) {
      return INTERACTIVE_FORM_CATEGORIES;
    }

    if (el.closest("article, blockquote, pre, code") || el.matches("p, li, h1, h2, h3, h4, blockquote")) {
      return TEXT_PROSE_CATEGORIES;
    }
  }

  // Page-level fallback heuristics
  if (doc) {
    if (doc.querySelector("article") && !doc.querySelector("form")) {
      return TEXT_PROSE_CATEGORIES;
    }
    if (doc.querySelector("table, canvas")) {
      return DATA_TABLE_CATEGORIES;
    }
  }

  return DEFAULT_CATEGORIES;
}

export interface ResolveCategoriesOptions {
  targetElement?: HTMLElement | null;
  anchorType: FeedbackAnchorType;
  widgetCategories?: FeedbackCategoryOption[];
  projectCategories?: FeedbackCategoryOption[];
  doc?: Document;
}

/**
 * 4-Layer Contextual Category Resolution:
 * 1. Element or ancestor `[data-feedback-categories]` attribute (most specific)
 * 2. Page-level `<meta>` / `<script>` or explicit widget `categories` prop
 * 3. Project-level categories stored in Cloudflare D1 (`/api/config`)
 * 4. Smart DOM & content heuristics (text vs data vs interactive vs default)
 */
export function resolveContextualCategories(options: ResolveCategoriesOptions): {
  categories: FeedbackCategoryOption[];
  source: "element" | "page" | "project" | "heuristic";
} {
  const { targetElement, anchorType, widgetCategories, projectCategories, doc } = options;

  // Layer 1: Element or closest ancestor region attribute
  if (targetElement) {
    const carrier = targetElement.closest("[data-feedback-categories]") as HTMLElement | null;
    if (carrier) {
      const parsed = parseCategoryString(carrier.getAttribute("data-feedback-categories"));
      if (parsed.length > 0) {
        return { categories: parsed, source: "element" };
      }
    }
  }

  // Layer 2: Explicit widget config or page meta/script declaration
  if (widgetCategories && widgetCategories.length > 0) {
    return { categories: widgetCategories, source: "page" };
  }
  if (doc) {
    const pageCats = readPageDeclaredCategories(doc);
    if (pageCats.length > 0) {
      return { categories: pageCats, source: "page" };
    }
  }

  // Layer 3: Project-level config from D1
  if (projectCategories && projectCategories.length > 0) {
    return { categories: projectCategories, source: "project" };
  }

  // Layer 4: Smart DOM heuristics
  return {
    categories: inferHeuristicCategories(targetElement ?? null, anchorType, doc),
    source: "heuristic",
  };
}

export function getCategoryLabel(
  categoryId: string,
  categories?: FeedbackCategoryOption[],
  fallbackLabel?: string
): string {
  if (fallbackLabel) return fallbackLabel;
  const match = categories?.find((c) => c.id === categoryId);
  if (match) return match.label;
  const builtIn = [
    ...DEFAULT_CATEGORIES,
    ...TEXT_PROSE_CATEGORIES,
    ...DATA_TABLE_CATEGORIES,
    ...INTERACTIVE_FORM_CATEGORIES,
    ...MEDIA_CATEGORIES,
  ].find((c) => c.id === categoryId);
  if (builtIn) return builtIn.label;
  return categoryId
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
