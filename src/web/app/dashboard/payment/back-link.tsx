import Link from 'next/link';
import { backLabel } from '../routes';

/** "‹ Overview": back to the page the user came from. */
export default function BackLink({ from }: { from: string }) {
  return (
    <Link
      href={from}
      className="inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold text-muted hover:text-ink"
    >
      <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      {backLabel(from)}
    </Link>
  );
}
