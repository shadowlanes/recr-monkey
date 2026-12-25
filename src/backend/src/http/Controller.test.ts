import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NextFunction, Request, Response } from 'express';
import { LogRecorder } from '../logging/testing/LogRecorder.ts';
import { ServiceError } from '../services/ServiceError.ts';
import { Controller } from './Controller.ts';

/** Exposes the protected helpers under test. */
class ProbeController extends Controller {
  handler(action: (req: Request) => Promise<unknown>) {
    return this.respond('Failed to probe', action);
  }

  user(req: Request) {
    return this.userId(req);
  }
}

class RecordingResponse {
  statusCode = 200;
  body: unknown;

  status(code: number) {
    this.statusCode = code;
    return this;
  }

  json(body: unknown) {
    this.body = body;
    return this;
  }
}

async function call(action: (req: Request) => Promise<unknown>, req: Partial<Request> = {}) {
  const res = new RecordingResponse();
  await new ProbeController().handler(action)(
    req as Request,
    res as unknown as Response,
    (() => {}) as NextFunction,
  );
  return res;
}

describe('Controller', () => {
  it('wraps a result in the { data, error } envelope', async () => {
    const res = await call(async () => [1, 2]);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { data: [1, 2], error: null });
  });

  it('turns a ServiceError into its status and message', async () => {
    const res = await call(async () => {
      throw new ServiceError(404, 'Subscription not found');
    });
    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.body, { data: null, error: { message: 'Subscription not found' } });
  });

  it('hides unexpected errors behind the fallback message, and logs them', async () => {
    const log = new LogRecorder();
    const res = await call(async () => {
      throw new Error('connection refused at 10.0.0.5');
    }, { log: log.logger });
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { data: null, error: { message: 'Failed to probe' } });
    assert.deepEqual(
      log.lines.map(({ level, msg, err }) => [level, msg, err.message]),
      [['error', 'Failed to probe', 'connection refused at 10.0.0.5']],
    );
  });

  it('reads the user id only from an authenticated principal', () => {
    const controller = new ProbeController();
    const principal = { userId: 'user-1', via: 'session' as const, canWrite: true };
    assert.equal(controller.user({ principal } as Request), 'user-1');
    assert.throws(() => controller.user({} as Request), /auth guard/);
  });
});
