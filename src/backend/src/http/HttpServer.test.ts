import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AuthMiddleware } from '../auth/AuthMiddleware.ts';
import type { PrincipalResolver } from '../auth/PrincipalResolver.ts';
import { LogRecorder } from '../logging/testing/LogRecorder.ts';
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
  const log = new LogRecorder();

  before(async () => {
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
    }, log.logger);
    server = await app.listen(0);
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(() => void (log.raw.length = 0));
  after(() => {
    server.close();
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

  it('sends the security headers on every answer, refusals and failures included', async () => {
    const answers = [
      await send('/'),
      await send('/mcp', { method: 'POST', headers: json, body: '{"a":' }),
      await send('/api/private', { headers: { Origin: 'https://evil.test' } }),
      await send('/api/private/x'),
    ];
    assert.deepEqual(answers.map(({ status }) => status), [200, 400, 403, 500]);
    for (const { headers } of answers) {
      assert.match(headers.get('Content-Security-Policy') ?? '', /default-src 'none'.*frame-ancestors 'none'/);
      assert.equal(headers.get('X-Frame-Options'), 'DENY');
      assert.equal(headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(headers.get('Referrer-Policy'), 'no-referrer');
      assert.match(headers.get('Strict-Transport-Security') ?? '', /max-age=\d{8}/);
      assert.equal(headers.get('Cache-Control'), 'no-store');
      assert.equal(headers.get('X-Powered-By'), null);
    }
  });

  it('logs a failed request, with its error, under one request id', async () => {
    await send('/api/private/x?code=secret-code', { headers: { Authorization: 'Bearer recr_secret-key' } });
    const [failure, answer] = log.lines;
    assert.equal(log.lines.length, 2);
    assert.deepEqual([failure.level, failure.err.message], ['error', 'connect ECONNREFUSED']);
    assert.deepEqual([answer.level, answer.status, answer.method, answer.path], ['error', 500, 'GET', '/api/private/x']);
    assert.ok(failure.requestId);
    assert.equal(failure.requestId, answer.requestId);
    assert.doesNotMatch(log.raw.join(), /secret/);
  });

  it('logs a refusal as a warning, a bad request as info, and success not at all', async () => {
    await send('/api/private', { headers: { Origin: 'https://evil.test' } });
    await send('/api/private', { method: 'POST', headers: json, body: '{"rent":' });
    await send('/');
    assert.deepEqual(log.lines.map(({ level, status }) => [level, status]), [['warn', 403], ['info', 400]]);
    assert.doesNotMatch(log.raw.join(), /rent/);
  });

  it('fails to start on a port that is taken', async () => {
    await assert.rejects(app.listen((server.address() as AddressInfo).port), /EADDRINUSE/);
  });
});
