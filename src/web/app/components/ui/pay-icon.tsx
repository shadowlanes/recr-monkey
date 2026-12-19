import { isPaidByHand } from '../../lib/bills';

/** Who makes a payment, in words. */
export const payLabel = (payment: { autopay?: boolean }) => (isPaidByHand(payment) ? 'You pay' : 'Autopay');

/**
 * Who makes a payment: a bell when the user does, a bolt on autopay. Both are
 * drawn in the same box with lines of the same weight.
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
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {byHand ? (
          <>
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </>
        ) : (
          <path d="M13 2 3 14h9l-1 8 10-12h-9z" />
        )}
      </svg>
    </span>
  );
}
