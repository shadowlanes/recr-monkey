import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { RatesService } from './RatesService.ts';

const payload = (rates: Record<string, number>) =>
  new Response(JSON.stringify({ result: 'success', rates }), { status: 200 });

describe('RatesService', () => {
  it('fetches USD-based rates and caches them for a day', async (t) => {
    t.after(() => mock.timers.reset());
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const fetcher = mock.fn(async () => payload({ USD: 1, INR: 80 }));
    const service = new RatesService(fetcher as unknown as typeof fetch);

    assert.deepEqual((await service.current()).rates, { USD: 1, INR: 80 });
    await service.current();
    assert.equal(fetcher.mock.callCount(), 1);

    mock.timers.tick(24 * 60 * 60 * 1000 + 1);
    await service.current();
    assert.equal(fetcher.mock.callCount(), 2);
  });

  it('serves stale rates when a refresh fails', async (t) => {
    t.after(() => mock.timers.reset());
    t.mock.method(console, 'error', () => {});
    mock.timers.enable({ apis: ['Date'], now: 0 });
    let fail = false;
    const service = new RatesService((async () => {
      if (fail) throw new Error('offline');
      return payload({ USD: 1, INR: 81 });
    }) as unknown as typeof fetch);

    await service.current();
    fail = true;
    mock.timers.tick(24 * 60 * 60 * 1000 + 1);
    assert.equal((await service.current()).rates.INR, 81);
  });

  it('falls back to built-in rates with nothing cached', async (t) => {
    t.mock.method(console, 'error', () => {});
    const service = new RatesService((async () => new Response('nope', { status: 503 })) as unknown as typeof fetch);
    const rates = await service.current();
    assert.equal(rates.base, 'USD');
    assert.equal(rates.rates.USD, 1);
    assert.equal(rates.fetched_at, new Date(0).toISOString());
  });

  it('rejects a payload without USD', async (t) => {
    t.mock.method(console, 'error', () => {});
    const service = new RatesService((async () => payload({ INR: 80 })) as unknown as typeof fetch);
    assert.equal((await service.current()).fetched_at, new Date(0).toISOString());
  });
});
