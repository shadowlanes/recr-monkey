export interface DatabaseSettings {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export interface GoogleSettings {
  clientId: string | undefined;
  clientSecret: string | undefined;
  redirectUri: string;
}

type Env = Record<string, string | undefined>;

const LOCAL_WEB_URL = 'http://localhost:3000';
const LOCAL_API_URL = 'http://localhost:3001';

// Every environment variable the backend reads, read in one place.
export class AppConfig {
  readonly port: number;
  readonly isProduction: boolean;
  readonly database: DatabaseSettings;
  /** Public origin of the web app (CORS, OAuth consent page). */
  readonly webUrl: string;
  /** Public origin of this API (better-auth base URL, MCP resource). */
  readonly apiUrl: string;
  /** Browser origins allowed to call the API with cookies. */
  readonly webOrigins: string[];
  readonly google: GoogleSettings;
  /** Close registration on a publicly reachable instance. */
  readonly disableSignUp: boolean;
  /** LOCAL DEV ONLY: any email/password signs in. Never on in production. */
  readonly devAuthEnabled: boolean;
  readonly #authSecret: string | undefined;

  constructor(env: Env) {
    this.port = Number.parseInt(env.PORT || '3001', 10);
    this.isProduction = env.NODE_ENV === 'production';
    this.database = {
      host: env.DB_HOST || 'localhost',
      port: Number.parseInt(env.DB_PORT || '5432', 10),
      database: env.DB_NAME || 'recr_monkey_db',
      user: env.DB_USER || 'user',
      password: env.DB_PASSWORD || 'password',
    };
    this.webUrl = this.#origin(env.NEXT_PUBLIC_URL, LOCAL_WEB_URL);
    this.apiUrl = this.#origin(env.BETTER_AUTH_URL, LOCAL_API_URL);
    this.webOrigins = [...new Set([this.webUrl, LOCAL_WEB_URL])];
    this.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: env.GOOGLE_REDIRECT_URI || `${LOCAL_API_URL}/api/auth/callback/google`,
    };
    this.disableSignUp = env.DISABLE_SIGNUP === 'true';
    this.devAuthEnabled = env.DEV_AUTH_BYPASS === 'true' && !this.isProduction;
    this.#authSecret = env.BETTER_AUTH_SECRET;
  }

  /** Where the OAuth flow sends the user to sign in and approve a client. */
  get authorizePage(): string {
    return `${this.webUrl}/authorize`;
  }

  /** Signs sessions (better-auth) and OAuth consent tokens. Required to sign. */
  get authSecret(): string {
    if (!this.#authSecret) throw new Error('BETTER_AUTH_SECRET must be set');
    return this.#authSecret;
  }

  #origin(value: string | undefined, fallback: string): string {
    return (value || fallback).replace(/\/$/, '');
  }
}
