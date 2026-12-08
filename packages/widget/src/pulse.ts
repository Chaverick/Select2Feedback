import type { PulseEventKind } from "@select2feedback/core";

const IGNORE_KEYS = [
  "s2f:pulse-ignore:v1",
  "stillrhythm:analytics-ignore:v1",
  "still:analytics-ignore:v1",
];
const GOOD_VISIT_THRESHOLD_SEC = 120; // 2 minutes active
const RETENTION_GAP_MS = 30 * 60 * 1000; // 30 minutes between distinct good sessions

interface GoodSessionsRecord {
  count: number;
  lastAt: number;
}

export interface PulseTrackerController {
  trackExplore: (featureKey: string) => void;
  setExcluded: (excluded: boolean) => void;
  isExcluded: () => boolean;
  stop: () => void;
}

function isLocalhost(): boolean {
  try {
    const h = window.location.hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "0.0.0.0" || h.endsWith(".local");
  } catch {
    return false;
  }
}

export function isPulseExcluded(): boolean {
  try {
    return IGNORE_KEYS.some((k) => window.localStorage.getItem(k) === "1");
  } catch {
    return false;
  }
}

export function setPulseExcluded(excluded: boolean): void {
  try {
    if (excluded) {
      window.localStorage.setItem(IGNORE_KEYS[0], "1");
    } else {
      for (const k of IGNORE_KEYS) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function handleQueryOverrides(): void {
  try {
    const url = new URL(window.location.href);
    const me = url.searchParams.get("me") ?? url.searchParams.get("notrack");
    if (me === "1" || me === "true") {
      setPulseExcluded(true);
      url.searchParams.delete("me");
      url.searchParams.delete("notrack");
      window.history.replaceState({}, "", url.toString());
    } else if (me === "0" || me === "false") {
      setPulseExcluded(false);
      url.searchParams.delete("me");
      url.searchParams.delete("notrack");
      window.history.replaceState({}, "", url.toString());
    }
  } catch {
    // ignore
  }
}

function generateVisitId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // fallback
  }
  return `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function getReferrerHost(): string {
  try {
    if (!document.referrer) return "direct";
    const host = new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, "");
    if (!host || host === window.location.hostname.toLowerCase()) return "direct";
    return host;
  } catch {
    return "direct";
  }
}

function getDeviceType(): "desktop" | "mobile" {
  try {
    const ua = navigator.userAgent || "";
    if (/Mobi|Android|iPhone|iPad|iPod/i.test(ua)) return "mobile";
    return window.innerWidth <= 720 ? "mobile" : "desktop";
  } catch {
    return "desktop";
  }
}

/**
 * Privacy-first 4-tier anonymous visit funnel across all projects:
 * 1. visit      — all page opens (including bounces)
 * 2. explorer   — interacted with >= 2 distinct controls/regions/scroll depth
 * 3. good_visit — stayed active >= 2 minutes on a visible tab
 * 4. retained   — came back >= 30 min later for a 2nd+ good session
 *
 * Zero cookies, zero IP storage, zero user IDs, supports `?me=1` self-exclusion.
 */
export function startPulseTracker(options: {
  projectId: string;
  apiBase: string;
  pageUrl?: string;
}): PulseTrackerController {
  handleQueryOverrides();

  const endpoint = options.apiBase.replace(/\/+$/, "");
  const projectId = options.projectId;
  const pageUrl = options.pageUrl || window.location.pathname;
  const storageKey = `s2f:pulse-good:${projectId}:v1`;
  const visitId = generateVisitId();

  let activeSec = 0;
  let sentExplorer = false;
  let sentGoodVisit = false;
  const explored = new Set<string>();

  const readGoodSessions = (): GoodSessionsRecord => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return { count: 0, lastAt: 0 };
      const parsed = JSON.parse(raw) as Partial<GoodSessionsRecord>;
      return {
        count: typeof parsed.count === "number" && parsed.count >= 0 ? parsed.count : 0,
        lastAt: typeof parsed.lastAt === "number" && parsed.lastAt >= 0 ? parsed.lastAt : 0,
      };
    } catch {
      return { count: 0, lastAt: 0 };
    }
  };

  const writeGoodSessions = (rec: GoodSessionsRecord): void => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(rec));
    } catch {
      // ignore
    }
  };

  const sendEvent = (event: PulseEventKind): void => {
    if (!endpoint || !projectId || isLocalhost() || isPulseExcluded()) return;

    const payload = JSON.stringify({
      projectId,
      pageUrl,
      vid: visitId,
      event,
      referrer: getReferrerHost(),
      device: getDeviceType(),
      activeSec,
    });

    const url = `${endpoint}/api/pulse`;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        const blob = new Blob([payload], { type: "text/plain;charset=UTF-8" });
        if (navigator.sendBeacon(url, blob)) return;
      }
    } catch {
      // fall through to fetch
    }

    try {
      void fetch(url, {
        method: "POST",
        mode: "cors",
        keepalive: true,
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: payload,
      }).catch(() => {});
    } catch {
      // silent by design
    }
  };

  const trackExplore = (key: string): void => {
    if (!key) return;
    explored.add(key);
    if (!sentExplorer && explored.size >= 2) {
      sentExplorer = true;
      sendEvent("explorer");
    }
  };

  // Auto-detect meaningful user interactions for Tier 2 (Explorer)
  const onClick = (e: MouseEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target || target.closest("select2-feedback")) return;
    const interactive = target.closest(
      "button, a, select, input, [role='tab'], [role='button'], [data-feedback-region]"
    ) as HTMLElement | null;
    if (!interactive) return;
    const sig =
      interactive.getAttribute("data-feedback-region") ||
      interactive.id ||
      interactive.getAttribute("aria-label") ||
      (interactive.textContent || "").trim().slice(0, 24) ||
      interactive.tagName;
    trackExplore(`click:${sig}`);
  };

  const onScroll = (): void => {
    const docH = document.documentElement.scrollHeight - window.innerHeight;
    if (docH > 120 && window.scrollY / docH >= 0.35) {
      trackExplore("scroll:35pct");
    }
  };

  document.addEventListener("click", onClick, { passive: true, capture: true });
  window.addEventListener("scroll", onScroll, { passive: true });

  // Tier 1: Visit
  sendEvent("visit");

  // Tiers 3 & 4: Active engagement ticker (Good visit >= 2m, Retained = 2nd+ good session >= 30m apart)
  const tickerId = window.setInterval(() => {
    if (sentGoodVisit) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;

    activeSec += 1;
    if (activeSec >= GOOD_VISIT_THRESHOLD_SEC) {
      sentGoodVisit = true;
      const now = Date.now();
      const prev = readGoodSessions();
      const isReturning = prev.count >= 1 && now - prev.lastAt >= RETENTION_GAP_MS;
      if (prev.count === 0 || now - prev.lastAt >= RETENTION_GAP_MS) {
        writeGoodSessions({ count: prev.count + 1, lastAt: now });
      }
      sendEvent(isReturning ? "retained" : "good_visit");
    }
  }, 1000);

  return {
    trackExplore,
    setExcluded: setPulseExcluded,
    isExcluded: isPulseExcluded,
    stop: () => {
      window.clearInterval(tickerId);
      document.removeEventListener("click", onClick, { capture: true });
      window.removeEventListener("scroll", onScroll);
    },
  };
}
