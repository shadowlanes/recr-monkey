import { renderToStaticMarkup } from 'react-dom/server';
import { paymentGlyph } from '../../../lib/glyphs';
import BrandIcon from '../brand-icon';

/** What the tile shows: a logo's file, a drawn icon's name or an initial. */
function shown(name: string) {
  const html = renderToStaticMarkup(<BrandIcon name={name} category="Utilities" />);
  const find = (pattern: RegExp) => html.match(pattern)?.[1];
  return {
    logo: find(/src="\/logos\/([^"]+)"/),
    glyph: find(/data-glyph="([^"]+)"/),
    initial: find(/data-initial="([^"]+)"/),
  };
}

describe('BrandIcon', () => {
  it.each([
    ['Airtel broadband', 'internet', 'airtel.svg'],
    ['Phone bill Vodafone', 'phone', 'vodafone.svg'],
    ['Brothers Gas', 'gas', 'brothersgas.png'],
    ['Safe Storage', 'storage', 'safestorage.png'],
    ['Apple Music', 'music', 'applemusic.svg'],
  ])('shows the logo of %s, though a drawn icon matches too', (name, glyph, logo) => {
    expect(paymentGlyph(name)).toBe(glyph);
    expect(shown(name)).toEqual({ logo });
  });

  it('shows a drawn icon when there is no logo', () => {
    expect(shown('Rent')).toEqual({ glyph: 'home' });
  });

  it('shows the initial when there is neither', () => {
    expect(shown('Xyzzy')).toEqual({ initial: 'X' });
  });
});
