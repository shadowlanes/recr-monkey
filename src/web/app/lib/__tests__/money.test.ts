import { formatMoney } from '../money';

describe('formatMoney', () => {
  it('uses Indian digit grouping for INR', () => {
    expect(formatMoney(28000, 'INR')).toBe('₹28,000');
  });

  it('keeps cents on small amounts', () => {
    expect(formatMoney(9.99, 'USD')).toBe('$9.99');
    expect(formatMoney(9.5, 'USD')).toBe('$9.50');
    expect(formatMoney(9, 'USD')).toBe('$9');
  });

  it('drops cents on large amounts', () => {
    expect(formatMoney(1760, 'USD')).toBe('$1,760');
  });
});
