import { z } from 'zod';
import { PreferencesDB } from '../db-operations';
import { UserPreferences } from '../types';
import { parseOrThrow } from './subscriptions';

export const preferencesInput = z.object({
  display_currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'must be a 3-letter currency code'),
});

export async function getPreferences(userId: string): Promise<UserPreferences> {
  return PreferencesDB.get(userId);
}

export async function updatePreferences(userId: string, raw: unknown): Promise<UserPreferences> {
  return PreferencesDB.upsert(userId, parseOrThrow(preferencesInput, raw));
}
