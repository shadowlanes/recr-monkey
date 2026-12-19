// Category vocabulary and colors. Colors resolve to the CSS tokens
// defined in globals.css so they adapt to the theme-neutral palette.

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

const CATEGORY_VAR: Record<string, string> = {
  Subscription: '--cat-subscription',
  Tech: '--cat-tech',
  Entertainment: '--cat-entertainment',
  Housing: '--cat-housing',
  Utilities: '--cat-utilities',
  Health: '--cat-health',
  Insurance: '--cat-insurance',
  Finance: '--cat-finance',
  Transport: '--cat-transport',
  Other: '--cat-other',
  // Not a category to pick: what a transfer shows instead of one
  Transfer: '--cat-other',
  // Legacy categories from the pre-rewrite data map onto the new palette
  'Mortgage/Rent': '--cat-housing',
  Transportation: '--cat-transport',
  Education: '--cat-subscription',
  Savings: '--cat-other',
  Debt: '--cat-other',
};

function categoryVar(category: string | null): string {
  return CATEGORY_VAR[category || DEFAULT_CATEGORY] || '--cat-other';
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
