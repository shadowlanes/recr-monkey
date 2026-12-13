// Posted bills grouped by their payment, keeping their order.
export function groupBills<T extends { payment_id: string }>(bills: T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const bill of bills) {
    const list = grouped.get(bill.payment_id);
    if (list) list.push(bill);
    else grouped.set(bill.payment_id, [bill]);
  }
  return grouped;
}
