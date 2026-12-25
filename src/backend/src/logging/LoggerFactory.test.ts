import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LogRecorder } from './testing/LogRecorder.ts';

describe('LoggerFactory', () => {
  it('writes an error and its stack as one line, with the level as a word', () => {
    const log = new LogRecorder();
    log.logger.error({ err: new TypeError('boom', { cause: new Error('underneath') }) }, 'It failed');
    assert.equal(log.raw.length, 1);
    assert.equal(log.raw[0].trimEnd().includes('\n'), false);
    const [line] = log.lines;
    assert.deepEqual([line.level, line.msg, line.err.type, line.err.message], ['error', 'It failed', 'TypeError', 'boom']);
    assert.match(line.err.stack, /LoggerFactory\.test/);
    assert.equal(line.err.cause.message, 'underneath');
    assert.equal(new Date(line.time).toISOString(), line.time);
  });

  it('keeps only the known fields of an error', () => {
    const log = new LogRecorder();
    const refused = Object.assign(new Error('violates check constraint'), {
      code: '23514',
      constraint: 'amount_positive',
      detail: 'Failing row contains (Therapy, 900)',
      input: 'postgresql://user:hunter2@db/recr',
    });
    log.logger.warn({ err: refused }, 'Refused');
    assert.deepEqual([log.lines[0].err.code, log.lines[0].err.constraint], ['23514', 'amount_positive']);
    assert.doesNotMatch(log.raw[0], /Therapy|hunter2/);
  });

  it('copes with a thrown value that is not an error, and with a cause that loops', () => {
    const log = new LogRecorder();
    log.logger.error({ err: 'just text' }, 'Odd');
    const loop = new Error('loop');
    loop.cause = loop;
    log.logger.error({ err: loop }, 'Loop');
    assert.equal(log.lines[0].err.message, 'just text');
    assert.equal(log.lines[1].err.cause.message, 'loop');
  });
});
