# recr

Personal subscription tracker: one number for monthly spend, a 30-day agenda of
upcoming charges, multi-currency support. Single-user-focused side project by
shadowlanes, deployed at recr.shadowlanes.com (frontend) and
api.recr.shadowlanes.com (backend).

Formerly "recr monkey" (renamed Dec 2026). The GitHub repo, local folder and
database (`recr_monkey_db`) keep the old name on purpose; everything users see
says "recr", and the mark is a recurring-loop glyph, not a monkey.

The UI and most of the frontend were rebuilt from scratch on the `rewrite_v3`
branch (Nov 2026). Design reference: the "Recr Monkey Redesign" mockup artifact.

## Architecture

Two apps in one repo, deployed separately:

- `src/web/` — Next.js 16 (App Router, Tailwind v4, TypeScript). Static pages,
  all client-rendered behind auth. Talks to the backend with `credentials:
  'include'` (cookie sessions, CORS allowlist in backend `index.ts`).
- `src/backend/` — Express + TypeScript + node-postgres. Runs its own SQL
  migrations from `src/backend/migrations/` on startup (tracked in a
  `migrations` table; files run in filename order, never edit an applied one —
  add a new numbered file).
- AI access: an MCP server at `POST /mcp` (stateless Streamable HTTP,
  `src/backend/src/mcp/`) and bearer auth on the REST API. See
  `docs/mcp-plan.md` for the design and the reasons behind it.
- Auth is **better-auth** (email/password + Google OAuth). It owns the `user`,
  `session`, `account`, `verification` tables via its own CLI migration (see
  README). App tables reference `user(id)`.

### Data model

- `payment_sources` — optional metadata (name, type, last-4). FK from payments
  is `ON DELETE SET NULL`: deleting a source detaches, never deletes payments.
- `recurring_payments` — name, amount, **currency** (billing currency, kept
  native), frequency (`weekly|monthly|4weeks|yearly`), nullable
  `payment_source_id` and `category`, `start_date`.
- `user_preferences` — `display_currency` per user.

### Multi-currency model (the key invariant)

Subscriptions always store and display their **native billing currency**.
Totals/normalized values convert at render time to the user's display currency
via USD-based rates from `GET /api/rates` (backend fetches open.er-api.com,
24h in-memory cache, stale-cache fallback). Never store converted amounts.

## Backend map (src/backend/src/)

- `services/` — the only place business logic lives: `subscriptions.ts`
  (CRUD, zod validation, upcoming charges, spend summary),
  `paymentSources.ts`, `preferences.ts`, `apiKeys.ts`. Every function takes
  `userId` first.
  REST routes and MCP tools are thin wrappers over these; add behaviour here,
  not in a route.
- `principal.ts` — `resolvePrincipal(headers)`: the single place a caller is
  identified. Bearer `recr_…` API key, OAuth access token, or session cookie
  → `{ userId, via, canWrite }`. A failed bearer never falls back to cookies.
- `middleware.ts` — `requireAuth` (any credential; read-only keys get 403 on
  writes) and `requireSession` (browser session only; used for managing keys,
  OAuth consent and connections).
- `mcp/server.ts` — tool definitions (write tools registered only when
  `canWrite`); `mcp/route.ts` — transport, bearer-only (cookies refused).
- `oauthConsent.ts` — consent gate in front of better-auth's
  `/api/auth/mcp/authorize`, plus consent/connection routes.
- `lib/money.ts`, `lib/upcoming.ts` — **duplicated** from `src/web/app/lib`.
  Change both copies together; both are unit-tested. `upcoming.ts` must stay
  byte-identical (`diff` the two); the web `money.ts` adds formatting extras.

## Frontend map (src/web/app/)

- `layout.tsx` — root: fonts (Bricolage Grotesque = display, DM Sans = body,
  DM Mono = money/dates; DM Mono has no bold, so money uses `font-medium`) +
  AuthProvider.
- `page.tsx` — public landing + auth card; redirects signed-in users to
  /dashboard.
