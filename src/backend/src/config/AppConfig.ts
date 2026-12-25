export interface DatabaseSettings {
  /** A postgresql:// URL: host, port, user, password and database in one. */
  connectionString: string;
}

export interface GoogleSettings {
  clientId: string | undefined;
  clientSecret: string | undefined;
  /** Where Google's servers are; only tests move them. */
  origins: { accounts: string; oauth: string; tasks: string };
}

type Env = Record<string, string | undefined>;

const LOCAL_WEB_URL = 'http://localhost:3000';
const LOCAL_API_URL = 'http://localhost:3001';
const LOCAL_SECRET = 'recr-local-development-only';
const LOCAL_DATABASE_URL = 'postgresql://user:password@localhost:5432/recr_monkey_db';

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
  /** better-auth reads it from the environment itself; here it seals saved Google tokens. */
  readonly authSecret: string;
  /** Close registration on a publicly reachable instance. */
  readonly disableSignUp: boolean;
  /** LOCAL DEV ONLY: any email/password signs in. Never on in production. */
  readonly devAuthEnabled: boolean;

  constructor(env: Env) {
    this.port = Number.parseInt(env.PORT || '3001', 10);
    this.isProduction = env.NODE_ENV === 'production';
    this.database = { connectionString: env.DATABASE_URL || LOCAL_DATABASE_URL };
    this.webUrl = this.#origin(env.FRONTEND_URL, LOCAL_WEB_URL);
    this.apiUrl = this.#origin(env.BETTER_AUTH_URL, LOCAL_API_URL);
    this.webOrigins = [...new Set([this.webUrl, LOCAL_WEB_URL])];
    this.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      origins: {
        accounts: 'https://accounts.google.com',
        oauth: 'https://oauth2.googleapis.com',
        tasks: 'https://tasks.googleapis.com',
      },
    };
    // The e2e suite's stand-in for Google. Tokens would leak to it, so never in production.
    const fake = this.isProduction ? undefined : env.FAKE_GOOGLE_URL;
    if (fake) {
      this.google = {
        clientId: 'fake-client',
        clientSecret: 'fake-secret',
        origins: { accounts: fake, oauth: fake, tasks: fake },
      };
    }
    const secret = env.BETTER_AUTH_SECRET || env.AUTH_SECRET;
    if (!secret && this.isProduction) throw new Error('Set BETTER_AUTH_SECRET: production has no default');
    this.authSecret = secret || LOCAL_SECRET;
    this.disableSignUp = env.DISABLE_SIGNUP === 'true';
    this.devAuthEnabled = env.DEV_AUTH_BYPASS === 'true' && !this.isProduction;
  }

  /** Where the OAuth flow sends the user to sign in and approve a client. */
  get authorizePage(): string {
    return `${this.webUrl}/authorize`;
  }

  /** The MCP endpoint, as OAuth access tokens name it in their audience. */
  get mcpResource(): string {
    return `${this.apiUrl}/mcp`;
  }

  /** Where Google sends the user back to; registered with the Google client. */
  get googleTasksCallback(): string {
    return `${this.apiUrl}/api/google-tasks/callback`;
  }

  #origin(value: string | undefined, fallback: string): string {
    return (value || fallback).replace(/\/$/, '');
  }
}
