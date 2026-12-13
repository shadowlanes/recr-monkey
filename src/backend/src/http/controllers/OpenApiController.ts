import { OpenApiDocument } from '../../openapi/OpenApiDocument.ts';
import { Controller } from '../Controller.ts';

/** /openapi.json: public on purpose; it describes the API, it exposes no data. */
export class OpenApiController extends Controller {
  constructor() {
    super();
    this.router.get('/', (req, res) => {
      const proto = this.text(req.headers['x-forwarded-proto']) || req.protocol;
      res.json(new OpenApiDocument(`${proto}://${req.get('host')}`));
    });
  }
}
