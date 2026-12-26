export interface BreakdownGroup {
  title: string;
  rows: { label: string; amount: string }[];
}

/**
 * What the spend hero's one number is made of, and what it leaves out. Closed
 * until asked for; groups without rows are left out, and with none at all
 * there is nothing to open.
 */
export default function SpendBreakdown({ groups }: { groups: BreakdownGroup[] }) {
  const shown = groups.filter((group) => group.rows.length > 0);
  if (shown.length === 0) return null;

  return (
    <details className="group relative basis-full min-w-0">
      <summary className="inline-flex items-center gap-2 min-h-11 rounded-lg cursor-pointer list-none [&::-webkit-details-marker]:hidden text-[15px] font-semibold text-accent-deep hover:underline underline-offset-4">
        What&apos;s in this number
        <svg
          aria-hidden
          viewBox="0 0 12 12"
          className="w-3 h-3 group-open:rotate-180 motion-safe:transition-transform"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 4l4 4 4-4" />
        </svg>
      </summary>
      <div className="mt-2 rounded-[22px] bg-surface px-6 py-5 max-sm:px-4.5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,230px),1fr))] gap-x-10 gap-y-5 text-sm text-ink-soft">
        {shown.map(({ title, rows }) => (
          <section key={title} aria-label={title}>
            <h2 className="mb-1.5 font-semibold text-ink">{title}</h2>
            <dl>
              {rows.map(({ label, amount }) => (
                <div key={label} className="flex justify-between gap-3 py-0.5">
                  <dt>{label}</dt>
                  <dd className="font-mono font-medium tnum text-ink whitespace-nowrap">{amount}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </details>
  );
}
