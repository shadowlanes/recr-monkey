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
  'include'` (cookie sessions, CORS allowlist in backend `http/CorsPolicy.ts`).
- `src/backend/` — Express + TypeScript + node-postgres. Runs its own SQL
  migrations from `src/backend/migrations/` on startup (tracked in a
  `migrations` table; files run in filename order, never edit an applied one —
  add a new numbered file).
- AI access: an MCP server at `POST /mcp` (stateless Streamable HTTP,
  `src/backend/src/mcp/`) and bearer auth on the REST API. See
  `docs/mcp-plan.md` for the design and the reasons behind it.
- Auth is **better-auth** (email/password + Google OAuth, plus the OAuth 2.1
  server for assistants via `@better-auth/mcp`). It owns its tables (`user`,
  `session`, …, `jwks`, `oauth*`); the backend migrates them in-process on
  startup (`getMigrations`, no CLI), before the app's SQL migrations. App
  tables reference `user(id)`.

### Data model

- `payment_sources` — optional metadata (name, type, last-4). FK from payments
  is `ON DELETE SET NULL`: deleting a source detaches, never deletes payments.
- `recurring_payments` — name, amount, **currency** (billing currency, kept
  native), frequency (`weekly|monthly|4weeks|quarterly|yearly`), nullable
  `payment_source_id` and `category` (NULL counts and shows as Other; the form
  always saves one), `start_date`, `kind`
  (`subscription|bill|transfer`) and `amount_type` (`fixed|variable`; the
  service forces subscriptions to `fixed`), `autopay` and `pay_since`: see
  "Who pays, and transfers". `start_date` is the
  first charge date, or any past one. `end_date`: see "Ending a payment".
  `charges_through`: see "Charges". `trial_start`, `trial_kept`: see "Free
  trials".
- `charges` — every payment's charges: posted bills of variable bills and
  recorded past charges of fixed payments. `payment_id`, `due_date`, `amount`, `paid`
  (payment's currency), one per payment per due date (posting again replaces
  it). Cascades with the payment.
- `user_preferences` — `display_currency` per user.

### Charges (fixed payments)

`BillService.recordCharges` adds a `charges` row for each charge date that
has passed (up to yesterday), at the price of the moment. There is no
scheduler: it runs when bills are listed and before any payment is saved, so a
price change never rewrites past charges. `charges_through` is the last day
recorded, which is why a removed charge stays removed; NULL starts from
`start_date`, but no earlier than 1 January this year. Changing `start_date`
moves this year's charges to the new dates, each keeping its price and whether
it was paid (`BillService.#reschedule`). Payments that
existed before migration 05 were backfilled from 1 Jan 2026 whatever their
start date. Variable bills are never filled in.

Without a `start_date`, a new payment starts on 1 January this year (a variable
bill: today, as its amount is its latest bill).

### Who pays, and transfers

`autopay` says who makes a payment: the provider charges it, or the
user pays it by hand (the default for every kind).
A charge made by hand stays due, then **late**, until it is marked paid
(`BillService.pay`; `setPaid` undoes it). Autopay is never late: its charges
are always `paid`, and switching to it settles what was open. `pay_since` (the
day it went on paying by hand) is the first date asked about, so older charges
never turn up late. `dueCharges` returns late ones first, however old. A fixed
payment's past date is late only if its recorded row has `paid = false`
(removed charges stay removed); a variable one's also when it has no bill. A
posted bill that is not paid stays due on its own date and amount. Paid or
not never changes a spend number.

A **transfer** is the user's own money moving (a card repayment, savings). It
behaves like a bill, due dates and posted amounts included, but has no
category and counts in **no** spend number: filter with `isSpending` anywhere
you add payments up.

### Free trials

A subscription can begin with a free trial: `trial_start` is the day it began
and `start_date` its first charge, a whole number of billing cycles later
(`trialEnd`, `trialCycles`; the service checks it while the trial runs). So the
charge math knows nothing of trials.

`trialState` (`lib/upcoming.ts`) says where one stands. **undecided**: in no
spend number (`isFree`; filter with it wherever you add payments up), but
listed in Coming up. **kept** (`trial_kept`): an ordinary subscription from then
on. **cancelled**: `end_date = start_date`, so nothing is ever charged.
**unanswered**: the first charge date came, so it counts, and the app asks what
happened. recr can't cancel with the provider, and says so before recording it.
The overview asks from two days before the end (`lib/trials.ts`).

