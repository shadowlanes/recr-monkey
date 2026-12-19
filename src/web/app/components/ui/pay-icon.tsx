import { isPaidByHand } from '../../lib/bills';
import { LOOP_PATHS } from './logo';

/** Who makes a payment, in words. */
export const payLabel = (payment: { autopay?: boolean }) => (isPaidByHand(payment) ? 'You pay' : 'Autopay');

/**
 * Who makes a payment: a hand when the user does, recr's loop on autopay. Both
 * fill the same box with lines of the same weight.
 */
export default function PayIcon({ byHand, decorative = false }: { byHand: boolean; decorative?: boolean }) {
  const label = byHand ? 'You pay' : 'Autopay';
  return (
    <span
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label, title: label })}
      className={`shrink-0 inline-flex ${byHand ? 'text-accent' : 'text-muted'}`}
    >
      <svg
        aria-hidden
        width="18"
        height="18"
        viewBox={byHand ? '0 0 24 24' : '3.6 3.6 16.8 16.8'}
        fill="none"
        stroke="currentColor"
        strokeWidth={byHand ? 2.1 : 1.47}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {(byHand ? HAND_PATHS : LOOP_PATHS).map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </span>
  );
}

const HAND_PATHS = [
  'M18 11v-1a2 2 0 0 0-4 0',
  'M14 10V9a2 2 0 0 0-4 0v1',
  'M10 9.5V4a2 2 0 0 0-4 0v10',
  'M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15',
];
