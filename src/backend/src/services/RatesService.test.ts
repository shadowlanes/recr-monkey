import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { pino } from 'pino';
import { RatesService } from './RatesService.ts';

const payload = (rates: Record<string, number>) =>
  new Response(JSON.stringify({ result: 'success', rates }), { status: 200 });

const logger = pino({ enabled: false });

describe('RatesService', () => {
  it('fetches USD-based rates and caches them for a day', async (t) => {
    t.after(() => mock.timers.reset());
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const fetcher = mock.fn(async () => payload({ USD: 1, INR: 80 }));
    const service = new RatesService(logger, fetcher);

    assert.deepEqual((await service.current()).rates, { USD: 1, INR: 80 });
    await service.current();
    assert.equal(fetcher.mock.callCount(), 1);

    mock.timers.tick(24 * 60 * 60 * 1000 + 1);
    await service.current();
    assert.equal(fetcher.mock.callCount(), 2);
  });

  it('serves stale rates when a refresh fails', async (t) => {
    t.after(() => mock.timers.reset());
    mock.timers.enable({ apis: ['Date'], now: 0 });
    let fail = false;
    const service = new RatesService(logger, async () => {
      if (fail) throw new Error('offline');
      return payload({ USD: 1, INR: 81 });
    });

    await service.current();
    fail = true;
    mock.timers.tick(24 * 60 * 60 * 1000 + 1);
    assert.equal((await service.current()).rates.INR, 81);
  });

  it('falls back to built-in rates with nothing cached', async (t) => {
    const service = new RatesService(logger, async () => new Response('nope', { status: 503 }));
    const rates = await service.current();
    assert.equal(rates.base, 'USD');
    assert.equal(rates.rates.USD, 1);
    assert.equal(rates.fetched_at, null);
  });

  it('waits before asking a provider that failed again', async (t) => {
    t.after(() => mock.timers.reset());
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const fetcher = mock.fn(async () => new Response('nope', { status: 503 }));
    const service = new RatesService(logger, fetcher);
    await service.current();
    await service.current();
    assert.equal(fetcher.mock.callCount(), 1);
    mock.timers.tick(10 * 60 * 1000 + 1);
    await service.current();
    assert.equal(fetcher.mock.callCount(), 2);
  });

  it('knows which currencies can be in a total', async (t) => {
    const live = new RatesService(logger, async () => payload({ USD: 1, INR: 80 }));
    await live.assertKnown('currency', 'INR');
    await assert.rejects(live.assertKnown('currency', 'XYZ'), /^ServiceError: currency: XYZ/);
    // With only the built-in rates, any real currency will do.
    const offline = new RatesService(logger, async () => new Response('nope', { status: 503 }));
    await offline.assertKnown('currency', 'THB');
    await assert.rejects(offline.assertKnown('currency', 'XYZ'), /XYZ/);
  });

  it('rejects a payload without USD', async (t) => {
    const service = new RatesService(logger, async () => payload({ INR: 80 }));
    assert.equal((await service.current()).fetched_at, null);
  });
});
