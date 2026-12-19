import { billPeriods } from '../bill-periods';

const bill = (due_date: string, amount = 60) => ({ due_date, amount });
const today = new Date(2026, 11, 19); // Sat 19 Dec 2026

describe('billPeriods', () => {
  it('shows a yearly bill over five years', () => {
    const { title, unit, periods } = billPeriods('yearly', [bill('2026-01-12', 50), bill('2024-01-12', 40), bill('2021-01-12')], today);
    expect([title, unit]).toEqual(['Last 5 years', 'year']);
    expect(periods).toEqual([
      { label: '2022', total: 0 },
      { label: '2023', total: 0 },
      { label: '2024', total: 40 },
      { label: '2025', total: 0 },
      { label: '2026', total: 50 },
    ]);
  });

  it('runs on to bills posted for later years, and says so', () => {
    const { title, periods } = billPeriods('yearly', [bill('2028-01-12'), bill('2027-01-12')], today);
    expect(title).toBe('2024 to 2028');
    expect(periods.map((period) => period.total)).toEqual([0, 0, 0, 60, 60]);
  });

  it('shows a quarterly bill over eight quarters', () => {
    const { title, periods } = billPeriods('quarterly', [bill('2026-10-01', 10), bill('2026-09-30', 20)], today);
    expect(title).toBe('Last 8 quarters');
    expect(periods[0].label).toBe('Q1 ’25');
    expect(periods.slice(-2)).toEqual([{ label: 'Q3 ’26', total: 20 }, { label: 'Q4 ’26', total: 10 }]);
  });

  it.each(['monthly', '4weeks'] as const)('shows a %s bill over twelve months', (frequency) => {
    const { title, periods } = billPeriods(frequency, [bill('2026-12-01', 10), bill('2026-12-29', 20)], today);
    expect(title).toBe('Last 12 months');
    expect(periods.map((period) => period.label).join('')).toBe('JFMAMJJASOND');
    expect(periods[11].total).toBe(30);
  });

  it('shows a weekly bill over twelve weeks, from Monday', () => {
    const { title, periods } = billPeriods('weekly', [bill('2026-12-13', 10), bill('2026-12-14', 20)], today);
    expect(title).toBe('Last 12 weeks');
    expect(periods).toHaveLength(12);
    expect(periods.slice(-2)).toEqual([{ label: '7/12', total: 10 }, { label: '14/12', total: 20 }]);
  });
});
