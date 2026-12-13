// Where a payment's page and the add page live, and how they find their way
// back. `from` is the page the user started on; it is only ever one of ours.

const BACK_LABEL: Record<string, string> = {
  '/dashboard': 'Overview',
  '/dashboard/subscriptions': 'Subscriptions',
  '/dashboard/settings': 'Settings',
};

/** A `from` value we are willing to navigate to: one of the dashboard's own pages. */
export function safeFrom(raw: string | null | undefined): string {
  return raw && raw in BACK_LABEL ? raw : '/dashboard';
}

export function backLabel(from: string): string {
  return BACK_LABEL[safeFrom(from)];
}

export function paymentHref(id: string, from: string): string {
  return `/dashboard/payment?id=${encodeURIComponent(id)}&from=${encodeURIComponent(safeFrom(from))}`;
}

export function newPaymentHref(from: string): string {
  return `/dashboard/payment/new?from=${encodeURIComponent(safeFrom(from))}`;
}
