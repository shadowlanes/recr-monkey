import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const pair = (file: string) => [read(`./${file}`), read(`../../../web/app/lib/${file}`)];
// The web copy of money.ts adds formatting after these.
const shared = (text: string) =>
  [/^export type Frequency[^]*?^}/m, /^export function convert[^]*?^}/m, /^export function monthlyAmount[^]*?^}/m].map((part) => text.match(part)![0]);

it('keeps the web copies the same', () => {
  for (const file of ['bills.ts', 'upcoming.ts']) assert.equal(...(pair(file) as [string, string]));
  const [backend, web] = pair('money.ts').map(shared);
  assert.deepEqual(backend, web);
});
