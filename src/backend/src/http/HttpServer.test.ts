import { after, before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AuthMiddleware } from '../auth/AuthMiddleware.ts';
import type { PrincipalResolver } from '../auth/PrincipalResolver.ts';
import { McpController } from '../mcp/McpController.ts';
import type { McpServerFactory } from '../mcp/McpServerFactory.ts';
import type { RatesService } from '../services/RatesService.ts';
import { CorsPolicy } from './CorsPolicy.ts';
import { HttpServer } from './HttpServer.ts';
import { HealthController } from './controllers/HealthController.ts';
import { RatesController } from './controllers/RatesController.ts';

/** The real server, over HTTP, with a database that is down. */
describe('HttpServer', () => {
  let server: Server;
  let app: HttpServer;
  let url: string;

  before(async () => {
    mock.method(console, 'error', () => {});
    const principals = {
      resolve: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    } as unknown as PrincipalResolver;
    const rates = new RatesController({} as RatesService).router;
    app = new HttpServer({
      cors: new CorsPolicy(['https://recr.test']),
      mcp: new McpController(principals, {} as McpServerFactory, 'https://api.recr.test').router,
      discovery: new HealthController().router,
      openApi: new HealthController().router,
      devLogin: null,
      betterAuth: (_req, res) => void res.end(),
      api: { '/api/private': rates.use(new AuthMiddleware(principals).requireAuth) },
      health: new HealthController().router,
    });
    server = await app.listen(0);
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => {
    server.close();
    mock.restoreAll();
  });

  const send = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(url + path, init);
    return { status: response.status, headers: response.headers, body: (await response.json()) as { data: unknown; error: { message: string; code?: number } } };
  };
  const json = { 'Content-Type': 'application/json' };

  it('answers a body that is not JSON in the usual envelope', async () => {
    const { status, body } = await send('/api/private', { method: 'POST', headers: json, body: '{"a":' });
    assert.equal(status, 400);
    assert.equal(body.data, null);
    assert.match(body.error.message, /JSON/);
  });

  it('refuses an unknown origin in the envelope too', async () => {
    const { status, body } = await send('/api/private', { headers: { Origin: 'https://evil.test' } });
    assert.deepEqual([status, body], [403, { data: null, error: { message: 'This origin is not allowed' } }]);
  });

  it('does not tell anyone to sign in again because the database is down', async () => {
    assert.equal((await send('/api/private/x')).status, 500);
    const mcp = await send('/mcp', { method: 'POST', headers: { ...json, Authorization: 'Bearer recr_x' }, body: '{}' });
    assert.deepEqual([mcp.status, mcp.headers.get('WWW-Authenticate'), mcp.body.error.code], [500, null, -32603]);
  });

  it('fails to start on a port that is taken', async () => {
    await assert.rejects(app.listen((server.address() as AddressInfo).port), /EADDRINUSE/);
  });
});
