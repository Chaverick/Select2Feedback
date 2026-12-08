export const WIDGET_STYLES = `
:host {
  all: initial;
  --s2f-bg: #FAF9F5;
  --s2f-bg-subtle: #F3F1EA;
  --s2f-surface: #FFFFFF;
  --s2f-surface-hover: #F7F5EE;
  --s2f-ink: #1F1E1C;
  --s2f-ink-secondary: #5C5952;
  --s2f-ink-muted: #8A857C;
  --s2f-border: rgba(31, 30, 28, 0.10);
  --s2f-border-strong: rgba(31, 30, 28, 0.17);
  --s2f-accent: #C96442;
  --s2f-accent-hover: #B65636;
  --s2f-accent-soft: rgba(201, 100, 66, 0.12);
  --s2f-sage: #587B64;
  --s2f-sage-soft: rgba(88, 123, 100, 0.13);
  --s2f-amber: #A96B29;
  --s2f-amber-soft: rgba(169, 107, 41, 0.13);
  --s2f-shadow-sm: 0 1px 2px rgba(31, 30, 28, 0.06);
  --s2f-shadow-md: 0 8px 24px rgba(31, 30, 28, 0.10), 0 1px 3px rgba(31, 30, 28, 0.06);
  --s2f-shadow-sheet: 0 24px 64px rgba(24, 22, 18, 0.18), 0 2px 8px rgba(24, 22, 18, 0.08);
  --s2f-font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif;
  --s2f-font-serif: 'Newsreader', Georgia, 'Iowan Old Style', serif;
  --s2f-radius-sm: 8px;
  --s2f-radius-md: 14px;
  --s2f-radius-lg: 20px;
  --s2f-radius-pill: 999px;
  font-family: var(--s2f-font-sans);
  color: var(--s2f-ink);
  -webkit-font-smoothing: antialiased;
  position: fixed;
  z-index: 2147483000;
  pointer-events: none;
  inset: 0;
}

:host([data-resolved-theme="dark"]) {
  --s2f-bg: #1A1917;
  --s2f-bg-subtle: #22211E;
  --s2f-surface: #23221F;
  --s2f-surface-hover: #2C2A26;
  --s2f-ink: #F2EFE8;
  --s2f-ink-secondary: #B2ACA1;
  --s2f-ink-muted: #847F76;
  --s2f-border: rgba(242, 239, 232, 0.10);
  --s2f-border-strong: rgba(242, 239, 232, 0.19);
  --s2f-accent: #D97757;
  --s2f-accent-hover: #E28667;
  --s2f-accent-soft: rgba(217, 119, 87, 0.16);
  --s2f-sage: #7DA388;
  --s2f-sage-soft: rgba(125, 163, 136, 0.17);
  --s2f-amber: #D89B54;
  --s2f-amber-soft: rgba(216, 155, 84, 0.17);
  --s2f-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.28);
  --s2f-shadow-md: 0 10px 28px rgba(0, 0, 0, 0.38), 0 1px 4px rgba(0, 0, 0, 0.24);
  --s2f-shadow-sheet: 0 28px 72px rgba(0, 0, 0, 0.54), 0 2px 10px rgba(0, 0, 0, 0.34);
}

*, *::before, *::after {
  box-sizing: border-box;
}

button, input, textarea {
  font-family: inherit;
  color: inherit;
}

button {
  cursor: pointer;
}

/* ==========================================================================
   Floating Self-Serve Launcher (with Quick Page Helpfulness 👍/👎)
   ========================================================================== */
.s2f-launcher {
  pointer-events: auto;
  position: fixed;
  bottom: 18px;
  right: 18px;
  z-index: 40;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px 5px 11px;
  border-radius: var(--s2f-radius-pill);
  background: var(--s2f-surface);
  border: 1px solid var(--s2f-border-strong);
  box-shadow: var(--s2f-shadow-md);
  color: var(--s2f-ink);
  transition: transform 150ms ease, box-shadow 150ms ease;
}

.s2f-launcher--left {
  right: auto;
  left: 18px;
}

.s2f-launcher-rate {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding-right: 6px;
  border-right: 1px solid var(--s2f-border);
}

.s2f-launcher-rate-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--s2f-ink-muted);
  margin-right: 2px;
}

.s2f-rate-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1px solid transparent;
  background: transparent;
  color: var(--s2f-ink-secondary);
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
}

.s2f-rate-icon-btn:hover {
  background: var(--s2f-bg-subtle);
  color: var(--s2f-ink);
}

.s2f-rate-icon-btn--up-on {
  background: var(--s2f-sage-soft);
  color: var(--s2f-sage);
  border-color: color-mix(in srgb, var(--s2f-sage) 35%, transparent);
}

.s2f-rate-icon-btn--down-on {
  background: var(--s2f-accent-soft);
  color: var(--s2f-accent);
  border-color: color-mix(in srgb, var(--s2f-accent) 35%, transparent);
}

.s2f-launcher-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border-radius: var(--s2f-radius-pill);
  border: none;
  background: var(--s2f-ink);
  color: var(--s2f-bg);
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: -0.005em;
  transition: opacity 140ms ease, background-color 140ms ease;
}

.s2f-launcher-btn:hover {
  background: var(--s2f-accent);
  color: #FFFFFF;
}

.s2f-launcher-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: var(--s2f-radius-pill);
  background: var(--s2f-accent);
  color: #FFFFFF;
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.s2f-launcher-btn:hover .s2f-launcher-badge {
  background: rgba(255, 255, 255, 0.24);
}

/* Quick follow-up prompt right after page thumbs up/down */
.s2f-rate-followup {
  pointer-events: auto;
  position: fixed;
  bottom: 66px;
  right: 18px;
  z-index: 45;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: var(--s2f-radius-md);
  background: var(--s2f-surface);
  border: 1px solid var(--s2f-border-strong);
  box-shadow: var(--s2f-shadow-md);
  font-size: 12.5px;
  color: var(--s2f-ink);
}

.s2f-rate-followup--left {
  right: auto;
  left: 18px;
}

/* Floating "Comment on text" pill when user highlights text */
.s2f-selection-pill {
  pointer-events: auto;
  position: fixed;
  z-index: 62;
  transform: translate(-50%, -100%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border-radius: var(--s2f-radius-pill);
  border: 1px solid color-mix(in srgb, var(--s2f-accent) 40%, transparent);
  background: var(--s2f-ink);
  color: var(--s2f-bg);
  font-size: 12px;
  font-weight: 600;
  box-shadow: var(--s2f-shadow-md);
  white-space: nowrap;
}

.s2f-selection-pill:hover {
  background: var(--s2f-accent);
  color: #FFFFFF;
}

/* ==========================================================================
   Hover & Selected Highlight Boxes
   ========================================================================== */
.s2f-hover-outline {
  pointer-events: none;
  position: fixed;
  z-index: 55;
  border: 2px solid var(--s2f-accent);
  border-radius: 10px;
  background: color-mix(in srgb, var(--s2f-accent) 8%, transparent);
  transition: top 60ms ease, left 60ms ease, width 60ms ease, height 60ms ease;
}

.s2f-hover-tag {
  position: absolute;
  top: -26px;
  left: -2px;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 2px 9px;
  border-radius: 6px;
  background: var(--s2f-accent);
  color: #FFFFFF;
  font-size: 11px;
  font-weight: 600;
  box-shadow: var(--s2f-shadow-sm);
}

.s2f-selected-outline {
  pointer-events: none;
  position: fixed;
  z-index: 56;
  border: 2px dashed var(--s2f-accent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--s2f-accent) 12%, transparent);
}

.s2f-selected-outline--text {
  border-style: solid;
  border-width: 1.5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--s2f-amber) 24%, transparent);
  border-color: var(--s2f-amber);
}

/* ==========================================================================
   Teardrop Comment Pin Bubbles
   ========================================================================== */
.s2f-pin {
  pointer-events: auto;
  position: fixed;
  z-index: 65;
  transform: translate(-50%, -100%);
  width: 30px;
  height: 30px;
  border-radius: 50% 50% 50% 4px;
  border: 2px solid #FFFFFF;
  background: var(--s2f-accent);
  color: #FFFFFF;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  box-shadow: 0 6px 18px rgba(31, 30, 28, 0.25);
  transition: transform 140ms ease, background-color 140ms ease;
  padding: 0;
}

.s2f-pin:hover,
.s2f-pin--active {
  transform: translate(-50%, -100%) scale(1.14);
  z-index: 68;
}

.s2f-pin--resolved {
  background: var(--s2f-sage);
}

.s2f-pin--text {
  background: var(--s2f-amber);
}

.s2f-pin--draft {
  pointer-events: none;
  z-index: 69;
  animation: s2f-pin-pop 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes s2f-pin-pop {
  0% { transform: translate(-50%, -100%) scale(0.5); opacity: 0; }
  100% { transform: translate(-50%, -100%) scale(1); opacity: 1; }
}

/* ==========================================================================
   Popover Composer & Viewer Card
   ========================================================================== */
.s2f-popover {
  pointer-events: auto;
  position: fixed;
  z-index: 75;
  width: 364px;
  max-width: calc(100vw - 24px);
  max-height: calc(100dvh - 110px);
  overflow-y: auto;
  background: var(--s2f-surface);
  border: 1px solid var(--s2f-border-strong);
  border-radius: var(--s2f-radius-md);
  box-shadow: var(--s2f-shadow-sheet);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.s2f-popover-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.s2f-popover-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.s2f-target-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 220px;
  padding: 3px 9px;
  border-radius: var(--s2f-radius-pill);
  background: var(--s2f-accent-soft);
  color: var(--s2f-accent);
  font-size: 11.5px;
  font-weight: 600;
  border: none;
}

.s2f-target-pill--text {
  background: var(--s2f-amber-soft);
  color: var(--s2f-amber);
}

.s2f-target-pill span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.s2f-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  border: 1px solid var(--s2f-border);
  background: transparent;
  color: var(--s2f-ink-secondary);
}

.s2f-icon-btn:hover {
  background: var(--s2f-bg-subtle);
  color: var(--s2f-ink);
}

.s2f-link-btn {
  border: none;
  background: transparent;
  padding: 2px 4px;
  color: var(--s2f-ink-secondary);
  font-size: 12px;
  font-weight: 500;
}

.s2f-link-btn:hover {
  color: var(--s2f-ink);
  text-decoration: underline;
}

.s2f-link-btn--danger:hover {
  color: var(--s2f-accent);
}

.s2f-quote-box {
  margin: 0;
  padding: 8px 10px;
  border-left: 3px solid var(--s2f-amber);
  border-radius: 0 8px 8px 0;
  background: var(--s2f-bg-subtle);
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--s2f-ink);
  font-style: italic;
}

.s2f-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.s2f-section-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.s2f-cat-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.s2f-cat-chip {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--s2f-radius-pill);
  border: 1px solid var(--s2f-border-strong);
  background: var(--s2f-bg-subtle);
  color: var(--s2f-ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  transition: all 130ms ease;
}

.s2f-cat-chip:hover {
  color: var(--s2f-ink);
  border-color: var(--s2f-ink-muted);
}

.s2f-cat-chip--on {
  background: var(--s2f-ink);
  border-color: var(--s2f-ink);
  color: var(--s2f-bg);
}

.s2f-sentiment-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.s2f-sentiment-label {
  font-size: 11.5px;
  color: var(--s2f-ink-muted);
}

.s2f-sentiment-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: var(--s2f-radius-pill);
  border: 1px solid var(--s2f-border-strong);
  background: var(--s2f-bg);
  color: var(--s2f-ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
}

.s2f-sentiment-btn--up-on {
  background: var(--s2f-sage-soft);
  border-color: var(--s2f-sage);
  color: var(--s2f-sage);
}

.s2f-sentiment-btn--down-on {
  background: var(--s2f-accent-soft);
  border-color: var(--s2f-accent);
  color: var(--s2f-accent);
}

.s2f-textarea {
  width: 100%;
  min-height: 82px;
  resize: vertical;
  padding: 10px 12px;
  border-radius: var(--s2f-radius-sm);
  border: 1px solid var(--s2f-border-strong);
  background: var(--s2f-bg);
  color: var(--s2f-ink);
  font-size: 13.5px;
  line-height: 1.48;
}

.s2f-input {
  width: 100%;
  height: 34px;
  padding: 0 11px;
  border-radius: var(--s2f-radius-sm);
  border: 1px solid var(--s2f-border);
  background: var(--s2f-bg);
  color: var(--s2f-ink);
  font-size: 13px;
}

.s2f-textarea:focus,
.s2f-input:focus {
  outline: none;
  border-color: var(--s2f-accent);
  box-shadow: 0 0 0 3px var(--s2f-accent-soft);
}

.s2f-context-note {
  margin: 0;
  font-size: 11.5px;
  color: var(--s2f-ink-muted);
  line-height: 1.4;
}

.s2f-error-text {
  margin: 0;
  font-size: 12px;
  color: var(--s2f-accent);
  font-weight: 500;
}

.s2f-actions-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

.s2f-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border-radius: var(--s2f-radius-sm);
  border: 1px solid var(--s2f-border-strong);
  background: var(--s2f-bg-subtle);
  color: var(--s2f-ink);
  font-size: 12px;
  font-weight: 500;
}

.s2f-btn:hover {
  background: var(--s2f-surface-hover);
}

.s2f-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.s2f-btn--primary {
  background: var(--s2f-accent);
  border-color: var(--s2f-accent);
  color: #FFFFFF;
  font-weight: 600;
}

.s2f-btn--primary:hover {
  background: var(--s2f-accent-hover);
}

.s2f-btn--danger:hover {
  color: var(--s2f-accent);
  border-color: var(--s2f-accent);
}

/* Viewer specifics */
.s2f-viewer-meta {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: 12.5px;
}

.s2f-time {
  color: var(--s2f-ink-muted);
  font-size: 11.5px;
  margin-left: auto;
}

.s2f-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--s2f-radius-pill);
  font-size: 11px;
  font-weight: 600;
  background: var(--s2f-bg-subtle);
  color: var(--s2f-ink-secondary);
}

.s2f-badge--accent {
  background: var(--s2f-accent-soft);
  color: var(--s2f-accent);
}

.s2f-badge--sage {
  background: var(--s2f-sage-soft);
  color: var(--s2f-sage);
}

.s2f-badge--amber {
  background: var(--s2f-amber-soft);
  color: var(--s2f-amber);
}

.s2f-comment {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.54;
  color: var(--s2f-ink);
  white-space: pre-wrap;
  word-break: break-word;
}

.s2f-context-box {
  padding: 7px 10px;
  border-radius: var(--s2f-radius-sm);
  background: var(--s2f-bg-subtle);
  color: var(--s2f-ink-secondary);
  font-size: 11.5px;
  line-height: 1.45;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.s2f-replies {
  border-top: 1px solid var(--s2f-border);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.s2f-reply-item {
  padding: 7px 9px;
  border-radius: var(--s2f-radius-sm);
  background: var(--s2f-bg-subtle);
  font-size: 12.5px;
  line-height: 1.45;
}

.s2f-reply-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  margin-bottom: 3px;
}

.s2f-reply-form {
  display: flex;
  gap: 6px;
}

.s2f-viewer-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--s2f-border);
}

.s2f-viewer-toolbar-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

/* ==========================================================================
   Bottom Floating Feedback Mode Dock
   ========================================================================== */
.s2f-dock {
  pointer-events: auto;
  position: fixed;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  z-index: 80;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 9px 12px 9px 16px;
  border-radius: var(--s2f-radius-pill);
  background: var(--s2f-ink);
  color: var(--s2f-bg);
  box-shadow: var(--s2f-shadow-sheet);
  max-width: calc(100vw - 24px);
}

.s2f-dock-status {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.s2f-dock-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--s2f-accent);
  flex-shrink: 0;
}

.s2f-dock-dot--pulse {
  box-shadow: 0 0 0 0 rgba(217, 119, 87, 0.7);
  animation: s2f-pulse 1.8s infinite;
}

@keyframes s2f-pulse {
  0% { box-shadow: 0 0 0 0 rgba(217, 119, 87, 0.7); }
  70% { box-shadow: 0 0 0 8px rgba(217, 119, 87, 0); }
  100% { box-shadow: 0 0 0 0 rgba(217, 119, 87, 0); }
}

.s2f-dock-hint {
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.s2f-dock-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.s2f-dock-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border-radius: var(--s2f-radius-pill);
  border: 1px solid color-mix(in srgb, var(--s2f-bg) 22%, transparent);
  background: transparent;
  color: var(--s2f-bg);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}

.s2f-dock-btn:hover {
  background: color-mix(in srgb, var(--s2f-bg) 12%, transparent);
}

.s2f-dock-btn--on {
  background: color-mix(in srgb, var(--s2f-bg) 22%, transparent);
  border-color: color-mix(in srgb, var(--s2f-bg) 42%, transparent);
}

.s2f-dock-done {
  height: 30px;
  padding: 0 14px;
  border-radius: var(--s2f-radius-pill);
  border: none;
  background: var(--s2f-accent);
  color: #FFFFFF;
  font-size: 12px;
  font-weight: 600;
}

.s2f-dock-done:hover {
  background: var(--s2f-accent-hover);
}

/* ==========================================================================
   All Feedback Slide-Over Drawer
   ========================================================================== */
.s2f-drawer-backdrop {
  pointer-events: auto;
  position: fixed;
  inset: 0;
  z-index: 85;
  background: rgba(24, 22, 18, 0.36);
  backdrop-filter: blur(2px);
  display: flex;
  justify-content: flex-end;
}

.s2f-drawer {
  width: 420px;
  max-width: 100vw;
  height: 100dvh;
  background: var(--s2f-bg);
  border-left: 1px solid var(--s2f-border-strong);
  box-shadow: var(--s2f-shadow-sheet);
  display: flex;
  flex-direction: column;
  padding: 20px;
  gap: 14px;
}

.s2f-drawer-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.s2f-drawer-title {
  margin: 0;
  font-family: var(--s2f-font-serif);
  font-size: 22px;
  font-weight: 500;
  line-height: 1.2;
}

.s2f-drawer-sub {
  margin: 3px 0 0;
  font-size: 12.5px;
  color: var(--s2f-ink-muted);
}

.s2f-drawer-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 4px;
  border-radius: var(--s2f-radius-sm);
  background: var(--s2f-bg-subtle);
}

.s2f-tab-btn {
  height: 30px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--s2f-ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
}

.s2f-tab-btn--on {
  background: var(--s2f-surface);
  color: var(--s2f-ink);
  font-weight: 600;
  box-shadow: var(--s2f-shadow-sm);
}

.s2f-drawer-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-right: 2px;
}

.s2f-drawer-empty {
  padding: 28px 14px;
  text-align: center;
  color: var(--s2f-ink-secondary);
  font-size: 13.5px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.s2f-card {
  padding: 12px 13px;
  border-radius: var(--s2f-radius-md);
  border: 1px solid var(--s2f-border);
  background: var(--s2f-surface);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.s2f-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.s2f-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--s2f-border);
  font-size: 11.5px;
  color: var(--s2f-ink-muted);
  flex-wrap: wrap;
}

.s2f-card-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

/* Confirmation toast */
.s2f-toast {
  pointer-events: auto;
  position: fixed;
  top: 22px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 95;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 14px;
  border-radius: var(--s2f-radius-pill);
  background: var(--s2f-ink);
  color: var(--s2f-bg);
  font-size: 12.5px;
  font-weight: 500;
  box-shadow: var(--s2f-shadow-md);
}

/* Mobile bottom sheet & responsive dock */
@media (max-width: 639px) {
  .s2f-launcher {
    bottom: 12px;
    right: 12px;
  }

  .s2f-launcher-rate-label {
    display: none;
  }

  .s2f-popover {
    left: 10px !important;
    right: 10px !important;
    top: auto !important;
    bottom: 10px !important;
    width: auto;
    max-width: none;
    max-height: 76dvh;
    border-radius: var(--s2f-radius-lg);
  }

  .s2f-dock {
    bottom: 12px;
    left: 10px;
    right: 10px;
    transform: none;
    max-width: none;
    border-radius: 18px;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 10px 12px;
  }

  .s2f-dock-actions {
    justify-content: space-between;
  }

  .s2f-dock-btn {
    padding: 0 9px;
    font-size: 11.5px;
  }
}
`;
