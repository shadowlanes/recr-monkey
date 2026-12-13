import { Controller } from '../Controller.ts';

/** GET / : liveness (also what Coolify probes by default). */
export class HealthController extends Controller {
  constructor() {
    super();
    this.router.get('/', (_req, res) => {
      res.json({
        status: 'ok',
        message: 'Backend API is running!',
        timestamp: new Date().toISOString(),
      });
    });
  }
}
