import {
  buildElementAnchor,
  buildPinDeepLink,
  captureTextSelectionAnchor,
  clamp,
  DEFAULT_CATEGORIES,
  describeElement,
  formatPinForAIAgent,
  formatProjectReportMarkdown,
  getCategoryLabel,
  parseCategoryString,
  resolveAnchorPosition,
  resolveContextualCategories,
  resolveTargetElement,
  Select2FeedbackApiError,
  Select2FeedbackClient,
} from "@select2feedback/core";
import type {
  FeedbackAnchor,
  FeedbackCategoryOption,
  FeedbackContextMap,
  FeedbackPin,
  FeedbackSentiment,
  FeedbackTheme,
  LauncherPosition,
  ResolvedTheme,
  WidgetConfig,
} from "@select2feedback/core";
import { ICONS } from "./icons.js";
import { startPulseTracker, type PulseTrackerController } from "./pulse.js";
import { WIDGET_STYLES } from "./styles.js";

const AUTHOR_STORAGE_KEY = "s2f:author:v1";
const ADMIN_TOKEN_SESSION_KEY = "s2f:admin-token:v1";
const HOST_CURSOR_STYLE_ID = "s2f-host-cursor-style";

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
  kind?: "element" | "text";
}

interface DraftPinState {
  anchor: FeedbackAnchor;
  pinX: number;
  pinY: number;
  highlightRect?: HighlightRect;
  categories: FeedbackCategoryOption[];
  categorySource: "element" | "page" | "project" | "heuristic";
}

interface PositionedPin {
  pin: FeedbackPin;
  indexNumber: number;
  x: number;
  y: number;
  inViewport: boolean;
}

interface SelectionPillState {
  x: number;
  y: number;
  anchor: FeedbackAnchor;
  container: HTMLElement;
  rect: HighlightRect;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function computePopoverCoords(pinX: number, pinY: number): { left: number; top: number } | null {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw < 640) return null;
  const cardW = 364;
  const cardH = 380;
  let left = pinX + 22;
  if (left + cardW > vw - 16) {
    left = pinX - cardW - 22;
  }
  left = clamp(left, 16, vw - cardW - 16);
  const top = clamp(pinY - 40, 24, Math.max(24, vh - cardH - 86));
  return { left: Math.round(left), top: Math.round(top) };
}

