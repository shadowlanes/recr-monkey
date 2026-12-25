import { isAPIError } from 'better-auth/api';
import express from 'express';
import type { Logger } from 'pino';
import type { Auth } from '../../auth/AuthFactory.ts';
import { Controller } from '../Controller.ts';

/**
 * The fixed password dev-login accounts really have. It is in the source, so
 * an instance holding such accounts must never be public.
 */
export const DEV_PASSWORD = 'dev-bypass-password-not-secret';

/**
 * LOCAL DEV ONLY: POST /api/auth/dev-login. Any email "signs in": the user is
 * auto-created on first use, then signed in with DEV_PASSWORD, so the
 * supplied password is ignored. Mounted only when AppConfig.devAuthEnabled.
 */
export class DevLoginController extends Controller {
  readonly #auth: Auth;

  constructor(auth: Auth) {
    super();
    this.#auth = auth;
    // Parses its own body: it is mounted ahead of the global JSON parser.
    this.router.post('/dev-login', express.json(), async (req, res) => {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const name = String(req.body?.name ?? '').trim() || email.split('@')[0] || 'Dev User';
      if (!email) {
        res.status(400).json({ message: 'Email is required' });
        return;
      }

      try {
        await this.#ensureUser(email, name, req.log);
        const response = await this.#auth.api.signInEmail({
          body: { email, password: DEV_PASSWORD },
          asResponse: true,
        });
        for (const cookie of response.headers.getSetCookie()) res.append('Set-Cookie', cookie);
        res.status(response.status).json(await response.json());
      } catch (error) {
        req.log.error({ err: error }, 'dev-login failed');
        res.status(500).json({ message: 'Dev login failed' });
      }
    });
  }

  async #ensureUser(email: string, name: string, log: Logger): Promise<void> {
    try {
      await this.#auth.api.signUpEmail({ body: { email, password: DEV_PASSWORD, name } });
    } catch (error) {
      // Usually it already exists; if not, signing in fails next.
      const code = isAPIError(error) ? String(error.body?.code) : '';
      if (!code.startsWith('USER_ALREADY_EXISTS')) log.error({ err: error }, 'dev-login could not create the user');
    }
  }
}
