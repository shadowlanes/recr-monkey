import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AmountLine } from './AmountLine.ts';

describe('AmountLine', () => {
  const line = new AmountLine();

  for (const [typed, amount] of [
    ['412', 412],
    ['1,250.50', 1250.5],
    ['1250.5', 1250.5],
    ['1,25,000', 125000],
    ['AED 430', 430],
    ['aed430.75', 430.75],
    ['430 AED', 430],
    ['', null],
    ['430,50', null],
    ['1.250,50', null],
    ['1.250', null],
    ['USD 430', null],
    ['430 + 20', null],
    ['about 430', null],
    ['-430', null],
    ['0', null],
    ['4305550123456', null],
    ['0,500', null],
  ] as const) {
    it(`reads "${typed}" as ${amount}`, () => {
      assert.equal(line.read(line.find(`Amount (AED): ${typed}\nLast bill.`), 'AED'), amount);
    });
  }

  it('knows the symbol of the bill, not of another currency', () => {
    assert.equal(line.read('Amount (INR): ₹1,180', 'INR'), 1180);
    assert.equal(line.read('Amount (INR): $1,180', 'INR'), null);
    // Nor is a bill relabelled to another currency.
    assert.equal(line.read('Amount (USD): 430', 'AED'), null);
    assert.equal(line.read('Amount: 430', 'AED'), 430);
  });

  it('takes notes that are nothing but an amount', () => {
    for (const notes of ['430', ' AED 430.00\n']) assert.equal(line.read(line.find(notes), 'AED'), 430);
    for (const notes of ['Paid the amount: 430', '430\nby card', 'Amount 430']) {
      assert.equal(line.read(line.find(notes), 'AED'), null);
    }
  });

  it('finds its line among others, and reads back what it writes', () => {
    const written = line.write('AED', 1250.5);
    assert.equal(written, 'Amount (AED): 1,250.50');
    assert.equal(line.find(`Paid by card\n  ${written} \nTick this`), written);
    assert.equal(line.read(written, 'AED'), 1250.5);
    for (const notes of [undefined, '', ' \n']) assert.equal(line.find(notes), null);
  });
});
