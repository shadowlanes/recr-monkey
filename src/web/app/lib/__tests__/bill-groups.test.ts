import { groupBills } from '../bill-groups';

describe('groupBills', () => {
  it('groups bills by payment, keeping their order', () => {
    const bills = [
      { id: 'b1', payment_id: 'gas' },
      { id: 'b2', payment_id: 'water' },
      { id: 'b3', payment_id: 'gas' },
    ];
    const grouped = groupBills(bills);
    expect(grouped.get('gas')?.map((bill) => bill.id)).toEqual(['b1', 'b3']);
    expect(grouped.get('water')?.map((bill) => bill.id)).toEqual(['b2']);
    expect(grouped.get('du')).toBeUndefined();
  });
});
