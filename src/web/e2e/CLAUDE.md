# E2E tests (src/web/e2e/)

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
