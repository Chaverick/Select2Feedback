import type { FeedbackAnchor, TextQuoteAnchor } from "./types.js";

const TEXT_CONTEXT_WINDOW = 44;

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function escapeCssIdent(str: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(str);
  }
  return str.replace(/([^a-zA-Z0-9_-])/g, "\\$1");
}

/**
 * Resolves a raw hovered/clicked DOM node to the closest meaningful interactive
 * control, `[data-feedback-region]` container, or readable content block.
 */
export function resolveTargetElement(raw: HTMLElement): HTMLElement {
  const semantic = raw.closest(
    "button, a, select, input, textarea, [data-feedback-region], [data-testid], article, section, table, form, figure, li, p, h1, h2, h3, h4"
  ) as HTMLElement | null;

  if (semantic && semantic !== document.body && semantic !== document.documentElement) {
    const rect = semantic.getBoundingClientRect();
    if (rect.width >= 20 && rect.height >= 18 && rect.width <= window.innerWidth * 0.98) {
      return semantic;
    }
  }

  let cur: HTMLElement | null = raw;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const rect = cur.getBoundingClientRect();
    if (rect.width >= 28 && rect.height >= 24 && rect.width <= window.innerWidth * 0.98) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return raw;
}

/**
 * Generates a compact, resilient CSS selector anchored at the nearest `#id`,
 * unique `[data-feedback-region]`, unique `[data-testid]`, or short `:nth-of-type` chain.
 */
export function buildStableSelector(el: HTMLElement, doc: Document = document): string {
  if (el.id) {
    const idSel = `#${escapeCssIdent(el.id)}`;
    if (safeQueryCount(doc, idSel) === 1) return idSel;
  }

  const regionAttr = el.getAttribute("data-feedback-region");
  if (regionAttr) {
    const sel = `[data-feedback-region="${regionAttr.replace(/"/g, '\\"')}"]`;
    if (safeQueryCount(doc, sel) === 1) return sel;
  }

  const testId = el.getAttribute("data-testid");
  if (testId) {
    const sel = `[data-testid="${testId.replace(/"/g, '\\"')}"]`;
    if (safeQueryCount(doc, sel) === 1) return sel;
  }

  const parts: string[] = [];
  let cur: HTMLElement | null = el;
  let depth = 0;

  while (cur && cur !== doc.body && cur !== doc.documentElement && depth < 6) {
    if (cur.id) {
      const idSel = `#${escapeCssIdent(cur.id)}`;
      if (safeQueryCount(doc, idSel) === 1) {
        parts.unshift(idSel);
        break;
      }
    }

    const rAttr = cur.getAttribute("data-feedback-region");
    if (rAttr) {
      const candidate = `[data-feedback-region="${rAttr.replace(/"/g, '\\"')}"]`;
      if (safeQueryCount(doc, candidate) === 1) {
        parts.unshift(candidate);
        break;
      }
    }

    const tAttr = cur.getAttribute("data-testid");
    if (tAttr) {
      const candidate = `[data-testid="${tAttr.replace(/"/g, '\\"')}"]`;
      if (safeQueryCount(doc, candidate) === 1) {
        parts.unshift(candidate);
        break;
      }
    }

    const tag = cur.tagName.toLowerCase();
    const parent: HTMLElement | null = cur.parentElement;
    if (parent) {
      const sameTagSiblings = Array.from(parent.children).filter(
        (c) => c.tagName === cur!.tagName
      );
      if (sameTagSiblings.length > 1) {
        const idx = sameTagSiblings.indexOf(cur) + 1;
        parts.unshift(`${tag}:nth-of-type(${idx})`);
      } else {
        parts.unshift(tag);
      }
    } else {
      parts.unshift(tag);
    }

    cur = parent;
    depth += 1;
  }

  return parts.join(" > ");
}

