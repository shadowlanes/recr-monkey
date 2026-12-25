import { mcp } from '@better-auth/mcp';
import { betterAuth } from 'better-auth';
import { jwt } from 'better-auth/plugins';
import type { Logger } from 'pino';
import type { AppConfig } from '../config/AppConfig.ts';
import { Database } from '../db/Database.ts';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const SESSION_REFRESH_SECONDS = 60 * 60 * 24;
const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

const NO_TOKENS = { accessToken: null, refreshToken: null, idToken: null };

/**
 * Builds the better-auth instance: email/password, Google, and the OAuth 2.1
 * authorization server MCP clients use (`@better-auth/mcp`, which issues
 * JWT access tokens bound to the /mcp resource). better-auth owns its tables
 * and its own connection pool, and reads BETTER_AUTH_SECRET from the
 * environment.
 */
export class AuthFactory {
  readonly #config: AppConfig;
  readonly #logger: Logger;

  constructor(config: AppConfig, logger: Logger) {
    this.#config = config;
    this.#logger = logger.child({ component: 'better-auth' });
  }

  create() {
    const config = this.#config;
    return betterAuth({
      database: new Database(config.database, this.#logger).pool,
      logger: {
        // Its other arguments can hold private data, so only an error is kept.
        // Don't set `level`: better-auth then also logs every wrong password as an error.
        log: (level, message, ...args) =>
          this.#logger[level]({ err: args.find((arg) => arg instanceof Error) }, message),
      },
      baseURL: config.apiUrl,
      emailAndPassword: {
        enabled: true,
        disableSignUp: config.disableSignUp,
      },
      socialProviders: {
        google: {
          clientId: config.google.clientId as string,
          clientSecret: config.google.clientSecret as string,
          // No redirectURI: better-auth derives it from baseURL
          // (BETTER_AUTH_URL), i.e. <api>/api/auth/callback/google.
          disableSignUp: config.disableSignUp,
        },
      },
      // Google sign-in only tells us who the user is: its tokens are never saved.
      databaseHooks: {
        account: {
          create: { before: async () => ({ data: NO_TOKENS }) },
          update: { before: async () => ({ data: NO_TOKENS }) },
        },
      },
      session: {
        expiresIn: SESSION_TTL_SECONDS,
        updateAge: SESSION_REFRESH_SECONDS,
      },
      trustedOrigins: config.webOrigins,
      plugins: [
        // Signs the access tokens; PrincipalResolver checks them against its keys.
        jwt(),
        mcp({
          resource: config.mcpResource,
          // One web page handles both: it signs the user in if needed, then
          // asks for consent. Nothing is issued until the user clicks Allow.
          loginPage: config.authorizePage,
          consentPage: config.authorizePage,
          // Assistants such as Claude register themselves (RFC 7591).
          // Registration grants nothing: every client still needs consent.
          allowDynamicClientRegistration: true,
          allowUnauthenticatedClientRegistration: true,
          // Only user-delegated access: no client_credentials (machine) tokens.
          grantTypes: ['authorization_code', 'refresh_token'],
          accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
          refreshTokenExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
        }),
      ],
    });
  }
}

export type Auth = ReturnType<AuthFactory['create']>;
