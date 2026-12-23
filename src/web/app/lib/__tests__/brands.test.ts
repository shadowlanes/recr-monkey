import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BRAND_LOGOS, brandInitial, brandLogo } from '../brands';

describe('brandLogo', () => {
  it.each([
    ['Netflix', 'netflix.svg'],
    ['YouTube Premium Lite', 'youtube.svg'],
    ['Cloudflare domain renewal (May)', 'cloudflare.svg'],
    ['Claude Pro (Anthropic)', 'claude.svg'],
    ['zerodha amc', 'zerodha.svg'],
    ['Cricbuzz Plus (Apple)', 'cricbuzz.svg'],
    ['ista (Vezul 1403)', 'ista.png'],
    ['LIC policy 1', 'lic.png'],
    ['Splitwise Pro', 'splitwise.svg'],
    ['DEWA', 'dewa.svg'],
    ['du', 'du.svg'],
    ['Torbox', 'torbox.svg'],
    ['Emirates Post PO Box', 'emiratespost.svg'],
  ])('finds the brand in %s', (name, file) => {
    expect(brandLogo(name)).toBe(`/logos/${file}`);
  });

  it('prefers the longest keyword at the same spot', () => {
    expect(brandLogo('Apple iCloud+ 200GB')).toBe('/logos/icloud.svg');
    expect(brandLogo('GitHub Copilot Pro')).toBe('/logos/githubcopilot.svg');
    expect(brandLogo('GitHub Team')).toBe('/logos/github.svg');
  });

  it('prefers the keyword that comes first', () => {
    expect(brandLogo('Spotify via Google')).toBe('/logos/spotify.svg');
  });

  it('ignores text in brackets', () => {
    expect(brandLogo('Hotstar (Apple)')).toBeNull();
  });

  it('matches whole words only', () => {
    expect(brandLogo('Pineapple box')).toBeNull();
    expect(brandLogo('Health insurance – Dubai Insurance')).toBeNull();
    expect(brandLogo('')).toBeNull();
  });

  it('lists exactly the files in public/logos', () => {
    const files = readdirSync(join(__dirname, '../../../public/logos')).filter((file) => !file.startsWith('.'));
    expect(files.sort()).toEqual(Object.keys(BRAND_LOGOS).sort());
  });
});

describe('brandInitial', () => {
  it('is the first letter or digit, in upper case', () => {
    expect(brandInitial('du')).toBe('D');
    expect(brandInitial(' (ista)')).toBe('I');
    expect(brandInitial('…')).toBe('?');
  });
});
