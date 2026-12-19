// The loop glyph (two arrows chasing each other: a recurring charge), on a
// 24-unit grid. icon.svg and the .ico/.png favicons are drawn from these paths.
export const LOOP_PATHS = [
  'M5 12a7 7 0 0 1 13.06-3.5',
  'M18.96 5.12 18.06 8.5 14.68 7.6',
  'M19 12a7 7 0 0 1-13.06 3.5',
  'M5.04 18.88 5.94 15.5 9.32 16.4',
];

/** Loop badge + wordmark. Used by the dashboard header, landing and consent pages. */
function LoopMark({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`w-[38px] h-[38px] rounded-[14px] bg-accent-soft text-accent-deep flex items-center justify-center shrink-0 ${className}`}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        {LOOP_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </span>
  );
}

export default function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LoopMark />
      <span className="font-display font-extrabold text-xl tracking-tight whitespace-nowrap">
        recr
      </span>
    </span>
  );
}
