import type { TestUser } from './fixtures';

// A small mixed-currency portfolio. With TODAY = Wed 10 Feb 2027 and
// 1 USD = 80 INR = 4 AED, everything below is hand-checkable.
//
//  name       billed               monthly (INR)          charges in 10 Feb – 12 Mar
//  Rent       ₹24,000 / month      24,000                 28 Feb (31st clamps to Feb's end)
//  Gym        AED 50 / week        50·52/12 = 216.67 AED  11, 18, 25 Feb; 4, 11 Mar
//                                    = 4,333.33
//  Insurance  ₹12,000 / year       1,000                  — (1 Jun)
//  Domain     $144 / year          12 USD = 960           1 Mar
//  Spotify    $10 / month          800                    15 Feb
//
//  Monthly total  ₹31,093.33 → "₹31,093"; 5 subscriptions
//                 in USD "$389", in AED "AED 1,555"
//  Year 2027      so far: Rent 31 Jan ₹24,000 + Spotify 15 Jan ₹800 = ₹24,800 (PAST_CHARGES)
//                 to come: Rent 11 × ₹24,000 + Gym 47 Thursdays × ₹1,000 + Insurance ₹12,000
//                 + Domain ₹11,520 + Spotify 11 × ₹800 = ₹3,43,320; total ₹3,68,120
//  Billed as      ₹25,000/mo · AED 217/mo · $22/mo  (largest first, by USD value)
//  Next 30 days   8 charges: 5×AED 50 (₹5,000) + $10 (₹800) + ₹24,000 + $144 (₹11,520)
//                 = ₹41,320
//  Big one ahead  Domain, the only yearly charge in the window: 11,520 / 41,320 = 28%
//  Categories     Housing 77% · Health 14% · Insurance 3% · Subscription 3% · Entertainment 3%
export const PAST_CHARGES: Record<string, [string, number][]> = {
  Rent: [['2027-01-31', 24000]],
  Spotify: [['2027-01-15', 10]],
};

export async function seedPortfolio(user: TestUser) {
  await user.addPayment({
    name: 'Rent',
    amount: 24000,
    currency: 'INR',
    frequency: 'monthly',
    start_date: '2026-10-31',
    category: 'Housing',
  });
  await user.addPayment({
    name: 'Gym',
    amount: 50,
    currency: 'AED',
    frequency: 'weekly',
    start_date: '2027-02-11',
    category: 'Health',
  });
  await user.addPayment({
    name: 'Insurance',
    amount: 12000,
    currency: 'INR',
    frequency: 'yearly',
    start_date: '2026-06-01',
    category: 'Insurance',
  });
  await user.addPayment({
    name: 'Domain',
    amount: 144,
    currency: 'USD',
    frequency: 'yearly',
    start_date: '2026-03-01',
    category: 'Subscription',
  });
  await user.addPayment({
    name: 'Spotify',
    amount: 10,
    currency: 'USD',
    frequency: 'monthly',
    start_date: '2026-12-15',
    category: 'Entertainment',
  });
}
