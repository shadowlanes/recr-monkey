// Which logo a payment shows, worked out from its name. Pure, unit-tested.
//
// To add a logo: drop a square file in `public/logos/` and add a line here.
// - SVG (preferred): shown with a margin on a white tile. Most are from Simple
//   Icons (CC0), filled with each brand's color; Careem, Cricbuzz,
//   DEWA, du, Emirates Post, Etisalat, Splitwise and TorBox are made from the
//   brands' own logos.
// - PNG: fills the whole tile, so it needs its own background (128px is
//   plenty). LIC, whose emblem (licindia.in) is too small to trace, ista,
//   whose wordmark would be unreadable inside a margin, Brothers Gas,
//   whose emblem is photographic, and Safe Storage, from its site's icon.
//
// Matching rules:
// - Keywords match as whole words ("du" is not in "Dubai Insurance").
// - The keyword that comes first in the name wins; at the same spot, the
//   longest ("Apple iCloud+" is iCloud, not Apple).
// - Text in brackets is ignored: it usually says who bills it, so
//   "Hotstar (Apple)" is not Apple.

import { normalize } from './autoCategory.ts';

/** File in `public/logos/` -> names it stands for. */
export const BRAND_LOGOS: Record<string, string[]> = {
  '1password.svg': ['1Password'],
  'airtel.svg': ['Airtel'],
  'apple.svg': ['Apple'],
  'applemusic.svg': ['Apple Music'],
  'appletv.svg': ['Apple TV'],
  'audible.svg': ['Audible'],
  'brothersgas.png': ['Brothers Gas', 'Brother Gas'],
  'careem.svg': ['Careem'],
  'claude.svg': ['Claude', 'Anthropic'],
  'cloudflare.svg': ['Cloudflare'],
  'cricbuzz.svg': ['Cricbuzz'],
  'crunchyroll.svg': ['Crunchyroll'],
  'cursor.svg': ['Cursor'],
  'dewa.svg': ['DEWA', 'Dubai Electricity and Water Authority'],
  'digitalocean.svg': ['DigitalOcean', 'Digital Ocean'],
  'dropbox.svg': ['Dropbox'],
  'du.svg': ['du'],
  'duolingo.svg': ['Duolingo'],
  'emiratespost.svg': ['Emirates Post'],
  'etisalat.svg': ['Etisalat', 'e&', 'eand'],
  'expressvpn.svg': ['ExpressVPN', 'Express VPN'],
  'figma.svg': ['Figma'],
  'github.svg': ['GitHub'],
  'githubcopilot.svg': ['GitHub Copilot'],
  'google.svg': ['Google'],
  'hbomax.svg': ['HBO Max', 'HBO'],
  'hetzner.svg': ['Hetzner'],
  'icloud.svg': ['iCloud', 'Apple iCloud'],
  'ista.png': ['ista'],
  'jio.svg': ['Jio', 'JioFiber'],
  'lic.png': ['LIC', 'Life Insurance Corporation'],
  'netflix.svg': ['Netflix'],
  'nordvpn.svg': ['NordVPN', 'Nord VPN'],
  'notion.svg': ['Notion'],
  'patreon.svg': ['Patreon'],
  'perplexity.svg': ['Perplexity'],
  'playstation.svg': ['PlayStation', 'PS Plus'],
  'safestorage.png': ['Safe Storage', 'SafeStorage'],
  'splitwise.svg': ['Splitwise'],
  'spotify.svg': ['Spotify'],
  'strava.svg': ['Strava'],
  'torbox.svg': ['TorBox'],
  'uber.svg': ['Uber'],
  'vodafone.svg': ['Vodafone'],
  'youtube.svg': ['YouTube'],
  'youtubemusic.svg': ['YouTube Music'],
  'zerodha.svg': ['Zerodha'],
};

const KEYWORDS = Object.entries(BRAND_LOGOS)
  .flatMap(([file, names]) => names.map((name) => ({ file, phrase: ` ${normalize(name)} ` })))
  // Longest first, so it wins when two start at the same spot.
  .sort((a, b) => b.phrase.length - a.phrase.length);

/** URL of the logo for a payment's name, or null when we have none. */
export function brandLogo(name: string): string | null {
  const padded = ` ${normalize(name.replace(/\([^)]*\)/g, ' '))} `;
  let best: { file: string; at: number } | null = null;
  for (const { file, phrase } of KEYWORDS) {
    const at = padded.indexOf(phrase);
    if (at !== -1 && (best === null || at < best.at)) best = { file, at };
  }
  return best && `/logos/${best.file}`;
}

/** The letter shown when a name has neither a logo nor a drawn icon (`glyphs.ts`). */
export function brandInitial(name: string): string {
  return (name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();
}