### Google Tasks

`docs/google-tasks-spec.md` is the product spec. Each charge the user pays by
hand in the next 30 days (and any late one) is a task in a "recr" list of their
Google account.

- `TaskSync` compares states, both ways: `charge_tasks` holds what each task
  was last told, so a difference in Google is the user's doing and goes to recr
  first; then the tasks are made to match recr, which wins. A sync that stopped
  half way is just run again.
- A charge is identified by payment + `charge_date`, its date on the schedule
  (`settledCharge`), as a posted bill can have its own date.
- It runs when the app opens, on Sync now, after every change in recr, and
  every 6 hours (a timer in `Application`; due times are in the database). One
  at a time per user: a queue in `GoogleTasksService` and a lock in the row.
- `BillService` and `SubscriptionService` report changes through `onChange`;
  `TaskSync` has a `BillService` without it, or syncs would start each other.
- An undecided trial, autopay or not, has a task of its own (`kind = 'trial'`),
  ticked by the decision in recr. Ticking it in Google decides nothing: it is
  only put away (`dismissed`).
- Ticked before the bill came in, the charge takes the last bill's amount with
  `charges.amount_confirmed = false`, until the user confirms or corrects it.
- A variable bill's task has an "Amount (AED): 412" line the user can change
  (`AmountLine` writes and reads it): ticked, it is the bill; not ticked, the
  bill is posted as still to pay. An amount it can't read for sure is never
  guessed: ticked, it counts as not typed.
- Connecting is its own OAuth flow, apart from Google sign-in, for a browser
  session only. The refresh token is sealed with a key from
  `BETTER_AUTH_SECRET` (changing that means reconnecting); `status = 'lost'`
  once Google refuses it.
- Google Cloud needs the Tasks API on, the `auth/tasks` scope, and
  `<api>/api/google-tasks/callback` as a redirect URI.

### Ending a payment

`end_date` (nullable) is the day a payment stops: nothing is charged on it or
after, and the payment counts as ended once it comes (`hasEnded`). Until then
it is in every number; after, only in the year (its charges stay). `nextCharge`
is null when it ends first; `nextChargeDate` is the bare schedule. For a fixed
payment, a past end date hides charges recorded since (`charges.ended`; the
repository never returns them), moving it later brings those in between back as
they were, and clearing it (Resume) charges nothing for the gap
(`BillService.applyEdit`). Posted bills are never removed. A PUT without
`end_date` keeps it; PATCH changes only what it is sent. Delete is for entries added by mistake.

### Bills (variable amounts)

A variable bill's `recurring_payments.amount` is always its bill with the
latest due date (`BillService` keeps it in sync on post/delete; creating one
records its first bill on `start_date`; editing its amount corrects the latest
bill). So upcoming charges use the last bill, marked as an estimate.
**Posted means dealt with**: once a charge has its (paid) bill it is no longer
upcoming, even when the bill is dated ahead.

A bill's date can be off the schedule. `settledCharge` (`lib/bills.ts`) decides
which charge it settles: one at most `LATE_DAYS` before it (a week for a
monthly bill), else the next one, posted early. The bill counts in the
year on its own date. Everything that shows what is due goes through
`dueCharges`, `nextDue` or `nextUnposted`, never an exact date match.

### Totals (`lib/bills.ts`)

- **Monthly** (`monthlyEquivalent`) is the current rate: a fixed amount
  normalized by frequency; for a variable bill, a full calendar year / 12 (bills
  posted this year + each other charge, projected back to January, at their
  average, or the last bill if none this year).
- **Yearly** (`paymentYear`) is real money this calendar year: `soFar`
  (recorded charges before today) + `toCome` (dates from today to 31 December at
  the current price). It is **not** monthly × 12. A fixed payment's past dates
  count only if recorded, so removed charges stay out. A variable bill's dates
  since its `start_date` without a bill are estimated at this year's average.

### Multi-currency model (the key invariant)

Subscriptions always store their **native billing currency** and always show it
(in the agenda as a note beside the converted amount).
Totals/normalized values convert at render time to the user's display currency
via USD-based rates from `GET /api/rates` (backend fetches open.er-api.com,
24h in-memory cache, stale-cache fallback, then built-in rough rates with
`fetched_at: null`). A currency without a rate is refused
(`RatesService.assertKnown`). Never store converted amounts.

