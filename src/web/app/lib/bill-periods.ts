// The bars of a variable bill's chart: how far back it looks, and in what
// steps, follows how often the bill comes.

import type { BillLike } from './bills';
import type { Frequency } from './money';
import { parseDateOnly } from './upcoming';

interface BillPeriod {
  label: string; // under the bar
  total: number; // in the billing currency; 0 when no bill falls in it
}

export interface BillPeriods {
  title: string;
  unit: 'week' | 'month' | 'quarter' | 'year';
  periods: BillPeriod[]; // oldest first
}

type Unit = BillPeriods['unit'];

const CHART: Record<Frequency, { unit: Unit; count: number }> = {
  weekly: { unit: 'week', count: 12 },
  '4weeks': { unit: 'month', count: 12 },
  monthly: { unit: 'month', count: 12 },
  quarterly: { unit: 'quarter', count: 8 },
  yearly: { unit: 'year', count: 5 },
};

// First day of the period `offset` periods away from the one holding `day`.
function periodStart(unit: Unit, day: Date, offset: number): Date {
  const year = day.getFullYear();
  const month = day.getMonth();
  switch (unit) {
    case 'week': // from Monday
      return new Date(year, month, day.getDate() - ((day.getDay() + 6) % 7) + offset * 7);
    case 'month':
      return new Date(year, month + offset, 1);
    case 'quarter':
      return new Date(year, (Math.floor(month / 3) + offset) * 3, 1);
    case 'year':
      return new Date(year + offset, 0, 1);
  }
}

function periodLabel(unit: Unit, start: Date): string {
  switch (unit) {
    case 'week':
      return `${start.getDate()}/${start.getMonth() + 1}`;
    case 'month':
      return start.toLocaleDateString('en-IN', { month: 'short' }).slice(0, 1);
    case 'quarter':
      return `Q${start.getMonth() / 3 + 1} ’${String(start.getFullYear()).slice(2)}`;
    case 'year':
      return String(start.getFullYear());
  }
}

// The periods up to today's, or to the latest bill's when one is posted ahead.
export function billPeriods(frequency: Frequency, bills: BillLike[], today: Date): BillPeriods {
  const { unit, count } = CHART[frequency];
  const days = bills.map((bill) => ({ date: parseDateOnly(bill.due_date), amount: bill.amount }));
  const end = days.reduce((latest, { date }) => (date > latest ? date : latest), today);
  const periods = Array.from({ length: count }, (_, index) => {
    const start = periodStart(unit, end, index - count + 1);
    const next = periodStart(unit, end, index - count + 2);
    return {
      label: periodLabel(unit, start),
      total: days.reduce((sum, { date, amount }) => (date >= start && date < next ? sum + amount : sum), 0),
    };
  });
  // "Last 5 years" would be wrong once the bars run past this year.
  const ahead = unit === 'year' && end.getFullYear() > today.getFullYear();
  const title = ahead ? `${periods[0].label} to ${periods[count - 1].label}` : `Last ${count} ${unit}s`;
  return { title, unit, periods };
}
