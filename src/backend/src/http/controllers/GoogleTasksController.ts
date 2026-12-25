import type { AuthMiddleware } from '../../auth/AuthMiddleware.ts';
import type { GoogleTasksService } from '../../services/GoogleTasksService.ts';
import { Controller } from '../Controller.ts';

/** /api/google-tasks: the user's Google Tasks connection. Browser session only. */
export class GoogleTasksController extends Controller {
  constructor(tasks: GoogleTasksService, guard: AuthMiddleware, webUrl: string) {
    super();
    const router = this.router;
    router.use(guard.requireSession);

    router.get(
      '/',
      this.respond('Failed to get Google Tasks', (req) => tasks.status(this.userId(req))),
    );

    // { url }: Google's consent page, which comes back to /callback.
    router.post(
      '/connect',
      this.respond('Failed to connect Google Tasks', async (req) => ({ url: tasks.consentUrl(this.userId(req)) })),
    );

    router.get('/callback', async (req, res) => {
      const result = await tasks
        .connect(this.userId(req), {
          code: this.text(req.query.code),
          state: this.text(req.query.state),
          error: this.text(req.query.error),
        })
        .catch((error) => {
          req.log.error({ err: error }, 'Connecting Google Tasks failed');
          return 'failed';
        });
      res.redirect(`${webUrl}/dashboard/settings?google-tasks=${result}`);
    });

    // { changed, status }: whether recr's own data changed, so the app reloads it.
    router.post(
      '/sync',
      this.respond('Google Tasks could not be reached. Try again later.', async (req) => {
        const changed = await tasks.sync(this.userId(req));
        return { changed, status: await tasks.status(this.userId(req)) };
      }),
    );

    router.delete(
      '/',
      this.respond('Failed to disconnect Google Tasks', async (req) => {
        await tasks.disconnect(this.userId(req));
        return null;
      }),
    );
  }
}
