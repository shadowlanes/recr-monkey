// Category vocabulary; the colors are the --cat-* tokens in globals.css.

import type { PaymentKind } from './bills';

export const CATEGORIES = [
  'Subscription',
  'Tech',
  'Entertainment',
  'Housing',
  'Utilities',
  'Health',
  'Insurance',
  'Finance',
  'Transport',
  'Other',
] as const;

export type Category = (typeof CATEGORIES)[number];

/** What a payment without a category counts as. */
export const DEFAULT_CATEGORY: Category = 'Other';

const LEGACY_VAR: Record<string, string> = {
  // Legacy categories from the pre-rewrite data map onto the new palette
  'Mortgage/Rent': '--cat-housing',
  Transportation: '--cat-transport',
  Education: '--cat-subscription',
};

function categoryVar(category: string | null): string {
  const name = categoryLabel(category);
  if (CATEGORIES.includes(name as Category)) return `--cat-${name.toLowerCase()}`;
  return LEGACY_VAR[name] || '--cat-other';
}

/** Saturated-ish pastel for bars and dots. */
export function categoryColor(category: string | null): string {
  return `var(${categoryVar(category)})`;
}

/** Pale fill for chips and date tiles. */
export function categorySoft(category: string | null): string {
  return `var(${categoryVar(category)}-soft)`;
}

/** Text color that reads on the soft fill. */
export function categoryInk(category: string | null): string {
  return `var(${categoryVar(category)}-ink)`;
}

export function categoryLabel(category: string | null): string {
  return category || DEFAULT_CATEGORY;
}

/** What a payment is shown under: a transfer has no category. */
export function categoryOf(payment: { kind: PaymentKind; category: string | null }): string {
  return payment.kind === 'transfer' ? 'Transfer' : categoryLabel(payment.category);
}
