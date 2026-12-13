import { betterAuth } from 'better-auth';
import { mcp } from 'better-auth/plugins';
import pg from 'pg';
import type { AppConfig } from '../config/AppConfig.ts';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const SESSION_REFRESH_SECONDS = 60 * 60 * 24;
const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

/**
 * Builds the better-auth instance: email/password, Google, and the OAuth 2.1
 * authorization server MCP clients use. better-auth owns its tables and its
 * own connection pool; it reads BETTER_AUTH_SECRET and BETTER_AUTH_URL
 * from the environment itself.
 */
export class AuthFactory {
  readonly #config: AppConfig;

  constructor(config: AppConfig) {
    this.#config = config;
  }

  create() {
    const config = this.#config;
    return betterAuth({
      database: new pg.Pool(config.database),
      emailAndPassword: {
        enabled: true,
        disableSignUp: config.disableSignUp,
      },
      socialProviders: {
        google: {
          clientId: config.google.clientId as string,
          clientSecret: config.google.clientSecret as string,
          redirectURI: config.google.redirectUri,
        },
      },
      session: {
        expiresIn: SESSION_TTL_SECONDS,
        updateAge: SESSION_REFRESH_SECONDS,
      },
      trustedOrigins: config.webOrigins,
      plugins: [
        // Discovery, dynamic client registration, PKCE. This plugin version
        // has no consent step of its own: ConsentGate guards /mcp/authorize.
        // Do not remove that gate.
        mcp({
          loginPage: config.authorizePage,
          resource: `${config.apiUrl}/mcp`,
          oidcConfig: {
            loginPage: config.authorizePage,
            allowDynamicClientRegistration: true,
            requirePKCE: true,
            accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
            refreshTokenExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
          },
        }),
      ],
    });
  }
}

export type Auth = ReturnType<AuthFactory['create']>;
