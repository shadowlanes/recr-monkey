import { paymentGlyph } from '../glyphs';

describe('paymentGlyph', () => {
  it.each([
    ['Car clean', 'car'],
    ['Internet', 'internet'],
    ['Maid', 'cleaning'],
    ['Phone', 'phone'],
    ['Rent', 'home'],
    ['house rent', 'home'],
    ['Wi-Fi', 'internet'],
    ['Groceries', 'groceries'],
    ['School fees', 'education'],
  ])('draws %s', (name, glyph) => {
    expect(paymentGlyph(name)).toBe(glyph);
  });

  it('goes by the keyword that ends last', () => {
    expect(paymentGlyph('Car insurance')).toBe('insurance');
    expect(paymentGlyph('Home internet bill')).toBe('internet');
    expect(paymentGlyph('Health insurance – Dubai Insurance NRI Care')).toBe('insurance');
  });

  it('prefers the longest keyword at the same spot', () => {
    expect(paymentGlyph('House cleaning')).toBe('cleaning');
    expect(paymentGlyph('Car cleaning')).toBe('car');
    expect(paymentGlyph('Home loan')).toBe('home');
    expect(paymentGlyph('Personal loan')).toBe('bank');
  });

  it('allows a plural', () => {
    expect(paymentGlyph('Phones')).toBe('phone');
  });

  it('matches whole words only, outside brackets', () => {
    expect(paymentGlyph('Carpet')).toBeNull();
    expect(paymentGlyph('Trent')).toBeNull();
    expect(paymentGlyph('Something (phone)')).toBeNull();
    expect(paymentGlyph('')).toBeNull();
  });
});