function normalizeContext(raw: FeedbackContextMap | undefined): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === null || v === "") continue;
    out[k] = String(v);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export class Select2FeedbackElement extends HTMLElement {
  static observedAttributes = [
    "project-id",
    "api-base",
    "theme",
    "position",
    "categories",
    "enable-helpfulness",
    "enable-text-selection",
    "enable-pulse",
    "launcher-label",
    "trigger-selector",
    "page-url",
    "active",
  ];

  private shadow: ShadowRoot;
  private hoverLayer: HTMLDivElement;
  private flashLayer: HTMLDivElement;
  private pinsLayer: HTMLDivElement;
  private uiLayer: HTMLDivElement;
  private toastLayer: HTMLDivElement;

  private client: Select2FeedbackClient | null = null;
  private pulseController: PulseTrackerController | null = null;
  private pulseKey = "";
  private projectCategories: FeedbackCategoryOption[] = [];
  private customCategories: FeedbackCategoryOption[] | undefined;
  private contextGetter?: () => FeedbackContextMap;

  // Core UI state
  private _active = false;
  private pins: FeedbackPin[] = [];
  private loadingPins = false;
  private showPinsOnPage = true;
  private drawerOpen = false;
  private drawerFilter: "open" | "resolved" = "open";
  private draftPin: DraftPinState | null = null;
  private selectedPinId: string | null = null;
  private flashRect: HighlightRect | null = null;
  private selectionPill: SelectionPillState | null = null;

  // Composer state
  private commentText = "";
  private selectedCategory = "idea";
  private selectedSentiment: FeedbackSentiment | undefined = undefined;
  private authorName = "";
  private replyDraft = "";
  private submitting = false;
  private actionError: string | null = null;
  private adminPromptPinAction: (() => Promise<void>) | null = null;

  // Page-level helpfulness state
  private pageVote: FeedbackSentiment | null = null;
  private showVoteFollowup = false;

  // Positioning & listeners
  private positionedPins: PositionedPin[] = [];
  private rafId: number | null = null;
  private toastTimer: number | null = null;
  private flashTimer: number | null = null;
  private suppressClickUntil = 0;
  private openedFromSelectionPill = false;
  private pointerDownPos: { x: number; y: number } | null = null;
  private isDraggingText = false;
  private mediaQuery: MediaQueryList | null = null;
  private themeObserver: MutationObserver | null = null;
  private boundTriggerEl: Element | null = null;
  private deepLinkHandled = false;

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: "open" });

    const styleEl = document.createElement("style");
    styleEl.textContent = WIDGET_STYLES;
    this.shadow.appendChild(styleEl);

    this.hoverLayer = document.createElement("div");
    this.flashLayer = document.createElement("div");
    this.pinsLayer = document.createElement("div");
    this.uiLayer = document.createElement("div");
    this.toastLayer = document.createElement("div");

    this.shadow.append(
      this.hoverLayer,
      this.flashLayer,
      this.pinsLayer,
      this.uiLayer,
      this.toastLayer
    );

    try {
      this.authorName = window.localStorage.getItem(AUTHOR_STORAGE_KEY) || "";
    } catch {
      this.authorName = "";
    }
  }

  // Public JS properties for React wrapper & imperative usage
  get active(): boolean {
    return this._active;
  }

  set active(val: boolean) {
    const next = Boolean(val);
    if (this._active === next) return;
    this._active = next;
    if (!next) {
      this.draftPin = null;
      this.selectedPinId = null;
      this.drawerOpen = false;
      this.actionError = null;
      this.adminPromptPinAction = null;
      this.openedFromSelectionPill = false;
      this.pointerDownPos = null;
      this.isDraggingText = false;
      this.clearHoverBox();
    } else {
      this.selectionPill = null;
      void this.refreshPins();
    }
    this.syncHostPickingState();
    this.recomputePinPositions();
    this.renderUi();
    this.dispatchEvent(new CustomEvent("s2f:active-change", { detail: { active: next } }));
  }

  configure(config: Partial<WidgetConfig>): void {
    if (config.projectId !== undefined) this.setAttribute("project-id", config.projectId);
    if (config.apiBase !== undefined) this.setAttribute("api-base", config.apiBase);
    if (config.theme !== undefined) this.setAttribute("theme", config.theme);
    if (config.position !== undefined) this.setAttribute("position", config.position);
    if (config.launcherLabel !== undefined) this.setAttribute("launcher-label", config.launcherLabel);
    if (config.triggerSelector !== undefined) this.setAttribute("trigger-selector", config.triggerSelector);
    if (config.pageUrl !== undefined) this.setAttribute("page-url", config.pageUrl);
    if (config.enableHelpfulness !== undefined) {
      this.setAttribute("enable-helpfulness", String(config.enableHelpfulness));
    }
    if (config.enableTextSelection !== undefined) {
      this.setAttribute("enable-text-selection", String(config.enableTextSelection));
    }
    if (config.enablePulse !== undefined) {
      this.setAttribute("enable-pulse", String(config.enablePulse));
    }
    if (config.categories !== undefined) {
      this.customCategories = config.categories;
    }
    if (config.getContext !== undefined) {
      this.contextGetter = config.getContext;
    }
    if (config.adminToken !== undefined) {
      this.setAdminToken(config.adminToken);
    }
    this.initClient();
    this.ensurePulseStarted();
    this.resolveAndApplyTheme();
    this.bindCustomTrigger();
    this.renderUi();
  }

  trackExplore(featureKey: string): void {
    this.pulseController?.trackExplore(featureKey);
  }

  setContextGetter(fn?: () => FeedbackContextMap): void {
    this.contextGetter = fn;
  }

  setCategories(categories?: FeedbackCategoryOption[]): void {
    this.customCategories = categories;
  }

  setAdminToken(token?: string): void {
    const clean = token?.trim() || "";
    try {
      if (clean) window.sessionStorage.setItem(ADMIN_TOKEN_SESSION_KEY, clean);
      else window.sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY);
    } catch {
      // ignore
    }
    this.client?.setAdminToken(clean || undefined);
  }

  open(): void {
    this.active = true;
  }

  close(): void {
    this.active = false;
  }

  toggle(): void {
    this.active = !this._active;
  }

  async refreshPins(): Promise<void> {
    if (!this.client) return;
    const projectId = this.getProjectId();
    if (!projectId) return;
    this.loadingPins = true;
    this.renderUi();
    try {
      this.pins = await this.client.listPins({
        projectId,
        pageUrl: this.getPageUrl(),
        status: "all",
      });
      this.dispatchEvent(
        new CustomEvent("s2f:pins-change", {
          detail: {
            pins: this.pins,
            openCount: this.pins.filter((p) => p.status === "open").length,
          },
        })
      );
      if (!this.deepLinkHandled) {
        this.checkDeepLinkHash();
      }
    } catch {
      // Ignore offline/network errors silently during background fetch
    } finally {
      this.loadingPins = false;
      this.recomputePinPositions();
      this.renderUi();
    }
  }

  connectedCallback(): void {
    this.initClient();
    this.ensurePulseStarted();
    this.resolveAndApplyTheme();
    this.bindCustomTrigger();
    this.attachGlobalListeners();
    this.renderUi();
    void this.loadProjectConfig();
    void this.refreshPins();
  }

  disconnectedCallback(): void {
    this.pulseController?.stop();
    this.pulseController = null;
    this.pulseKey = "";
    this.detachGlobalListeners();
    this.unbindCustomTrigger();
    document.body.removeAttribute("data-s2f-picking");
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
  }

  attributeChangedCallback(name: string, _oldVal: string | null, newVal: string | null): void {
    if (name === "project-id" || name === "api-base" || name === "enable-pulse") {
      this.initClient();
      if (this.isConnected) {
        this.ensurePulseStarted();
        if (name !== "enable-pulse") {
          void this.loadProjectConfig();
          void this.refreshPins();
        }
      }
    } else if (name === "theme") {
      this.resolveAndApplyTheme();
    } else if (name === "categories") {
      const parsed = parseCategoryString(newVal);
      this.customCategories = parsed.length > 0 ? parsed : undefined;
    } else if (name === "trigger-selector") {
      this.bindCustomTrigger();
    } else if (name === "active") {
      const wantActive = newVal !== null && newVal !== "false";
      if (this._active !== wantActive) this.active = wantActive;
    }
    this.renderUi();
  }

  private isPulseEnabled(): boolean {
    return this.getAttribute("enable-pulse") !== "false";
  }

  private ensurePulseStarted(): void {
    const enabled = this.isPulseEnabled();
    const apiBase = this.getApiBase();
    const projectId = this.getProjectId();
    if (!enabled || !apiBase || !projectId) {
      this.pulseController?.stop();
      this.pulseController = null;
      this.pulseKey = "";
      return;
    }
    const nextKey = `${projectId}::${apiBase}`;
    if (this.pulseController && this.pulseKey === nextKey) return;
    this.pulseController?.stop();
    this.pulseKey = nextKey;
    this.pulseController = startPulseTracker({
      projectId,
      apiBase,
      pageUrl: window.location.pathname,
    });
  }

  private getProjectId(): string {
    return (this.getAttribute("project-id") || "default").trim();
  }

  private getApiBase(): string {
    return (this.getAttribute("api-base") || "").trim();
  }

  private getPageUrl(): string {
    const custom = this.getAttribute("page-url");
    if (custom) return custom;
    return window.location.pathname + window.location.search;
  }

  private getPosition(): LauncherPosition {
    const pos = this.getAttribute("position");
    if (pos === "bottom-left" || pos === "none") return pos;
    return "bottom-right";
  }

  private isHelpfulnessEnabled(): boolean {
    return this.getAttribute("enable-helpfulness") !== "false";
  }

  private isTextSelectionEnabled(): boolean {
    return this.getAttribute("enable-text-selection") !== "false";
  }

  private getThemeSetting(): FeedbackTheme {
    const t = this.getAttribute("theme");
    if (t === "light" || t === "dark") return t;
    return "auto";
  }

  private getResolvedTheme(): ResolvedTheme {
    const attr = this.getAttribute("data-resolved-theme");
    return attr === "dark" ? "dark" : "light";
  }

  private isPicking(): boolean {
    return this._active && !this.draftPin && !this.drawerOpen && !this.selectedPinId;
  }

  private initClient(): void {
    const apiBase = this.getApiBase();
    if (!apiBase) {
      this.client = null;
      return;
    }
    let storedToken: string | undefined;
    try {
      storedToken = window.sessionStorage.getItem(ADMIN_TOKEN_SESSION_KEY) || undefined;
    } catch {
      storedToken = undefined;
    }
    this.client = new Select2FeedbackClient({
      apiBase,
      adminToken: storedToken,
    });
  }

  private async loadProjectConfig(): Promise<void> {
    if (!this.client) return;
    try {
      const cfg = await this.client.getProjectConfig(this.getProjectId());
      if (cfg?.categories && cfg.categories.length > 0) {
        this.projectCategories = cfg.categories;
      }
    } catch {
      // Optional config fetch; fall back gracefully
    }
  }

  private resolveAndApplyTheme(): void {
    const setting = this.getThemeSetting();
    let resolved: ResolvedTheme = "light";

    if (setting === "dark" || setting === "light") {
      resolved = setting;
    } else {
      const htmlTheme =
        document.documentElement.getAttribute("data-theme") ||
        document.body?.getAttribute("data-theme");
      if (htmlTheme === "dark") {
        resolved = "dark";
      } else if (htmlTheme === "light") {
        resolved = "light";
      } else if (
        document.documentElement.classList.contains("dark") ||
        document.body?.classList.contains("dark")
      ) {
        resolved = "dark";
      } else if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
        resolved = "dark";
      }
    }

    this.setAttribute("data-resolved-theme", resolved);
  }

  private ensureHostCursorStyle(): void {
    if (document.getElementById(HOST_CURSOR_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = HOST_CURSOR_STYLE_ID;
    style.textContent = `body[data-s2f-picking="true"] * { cursor: crosshair !important; } body[data-s2f-picking="true"] select2-feedback { cursor: default !important; }`;
    document.head.appendChild(style);
  }

  private syncHostPickingState(): void {
    if (this.isPicking()) {
      this.ensureHostCursorStyle();
      document.body.setAttribute("data-s2f-picking", "true");
    } else {
      document.body.removeAttribute("data-s2f-picking");
    }
  }

  private bindCustomTrigger(): void {
    this.unbindCustomTrigger();
    const sel = this.getAttribute("trigger-selector");
    if (!sel) return;
    try {
      const el = document.querySelector(sel);
      if (el) {
        el.addEventListener("click", this.handleCustomTriggerClick);
        this.boundTriggerEl = el;
      }
    } catch {
      // ignore invalid selector
    }
  }

  private unbindCustomTrigger(): void {
    if (this.boundTriggerEl) {
      this.boundTriggerEl.removeEventListener("click", this.handleCustomTriggerClick);
      this.boundTriggerEl = null;
    }
  }

  private handleCustomTriggerClick = (e: Event): void => {
    e.preventDefault();
    this.toggle();
  };

  private attachGlobalListeners(): void {
    window.addEventListener("scroll", this.handleViewportChange, { passive: true });
    window.addEventListener("resize", this.handleViewportChange, { passive: true });
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("hashchange", this.handleHashChange);
    document.addEventListener("pointerdown", this.handlePointerDown, { passive: true });
    document.addEventListener("pointermove", this.handlePointerMove, { passive: true });
    document.addEventListener("click", this.handleClickCapture, { capture: true });
    document.addEventListener("mouseup", this.handleSelectionEnd);
    document.addEventListener("touchend", this.handleSelectionEnd, { passive: true });

    this.mediaQuery = window.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
    this.mediaQuery?.addEventListener?.("change", this.handleThemeMutation);

    this.themeObserver = new MutationObserver(this.handleThemeMutation);
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    });
  }

  private detachGlobalListeners(): void {
    window.removeEventListener("scroll", this.handleViewportChange);
    window.removeEventListener("resize", this.handleViewportChange);
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("hashchange", this.handleHashChange);
    document.removeEventListener("pointerdown", this.handlePointerDown);
    document.removeEventListener("pointermove", this.handlePointerMove);
    document.removeEventListener("click", this.handleClickCapture, { capture: true });
    document.removeEventListener("mouseup", this.handleSelectionEnd);
    document.removeEventListener("touchend", this.handleSelectionEnd);
    this.mediaQuery?.removeEventListener?.("change", this.handleThemeMutation);
    this.themeObserver?.disconnect();
  }

  private handleThemeMutation = (): void => {
    if (this.getThemeSetting() === "auto") {
      this.resolveAndApplyTheme();
    }
  };

  private handleViewportChange = (): void => {
    if (!this._active) {
      if (this.selectionPill) {
        this.selectionPill = null;
        this.renderUi();
      }
      return;
    }
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      this.recomputePinPositions();
    });
  };

  private handleHashChange = (): void => {
    this.deepLinkHandled = false;
    this.checkDeepLinkHash();
  };

  private checkDeepLinkHash(): void {
    const hash = window.location.hash || "";
    const match = hash.match(/#(?:s2f|pin)=([^&]+)/);
    if (!match) return;
    const targetId = decodeURIComponent(match[1]);
    const pin = this.pins.find((p) => p.id === targetId);
    if (!pin) return;
    this.deepLinkHandled = true;
    if (!this._active) {
      this._active = true;
      this.syncHostPickingState();
    }
    this.locatePin(pin);
  }

  private isEventInsideWidget(e: Event): boolean {
    const path = e.composedPath?.() ?? [];
    return path.includes(this);
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.isEventInsideWidget(e)) return;
    if (this.selectionPill && !this._active) {
      this.selectionPill = null;
      this.renderUi();
    }
    if (this.isPicking() && e.button === 0) {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.isDraggingText = false;
    } else {
      this.pointerDownPos = null;
      this.isDraggingText = false;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.isPicking() || e.pointerType === "touch") return;
    if (this.pointerDownPos && (e.buttons & 1) === 1) {
      const dist = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (dist > 4) {
        this.isDraggingText = true;
        this.clearHoverBox();
        return;
      }
    }
    if (this.isEventInsideWidget(e)) {
      this.clearHoverBox();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('[data-s2f-ui="true"], [data-feedback-ui="true"]')) {
      this.clearHoverBox();
      return;
    }
    const el = resolveTargetElement(target);
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      this.clearHoverBox();
      return;
    }
    this.renderHoverBox(rect, describeElement(el));
  };

  private clearHoverBox(): void {
    if (this.hoverLayer.innerHTML) {
      this.hoverLayer.innerHTML = "";
    }
  }

  private renderHoverBox(rect: DOMRect, label: string): void {
    this.hoverLayer.innerHTML = `<div class="s2f-hover-outline" style="top:${Math.round(rect.top)}px;left:${Math.round(rect.left)}px;width:${Math.round(rect.width)}px;height:${Math.round(rect.height)}px" aria-hidden="true"><span class="s2f-hover-tag">${escapeHtml(label)}</span></div>`;
  }

  private clearBrowserSelection(): void {
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore
    }
  }

  private processSelection = (wasDragging: boolean): boolean => {
    const sel = window.getSelection();
    const captured = captureTextSelectionAnchor(sel, document);

    if (!captured) {
      if (this.selectionPill) {
        this.selectionPill = null;
        this.renderUi();
      }
      return false;
    }

    const highlightRect: HighlightRect = {
      top: captured.rect.top,
      left: captured.rect.left,
      width: Math.max(captured.rect.width, 16),
      height: Math.max(captured.rect.height, 16),
      kind: "text",
    };

    // If already actively picking, open the composer directly for the selected text!
    if (this.isPicking()) {
      this.suppressClickUntil = Date.now() + 400;
      this.startDraftFromAnchor(
        captured.anchor,
        captured.container,
        captured.rect.right,
        captured.rect.top,
        highlightRect
      );
      return true;
    }

    // Otherwise (normal browsing), show a subtle floating "Comment on selection" pill
    if (!this._active && captured.anchor.textQuote && captured.anchor.textQuote.exact.length >= 3) {
      this.selectionPill = {
        x: clamp(captured.rect.left + captured.rect.width / 2, 90, window.innerWidth - 90),
        y: Math.max(44, captured.rect.top - 8),
        anchor: captured.anchor,
        container: captured.container,
        rect: highlightRect,
      };
      this.renderUi();
      return true;
    }

    return wasDragging;
  };

  private handleSelectionEnd = (e: Event): void => {
    const wasDragging = this.isDraggingText;
    this.pointerDownPos = null;
    this.isDraggingText = false;

    if (!this.isTextSelectionEnabled()) return;
    if (this.isEventInsideWidget(e)) return;

    // In active picking mode, check synchronously BEFORE the browser's click event fires
    if (this.isPicking()) {
      const capturedNow = this.processSelection(wasDragging);
      if (capturedNow || wasDragging) {
        this.suppressClickUntil = Date.now() + 400;
        return;
      }
    }

    // Also run after a tick for double-click / touch word selection finalization
    window.setTimeout(() => {
      this.processSelection(wasDragging);
    }, 10);
  };

  private handleClickCapture = (e: MouseEvent): void => {
    if (!this.isPicking()) return;
    if (this.isEventInsideWidget(e)) return;

    const target = e.target as HTMLElement | null;
    if (!target || target.closest('[data-s2f-ui="true"], [data-feedback-ui="true"]')) {
      return;
    }

    // If user just finished dragging a text selection, don't override it with a click
    if (Date.now() < this.suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    const activeSelection = window.getSelection();
    if (
      this.isTextSelectionEnabled() &&
      activeSelection &&
      !activeSelection.isCollapsed &&
      activeSelection.toString().trim().length >= 2
    ) {
      e.preventDefault();
      e.stopPropagation();
      this.processSelection(true);
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const el = resolveTargetElement(target);
    const rect = el.getBoundingClientRect();
    const anchor = buildElementAnchor(el, e.clientX, e.clientY, e.pageX, e.pageY);
    this.startDraftFromAnchor(anchor, el, e.clientX, e.clientY, {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
      kind: "element",
    });
  };

  private startDraftFromAnchor(
    anchor: FeedbackAnchor,
    targetElement: HTMLElement | null,
    pinX: number,
    pinY: number,
    highlightRect?: HighlightRect,
    presetSentiment?: FeedbackSentiment
  ): void {
    const resolved = resolveContextualCategories({
      targetElement,
      anchorType: anchor.type,
      widgetCategories: this.customCategories,
      projectCategories: this.projectCategories,
      doc: document,
    });

    const cats = resolved.categories.length > 0 ? resolved.categories : DEFAULT_CATEGORIES;
    this.selectedCategory = cats[0].id;
    if (presetSentiment !== undefined) {
      this.selectedSentiment = presetSentiment;
    }

    this.clearHoverBox();
    this.selectionPill = null;
    this.selectedPinId = null;
    this.drawerOpen = false;
    this.actionError = null;
    this.draftPin = {
      anchor,
      pinX,
      pinY,
      highlightRect,
      categories: cats,
      categorySource: resolved.source,
    };

    this.syncHostPickingState();
    this.renderFlashLayer();
    this.renderUi();

    if (window.innerWidth >= 640) {
      window.setTimeout(() => {
        const ta = this.shadow.getElementById("s2f-comment-input") as HTMLTextAreaElement | null;
        ta?.focus();
      }, 30);
    }
  }

  private cancelDraft(): void {
    const shouldExit = this.openedFromSelectionPill;
    this.draftPin = null;
    this.commentText = "";
    this.selectedSentiment = undefined;
    this.actionError = null;
    this.openedFromSelectionPill = false;
    this.clearBrowserSelection();

    if (shouldExit) {
      this.close();
      return;
    }

    this.syncHostPickingState();
    this.renderFlashLayer();
    this.renderPinsLayer();
    this.renderUi();
  }

  private openGeneralFeedback(presetSentiment?: FeedbackSentiment): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const anchor: FeedbackAnchor = {
      type: "page",
      regionLabel: "General page feedback",
      docXPercent: 50,
      docY: Math.round(window.scrollY + Math.min(240, vh * 0.3)),
      viewportWidth: vw,
      viewportHeight: vh,
    };
    this.startDraftFromAnchor(
      anchor,
      null,
      Math.round(vw / 2),
      Math.round(Math.min(220, vh * 0.28)),
      undefined,
      presetSentiment
    );
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this._active || e.key !== "Escape") return;
    if (this.draftPin) {
      this.cancelDraft();
    } else if (this.selectedPinId) {
      this.selectedPinId = null;
      this.adminPromptPinAction = null;
      this.syncHostPickingState();
      this.renderUi();
    } else if (this.drawerOpen) {
      this.drawerOpen = false;
      this.syncHostPickingState();
      this.renderUi();
    } else {
      this.close();
    }
  };

  private showToast(msg: string, isError = false): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastLayer.innerHTML = `<div class="s2f-toast" role="status">${isError ? "" : ICONS.check}<span>${escapeHtml(msg)}</span></div>`;
    this.toastTimer = window.setTimeout(() => {
      this.toastLayer.innerHTML = "";
    }, 3000);
  }

  private recomputePinPositions(): void {
    if (!this._active || !this.showPinsOnPage) {
      this.positionedPins = [];
      this.pinsLayer.innerHTML = "";
      return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const visibleList = this.pins.filter(
      (p) => p.status === "open" || p.id === this.selectedPinId
    );
    const out: PositionedPin[] = [];

    visibleList.forEach((pin, idx) => {
      const pos = resolveAnchorPosition(pin.anchor, document);
      if (pos) {
        const inViewport = pos.x >= -24 && pos.x <= vw + 24 && pos.y >= 56 && pos.y <= vh - 24;
        out.push({
          pin,
          indexNumber: idx + 1,
          x: clamp(pos.x, 18, vw - 18),
          y: pos.y,
          inViewport,
        });
      }
    });

    this.positionedPins = out;
    this.renderPinsLayer();
  }

  private renderFlashLayer(): void {
    const rect = this.draftPin?.highlightRect ?? this.flashRect;
    if (!rect) {
      this.flashLayer.innerHTML = "";
      return;
    }
    const cls =
      rect.kind === "text"
        ? "s2f-selected-outline s2f-selected-outline--text"
        : "s2f-selected-outline";
    this.flashLayer.innerHTML = `<div class="${cls}" style="top:${Math.round(rect.top)}px;left:${Math.round(rect.left)}px;width:${Math.round(rect.width)}px;height:${Math.round(rect.height)}px" aria-hidden="true"></div>`;
  }

  private renderPinsLayer(): void {
    if (!this._active) {
      this.pinsLayer.innerHTML = "";
      return;
    }

    const parts: string[] = [];
    if (this.showPinsOnPage) {
      for (const item of this.positionedPins) {
        if (!item.inViewport) continue;
        const isSelected = item.pin.id === this.selectedPinId;
        const classes = [
          "s2f-pin",
          item.pin.status === "resolved" ? "s2f-pin--resolved" : "",
          item.pin.anchor.type === "text" && item.pin.status === "open" ? "s2f-pin--text" : "",
          isSelected ? "s2f-pin--active" : "",
        ]
          .filter(Boolean)
          .join(" ");
        parts.push(
          `<button type="button" class="${classes}" data-pin-id="${escapeHtml(item.pin.id)}" style="left:${Math.round(item.x)}px;top:${Math.round(item.y)}px" title="${escapeHtml(`${item.pin.author}: ${item.pin.comment}`)}" aria-label="View feedback ${item.indexNumber}"><span>${item.indexNumber}</span></button>`
        );
      }
    }

    if (this.draftPin) {
      parts.push(
        `<div class="s2f-pin s2f-pin--draft ${this.draftPin.anchor.type === "text" ? "s2f-pin--text" : ""}" style="left:${Math.round(this.draftPin.pinX)}px;top:${Math.round(this.draftPin.pinY)}px" aria-hidden="true"><span>+</span></div>`
      );
    }

    this.pinsLayer.innerHTML = parts.join("");

    this.pinsLayer.querySelectorAll<HTMLButtonElement>("[data-pin-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-pin-id");
        if (!id) return;
        this.draftPin = null;
        this.drawerOpen = false;
        this.adminPromptPinAction = null;
        this.selectedPinId = this.selectedPinId === id ? null : id;
        this.syncHostPickingState();
        this.renderFlashLayer();
        this.renderPinsLayer();
        this.renderUi();
      });
    });
  }

  private locatePin(pin: FeedbackPin): void {
    this.drawerOpen = false;
    this.draftPin = null;
    this.showPinsOnPage = true;
    this.syncHostPickingState();

    const pos = resolveAnchorPosition(pin.anchor, document);
    if (pos?.range) {
      const el =
        pos.range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
          ? (pos.range.commonAncestorContainer as HTMLElement)
          : pos.range.commonAncestorContainer.parentElement;
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => {
        const updated = resolveAnchorPosition(pin.anchor, document);
        if (updated?.rect) {
          this.triggerFlash({ ...updated.rect, kind: "text" });
        }
        this.selectedPinId = pin.id;
        this.recomputePinPositions();
        this.renderUi();
      }, 360);
      return;
    }

    if (pos?.element) {
      pos.element.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => {
        const rect = pos.element!.getBoundingClientRect();
        this.triggerFlash({
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          kind: "element",
        });
        this.selectedPinId = pin.id;
        this.recomputePinPositions();
        this.renderUi();
      }, 360);
      return;
    }

    if (pin.anchor.type === "page") {
      window.scrollTo({ top: Math.max(0, pin.anchor.docY - 180), behavior: "smooth" });
      window.setTimeout(() => {
        this.selectedPinId = pin.id;
        this.recomputePinPositions();
        this.renderUi();
      }, 360);
      return;
    }

    // Target element isn't mounted right now (e.g. dynamic card or another filter state)
    this.selectedPinId = pin.id;
    this.renderUi();
    this.showToast("Target isn't on screen right now — showing saved feedback");
  }

  private triggerFlash(rect: HighlightRect): void {
    if (this.flashTimer !== null) window.clearTimeout(this.flashTimer);
    this.flashRect = rect;
    this.renderFlashLayer();
    this.flashTimer = window.setTimeout(() => {
      this.flashRect = null;
      this.renderFlashLayer();
    }, 1800);
  }

  private async submitPageVote(value: FeedbackSentiment): Promise<void> {
    this.pageVote = value;
    this.showVoteFollowup = true;
    this.renderUi();

    if (!this.client) {
      this.showToast(value === "up" ? "Marked helpful" : "Feedback noted");
      return;
    }

    try {
      await this.client.submitRating({
        projectId: this.getProjectId(),
        pageUrl: this.getPageUrl(),
        value,
      });
      this.showToast(value === "up" ? "Thanks for the thumbs up!" : "Thanks — tell us what to improve");
    } catch {
      this.showToast("Could not save rating", true);
    }
  }

  private async submitDraftPin(): Promise<void> {
    if (!this.draftPin || this.submitting) return;
    const trimmed = this.commentText.trim();
    if (!trimmed) {
      this.actionError = "Please write a short note before posting.";
      this.renderUi();
      return;
    }
    if (!this.client) {
      this.actionError = "Missing api-base configuration.";
      this.renderUi();
      return;
    }

    this.submitting = true;
    this.actionError = null;
    this.renderUi();

    try {
      const cleanAuthor = this.authorName.trim();
      if (cleanAuthor) {
        try {
          window.localStorage.setItem(AUTHOR_STORAGE_KEY, cleanAuthor);
        } catch {
          // ignore
        }
      }

      const catObj = this.draftPin.categories.find((c) => c.id === this.selectedCategory);
      const context = normalizeContext(this.contextGetter?.());

      const pin = await this.client.createPin({
        projectId: this.getProjectId(),
        pageUrl: this.getPageUrl(),
        author: cleanAuthor || "Anonymous",
        category: this.selectedCategory,
        categoryLabel: catObj?.label,
        sentiment: this.selectedSentiment,
        comment: trimmed,
        anchor: this.draftPin.anchor,
        context,
        theme: this.getResolvedTheme(),
      });

      this.pins = [pin, ...this.pins];
      this.draftPin = null;
      this.commentText = "";
      this.selectedSentiment = undefined;
      this.openedFromSelectionPill = false;
      this.clearBrowserSelection();
      this.showPinsOnPage = true;
      this.selectedPinId = pin.id;
      this.syncHostPickingState();
      this.renderFlashLayer();
      this.recomputePinPositions();
      this.renderUi();
      this.showToast("Feedback pinned to page");
      this.dispatchEvent(new CustomEvent("s2f:pin-created", { detail: { pin } }));
      this.dispatchEvent(
        new CustomEvent("s2f:pins-change", {
          detail: {
            pins: this.pins,
            openCount: this.pins.filter((p) => p.status === "open").length,
          },
        })
      );
    } catch (err) {
      this.actionError = err instanceof Error ? err.message : "Failed to save feedback.";
      this.renderUi();
    } finally {
      this.submitting = false;
      this.renderUi();
    }
  }

  private async submitReply(pin: FeedbackPin): Promise<void> {
    if (!this.client) return;
    const body = this.replyDraft.trim();
    if (!body) return;

    try {
      const reply = await this.client.addReply(pin.id, {
        author: this.authorName.trim() || "Anonymous",
        body,
      });
      this.pins = this.pins.map((p) =>
        p.id === pin.id ? { ...p, replies: [...p.replies, reply] } : p
      );
      this.replyDraft = "";
      this.renderUi();
      this.showToast("Reply added");
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : "Could not add reply", true);
    }
  }

  private async handleUpvote(pin: FeedbackPin): Promise<void> {
    if (!this.client) return;
    try {
      const updated = await this.client.upvotePin(pin.id);
      this.pins = this.pins.map((p) => (p.id === pin.id ? updated : p));
      this.renderUi();
      this.showToast("Upvoted feedback");
    } catch {
      this.showToast("Could not upvote", true);
    }
  }

  private async handleToggleResolve(pin: FeedbackPin): Promise<void> {
    if (!this.client) return;
    const nextStatus = pin.status === "open" ? "resolved" : "open";
    try {
      const updated = await this.client.updatePin(pin.id, { status: nextStatus });
      this.pins = this.pins.map((p) => (p.id === pin.id ? updated : p));
      if (nextStatus === "resolved" && this.selectedPinId === pin.id) {
        this.selectedPinId = null;
      }
      this.adminPromptPinAction = null;
      this.recomputePinPositions();
      this.renderUi();
      this.showToast(nextStatus === "resolved" ? "Marked resolved" : "Reopened comment");
    } catch (err) {
      if (err instanceof Select2FeedbackApiError && err.status === 401) {
        this.adminPromptPinAction = () => this.handleToggleResolve(pin);
        this.renderUi();
      } else {
        this.showToast(err instanceof Error ? err.message : "Could not update status", true);
      }
    }
  }

  private async handleDeletePin(pinId: string): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.deletePin(pinId);
      this.pins = this.pins.filter((p) => p.id !== pinId);
      if (this.selectedPinId === pinId) this.selectedPinId = null;
      this.adminPromptPinAction = null;
      this.recomputePinPositions();
      this.renderUi();
      this.showToast("Comment removed");
    } catch (err) {
      if (err instanceof Select2FeedbackApiError && err.status === 401) {
        this.adminPromptPinAction = () => this.handleDeletePin(pinId);
        this.renderUi();
      } else {
        this.showToast(err instanceof Error ? err.message : "Could not delete comment", true);
      }
    }
  }

  private async copyText(text: string, successMessage: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.showToast(successMessage);
    } catch {
      this.showToast("Clipboard unavailable", true);
    }
  }

  private renderUi(): void {
    const openPins = this.pins.filter((p) => p.status === "open");
    const resolvedPins = this.pins.filter((p) => p.status === "resolved");
    const parts: string[] = [];

    // 1. Floating text selection pill (when browsing normally and highlighting text)
    if (!this._active && this.selectionPill) {
      parts.push(
        `<button type="button" id="s2f-selection-pill-btn" class="s2f-selection-pill" style="left:${Math.round(this.selectionPill.x)}px;top:${Math.round(this.selectionPill.y)}px">${ICONS.quote}<span>Comment on text</span></button>`
      );
    }

    // 2. Floating launcher (when inactive and position !== 'none')
    if (!this._active && this.getPosition() !== "none") {
      const leftCls = this.getPosition() === "bottom-left" ? "s2f-launcher--left" : "";
      const followupLeftCls = this.getPosition() === "bottom-left" ? "s2f-rate-followup--left" : "";
      const label = this.getAttribute("launcher-label") || "Feedback";

      if (this.showVoteFollowup && this.pageVote) {
        parts.push(`
          <div class="s2f-rate-followup ${followupLeftCls}" role="status">
            <span>${this.pageVote === "up" ? "Glad it helped!" : "Sorry to hear that."}</span>
            <button type="button" id="s2f-followup-pin-btn" class="s2f-btn s2f-btn--primary" style="height:26px;padding:0 10px">Pin why</button>
            <button type="button" id="s2f-followup-close-btn" class="s2f-icon-btn" aria-label="Dismiss">${ICONS.close}</button>
          </div>
        `);
      }

      parts.push(`
        <div class="s2f-launcher ${leftCls}" role="region" aria-label="Page feedback and helpfulness">
          ${
            this.isHelpfulnessEnabled()
              ? `<div class="s2f-launcher-rate" role="group" aria-label="Was this page helpful?">
                  <span class="s2f-launcher-rate-label">Helpful?</span>
                  <button type="button" id="s2f-page-vote-up" class="s2f-rate-icon-btn ${this.pageVote === "up" ? "s2f-rate-icon-btn--up-on" : ""}" title="Helpful" aria-label="Thumbs up">${ICONS.thumbUp}</button>
                  <button type="button" id="s2f-page-vote-down" class="s2f-rate-icon-btn ${this.pageVote === "down" ? "s2f-rate-icon-btn--down-on" : ""}" title="Needs work" aria-label="Thumbs down">${ICONS.thumbDown}</button>
                </div>`
              : ""
          }
          <button type="button" id="s2f-launcher-open" class="s2f-launcher-btn">
            ${ICONS.pin}
            <span>${escapeHtml(label)}</span>
            ${openPins.length > 0 ? `<span class="s2f-launcher-badge">${openPins.length}</span>` : ""}
          </button>
        </div>
      `);
    }

    // 3. Active Feedback Overlay (Composer, Viewer, Drawer, Dock)
    if (this._active) {
      // 3a. Draft Composer Popover
      if (this.draftPin) {
        const coords = computePopoverCoords(this.draftPin.pinX, this.draftPin.pinY);
        const styleAttr = coords ? `style="left:${coords.left}px;top:${coords.top}px"` : "";
        const isText = this.draftPin.anchor.type === "text";
        const ctxPreview = normalizeContext(this.contextGetter?.());
        const ctxSummary = ctxPreview
          ? Object.entries(ctxPreview)
              .slice(0, 4)
              .map(([k, v]) => `${k}: ${v}`)
              .join(" · ")
          : "";

        parts.push(`
          <div class="s2f-popover" role="dialog" aria-label="Leave pinned feedback" ${styleAttr}>
            <div class="s2f-popover-head">
              <div class="s2f-target-pill ${isText ? "s2f-target-pill--text" : ""}" title="${escapeHtml(this.draftPin.anchor.regionLabel)}">
                ${isText ? ICONS.quote : ICONS.target}
                <span>${escapeHtml(this.draftPin.anchor.regionLabel)}</span>
              </div>
              <div class="s2f-popover-head-actions">
                <button type="button" id="s2f-repick-btn" class="s2f-link-btn">Repick</button>
                <button type="button" id="s2f-cancel-draft-x" class="s2f-icon-btn" aria-label="Cancel">${ICONS.close}</button>
              </div>
            </div>

            ${
              this.draftPin.anchor.textQuote?.exact
                ? `<blockquote class="s2f-quote-box">“${escapeHtml(this.draftPin.anchor.textQuote.exact)}”</blockquote>`
                : ""
            }

            <form id="s2f-composer-form" class="s2f-form">
              <div class="s2f-cat-row" role="group" aria-label="Feedback category">
                ${this.draftPin.categories
                  .map(
                    (cat) =>
                      `<button type="button" data-cat-id="${escapeHtml(cat.id)}" class="s2f-cat-chip ${
                        this.selectedCategory === cat.id ? "s2f-cat-chip--on" : ""
                      }">${escapeHtml(cat.label)}</button>`
                  )
                  .join("")}
              </div>

              ${
                this.isHelpfulnessEnabled()
                  ? `<div class="s2f-sentiment-row" role="group" aria-label="Optional rating">
                      <span class="s2f-sentiment-label">Rating (optional):</span>
                      <button type="button" id="s2f-draft-sent-up" class="s2f-sentiment-btn ${
                        this.selectedSentiment === "up" ? "s2f-sentiment-btn--up-on" : ""
                      }">${ICONS.thumbUp}<span>Helpful</span></button>
                      <button type="button" id="s2f-draft-sent-down" class="s2f-sentiment-btn ${
                        this.selectedSentiment === "down" ? "s2f-sentiment-btn--down-on" : ""
                      }">${ICONS.thumbDown}<span>Needs work</span></button>
                    </div>`
                  : ""
              }

              <textarea id="s2f-comment-input" class="s2f-textarea" rows="3" maxlength="2000" placeholder="${
                isText
                  ? "What should change or improve about this passage?"
                  : "What caught your eye here? Bug, idea, or suggestion…"
              }">${escapeHtml(this.commentText)}</textarea>

              <input type="text" id="s2f-author-input" class="s2f-input" maxlength="60" placeholder="Your name (optional)" value="${escapeHtml(this.authorName)}" />

              ${
                ctxSummary
                  ? `<p class="s2f-context-note">Attaches context: ${escapeHtml(ctxSummary)}</p>`
                  : ""
              }
              ${
                this.actionError
                  ? `<p class="s2f-error-text">${escapeHtml(this.actionError)}</p>`
                  : ""
              }

              <div class="s2f-actions-row">
                <button type="button" id="s2f-cancel-draft-btn" class="s2f-btn">Cancel</button>
                <button type="submit" id="s2f-submit-btn" class="s2f-btn s2f-btn--primary" ${
                  this.submitting || !this.commentText.trim() ? "disabled" : ""
                }>${this.submitting ? "Posting…" : "Post feedback"}</button>
              </div>
            </form>
          </div>
        `);
      }

      // 3b. Existing Pin Viewer Popover
      const selectedPin = this.pins.find((p) => p.id === this.selectedPinId) ?? null;
      if (selectedPin && !this.draftPin) {
        const pos = this.positionedPins.find((p) => p.pin.id === selectedPin.id);
        const coords = computePopoverCoords(
          pos ? pos.x : window.innerWidth / 2,
          pos ? pos.y : 140
        );
        const styleAttr = coords ? `style="left:${coords.left}px;top:${coords.top}px"` : "";
        const isText = selectedPin.anchor.type === "text";
        const catLabel = getCategoryLabel(
          selectedPin.category,
          this.customCategories ?? this.projectCategories,
          selectedPin.categoryLabel
        );

        parts.push(`
          <div class="s2f-popover" role="dialog" aria-label="Pinned feedback thread" ${styleAttr}>
            <div class="s2f-popover-head">
              <div class="s2f-target-pill ${isText ? "s2f-target-pill--text" : ""}" title="${escapeHtml(selectedPin.anchor.regionLabel)}">
                ${isText ? ICONS.quote : ICONS.pin}
                <span>${escapeHtml(selectedPin.anchor.regionLabel)}</span>
              </div>
              <button type="button" id="s2f-viewer-close" class="s2f-icon-btn" aria-label="Close">${ICONS.close}</button>
            </div>

            ${
              selectedPin.anchor.textQuote?.exact
                ? `<blockquote class="s2f-quote-box">“${escapeHtml(selectedPin.anchor.textQuote.exact)}”</blockquote>`
                : ""
            }

            <div class="s2f-viewer-meta">
              <strong>${escapeHtml(selectedPin.author)}</strong>
              <span class="s2f-badge s2f-badge--accent">${escapeHtml(catLabel)}</span>
              ${
                selectedPin.sentiment === "up"
                  ? `<span class="s2f-badge s2f-badge--sage">${ICONS.thumbUp} Helpful</span>`
                  : selectedPin.sentiment === "down"
                  ? `<span class="s2f-badge s2f-badge--accent">${ICONS.thumbDown} Needs work</span>`
                  : ""
              }
              <span class="s2f-time">${escapeHtml(formatRelativeTime(selectedPin.createdAt))}</span>
            </div>

            <p class="s2f-comment">${escapeHtml(selectedPin.comment)}</p>

            ${
              selectedPin.context && Object.keys(selectedPin.context).length > 0
                ? `<div class="s2f-context-box">${Object.entries(selectedPin.context)
                    .map(([k, v]) => `<span><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</span>`)
                    .join("")}</div>`
                : ""
            }

            <div class="s2f-replies">
              ${selectedPin.replies
                .map(
                  (r) => `
                  <div class="s2f-reply-item">
                    <div class="s2f-reply-head">
                      <strong>${escapeHtml(r.author)}</strong>
                      ${r.isAdmin ? `<span class="s2f-badge s2f-badge--sage">Maintainer</span>` : ""}
                      <span class="s2f-time">${escapeHtml(formatRelativeTime(r.createdAt))}</span>
                    </div>
                    <div>${escapeHtml(r.body)}</div>
                  </div>
                `
                )
                .join("")}
              <form id="s2f-reply-form" class="s2f-reply-form">
                <input type="text" id="s2f-reply-input" class="s2f-input" style="height:30px;font-size:12.5px" maxlength="1000" placeholder="Add a reply…" value="${escapeHtml(this.replyDraft)}" />
                <button type="submit" class="s2f-btn" style="flex-shrink:0">Reply</button>
              </form>
            </div>

            ${
              this.adminPromptPinAction
                ? `<form id="s2f-admin-unlock-form" class="s2f-reply-form">
                    <input type="password" id="s2f-admin-token-input" class="s2f-input" style="height:30px;font-size:12px" placeholder="Enter admin token to resolve/delete…" />
                    <button type="submit" class="s2f-btn s2f-btn--primary" style="flex-shrink:0">Unlock</button>
                  </form>`
                : ""
            }

            <div class="s2f-viewer-toolbar">
              <div class="s2f-viewer-toolbar-group">
                <button type="button" id="s2f-viewer-upvote" class="s2f-btn" title="Agree / +1">${ICONS.thumbUp}<span>${selectedPin.upvotes}</span></button>
                <button type="button" id="s2f-viewer-copy-ai" class="s2f-btn" title="Copy structured Markdown for an AI coding agent">${ICONS.spark}<span>Copy AI</span></button>
                <button type="button" id="s2f-viewer-copy-link" class="s2f-icon-btn" title="Copy deep link">${ICONS.link}</button>
              </div>
              <div class="s2f-viewer-toolbar-group">
                <button type="button" id="s2f-viewer-resolve" class="s2f-btn">${ICONS.check}<span>${selectedPin.status === "open" ? "Resolve" : "Reopen"}</span></button>
                <button type="button" id="s2f-viewer-delete" class="s2f-icon-btn s2f-btn--danger" title="Delete feedback" aria-label="Delete">${ICONS.trash}</button>
              </div>
            </div>
          </div>
        `);
      }

      // 3c. All Feedback Slide-Over Drawer
      if (this.drawerOpen) {
        const list = this.drawerFilter === "open" ? openPins : resolvedPins;
        parts.push(`
          <div id="s2f-drawer-backdrop" class="s2f-drawer-backdrop">
            <aside class="s2f-drawer" role="dialog" aria-label="All page feedback">
              <div class="s2f-drawer-head">
                <div>
                  <h2 class="s2f-drawer-title">Page feedback</h2>
                  <p class="s2f-drawer-sub">Element & text pins saved for this page</p>
                </div>
                <div style="display:flex;gap:6px;align-items:center">
                  ${
                    openPins.length > 0
                      ? `<button type="button" id="s2f-drawer-copy-all" class="s2f-btn" title="Copy all open pins as Markdown for AI">${ICONS.copy}<span>Copy AI</span></button>`
                      : ""
                  }
                  <button type="button" id="s2f-drawer-close" class="s2f-icon-btn" aria-label="Close drawer">${ICONS.close}</button>
                </div>
              </div>

              <div class="s2f-drawer-tabs">
                <button type="button" id="s2f-tab-open" class="s2f-tab-btn ${this.drawerFilter === "open" ? "s2f-tab-btn--on" : ""}">Open (${openPins.length})</button>
                <button type="button" id="s2f-tab-resolved" class="s2f-tab-btn ${this.drawerFilter === "resolved" ? "s2f-tab-btn--on" : ""}">Resolved (${resolvedPins.length})</button>
              </div>

              <div class="s2f-drawer-list">
                ${
                  this.loadingPins
                    ? `<div class="s2f-drawer-empty">Loading feedback…</div>`
                    : list.length === 0
                    ? `<div class="s2f-drawer-empty">
                        <p>${
                          this.drawerFilter === "open"
                            ? "No open comments yet. Click any element or highlight text on the page to pin feedback."
                            : "No resolved comments yet."
                        }</p>
                        ${
                          this.drawerFilter === "open"
                            ? `<button type="button" id="s2f-empty-pick-btn" class="s2f-btn s2f-btn--primary">Select on page</button>`
                            : ""
                        }
                      </div>`
                    : list
                        .map((pin) => {
                          const catLabel = getCategoryLabel(
                            pin.category,
                            this.customCategories ?? this.projectCategories,
                            pin.categoryLabel
                          );
                          const isText = pin.anchor.type === "text";
                          return `
                            <article class="s2f-card">
                              <div class="s2f-card-top">
                                <button type="button" data-locate-id="${escapeHtml(pin.id)}" class="s2f-target-pill ${isText ? "s2f-target-pill--text" : ""}" style="cursor:pointer" title="Jump to pinned spot">
                                  ${isText ? ICONS.quote : ICONS.target}
                                  <span>${escapeHtml(pin.anchor.regionLabel)}</span>
                                </button>
                                <span class="s2f-badge">${escapeHtml(catLabel)}</span>
                              </div>
                              ${
                                pin.anchor.textQuote?.exact
                                  ? `<blockquote class="s2f-quote-box">“${escapeHtml(pin.anchor.textQuote.exact)}”</blockquote>`
                                  : ""
                              }
                              <p class="s2f-comment">${escapeHtml(pin.comment)}</p>
                              <div class="s2f-card-foot">
                                <span>${escapeHtml(pin.author)} · ${escapeHtml(formatRelativeTime(pin.createdAt))}${
                                  pin.replies.length > 0 ? ` · ${pin.replies.length} repl${pin.replies.length === 1 ? "y" : "ies"}` : ""
                                }</span>
                                <div class="s2f-card-actions">
                                  <button type="button" data-locate-id="${escapeHtml(pin.id)}" class="s2f-link-btn">Locate</button>
                                  <button type="button" data-copy-ai-id="${escapeHtml(pin.id)}" class="s2f-link-btn">Copy AI</button>
                                  <button type="button" data-resolve-id="${escapeHtml(pin.id)}" class="s2f-link-btn">${pin.status === "open" ? "Resolve" : "Reopen"}</button>
                                  <button type="button" data-delete-id="${escapeHtml(pin.id)}" class="s2f-link-btn s2f-link-btn--danger">Delete</button>
                                </div>
                              </div>
                            </article>
                          `;
                        })
                        .join("")
                }
              </div>
            </aside>
          </div>
        `);
      }

      // 3d. Bottom Floating Feedback Mode Dock
      parts.push(`
        <div class="s2f-dock" role="region" aria-label="Feedback mode controls">
          <div class="s2f-dock-status">
            <span class="s2f-dock-dot ${this.isPicking() ? "s2f-dock-dot--pulse" : ""}" aria-hidden="true"></span>
            <span class="s2f-dock-hint">${
              this.draftPin
                ? "Write your feedback note"
                : "Click an element or highlight text to pin feedback"
            }</span>
          </div>
          <div class="s2f-dock-actions">
            <button type="button" id="s2f-dock-general" class="s2f-dock-btn">General note</button>
            <button type="button" id="s2f-dock-pins" class="s2f-dock-btn ${this.showPinsOnPage ? "s2f-dock-btn--on" : ""}">Pins (${openPins.length})</button>
            <button type="button" id="s2f-dock-list" class="s2f-dock-btn ${this.drawerOpen ? "s2f-dock-btn--on" : ""}">${ICONS.list}<span>All (${this.pins.length})</span></button>
            <button type="button" id="s2f-dock-done" class="s2f-dock-done">Done</button>
          </div>
        </div>
      `);
    }

    this.uiLayer.innerHTML = parts.join("");
    this.wireUiEvents();
  }

  private wireUiEvents(): void {
    const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
      this.shadow.getElementById(id) as T | null;

    // Text selection floating pill
    $("s2f-selection-pill-btn")?.addEventListener("click", () => {
      const pill = this.selectionPill;
      if (!pill) return;
      this.openedFromSelectionPill = !this._active;
      this._active = true;
      this.startDraftFromAnchor(pill.anchor, pill.container, pill.x, pill.y, pill.rect);
      void this.refreshPins();
    });

    // Launcher controls
    $("s2f-launcher-open")?.addEventListener("click", () => this.open());
    $("s2f-page-vote-up")?.addEventListener("click", () => void this.submitPageVote("up"));
    $("s2f-page-vote-down")?.addEventListener("click", () => void this.submitPageVote("down"));
    $("s2f-followup-close-btn")?.addEventListener("click", () => {
      this.showVoteFollowup = false;
      this.renderUi();
    });
    $("s2f-followup-pin-btn")?.addEventListener("click", () => {
      const sent = this.pageVote ?? undefined;
      this.showVoteFollowup = false;
      this._active = true;
      this.openGeneralFeedback(sent);
      void this.refreshPins();
    });

    // Draft composer events
    $("s2f-repick-btn")?.addEventListener("click", () => {
      this.draftPin = null;
      this.actionError = null;
      this.openedFromSelectionPill = false;
      this.clearBrowserSelection();
      this.syncHostPickingState();
      this.renderFlashLayer();
      this.renderPinsLayer();
      this.renderUi();
    });
    const cancelDraft = () => this.cancelDraft();
    $("s2f-cancel-draft-x")?.addEventListener("click", cancelDraft);
    $("s2f-cancel-draft-btn")?.addEventListener("click", cancelDraft);

    this.uiLayer.querySelectorAll<HTMLButtonElement>("[data-cat-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-cat-id");
        if (!id) return;
        this.selectedCategory = id;
        this.uiLayer.querySelectorAll<HTMLButtonElement>("[data-cat-id]").forEach((b) => {
          b.classList.toggle("s2f-cat-chip--on", b.getAttribute("data-cat-id") === id);
        });
      });
    });

    $("s2f-draft-sent-up")?.addEventListener("click", () => {
      this.selectedSentiment = this.selectedSentiment === "up" ? undefined : "up";
      $("s2f-draft-sent-up")?.classList.toggle("s2f-sentiment-btn--up-on", this.selectedSentiment === "up");
      $("s2f-draft-sent-down")?.classList.remove("s2f-sentiment-btn--down-on");
    });
    $("s2f-draft-sent-down")?.addEventListener("click", () => {
      this.selectedSentiment = this.selectedSentiment === "down" ? undefined : "down";
      $("s2f-draft-sent-down")?.classList.toggle("s2f-sentiment-btn--down-on", this.selectedSentiment === "down");
      $("s2f-draft-sent-up")?.classList.remove("s2f-sentiment-btn--up-on");
    });

    const textarea = $<HTMLTextAreaElement>("s2f-comment-input");
    textarea?.addEventListener("input", () => {
      this.commentText = textarea.value;
      const submitBtn = $<HTMLButtonElement>("s2f-submit-btn");
      if (submitBtn) submitBtn.disabled = this.submitting || !this.commentText.trim();
    });
    textarea?.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        void this.submitDraftPin();
      }
    });

    const authorInput = $<HTMLInputElement>("s2f-author-input");
    authorInput?.addEventListener("input", () => {
      this.authorName = authorInput.value;
    });

    $("s2f-composer-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.submitDraftPin();
    });

    // Viewer events
    const selectedPin = this.pins.find((p) => p.id === this.selectedPinId) ?? null;
    if (selectedPin) {
      $("s2f-viewer-close")?.addEventListener("click", () => {
        this.selectedPinId = null;
        this.adminPromptPinAction = null;
        this.syncHostPickingState();
        this.renderPinsLayer();
        this.renderUi();
      });
      $("s2f-viewer-upvote")?.addEventListener("click", () => void this.handleUpvote(selectedPin));
      $("s2f-viewer-copy-ai")?.addEventListener("click", () => {
        void this.copyText(
          formatPinForAIAgent(selectedPin, window.location.origin),
          "Copied AI agent brief"
        );
      });
      $("s2f-viewer-copy-link")?.addEventListener("click", () => {
        void this.copyText(
          buildPinDeepLink(selectedPin, window.location.origin),
          "Copied pin deep link"
        );
      });
      $("s2f-viewer-resolve")?.addEventListener("click", () => void this.handleToggleResolve(selectedPin));
      $("s2f-viewer-delete")?.addEventListener("click", () => void this.handleDeletePin(selectedPin.id));

      const replyInput = $<HTMLInputElement>("s2f-reply-input");
      replyInput?.addEventListener("input", () => {
        this.replyDraft = replyInput.value;
      });
      $("s2f-reply-form")?.addEventListener("submit", (e) => {
        e.preventDefault();
        void this.submitReply(selectedPin);
      });

      $("s2f-admin-unlock-form")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const tok = $<HTMLInputElement>("s2f-admin-token-input")?.value.trim();
        if (!tok) return;
        this.setAdminToken(tok);
        const retry = this.adminPromptPinAction;
        this.adminPromptPinAction = null;
        if (retry) void retry();
      });
    }

    // Drawer events
    $("s2f-drawer-backdrop")?.addEventListener("click", (e) => {
      if (e.target === $("s2f-drawer-backdrop")) {
        this.drawerOpen = false;
        this.syncHostPickingState();
        this.renderUi();
      }
    });
    $("s2f-drawer-close")?.addEventListener("click", () => {
      this.drawerOpen = false;
      this.syncHostPickingState();
      this.renderUi();
    });
    $("s2f-drawer-copy-all")?.addEventListener("click", () => {
      const openPins = this.pins.filter((p) => p.status === "open");
      const md = formatProjectReportMarkdown({
        title: `${this.getProjectId()} — Open Feedback`,
        pins: openPins,
        pageOrigin: window.location.origin,
      });
      void this.copyText(md, `Copied ${openPins.length} open pins for AI`);
    });
    $("s2f-tab-open")?.addEventListener("click", () => {
      this.drawerFilter = "open";
      this.renderUi();
    });
    $("s2f-tab-resolved")?.addEventListener("click", () => {
      this.drawerFilter = "resolved";
      this.renderUi();
    });
    $("s2f-empty-pick-btn")?.addEventListener("click", () => {
      this.drawerOpen = false;
      this.syncHostPickingState();
      this.renderUi();
    });

    this.uiLayer.querySelectorAll<HTMLElement>("[data-locate-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pin = this.pins.find((p) => p.id === btn.getAttribute("data-locate-id"));
        if (pin) this.locatePin(pin);
      });
    });
    this.uiLayer.querySelectorAll<HTMLElement>("[data-copy-ai-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pin = this.pins.find((p) => p.id === btn.getAttribute("data-copy-ai-id"));
        if (pin) {
          void this.copyText(
            formatPinForAIAgent(pin, window.location.origin),
            "Copied AI agent brief"
          );
        }
      });
    });
    this.uiLayer.querySelectorAll<HTMLElement>("[data-resolve-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pin = this.pins.find((p) => p.id === btn.getAttribute("data-resolve-id"));
        if (pin) void this.handleToggleResolve(pin);
      });
    });
    this.uiLayer.querySelectorAll<HTMLElement>("[data-delete-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-delete-id");
        if (id) void this.handleDeletePin(id);
      });
    });

    // Dock events
    $("s2f-dock-general")?.addEventListener("click", () => this.openGeneralFeedback());
    $("s2f-dock-pins")?.addEventListener("click", () => {
      this.showPinsOnPage = !this.showPinsOnPage;
      this.recomputePinPositions();
      this.renderUi();
    });
    $("s2f-dock-list")?.addEventListener("click", () => {
      this.draftPin = null;
      this.selectedPinId = null;
      this.drawerOpen = !this.drawerOpen;
      this.syncHostPickingState();
      this.renderFlashLayer();
      this.renderUi();
    });
    $("s2f-dock-done")?.addEventListener("click", () => this.close());
  }
}

export function registerSelect2FeedbackElement(): void {
  if (typeof customElements !== "undefined" && !customElements.get("select2-feedback")) {
    customElements.define("select2-feedback", Select2FeedbackElement);
  }
}
