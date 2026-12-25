# AI access to recr: design notes (service layer, API keys, MCP, OAuth)

> **Historical.** This is the original plan, kept for its reasoning. The tools
> and numbers have changed since: bills, recorded charges, end dates, and a
> yearly total that is no longer monthly × 12. For what exists now, see
> `CLAUDE.md`, the README's tool table and `src/backend/src/mcp/`.
> The full plan is in git history (before this file was cut down). Since then the
> backend moved to ESM and better-auth 1.7.30, whose OAuth provider has its own
> consent step; the hand-made one is gone.

## Goal

Let AI assistants read and change a user's subscriptions:

1. **Phase 1, service layer.** One set of per-user functions that REST and MCP
   both call. Upcoming-charge and spend math moves server-side.
2. **Phase 2, API keys + MCP server.** Personal API keys, and an MCP endpoint
   at `POST /mcp`. Works locally with Claude Code, Gemini CLI, scripts.
3. **Phase 3, OAuth + public URL.** OAuth 2.1 so cloud assistants (claude.ai,
   ChatGPT connectors) can connect, plus a way to expose the app publicly.

Out of scope: WhatsApp/Telegram bot, renewal reminders.

## Decisions

| Decision | Reason |
|---|---|
| MCP SDK: `@modelcontextprotocol/sdk` (the 1.x line), pinned exactly. | Not the separate v2 `@modelcontextprotocol/server` package. |
| API keys are hand-rolled (own table, SHA-256). Do **not** use better-auth's `apiKey` plugin. | The plugin defaults to a 10-requests-per-day rate limit and its permission fields are server-only; our own table is ~60 lines and fully under our control. |
| MCP transport is stateless Streamable HTTP, one server instance per request. | No session store, survives restarts. |
| Shared math is **copied** into the backend, not put in a shared package. | A few small pure files. A shared package would need new Docker build contexts and Next config. Both copies carry a "keep in sync" header. |
| OAuth tokens grant read + write. API keys are `read` or `write` (write implies read). | Per-tool OAuth scopes were not worth the work. |

## Why consent is security-critical

Without this, any website can register a client and, if the signed-in user
merely opens a link, receive a token for their account.

## Public exposure

Requirement: the web app and the API must be reachable over HTTPS on two
hostnames of the **same registrable domain**, so the session cookie set by
the API is sent on fetches from the web app (same-site). The project's
existing hostnames fit: `recr.shadowlanes.com` (web) and
`api.recr.shadowlanes.com` (API).

## Notes from building it

- **better-auth is mounted before `express.json()`** (not after, as it was).
  better-auth reads the raw body; with the JSON parser first, the
  form-encoded OAuth token request arrived empty. `dev-login` parses its own
  JSON for the same reason.
- **CORS is split by path** rather than layered: `/mcp`, discovery, and the
  OAuth token/register/userinfo endpoints take the open, cookie-less policy;
  everything else takes the credentialed allowlist. Layering the open policy
  in front did not work because the allowlist still rejected foreign origins.
- **REST `PUT` stays a full replace** (`SubscriptionService.replace`). The web
  app and the MCP tool send only what changed (`PATCH`, `update`), so an old
  copy never overwrites a newer bill.
- **Never log** API keys or OAuth tokens.
- **Not done: a dev-login password derived from the secret**
  (`HMAC-SHA256(BETTER_AUTH_SECRET, 'dev-login:' + email)`) instead of the
  constant in the source. It invalidates existing
  local dev accounts, so it is left for an explicit decision. The README
  warns not to expose an instance holding dev-login accounts.
- To try the server by hand: `npx @modelcontextprotocol/inspector`, transport
  "Streamable HTTP", URL `http://localhost:3001/mcp`, with a bearer token or its OAuth flow.