## Backend map (src/backend/src/)

ESM TypeScript run directly by Node (built-in type stripping, Node ≥ 22.18):
no build step, no `dist/`, no `.js` sources. Relative imports spell out
`.ts`; type-only imports use `import type` (`verbatimModuleSyntax`); only
erasable syntax (`erasableSyntaxOnly`: no enums or parameter properties).
`tsc` only typechecks.

Code is classes with constructor-injected dependencies and `#private`
members; avoid free functions and static methods. The one exception is
`lib/` (pure math shared with the web app).

- `main.ts` → `Application.ts` — the composition root: builds config, pool,
  repositories, services, auth and controllers once and wires them. Scripts
  in `scripts/` reuse `Application` for the same services.
- `logging/LoggerFactory.ts` — the pino logger: one JSON line per event on
  stdout, which is what Dozzle (on Coolify) reads. Never `console.*` in `src/`
  (only `scripts/` print). Pass the error as `err` (only known-safe fields of it are
  logged); `error` = someone has to look, `warn` = recr got by. Log ids, never
  payments, emails, tokens or bodies. In a route use `req.log`
  (`http/RequestLogger.ts`: request id, method, path, user), which also logs
  every refused or failed answer. Tests read lines with `LogRecorder`.
- `config/AppConfig.ts` — every env var, read in one place. The database
  is one `DATABASE_URL` (no `DB_HOST`-style vars; `pg` itself reads none).
