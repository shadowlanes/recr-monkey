import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { ApiKeyRepository } from '../db/ApiKeyRepository.ts';
import type { ApiKey, KeyScope } from '../domain/types.ts';
import { ApiKeyService, KEY_PREFIX } from './ApiKeyService.ts';
import { ServiceError } from './ServiceError.ts';

/** In-memory stand-in for the api_keys table. */
class MemoryKeys {
  readonly rows: Array<ApiKey & { user_id: string; hash: string }> = [];

  async list(userId: string) {
    return this.rows.filter((row) => row.user_id === userId);
  }

  async count(userId: string) {
    return (await this.list(userId)).length;
  }

  async create(userId: string, key: { name: string; scope: KeyScope; hash: string; hint: string }) {
    const row = {
      id: `key-${this.rows.length + 1}`,
      user_id: userId,
      name: key.name,
      scope: key.scope,
      key_hint: key.hint,
      hash: key.hash,
      last_used_at: null,
      created_at: 'now',
    };
    this.rows.push(row);
    return row;
  }

  async delete(userId: string, id: string) {
    const index = this.rows.findIndex((row) => row.user_id === userId && row.id === id);
    if (index < 0) return false;
    this.rows.splice(index, 1);
    return true;
  }

  async touch(hash: string) {
    const row = this.rows.find((candidate) => candidate.hash === hash);
    return row ? { userId: row.user_id, scope: row.scope } : null;
  }
}

describe('ApiKeyService', () => {
  let rows: MemoryKeys;
  let service: ApiKeyService;

  beforeEach(() => {
    rows = new MemoryKeys();
    service = new ApiKeyService(rows as unknown as ApiKeyRepository);
  });

  it('returns the secret once and stores only its hash and last 4 characters', async () => {
    const created = await service.create('user-1', { name: ' Claude ', scope: 'read' });
    assert.ok(created.key.startsWith(KEY_PREFIX));
    assert.equal(created.name, 'Claude');
    assert.equal(created.key_hint, created.key.slice(-4));
    assert.notEqual(rows.rows[0].hash, created.key);
    assert.match(rows.rows[0].hash, /^[0-9a-f]{64}$/);
  });

  it('verifies a live key to its owner and scope', async () => {
    const { key } = await service.create('user-1', { name: 'CI', scope: 'write' });
    assert.deepEqual(await service.verify(key), { userId: 'user-1', scope: 'write' });
  });

  it('does not verify unknown, revoked or unprefixed keys', async () => {
    const { key, id } = await service.create('user-1', { name: 'CI', scope: 'write' });
    assert.equal(await service.verify(`${key}x`), null);
    assert.equal(await service.verify(key.slice(KEY_PREFIX.length)), null);
    await service.revoke('user-1', id);
    assert.equal(await service.verify(key), null);
  });

  it('validates the name and scope', async () => {
    await assert.rejects(service.create('user-1', { name: '', scope: 'read' }), ServiceError);
    await assert.rejects(service.create('user-1', { name: 'x', scope: 'admin' }), ServiceError);
  });

  it('caps keys per user at 20', async () => {
    for (let i = 0; i < 20; i++) await service.create('user-1', { name: `k${i}`, scope: 'read' });
    await assert.rejects(service.create('user-1', { name: 'one more', scope: 'read' }), /at most 20/);
    await service.create('user-2', { name: 'unaffected', scope: 'read' });
  });

  it("cannot revoke someone else's key", async () => {
    const { id } = await service.create('user-1', { name: 'CI', scope: 'read' });
    await assert.rejects(service.revoke('user-2', id), /API key not found/);
  });
});
