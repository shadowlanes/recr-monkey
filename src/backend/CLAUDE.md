# Backend map (src/backend/src/)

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
  `CorsPolicy`, `SecurityHeaders` (on every answer; `no-store` unless a route
  says otherwise), and `HttpServer`, which owns the (load-bearing) mount order.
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