function safeQueryCount(doc: Document, selector: string): number {
  try {
    return doc.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

export function extractSnippet(el: HTMLElement, maxLen = 100): string {
  const aria = el.getAttribute("aria-label") || el.getAttribute("title");
  const text = (aria || el.innerText || el.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, maxLen);
}

export function describeElement(el: HTMLElement): string {
  const ownRegion = el.getAttribute("data-feedback-region");
  const parentRegion = el
    .closest("[data-feedback-region]")
    ?.getAttribute("data-feedback-region");

  if (ownRegion) return ownRegion;

  const snippet = extractSnippet(el, 90);
  if (parentRegion) {
    if (
      snippet &&
      snippet.length <= 42 &&
      !parentRegion.toLowerCase().includes(snippet.toLowerCase())
    ) {
      return `${parentRegion} · ${snippet}`;
    }
    return parentRegion;
  }

  if (el.closest("header")) return "Header";
  if (el.closest("nav")) return "Navigation";
  if (el.closest("footer")) return "Footer";
  if (snippet) return snippet.slice(0, 48);
  return el.tagName.toLowerCase();
}

export function buildElementAnchor(
  el: HTMLElement,
  clientX: number,
  clientY: number,
  pageX: number,
  pageY: number
): FeedbackAnchor {
  const rect = el.getBoundingClientRect();
  const relX =
    rect.width > 0 ? clamp((clientX - rect.left) / rect.width, 0.04, 0.96) : 0.5;
  const relY =
    rect.height > 0 ? clamp((clientY - rect.top) / rect.height, 0.06, 0.94) : 0.5;
  const docWidth = Math.max(1, document.documentElement.scrollWidth);
  const docXPercent = clamp((pageX / docWidth) * 100, 2, 98);

  return {
    type: "element",
    selector: buildStableSelector(el),
    regionLabel: describeElement(el),
    elementSnippet: extractSnippet(el) || undefined,
    relX: Number(relX.toFixed(3)),
    relY: Number(relY.toFixed(3)),
    docXPercent: Number(docXPercent.toFixed(2)),
    docY: Math.max(0, Math.round(pageY)),
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  };
}

/**
 * Captures a W3C TextQuote-style anchor from an active browser text selection.
 */
export function captureTextSelectionAnchor(
  selection: Selection | null,
  doc: Document = document
): { anchor: FeedbackAnchor; container: HTMLElement; rect: DOMRect } | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;

  const range = selection.getRangeAt(0);
  const exact = selection.toString().replace(/\s+/g, " ").trim();
  if (exact.length < 2) return null;

  const common = range.commonAncestorContainer;
  const rawContainer =
    common.nodeType === Node.ELEMENT_NODE
      ? (common as HTMLElement)
      : (common.parentElement as HTMLElement | null);

  if (!rawContainer) return null;
  if (rawContainer.closest("select2-feedback, [data-s2f-ui='true']")) return null;

  const container =
    (rawContainer.closest(
      "[data-feedback-region], article, section, p, li, td, th, blockquote, h1, h2, h3, h4, main, div"
    ) as HTMLElement | null) ?? rawContainer;

  const rect = range.getBoundingClientRect();
  if (rect.width <= 0 && rect.height <= 0) return null;

  const fullText = (container.textContent || "").replace(/\s+/g, " ");
  const normalizedExact = exact.slice(0, 280);
  const idx = fullText.indexOf(normalizedExact);
  let prefix = "";
  let suffix = "";
  if (idx >= 0) {
    prefix = fullText.slice(Math.max(0, idx - TEXT_CONTEXT_WINDOW), idx).trim();
    suffix = fullText
      .slice(idx + normalizedExact.length, idx + normalizedExact.length + TEXT_CONTEXT_WINDOW)
      .trim();
  }

  const containerRect = container.getBoundingClientRect();
  const centerX = rect.left + rect.width * 0.5;
  const centerY = rect.top + rect.height * 0.5;
  const relX =
    containerRect.width > 0
      ? clamp((centerX - containerRect.left) / containerRect.width, 0.04, 0.96)
      : 0.5;
  const relY =
    containerRect.height > 0
      ? clamp((centerY - containerRect.top) / containerRect.height, 0.06, 0.94)
      : 0.5;

  const docWidth = Math.max(1, doc.documentElement.scrollWidth);
  const pageX = centerX + window.scrollX;
  const pageY = centerY + window.scrollY;
  const docXPercent = clamp((pageX / docWidth) * 100, 2, 98);

  const regionBase = describeElement(container);
  const quotePreview =
    normalizedExact.length > 34 ? `${normalizedExact.slice(0, 34)}…` : normalizedExact;
  const textQuote: TextQuoteAnchor = {
    exact: normalizedExact,
    prefix: prefix || undefined,
    suffix: suffix || undefined,
  };

  const anchor: FeedbackAnchor = {
    type: "text",
    selector: buildStableSelector(container, doc),
    regionLabel: `${regionBase} · “${quotePreview}”`,
    elementSnippet: extractSnippet(container, 120) || undefined,
    textQuote,
    relX: Number(relX.toFixed(3)),
    relY: Number(relY.toFixed(3)),
    docXPercent: Number(docXPercent.toFixed(2)),
    docY: Math.max(0, Math.round(pageY)),
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  };

  return { anchor, container, rect };
}

/**
 * Pure text-quote matching helper (also unit-testable without DOM).
 * Scores candidate occurrences of `quote.exact` using `prefix` and `suffix` overlap.
 */
export function findBestQuoteIndex(haystack: string, quote: TextQuoteAnchor): number {
  if (!haystack || !quote.exact) return -1;
  const exact = quote.exact;
  const matches: number[] = [];
  let pos = 0;
  while (pos <= haystack.length - exact.length) {
    const found = haystack.indexOf(exact, pos);
    if (found === -1) break;
    matches.push(found);
    pos = found + 1;
  }

  if (matches.length === 0) return -1;
  if (matches.length === 1) return matches[0];

  const prefix = (quote.prefix || "").trim();
  const suffix = (quote.suffix || "").trim();
  let bestIdx = matches[0];
  let bestScore = -1;

  for (const idx of matches) {
    let score = 0;
    if (prefix) {
      const before = haystack.slice(Math.max(0, idx - prefix.length - 8), idx).trim();
      if (before.endsWith(prefix)) {
        score += prefix.length * 2;
      } else {
        // Tail character overlap
        let k = 0;
        while (
          k < prefix.length &&
          k < before.length &&
          before[before.length - 1 - k] === prefix[prefix.length - 1 - k]
        ) {
          k++;
        }
        score += k;
      }
    }
    if (suffix) {
      const after = haystack
        .slice(idx + exact.length, idx + exact.length + suffix.length + 8)
        .trim();
      if (after.startsWith(suffix)) {
        score += suffix.length * 2;
      } else {
        let k = 0;
        while (k < suffix.length && k < after.length && after[k] === suffix[k]) {
          k++;
        }
        score += k;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  return bestIdx;
}

/**
 * Re-locates a saved TextQuote anchor back to a live DOM `Range`, searching inside
 * the stored container selector first and falling back to `document.body`.
 */
export function findTextQuoteRange(
  anchor: FeedbackAnchor,
  doc: Document = document
): Range | null {
  if (!anchor.textQuote?.exact) return null;

  const roots: HTMLElement[] = [];
  if (anchor.selector) {
    try {
      const scoped = doc.querySelector(anchor.selector) as HTMLElement | null;
      if (scoped) roots.push(scoped);
    } catch {
      // ignore invalid selector
    }
  }
  if (doc.body && !roots.includes(doc.body)) {
    roots.push(doc.body);
  }

  for (const root of roots) {
    const range = locateQuoteInRoot(root, anchor.textQuote, doc);
    if (range) return range;
  }
  return null;
}

function locateQuoteInRoot(
  root: HTMLElement,
  quote: TextQuoteAnchor,
  doc: Document
): Range | null {
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const segments: Array<{ node: Text; start: number; end: number; rawToNorm: number[] }> = [];
  let normalized = "";
  let prevWasSpace = false;

  let node = walker.nextNode() as Text | null;
  while (node) {
    const parentEl = node.parentElement;
    if (
      parentEl &&
      !parentEl.closest("script, style, noscript, select2-feedback, [data-s2f-ui='true']")
    ) {
      const raw = node.data;
      const start = normalized.length;
      const rawToNorm: number[] = [];
      for (let i = 0; i < raw.length; i++) {
        const ch = raw[i];
        if (/\s/.test(ch)) {
          if (!prevWasSpace && normalized.length > 0) {
            rawToNorm.push(i);
            normalized += " ";
            prevWasSpace = true;
          }
        } else {
          rawToNorm.push(i);
          normalized += ch;
          prevWasSpace = false;
        }
      }
      const end = normalized.length;
      if (end > start) {
        segments.push({ node, start, end, rawToNorm });
      }
    }
    node = walker.nextNode() as Text | null;
  }

  const matchStart = findBestQuoteIndex(normalized, quote);
  if (matchStart < 0) return null;
  const matchEnd = matchStart + quote.exact.length;

  let startNode: Text | null = null;
  let startOffset = 0;
  let endNode: Text | null = null;
  let endOffset = 0;

  for (const seg of segments) {
    if (!startNode && matchStart >= seg.start && matchStart < seg.end) {
      startNode = seg.node;
      startOffset = seg.rawToNorm[matchStart - seg.start] ?? 0;
    }
    if (matchEnd > seg.start && matchEnd <= seg.end) {
      endNode = seg.node;
      const lastCharRaw = seg.rawToNorm[matchEnd - seg.start - 1] ?? seg.node.data.length - 1;
      endOffset = Math.min(seg.node.data.length, lastCharRaw + 1);
      break;
    }
  }

  if (!startNode || !endNode) return null;
  try {
    const range = doc.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    return range;
  } catch {
    return null;
  }
}

export interface ResolvedAnchorPosition {
  x: number;
  y: number;
  rect?: { top: number; left: number; width: number; height: number };
  element?: HTMLElement;
  range?: Range;
}

/**
 * Resolves any saved anchor (`element`, `text`, or `page`) to live viewport coordinates.
 */
export function resolveAnchorPosition(
  anchor: FeedbackAnchor,
  doc: Document = document
): ResolvedAnchorPosition | null {
  const vw = window.innerWidth;

  if (anchor.type === "text") {
    const range = findTextQuoteRange(anchor, doc);
    if (range) {
      const rect = range.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        return {
          x: rect.right,
          y: rect.top,
          rect: {
            top: rect.top,
            left: rect.left,
            width: Math.max(rect.width, 16),
            height: Math.max(rect.height, 16),
          },
          range,
        };
      }
    }
    // Fallback to container selector if text changed
    if (anchor.selector) {
      try {
        const el = doc.querySelector(anchor.selector) as HTMLElement | null;
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            return {
              x: rect.left + rect.width * (anchor.relX ?? 0.5),
              y: rect.top + rect.height * (anchor.relY ?? 0.5),
              rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
              element: el,
            };
          }
        }
      } catch {
        // ignore
      }
    }
    return null;
  }

  if (anchor.type === "element" && anchor.selector) {
    try {
      const el = doc.querySelector(anchor.selector) as HTMLElement | null;
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return {
            x: rect.left + rect.width * (anchor.relX ?? 0.5),
            y: rect.top + rect.height * (anchor.relY ?? 0.5),
            rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
            element: el,
          };
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  if (anchor.type === "page") {
    return {
      x: (anchor.docXPercent / 100) * vw,
      y: anchor.docY - window.scrollY,
    };
  }

  return null;
}
