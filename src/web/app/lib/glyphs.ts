// Which drawn icon an everyday payment ("Rent", "Internet") shows when its name
// has no brand logo. Pure, unit-tested. The drawings are in
// `components/ui/payment-glyph.tsx`.
//
// Matching rules:
// - Keywords match as whole words, a plural "s" allowed.
// - The keyword that ends last wins, as the last word says what is paid for:
//   "Car insurance" is insurance, "Phone bill" a phone. At the same spot, the
//   longest ("Car wash" is a car).
// - Text in brackets is ignored, as for logos.

import { normalize } from './autoCategory';

const GLYPH_WORDS = {
  home: ['Rent', 'Mortgage', 'Home loan', 'House loan', 'Housing loan', 'Housing', 'House', 'Home', 'Apartment', 'Flat', 'Villa', 'Landlord', 'Lease', 'Society', 'HOA', 'Property tax'],
  cleaning: ['Maid', 'Maid salary', 'Cleaning', 'Cleaner', 'Housekeeping', 'Housekeeper', 'Househelp', 'House help', 'Domestic help'],
  repairs: ['Maintenance', 'Repair', 'Plumber', 'Electrician', 'Handyman', 'Service charge'],
  car: ['Car', 'Car clean', 'Car cleaning', 'Car cleaner', 'Car wash', 'Car loan', 'Car EMI', 'Car lease', 'Car rental', 'Auto loan', 'Vehicle', 'Driver', 'Driver salary', 'Taxi', 'Cab'],
  parking: ['Parking', 'Car parking'],
  fuel: ['Fuel', 'Petrol', 'Diesel'],
  transit: ['Metro', 'Metro card', 'Train', 'Bus', 'Bus pass', 'Railway', 'Commute'],
  internet: ['Internet', 'Wifi', 'Wi-Fi', 'Broadband', 'Fiber', 'Fibre'],
  phone: ['Phone', 'Mobile', 'Postpaid', 'Prepaid', 'Recharge', 'SIM', 'SIM card', 'Data plan'],
  electricity: ['Electricity', 'Electric', 'Electric bill', 'Power', 'Power bill'],
  water: ['Water', 'Water bill', 'Sewage'],
  gas: ['Gas', 'LPG', 'Cylinder'],
  cooling: ['AC', 'Air conditioning', 'Cooling', 'Chiller'],
  food: ['Food', 'Cook', 'Cook salary', 'Tiffin', 'Meal', 'Lunch', 'Mess'],
  groceries: ['Grocery', 'Groceries', 'Milk', 'Vegetables'],
  fitness: ['Gym', 'Gym membership', 'Fitness', 'Workout', 'Personal trainer', 'Crossfit', 'Pilates', 'Yoga'],
  health: ['Health', 'Doctor', 'Medical', 'Medicine', 'Pharmacy', 'Clinic', 'Hospital', 'Dentist', 'Dental', 'Therapy', 'Physio', 'Physiotherapy'],
  insurance: ['Insurance', 'Insurance premium', 'Insurance policy', 'Life cover', 'Term plan', 'Mediclaim', 'Takaful'],
  education: ['School', 'School fees', 'College', 'College fees', 'University', 'Tuition', 'Tuition fees', 'Tutor', 'Course', 'Coaching', 'Education', 'Education loan', 'Student loan'],
  tv: ['TV', 'Cable', 'DTH', 'Streaming', 'Movies'],
  music: ['Music', 'Music lessons'],
  news: ['News', 'Newspaper', 'Magazine', 'Newsletter'],
  web: ['Domain', 'Domain renewal', 'Website', 'Hosting', 'Web hosting', 'VPN'],
  storage: ['Storage', 'Storage unit', 'Locker'],
  card: ['Credit card', 'Card repayment', 'Card payment', 'Card bill', 'Card', 'Repayment'],
  bank: ['Bank', 'Bank fee', 'Loan', 'EMI', 'Tax', 'Income tax'],
  savings: ['Savings', 'Saving', 'Deposit', 'SIP', 'Mutual fund', 'Investment', 'PPF', 'NPS', 'Pension'],
  cash: ['Salary', 'Allowance', 'Pocket money', 'Wages'],
} satisfies Record<string, string[]>;

export type Glyph = keyof typeof GLYPH_WORDS;

const GLYPHS = Object.keys(GLYPH_WORDS) as Glyph[];

const KEYWORDS = GLYPHS.flatMap((glyph) =>
  GLYPH_WORDS[glyph].flatMap((word) => {
    const phrase = normalize(word);
    return [phrase, `${phrase}s`].map((form) => ({ glyph, phrase: ` ${form} ` }));
  }),
);

/** The drawn icon for a payment's name, or null when no word is known. */
export function paymentGlyph(name: string): Glyph | null {
  const padded = ` ${normalize(name.replace(/\([^)]*\)/g, ' '))} `;
  let best: { glyph: Glyph; end: number; length: number } | null = null;
  for (const { glyph, phrase } of KEYWORDS) {
    const at = padded.lastIndexOf(phrase);
    if (at === -1) continue;
    const { length } = phrase;
    const end = at + length;
    if (!best || end > best.end || (end === best.end && length > best.length)) best = { glyph, end, length };
  }
  return best && best.glyph;
}
