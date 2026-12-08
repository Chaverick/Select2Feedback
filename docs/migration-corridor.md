# Migrating `Chaverick/corridor-flights` (and Other Projects) to Select2Feedback

This guide shows how to replace the bespoke KV-backed feedback overlay in `Chaverick/corridor-flights` with the shared **Select2Feedback** widget + Cloudflare D1 backend, and how to drop the same widget into `Still-Rhythm`, `typedmindstrings`, or any static HTML / Next.js project.

---

## 1. Register `corridor-flights` in Select2Feedback

Open your Select2Feedback Dashboard → **Projects & 1-Line Embed** (or `POST /api/projects`) and save:

- **Project ID:** `corridor-flights`
- **Display Name:** `Corridor Flights`
- **Allowed Origins:** `https://chaverick.github.io,http://localhost:3000`
- **GitHub Repo:** `Chaverick/corridor-flights`
- **Default Contextual Categories:** `idea:Idea,bug:Bug,route:Route / Hub,ux:Design / UX`

---

## 2. Replace `FeedbackOverlay.tsx` in `corridor-flights`

### Option A — React Wrapper (`@select2feedback/react`)

Install or link `@select2feedback/react`, then in `src/components/CorridorApp.tsx`:

```tsx
import { FeedbackWidget, useFeedback } from "@select2feedback/react";

// Inside CorridorApp:
const feedback = useFeedback();

// Keep your existing Header "Feedback" button & Footer link:
// onClick={feedback.toggle}, badge={feedback.openCount}

<FeedbackWidget
  projectId="corridor-flights"
  apiBase="https://select2feedback-api.yourname.workers.dev"
  active={feedback.active}
  onActiveChange={feedback.setActive}
  onPinsChange={feedback.handlePinsChange}
  position="bottom-right" // gives visitors 1-click page 👍/👎 + floating trigger
  theme={theme}
  categories={[
    { id: "idea", label: "Idea" },
    { id: "bug", label: "Bug" },
    { id: "route", label: "Route / Hub" },
    { id: "ux", label: "Design / UX" },
  ]}
  getContext={() => ({
    route: feedbackSearchContext.route,
    date: feedbackSearchContext.date,
    stops: feedbackSearchContext.stops,
    resultsCount: feedbackSearchContext.resultsCount,
  })}
/>
```

### Cleanup in `corridor-flights`
1. Delete `src/components/FeedbackOverlay.tsx`.
2. Delete lines ~2124–2838 from `src/app/globals.css` (all `.feedback-*` rules — the Shadow DOM widget handles 100% of its own styling with zero CSS leakage).
3. Keep all existing `data-feedback-region="..."` attributes on your cards, composer, and footer — Select2Feedback reads them automatically!
4. Optionally add `data-feedback-categories="pricing:Pricing,route:Route / Hub,bug:Bug"` directly onto `.flight-card` elements so clicking a flight card automatically surfaces pricing/route categories.
5. Remove the old `/api/feedback` KV handler from `worker/src/index.ts` once you verify the new D1 Worker is receiving pins.

---

## 3. 1-Line Embed for Any Other Project (`Still-Rhythm`, `typedmindstrings`, Static Sites)

Drop one `<script>` tag before `</body>`:

```html
<script
  src="https://chaverick.github.io/Select2Feedback/select2feedback.iife.js"
  data-project="still-rhythm"
  data-api="https://select2feedback-api.yourname.workers.dev"
  data-theme="auto"
></script>
```

Because Select2Feedback uses **4-layer contextual category resolution**, you don't even need to hardcode categories for a new site — text highlights automatically get editorial categories (`Typo / Clarity`, `Accuracy`, `Idea`, `Question`), forms get `Bug / UX / Flow`, data tables get `Data / Accuracy`, and any element with `data-feedback-categories="..."` overrides them on the spot.
