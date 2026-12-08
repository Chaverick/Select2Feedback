import type { FeedbackCategoryOption, FeedbackContextMap, FeedbackTheme, WidgetConfig } from "@select2feedback/core";
import { parseCategoryString } from "@select2feedback/core";
import { registerSelect2FeedbackElement, Select2FeedbackElement } from "./element.js";
import { isPulseExcluded, setPulseExcluded } from "./pulse.js";

export interface GlobalSelect2FeedbackAPI {
  element: Select2FeedbackElement | null;
  init: (config: WidgetConfig) => Select2FeedbackElement;
  open: () => void;
  close: () => void;
  toggle: () => void;
  refresh: () => Promise<void>;
  setContext: (fn?: () => FeedbackContextMap) => void;
  setCategories: (categories?: FeedbackCategoryOption[]) => void;
  setTheme: (theme: FeedbackTheme) => void;
  setAdminToken: (token?: string) => void;
  trackExplore: (featureKey: string) => void;
  setPulseExcluded: (excluded: boolean) => void;
  isPulseExcluded: () => boolean;
}

declare global {
  interface Window {
    Select2Feedback?: GlobalSelect2FeedbackAPI;
  }
}

registerSelect2FeedbackElement();

let mountedEl: Select2FeedbackElement | null = null;

function ensureMounted(config?: Partial<WidgetConfig>): Select2FeedbackElement {
  if (!mountedEl || !mountedEl.isConnected) {
    mountedEl = (document.querySelector("select2-feedback") as Select2FeedbackElement | null) ??
      (document.createElement("select2-feedback") as Select2FeedbackElement);
    if (!mountedEl.isConnected) {
      document.body.appendChild(mountedEl);
    }
  }
  if (config) {
    mountedEl.configure(config);
  }
  return mountedEl;
}

const api: GlobalSelect2FeedbackAPI = {
  get element() {
    return mountedEl;
  },
  init(config: WidgetConfig) {
    return ensureMounted(config);
  },
  open() {
    mountedEl?.open();
  },
  close() {
    mountedEl?.close();
  },
  toggle() {
    mountedEl?.toggle();
  },
  async refresh() {
    await mountedEl?.refreshPins();
  },
  setContext(fn) {
    mountedEl?.setContextGetter(fn);
  },
  setCategories(categories) {
    mountedEl?.setCategories(categories);
  },
  setTheme(theme) {
    mountedEl?.setAttribute("theme", theme);
  },
  setAdminToken(token) {
    mountedEl?.setAdminToken(token);
  },
  trackExplore(featureKey: string) {
    mountedEl?.trackExplore(featureKey);
  },
  setPulseExcluded(excluded: boolean) {
    setPulseExcluded(excluded);
  },
  isPulseExcluded() {
    return isPulseExcluded();
  },
};

if (typeof window !== "undefined") {
  window.Select2Feedback = api;
}

function autoMountFromScript(): void {
  const current =
    (document.currentScript as HTMLScriptElement | null) ??
    (document.querySelector("script[data-project][data-api]") as HTMLScriptElement | null);
  if (!current) return;

  const projectId = current.getAttribute("data-project");
  const apiBase = current.getAttribute("data-api");
  if (!projectId || !apiBase) return;

  const mount = () => {
    const rawCats = current.getAttribute("data-categories");
    const parsedCats = parseCategoryString(rawCats);
    ensureMounted({
      projectId,
      apiBase,
      theme: (current.getAttribute("data-theme") as FeedbackTheme | null) ?? "auto",
      position:
        (current.getAttribute("data-position") as WidgetConfig["position"] | null) ??
        "bottom-right",
      categories: parsedCats.length > 0 ? parsedCats : undefined,
      enableHelpfulness: current.getAttribute("data-helpfulness") !== "false",
      enableTextSelection: current.getAttribute("data-text-selection") !== "false",
      enablePulse: current.getAttribute("data-pulse") !== "false",
      launcherLabel: current.getAttribute("data-label") || undefined,
      triggerSelector: current.getAttribute("data-trigger") || undefined,
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
}

autoMountFromScript();
