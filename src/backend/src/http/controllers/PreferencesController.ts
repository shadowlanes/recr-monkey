import type { AuthMiddleware } from '../../auth/AuthMiddleware.ts';
import type { PreferencesService } from '../../services/PreferencesService.ts';
import { Controller } from '../Controller.ts';

/** /api/preferences */
export class PreferencesController extends Controller {
  readonly #preferences: PreferencesService;

  constructor(preferences: PreferencesService, guard: AuthMiddleware) {
    super();
    this.#preferences = preferences;
    this.router.use(guard.requireAuth);

    this.router.get(
      '/',
      this.respond('Failed to get preferences', (req) => this.#preferences.get(this.userId(req))),
    );

    this.router.put(
      '/',
      this.respond('Failed to update preferences', (req) =>
        this.#preferences.update(this.userId(req), req.body),
      ),
    );
  }
}
