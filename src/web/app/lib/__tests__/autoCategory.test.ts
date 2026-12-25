import { suggestCategory } from '../autoCategory';

const cases: Array<[string, string | null]> = [
  // Global
  ['Amazon Prime Video', 'Entertainment'],
  ['Amazon Prime', 'Subscription'],
  ['iCloud+', 'Tech'],
  ['AT&T', 'Utilities'],
  // India
  ['Disney+ Hotstar', 'Entertainment'],
  ['JioHotstar', 'Entertainment'],
  ['Tata Play', 'Entertainment'],
  ['Tata Play Fiber', 'Utilities'],
  ['Tata Power', 'Utilities'],
  ['Tata AIG car', 'Insurance'],
  ['Airtel postpaid', 'Utilities'],
  ['Airtel Xstream', 'Entertainment'],
  ['Jio Fiber', 'Utilities'],
  ['LIC Housing Finance', 'Housing'],
  ['HDFC Ergo health insurance', 'Insurance'],
  ['Star Health', 'Insurance'],
  ['Cult.fit', 'Health'],
  ['FASTag recharge', 'Transport'],
  // UAE
  ['e& mobile', 'Utilities'],
  ['Nol card top-up', 'Transport'],
  ['Daman health', 'Insurance'],
  ['Sukoon car insurance', 'Insurance'],
  // Generic keywords
  ['Health insurance', 'Insurance'],
  ['Car loan', 'Transport'],
  ['Gym membership', 'Health'],
  ['Parking', 'Transport'],
  ['Home loan EMI', 'Housing'],
  // Everyday words give way to what the whole name is about
  ['Rent', 'Housing'],
  ['Car lease', 'Transport'],
  ['Mortgage insurance', 'Insurance'],
  ['Dental insurance', 'Insurance'],
  ['Accidental insurance', 'Insurance'],
  ['Apartment insurance', 'Insurance'],
  // Brackets only count when the rest says nothing
  ['Electricity (Apple Card)', 'Utilities'],
  ['Family plan (Netflix)', 'Subscription'],
  ['Family (Netflix)', 'Entertainment'],
  // No match
  ['', null],
  ['Pocket money for Riya', null],
];

describe('suggestCategory', () => {
  it.each(cases)('%s -> %s', (name, expected) => {
    expect(suggestCategory(name)).toBe(expected);
  });

  it('ignores case and punctuation', () => {
    expect(suggestCategory('  NETFLIX!!  ')).toBe('Entertainment');
    expect(suggestCategory('apollo-24/7')).toBe('Health');
  });

  it('does not match short merchants inside other words', () => {
    // "du" inside "duolingo", "digit" inside "digital"
    expect(suggestCategory('Duolingo')).toBe('Subscription');
    expect(suggestCategory('Digital Ocean')).toBe('Tech');
  });
});