- Head/metadata: root `layout.tsx` sets the title template (`%s · recr`), OG
  tags and theme color; each route has a tiny server `layout.tsx` exporting
  its `metadata.title` (pages are client components).
  Favicons use the file convention (`icon.svg`, `favicon.ico`,
  `apple-icon.png`) and are drawn from `LoopMark` (`LOOP_PATHS`) in
  `components/ui/logo.tsx` — re-render the .ico/.png with `rsvg-convert` +
  `magick` if the mark changes. `manifest.ts` → `/manifest.webmanifest`.
- `dashboard/layout.tsx` — server layout (metadata) wrapping
  `dashboard-gate.tsx`: auth gate, providers (Data, Settings, PaymentDialog)
  and the header shell (nav, currency switch, + Add, account menu).
- `dashboard/page.tsx` — Overview: spend hero, 30-day agenda, category bar.
- `dashboard/subscriptions/page.tsx` — sortable table, rows open edit dialog.
- `dashboard/settings/page.tsx` — payment sources CRUD + display currency.
- `dashboard/settings/ai-access.tsx` — API keys and connected assistants.
- `authorize/page.tsx` — public OAuth consent screen (sign-in if needed, then
  Allow/Cancel). Must not redirect signed-in users away.
- `dashboard/payment-dialog.tsx` — global quick-add/edit dialog (context:
  `usePaymentDialog().openAdd/openEdit`), inline source creation, 2-step delete.
- `contexts/data-context.tsx` — payments + sources CRUD state over the API.
- `contexts/settings-context.tsx` — rates + display currency (optimistic,
  localStorage warm start, persisted via /api/preferences).
- `lib/money.ts` — convert / monthlyAmount / formatMoney. Pure, unit-tested.
- `lib/upcoming.ts` — next-charge-date math (month-end clamping, Feb 29),
  windowed charge generator, `parseDateOnly`/`formatDateOnly` (local
  YYYY-MM-DD; never `toISOString()`). Pure, unit-tested.
- `lib/api-client.ts` — every backend call. Goes through `request()` (unwraps
  the envelope, turns non-JSON error pages into readable errors); add new
  endpoints with its helpers (`list`, `requireData`, `saved`), not raw fetch.
- `lib/categories.ts` — category list + token-based colors.
- `e2e/` — Playwright suite (see "E2E tests").
- `components/ui/` — Button, Dialog, Field/Input/Select, ChipGroup, DateTile,
  EmptyState. Build screens from these; don't hand-roll modals or buttons.

## Conventions

- Theme is "soft pastel" (Nov 2026): lavender ground, white `card` utility
  (rounded, borderless, soft shadow), periwinkle accent. Each category has a
  token triple — `--cat-x` (bar/dot), `--cat-x-soft` (fill), `--cat-x-ink`
  (text on fill) — via `categoryColor/categorySoft/categoryInk`.
- **No hardcoded colors.** All color/type comes from tokens in `globals.css`,
  mapped to Tailwind utilities via `@theme inline` (`bg-surface`, `text-ink`,
  `text-muted`, `bg-accent`, `border-line`, …). Light only — there is
  deliberately no dark mode.
- Money and dates render in the mono font with `tnum` (tabular numerals).
- `'4weeks'` frequency is legacy: supported in math and editing, hidden from
  the add flow.
- API responses are `{ data, error }` envelopes; frontend api-client throws on
  `error`.
- User-scoping: every protected route uses `requireAuth` middleware and filters
  by `req.user.id`. Never trust a client-sent user id.

## Commands

```bash
# Frontend (src/web)
npm run dev          # next dev --turbopack on :3000
npm run build        # production build (verify before committing)
npx jest             # unit tests (lib/*, api-client with mocked fetch)
npm run lint         # eslint (flat config; build output ignored)
npx knip             # dead code (backend too; both should report nothing)
npm run e2e          # Playwright end-to-end suite (see "E2E tests" below)
npm run e2e:ui       # same, in Playwright's UI mode

# Backend (src/backend)
npm run dev          # loads .env, runs on :3001
npx tsc --noEmit     # typecheck
npm test             # node:test unit tests (lib, services, consent token)
npm run e2e:cleanup  # delete leftover e2e-…@test.local users (the suite does this itself)

# Full stack
cd src && docker compose up -d   # backend + web; uses the host Postgres (host.docker.internal:5432, db recr_monkey_db)
# better-auth + app migrations run automatically on backend start
```