- `db/` — `Database` (pool that survives lost connections + DATE/NUMERIC parsers;
  better-auth's pool is one too), `MigrationRunner`
  (better-auth tables, then `migrations/*.sql`), and one
  repository per table (`SubscriptionRepository`, `ChargeRepository`, `PaymentSourceRepository`,
  `PreferencesRepository`, `ApiKeyRepository`, `GoogleTasksRepository`, `OAuthRepository`
  for the OAuth provider's consent/token tables). All SQL lives here; every query
  is user-scoped, except looking up a key by its hash and the syncs that are due.
- `services/` — the only place business logic lives: `SubscriptionService`
  (CRUD, validation, upcoming charges, spend summary), `BillService` (the
  `charges` table: posted bills, keeping a variable bill's amount = its latest
  bill, and the recorded charges of fixed payments), `PaymentSourceService`,
  `PreferencesService`, `ApiKeyService`, `RatesService` (24h cache),
  `GoogleTasksService` with `TaskSync` and `AmountLine`. Every
  method takes `userId` first. Input is validated by `InputSchema` (a zod
  schema whose `parse` throws a 400 `ServiceError` naming the field).
  Controllers and MCP tools are thin wrappers; add behaviour here.
  `services/testing/MemoryRepositories.ts` holds the in-memory fakes.
- `auth/` — `AuthFactory` (better-auth instance with `jwt()` + `mcp()`),
  `OAuthTokenVerifier` (JWT access tokens: our JWKS, issuer, `/mcp`
  audience, expiry), `PrincipalResolver` (the single place a caller is
  identified: bearer `recr_…` key, OAuth token, or session cookie →
  `{ userId, via, canWrite }`; a failed bearer never falls back to cookies),
  `AuthMiddleware` (`requireAuth`: any credential, read-only keys get 403 on
  writes; `requireSession`: browser session only, for keys/consent/
  connections).
- `http/` — `Controller` base class (`respond` = `{ data, error }` envelope +
  ServiceError mapping; anything else is a logged 500), one controller per route group in `controllers/`,
  `CorsPolicy`, and `HttpServer`, which owns the (load-bearing) mount order.
- `google/` — `GoogleTasksClient` (the only code that talks to Google) and
  `TokenCipher`.
- `mcp/` — `McpServerFactory` (tool definitions; write tools only when
  `canWrite`; bills: `post_bill`, `mark_paid`, `list_bills`; ending and resuming:
  `update_subscription`'s `end_date`; keeping a trial: its `trial_kept`). Removing a charge and adding payment
  sources are deliberately app-only. `McpController` (stateless
  transport, bearer-only).
- `openapi/OpenApiDocument.ts` — `/openapi.json`, bodies from the zod schemas.
- `lib/money.ts`, `lib/upcoming.ts`, `lib/bills.ts` — **duplicated** from
  `src/web/app/lib`. Change both copies together.
  `upcoming.ts` and `bills.ts` must stay byte-identical; the web `money.ts`
  adds formatting extras. The backend's `lib/copies.test.ts` checks this, and
  only the backend tests the shared math.
- Unit tests sit next to the code (`*.test.ts`, `node:test`); services are
  tested against in-memory fake repositories.

## Frontend map (src/web/app/)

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
- `lib/money.ts` — convert / monthlyAmount / formatMoney. Pure.
- `lib/dates.ts` — how dates are written (`formatDay`, `formatNearDay`).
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
- `e2e/` — Playwright suite (see "E2E tests").
- `components/ui/` — Button (+ `buttonClass` for links), Field/Input/Select,
  ChipGroup, DateTile, BrandIcon (a payment's logo, drawn icon or initial), EmptyState, ErrorBanner, InlinePanel,
  SaveBar (holds back the first click on a link that would lose edits), Notice
  (`useNotice().notify/highlight`). Build screens from these; don't
  hand-roll buttons.
  `Select` is a native `<select>`: its open list is styled by the `.select`
  rules in `globals.css` (`appearance: base-select`, phones included), and
  browsers without it (Firefox, Safari < 27) show the system menu.

## Conventions

- Theme is "soft pastel" (Nov 2026): lavender ground, white `card` utility
  (rounded, borderless, soft shadow), periwinkle accent. Each category has a
  token triple — `--cat-x` (bar/dot), `--cat-x-soft` (fill), `--cat-x-ink`
  (text on fill) — via `categoryColor/categorySoft/categoryInk`.
- **No popups (Dec 2026).** There are no modal dialogs: a heavy task gets
  its own page with a URL, a light one opens in place (`InlinePanel`), a
  list row becomes its own form. Confirm destructive actions with the
  two-click inline pattern; report outcomes with `notify`, never a modal.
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
  by the principal's `userId` (`this.userId(req)`). Never trust a client-sent user id.

## Commands

```bash
# Frontend (src/web)
npm run dev          # next dev --turbopack on :3000
npm run build        # production build (verify before committing)
npm run typecheck    # TypeScript 7 (native) check; Next/ESLint/ts-jest still use TS 6.0
npx jest             # unit tests (lib/*, api-client with mocked fetch)
npm run lint         # eslint (flat config; build output ignored)
npx knip             # dead code (backend too; both should report nothing)
npm run e2e          # Playwright end-to-end suite (see "E2E tests" below)
npm run e2e:ui       # same, in Playwright's UI mode

# Backend (src/backend)
npm run dev          # loads .env, runs on :3001
npm run typecheck    # TypeScript 7 tsc --noEmit (Node runs the .ts directly; no build)
npm test             # node:test unit tests (lib, services, auth, config, google, http)
NODE_ENV=local npm run setup  # fill the database with sample payments (refuses without it)
npm run e2e:cleanup  # delete e2e-…@test.local users and rows whose user is gone (the suite does this itself)

# Full stack
cd src && docker compose up -d   # backend + web; uses the host Postgres (host.docker.internal:5432, db recr_monkey_db)
# better-auth + app migrations run automatically on backend start
```

## E2E tests (src/web/e2e/)

Playwright, Chromium only. Drives the real app, backend and local Postgres;
prefer it to browser-driving by hand for regression checks.

- `webServer` starts its own backend (dev login on), so stop yours on :3001
  first; a web app already on :3000 is reused. Postgres must be up.
- Each test gets a fresh `user` fixture: a throwaway `e2e-<uuid>@test.local`
  signed in via dev-login, display currency INR, with API seeding helpers
  (`addPayment`, `addSource`, …) sharing the page's cookies. Tests are
  independent and run in parallel. Global teardown runs the backend's
  `e2e:cleanup` script to delete those users and any row whose user is gone.
- Every page has `/api/rates` stubbed (1 USD = 80 INR = 4 AED) and the clock
  pinned to Wed 10 Feb 2027 IST, so money and agenda assertions are exact. The
  backend starts on the same day (`e2e/clock.mjs`, from `TODAY` in `env.ts`):
  no test may depend on the real date.
  `e2e/seed.ts` is the shared portfolio; its header works out every number.
- The backend records past charges when bills are listed, and `pay_since` is the
  day a payment was added: a test that asserts yearly numbers fixes them with
  `user.stubCharges`, and one about late charges with `user.stubPaySince`.
- Select by role/label. Forms are named (`newPaymentForm`, `detailsForm`
  in `fixtures.ts`), in-place panels are `role="region"` named by their
  label, notices are found with `notice(page)` (Next's dev badge is a status too); error banners are `p[role="alert"]` (`errorBanner()`: Next renders its own
  empty alert); overview panels are named regions. Keep these when editing UI.
- AI access: `api-keys.spec.ts` (scopes, revoke, bearer never falls back to
  cookies) and `oauth-consent.spec.ts` (consent screen, Allow/Cancel, connected
  assistants, and direct probes of the consent guarantees: no code without
  consent, tampered links refused, per-user consent, disconnect revokes
  access and refresh at once, wrong-audience tokens refused). `e2e/oauth.ts`
  plays a native (desktop) assistant (dynamic registration, PKCE, `resource`,
  code exchange); its redirect URI is
  `e2e/callback-server.mjs` on :5999, a third `webServer`. Test clients are
  named `e2e-…` and cleanup deletes them too.
- `google-tasks.spec.ts` runs against `e2e/google-server.mjs` (:5998), which the
  backend uses through `FAKE_GOOGLE_URL` (ignored in production).
- Jest ignores `e2e/`; ESLint turns off `rules-of-hooks` there (fixture `use()`).

## Gotchas

- **better-auth is pinned exactly** (1.7.30, with `@better-auth/mcp` and
  `@better-auth/oauth-provider` at the same version). Upgrade them together
  and rerun `oauth-consent.spec.ts`: the AI-access security rests on the
  provider's behaviour.
- **AI-access OAuth (security-critical).** `@better-auth/mcp` is the
  authorization server. Any client may self-register (Claude does), but
  nothing is issued until the user clicks Allow on `/authorize` (the
  provider's login *and* consent page; it posts the signed query back to
  `/api/auth/oauth2/consent`). Access tokens are JWTs for the `/mcp`
  resource. Two app-side rules: `PrincipalResolver` also requires a live
  `oauthConsent` row, and Disconnect (`OAuthRepository.deleteConnection`)
  deletes consent + access + refresh tokens. The stock `delete-consent`
  endpoint leaves tokens alive, so don't use it. Only `authorization_code` and
  `refresh_token` grants are enabled.
- better-auth must stay mounted **before** `express.json()`: it reads the raw
  body, and the OAuth token endpoint is form-encoded.
- Public mode (`docker-compose.public.yml`): dev login off, sign-up closed,
  real `BETTER_AUTH_SECRET`. Dev-login accounts have a password that is in
  the source, so never expose an instance holding them. `DISABLE_SIGNUP` closes
  Google sign-up too.
- The backend image sets `NODE_ENV=production`, where it does not start without
  `BETTER_AUTH_SECRET`; `docker-compose.yml` sets development for local use.
- Google's sign-in tokens are never saved (`databaseHooks` in `AuthFactory`);
  the privacy policy says so.

- Local dev login hack: backend `DEV_AUTH_BYPASS=true` (+ web `NEXT_PUBLIC_DEV_AUTH=true`) makes
  any email/password sign in via `POST /api/auth/dev-login` (auto-creates the user). Ignored when
  `NODE_ENV=production`; never set in deployed envs. Backend `npm run dev` loads `.env`.

- A transient Turbopack error ("next/font/google queries have exactly one
  entry") can appear on stale caches — `rm -rf .next` and rebuild.
- **TypeScript versions differ by app.** Backend: TypeScript 7 (it only
  typechecks). Web: `typescript` is 6.0.x because eslint-config-next (<6.1)
  and ts-jest (<7) load it as a library; TypeScript 7 sits beside it as
  `typescript-native` for `npm run typecheck`. Move the web to 7 once those
  ranges allow it. ESLint is held on 9.x for the same reason
  (eslint-plugin-react/import/jsx-a11y).
- The backend image has no npm (it is removed to keep the image lean and
  scanner-clean): run scripts in a container with `node scripts/x.ts`, not
  `npm run`.
- Git: user prefers commits **without** Claude co-author attribution.

## Not built yet (ideas discussed)

- Renewal reminders (email N days before a charge); would need a scheduler.
- Calendar grid as an optional view toggle on Subscriptions (the old
  five-tab calendar UI was deliberately removed).
