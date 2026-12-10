interface LoadingAnimationProps {
  size?: 'small' | 'medium' | 'large';
}

const SPINNER_SIZE: Record<NonNullable<LoadingAnimationProps['size']>, string> = {
  small: 'w-4 h-4 border-2',
  medium: 'w-6 h-6 border-2',
  large: 'w-8 h-8 border-[3px]',
};

// A ring in the current text color, with one quarter visible.
function Spinner({ size }: { size: NonNullable<LoadingAnimationProps['size']> }) {
  return (
    <span
      aria-hidden
      className={`inline-block rounded-full border-current border-r-transparent animate-spin ${SPINNER_SIZE[size]}`}
    />
  );
}

export default function LoadingAnimation({ size = 'medium' }: LoadingAnimationProps) {
  if (size === 'small') {
    return (
      <span className="inline-flex" role="status" aria-label="Loading">
        <Spinner size="small" />
      </span>
    );
  }

  return (
    <div
      className="flex flex-col items-center justify-center gap-3 py-10 text-accent"
      role="status"
      aria-label="Loading"
    >
      <Spinner size={size} />
      <span className="text-sm font-semibold text-muted">Loading…</span>
    </div>
  );
}
