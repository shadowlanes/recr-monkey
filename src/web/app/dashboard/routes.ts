// Where a payment's page and the add page live, and how they find their way
// back. `from` is the page the user started on; it is only ever one of ours.

export const NAV_ITEMS = [
  { href: '/dashboard', label: 'Overview' },
  { href: '/dashboard/subscriptions', label: 'Subscriptions' },
  { href: '/dashboard/settings', label: 'Settings' },
];
const pageAt = (path?: string | null) => NAV_ITEMS.find((item) => item.href === path) ?? NAV_ITEMS[0];

/** A `from` value we are willing to navigate to: one of the dashboard's own pages. */
export function safeFrom(raw: string | null | undefined): string {
  return pageAt(raw).href;
}

export function backLabel(from: string): string {
  return pageAt(from).label;
}

export function paymentHref(id: string, from: string): string {
  return `/dashboard/payment?id=${encodeURIComponent(id)}&from=${encodeURIComponent(safeFrom(from))}`;
}

export function newPaymentHref(from: string): string {
  return `/dashboard/payment/new?from=${encodeURIComponent(safeFrom(from))}`;
}
