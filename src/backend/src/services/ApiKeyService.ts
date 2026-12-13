import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { ApiKeyRepository } from '../db/ApiKeyRepository.ts';
import type { ApiKey, KeyScope } from '../domain/types.ts';
import { InputSchema } from './InputSchema.ts';
import { ServiceError } from './ServiceError.ts';

/** Every key starts with this, which is how a bearer token is told apart from OAuth. */
export const KEY_PREFIX = 'recr_';
const MAX_KEYS_PER_USER = 20;

const apiKeyInput = new InputSchema(
  z.object({
    name: z.string().trim().min(1, 'is required').max(60),
    scope: z.enum(['read', 'write']),
  }),
);

/** API keys for scripts and assistants. Only a hash is stored. */
export class ApiKeyService {
  readonly #keys: ApiKeyRepository;

  constructor(keys: ApiKeyRepository) {
    this.#keys = keys;
  }

  list(userId: string): Promise<ApiKey[]> {
    return this.#keys.list(userId);
  }

  /** The returned `key` is the only time the secret exists outside the caller. */
  async create(userId: string, raw: unknown): Promise<ApiKey & { key: string }> {
    const { name, scope } = apiKeyInput.parse(raw);
    if ((await this.#keys.count(userId)) >= MAX_KEYS_PER_USER) {
      throw new ServiceError(400, `You can have at most ${MAX_KEYS_PER_USER} API keys`);
    }
    const key = KEY_PREFIX + randomBytes(32).toString('base64url');
    const saved = await this.#keys.create(userId, {
      name,
      scope,
      hash: this.#hash(key),
      hint: key.slice(-4),
    });
    return { ...saved, key };
  }

  async revoke(userId: string, id: string): Promise<void> {
    if (!(await this.#keys.delete(userId, id))) {
      throw new ServiceError(404, 'API key not found');
    }
  }

  /** The key's owner and scope, or null if it is not a live key. */
  async verify(key: string): Promise<{ userId: string; scope: KeyScope } | null> {
    if (!key.startsWith(KEY_PREFIX)) return null;
    return this.#keys.touch(this.#hash(key));
  }

  #hash(key: string): string {
    return createHash('sha256').update(key).digest('hex');
  }
}
