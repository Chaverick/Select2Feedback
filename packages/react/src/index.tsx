"use client";

import React, { useEffect, useImperativeHandle, useRef, forwardRef, useCallback, useState } from "react";
import type {
  FeedbackCategoryOption,
  FeedbackContextMap,
  FeedbackPin,
  FeedbackTheme,
  LauncherPosition,
} from "@select2feedback/core";
import { registerSelect2FeedbackElement, Select2FeedbackElement } from "@select2feedback/widget";

export interface FeedbackWidgetProps {
  projectId: string;
  apiBase: string;
  /** Controlled active state (optional — leave undefined to let the launcher manage it) */
  active?: boolean;
  onActiveChange?: (active: boolean) => void;
  /** Theme override or 'auto' to mirror host page / OS preference */
  theme?: FeedbackTheme;
  /** Floating launcher position ('none' when using your own header/footer button) */
  position?: LauncherPosition;
  /** Page-level contextual categories (overridden by element-level data-feedback-categories) */
  categories?: FeedbackCategoryOption[];
  /** Attach live host app state (e.g. active filters, route, date) to every new pin */
  getContext?: () => FeedbackContextMap;
  /** Enable page-level & per-pin thumbs up/down helpfulness rating (default: true) */
  enableHelpfulness?: boolean;
  /** Enable text-selection feedback anchoring (default: true) */
  enableTextSelection?: boolean;
  /** Custom launcher pill label (default: 'Feedback') */
  launcherLabel?: string;
  /** Optional CSS selector for an external trigger button */
  triggerSelector?: string;
  /** Override pageUrl key used to scope pins (default: pathname + search) */
  pageUrl?: string;
  /** Optional admin token for resolve/delete actions */
  adminToken?: string;
  onPinCreated?: (pin: FeedbackPin) => void;
  onPinsChange?: (pins: FeedbackPin[], openCount: number) => void;
}

export interface FeedbackWidgetHandle {
  open: () => void;
  close: () => void;
  toggle: () => void;
  refresh: () => Promise<void>;
  setAdminToken: (token?: string) => void;
}

/**
 * Drop-in React / Next.js wrapper around the Shadow-DOM `<select2-feedback>` widget.
 * Zero CSS leakage into or out of your host app.
 */
export const FeedbackWidget = forwardRef<FeedbackWidgetHandle, FeedbackWidgetProps>(
  function FeedbackWidget(props, ref) {
    const {
      projectId,
      apiBase,
      active,
      onActiveChange,
      theme = "auto",
      position = "bottom-right",
      categories,
      getContext,
      enableHelpfulness = true,
      enableTextSelection = true,
      launcherLabel,
      triggerSelector,
      pageUrl,
      adminToken,
      onPinCreated,
      onPinsChange,
    } = props;

    const hostElRef = useRef<Select2FeedbackElement | null>(null);
    const getContextRef = useRef(getContext);
    getContextRef.current = getContext;

    const onActiveChangeRef = useRef(onActiveChange);
    onActiveChangeRef.current = onActiveChange;

    const onPinCreatedRef = useRef(onPinCreated);
    onPinCreatedRef.current = onPinCreated;

    const onPinsChangeRef = useRef(onPinsChange);
    onPinsChangeRef.current = onPinsChange;

    useEffect(() => {
      if (typeof window === "undefined") return;
      registerSelect2FeedbackElement();

      const el = document.createElement("select2-feedback") as Select2FeedbackElement;
      document.body.appendChild(el);
      hostElRef.current = el;

      const handleActive = (e: Event) => {
        const detail = (e as CustomEvent<{ active: boolean }>).detail;
        onActiveChangeRef.current?.(detail.active);
      };
      const handlePinCreated = (e: Event) => {
        const detail = (e as CustomEvent<{ pin: FeedbackPin }>).detail;
        onPinCreatedRef.current?.(detail.pin);
      };
      const handlePinsChange = (e: Event) => {
        const detail = (e as CustomEvent<{ pins: FeedbackPin[]; openCount: number }>).detail;
        onPinsChangeRef.current?.(detail.pins, detail.openCount);
      };

      el.addEventListener("s2f:active-change", handleActive);
      el.addEventListener("s2f:pin-created", handlePinCreated);
      el.addEventListener("s2f:pins-change", handlePinsChange);

      return () => {
        el.removeEventListener("s2f:active-change", handleActive);
        el.removeEventListener("s2f:pin-created", handlePinCreated);
        el.removeEventListener("s2f:pins-change", handlePinsChange);
        el.remove();
        hostElRef.current = null;
      };
    }, []);

    useEffect(() => {
      const el = hostElRef.current;
      if (!el) return;
      el.configure({
        projectId,
        apiBase,
        theme,
        position,
        categories,
        enableHelpfulness,
        enableTextSelection,
        launcherLabel,
        triggerSelector,
        pageUrl,
        adminToken,
        getContext: () => getContextRef.current?.() ?? {},
      });
    }, [
      projectId,
      apiBase,
      theme,
      position,
      categories,
      enableHelpfulness,
      enableTextSelection,
      launcherLabel,
      triggerSelector,
      pageUrl,
      adminToken,
    ]);

    useEffect(() => {
      const el = hostElRef.current;
      if (!el || active === undefined) return;
      if (el.active !== active) {
        el.active = active;
      }
    }, [active]);

    useImperativeHandle(
      ref,
      () => ({
        open: () => hostElRef.current?.open(),
        close: () => hostElRef.current?.close(),
        toggle: () => hostElRef.current?.toggle(),
        refresh: async () => {
          await hostElRef.current?.refreshPins();
        },
        setAdminToken: (token?: string) => hostElRef.current?.setAdminToken(token),
      }),
      []
    );

    return null;
  }
);

/**
 * Convenience state hook for controlled header/footer trigger buttons in React/Next.js apps.
 */
export function useFeedback() {
  const [active, setActive] = useState(false);
  const [openCount, setOpenCount] = useState(0);

  const open = useCallback(() => setActive(true), []);
  const close = useCallback(() => setActive(false), []);
  const toggle = useCallback(() => setActive((v) => !v), []);

  const handlePinsChange = useCallback((_pins: FeedbackPin[], count: number) => {
    setOpenCount(count);
  }, []);

  return {
    active,
    setActive,
    open,
    close,
    toggle,
    openCount,
    handlePinsChange,
  };
}

export * from "@select2feedback/core";
