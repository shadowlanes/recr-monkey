@AGENTS.md

# Frontend map (src/web/app/)

- `layout.tsx` — root: fonts (Bricolage Grotesque = display, DM Sans = body,
  DM Mono = money/dates; DM Mono has no bold, so money uses `font-medium`) +
  AuthProvider.
- `page.tsx` — public landing page; redirects signed-in users to /dashboard. Its
  parts are in `landing/`: `month-loop.tsx` (the logo's loop as a month),
  `charge-story.tsx` (nine sample charges rearranged as you scroll; positions
  in `story-layout.ts`), `tools-demo.tsx`, the sample data in `sample.ts`
  (fixed rates, never live) and the motion CSS in `landing.module.css`. All
  motion is off under `prefers-reduced-motion`.
- `sign-in/page.tsx` — the auth card; `/sign-in?new` opens on creating an
  account.
- `privacy/`, `terms/` — public, static; Google's consent screen links to them.
  The privacy policy describes what the app really stores and shares: update it
  (and its date) whenever that changes.
- Head/metadata: root `layout.tsx` sets the title template (`%s · recr`), OG
  tags and theme color; each route has a tiny server `layout.tsx` exporting
  its `metadata.title` (pages are client components; `privacy/` and `terms/`
  are not, and export it themselves).
  Favicons use the file convention (`icon.svg`, `favicon.ico`,
  `apple-icon.png`) and are drawn from `LoopMark` (`LOOP_PATHS`) in
  `components/ui/logo.tsx` — re-render the .ico/.png with `rsvg-convert` +
  `magick` if the mark changes. `manifest.ts` → `/manifest.webmanifest`.
  `opengraph-image.png` is the link preview (1200×630); `robots.ts` and
  `sitemap.ts` list what is public; `public/llms.txt` describes recr to AI tools.
- `public/_headers` — the security headers, applied by Cloudflare Pages only
  (not by `next dev` or Docker). Anything loaded from another origin, a new API
  host included, must be added to its Content-Security-Policy.
- `dashboard/layout.tsx` — server layout (metadata) wrapping
  `dashboard-gate.tsx`: auth gate, providers (Notice, Data, Settings,
  GoogleTasks) and the header shell (nav, currency switch, + Add link, account
  menu). The shell shows what failed to load, so pages don't.
- `dashboard/page.tsx` — Overview: spend hero (monthly
  rate, this year in one line, the next payment; what explains the number, such as bills,
  billing currencies, transfers and trials, opens in place: `spend-breakdown.tsx`), 30-day
  agenda (one card per month; every amount in the display currency, with the
  billed amount noted when its currency differs; a category dot named on
  hover; frequency only when not monthly; a bell or bolt icon (`PayIcon`) says
  who pays; late ones first, in red; filter by who pays; rows only link to the
  payment's page, where bills are posted and charges marked paid), category bar, "Bills in {year}" card.
- `dashboard/subscriptions/page.tsx` — sortable table (soonest charge first); a row (its name is the
  real link) opens the payment's page. Free trials are listed above it; transfers, then ended payments, below.
- `dashboard/payment/page.tsx` — a payment's page (`?id=…&from=…`): header
  with the last and next charge, Details (`payment-form.tsx`, saved through the
  floating SaveBar), End (`end-section.tsx`) and Delete sections; a payment made by hand
  starts with what is due and Mark paid (`due-section.tsx`); a fixed one lists its past
  charges, a variable bill on autopay adds Post a bill (`post-bill-form.tsx`), and both variable kinds the
  bill chart (`lib/bill-periods.ts`: 12 weeks, 12 months, 8 quarters or 5
  years, by frequency) and every posted bill (`bill-sections.tsx`).
- `dashboard/payment/trial-section.tsx` — keep or cancel a free trial, on its
  page and (`compact`) on the overview; `trial-fields.tsx` is its part of the form.
- `dashboard/payment/new/page.tsx` — the add page (`?from=…`). Saving goes
  back to `from` with the new row highlighted; a new **variable** bill opens
  its own page instead. `dashboard/routes.ts` builds these URLs; `safeFrom`
  only ever returns one of our three dashboard pages.
- `dashboard/source-form.tsx` — the in-place source form (Settings rows, the
  payment form's "+ New payment source…").
- `dashboard/settings/page.tsx` — payment sources (rows edit in place) +
  display currency.
- `dashboard/settings/ai-access.tsx` — API keys (created in place; the new
  key's card stays until Done) and connected assistants.
- `authorize/page.tsx` — public OAuth consent screen (sign-in if needed, then
  Allow/Cancel). Must not redirect signed-in users away.
- `contexts/data-context.tsx` — payments, sources, and posted bills +
  recorded charges (`bills`) over the API. A failed save rejects, for its form to
  show; `error` is only about loading. Edits send only the fields that changed.
- `contexts/settings-context.tsx` — rates + display currency (optimistic,
  localStorage warm start, persisted via /api/preferences).
- `contexts/google-tasks-context.tsx` — the Google Tasks connection; syncs when
  the app opens. Coming back to the tab syncs and loads everything again, also
  without a connection (`settings/google-tasks.tsx` is its section).
- `lib/bills.ts` — a payment's year and monthly cost (shared with the
  backend); `lib/bill-groups.ts` groups bills by payment.
- `lib/upcoming.ts` — next-charge-date math (month-end clamping, Feb 29), end
  dates (`nextCharge`, `hasEnded`),
  windowed charge generator, `parseDateOnly`/`formatDateOnly` (local
  YYYY-MM-DD; never `toISOString()`). Pure.
- `lib/api-client.ts` — every backend call. Goes through `request()` (unwraps
  the envelope, turns non-JSON error pages into readable errors); add new
  endpoints with its helpers (`list`, `requireData`, `saved`), not raw fetch.
- `lib/categories.ts` — category list + token-based colors.
- `lib/brands.ts` — payment name → logo file in `public/logos/` (no match: a
  drawn icon, else the name's initial). Add a logo by hand: drop the file there and add its line to
  `BRAND_LOGOS`; a unit test keeps the two in step.
- `lib/glyphs.ts` — for names without a logo: everyday words ("Rent",
  "Internet") → a line icon drawn in `components/ui/payment-glyph.tsx`, tinted
  by category. The keyword that ends last wins ("Car insurance" is insurance).
- `e2e/` — Playwright suite (see `e2e/CLAUDE.md`).
- `components/ui/` — Button (+ `buttonClass` for links), Field/Input/Select,
  ChipGroup, DateTile, BrandIcon (a payment's logo, drawn icon or initial), EmptyState, ErrorBanner, InlinePanel,
  SaveBar (holds back the first click on a link that would lose edits), Notice
  (`useNotice().notify/highlight`). Build screens from these; don't
  hand-roll buttons.
  `Select` is a native `<select>`: its open list is styled by the `.select`
  rules in `globals.css` (`appearance: base-select`, phones included), and
  browsers without it (Firefox, Safari < 27) show the system menu.
