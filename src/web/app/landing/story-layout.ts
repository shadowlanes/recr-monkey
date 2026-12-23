import { CHARGES, LATE_PAYMENT } from './sample';

export const STEPS = ['scattered', 'accounts', 'byHand', 'agenda', 'total'] as const;
export type Step = (typeof STEPS)[number];

/** How a charge is drawn: a statement line, its price alone, an agenda row, or only its logo. */
type Mode = 'statement' | 'price' | 'row' | 'logo';

export interface Placement {
  mode: Mode;
  x: number;
  y: number;
  width: number;
  height: number;
  rotate?: number;
  faded?: boolean;
}

// Left and top as a share of the stage, and the tilt in degrees.
const SCATTER = [
  [0.02, 0.02, -5],
  [0.5, 0, 4],
  [0.2, 0.19, 3],
  [0.55, 0.24, -4],
  [0, 0.4, 4],
  [0.47, 0.47, -3],
  [0.06, 0.62, -6],
  [0.53, 0.7, 5],
  [0.2, 0.85, -2],
];

const BY_HAND = ['DEWA', LATE_PAYMENT];

// "Today" is the 12th: the late one, the rest of this month, then the next.
const TODAY = 12;
const AGENDA = [...CHARGES]
  .sort((a, b) => {
    const rank = ({ name, day }: (typeof CHARGES)[number]) =>
      name === LATE_PAYMENT ? 0 : day >= TODAY ? day : day + 31;
    return rank(a) - rank(b);
  })
  .map((charge) => charge.name);

/** Where each charge goes on a stage of this size, in CHARGES order. */
export function placeCharges(step: Step, width: number, height: number): Placement[] {
  const small = width < 460;

  return CHARGES.map((charge, index) => {
    switch (step) {
      case 'scattered': {
        const [left, top, rotate] = SCATTER[index];
        const chip = small ? 46 : 58;
        return {
          mode: 'statement',
          x: left * width,
          y: Math.min((top * (height - chip)) / 0.87, height - chip),
          width: Math.min(236, width * 0.46),
          height: chip,
          rotate,
        };
      }
      case 'accounts': {
        const above = CHARGES.slice(0, index).filter((other) => other.account === charge.account).length;
        const inset = small ? 6 : 12;
        const chip = small ? 40 : 54;
        return {
          mode: 'price',
          x: charge.account * width * 0.34 + inset,
          y: (small ? 54 : 74) + above * (chip + inset),
          width: width * 0.32 - inset * 2,
          height: chip,
        };
      }
      case 'byHand': {
        const row = BY_HAND.indexOf(charge.name);
        if (row >= 0) {
          const chip = small ? 52 : 68;
          return { mode: 'statement', x: 0, y: height * 0.6 + row * (chip + 14), width, height: chip };
        }
        const others = CHARGES.filter((other) => !BY_HAND.includes(other.name));
        const size = small ? 34 : 46;
        const x = (others.indexOf(charge) * (width - size)) / (others.length - 1);
        return { mode: 'logo', x, y: 0, width: size, height: size, faded: true };
      }
      case 'agenda': {
        const title = small ? 38 : 60;
        const row = (height - title - 10) / CHARGES.length;
        return { mode: 'row', x: 8, y: title + AGENDA.indexOf(charge.name) * row, width: width - 16, height: row - 3 };
      }
      case 'total': {
        const size = small ? 30 : 46;
        const inset = small ? 16 : 32;
        const gap = (width - inset * 2 - size) / (CHARGES.length - 1);
        return { mode: 'logo', x: inset + index * gap, y: height * 0.08, width: size, height: size };
      }
    }
  });
}
