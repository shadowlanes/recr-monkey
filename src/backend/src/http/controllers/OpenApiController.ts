import { OpenApiDocument } from '../../openapi/OpenApiDocument.ts';
import { Controller } from '../Controller.ts';

/** /openapi.json: public on purpose; it describes the API, it exposes no data. */
export class OpenApiController extends Controller {
  constructor(apiUrl: string) {
    super();
    const document = new OpenApiDocument(apiUrl).toJSON();
    this.router.get('/', (_req, res) => {
      res.json(document);
    });
  }
}