## E2E tests (src/web/e2e/)

Playwright, Chromium only. Drives the real app, backend and local Postgres;
prefer it to browser-driving by hand for regression checks.

- `webServer` reuses running dev servers or starts both (dev login on), so
  `npm run e2e` works from a cold start; Postgres must be up.
- Each test gets a fresh `user` fixture: a throwaway `e2e-<uuid>@test.local`
  signed in via dev-login, display currency INR, with API seeding helpers
  (`addPayment`, `addSource`, …) sharing the page's cookies. Tests are
  independent and run in parallel. Global teardown runs the backend's
  `e2e:cleanup` script to delete those users (data cascades).
- Every page has `/api/rates` stubbed (1 USD = 80 INR = 4 AED) and the clock
  pinned to Wed 10 Feb 2027 IST, so money and agenda assertions are exact.
  `e2e/seed.ts` is the shared portfolio; its header works out every number.
- Select by role/label. Dialogs are `role="dialog"` named by their title;
  error banners are `p[role="alert"]` (`errorBanner()`: Next renders its own
  empty alert); overview panels are named regions. Keep these when editing UI.
- AI access: `api-keys.spec.ts` (scopes, revoke, bearer never falls back to
  cookies) and `oauth-consent.spec.ts` (consent screen, Allow/Cancel, connected
  assistants, and direct probes of the consent gate). `e2e/oauth.ts` plays the
  assistant (dynamic registration, PKCE, code exchange); its redirect URI is
  `e2e/callback-server.mjs` on :5999, a third `webServer`. Test clients are
  named `e2e-…` and cleanup deletes them too.
- Jest ignores `e2e/`; ESLint turns off `rules-of-hooks` there (fixture `use()`).

## Gotchas

- **Do not upgrade better-auth** (pinned to exactly 1.3.29) or the MCP SDK
  (1.32.2) casually. Newer better-auth is ESM-only and moved the MCP plugin;
  the backend is CommonJS. `npm install <anything>` can bump a caret range,
  so check `node_modules/better-auth/package.json` after installing.
- **The OAuth consent gate is security-critical.** The pinned better-auth MCP
  plugin issues a code to any self-registered client as soon as a signed-in
  user reaches `/api/auth/mcp/authorize`, with no consent screen.
  `consentGate` (mounted before better-auth in `index.ts`) only lets a request
  through with a short-lived HMAC token bound to user, client and redirect
  URI, minted when the user clicks Allow. The plugin also does not check
  access-token expiry; `principal.ts` does.
- better-auth must stay mounted **before** `express.json()`: it reads the raw
  body, and the OAuth token endpoint is form-encoded.
- Public mode (`docker-compose.public.yml`): dev login off, sign-up closed,
  real `BETTER_AUTH_SECRET`. Dev-login accounts have a password that is in
  the source, so never expose an instance holding them.

- Local dev login hack: backend `DEV_AUTH_BYPASS=true` (+ web `NEXT_PUBLIC_DEV_AUTH=true`) makes
  any email/password sign in via `POST /api/auth/dev-login` (auto-creates the user). Ignored when
  `NODE_ENV=production`; never set in deployed envs. Backend `npm run dev` loads `.env`.

- A transient Turbopack error ("next/font/google queries have exactly one
  entry") can appear on stale caches — `rm -rf .next` and rebuild.
- Git: user prefers commits **without** Claude co-author attribution.

## Not built yet (ideas discussed)

- Renewal reminders (email N days before a charge) — the Settings page hints
  at it; would need a scheduler.
- Calendar grid as an optional view toggle on Subscriptions (the old
  five-tab calendar UI was deliberately removed).
