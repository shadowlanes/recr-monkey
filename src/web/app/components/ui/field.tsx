'use client';

import React from 'react';

const CONTROL_CLASSES =
  'w-full text-[15px] font-medium text-ink bg-bg border-[1.5px] border-line rounded-2xl px-3.5 py-2.5 focus:border-accent focus:outline-none transition-colors';

interface FieldProps {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}

export function Field({ label, htmlFor, hint, children }: FieldProps) {
  return (
    <div className="mb-4">
      <label
        htmlFor={htmlFor}
        className="block text-[13px] font-semibold text-ink-soft mb-1.5"
      >
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted mt-1.5">{hint}</p>}
    </div>
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = '', ...props }, ref) {
    return <input ref={ref} className={`${CONTROL_CLASSES} ${className}`} {...props} />;
  },
);

/**
 * A native <select>. Browsers with customizable selects draw the open list
 * from the `.select` rules in globals.css (phones too); the others show
 * their system menu. Give an <option> a colored dot with `optionDot`.
 */
export function Select({
  className = '',
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div
      className="relative"
      onKeyDown={(e) => {
        // Focus is on an option while the list is open: Esc closes only the
        // list, not the panel around it.
        if (e.key === 'Escape' && e.target instanceof HTMLOptionElement) e.stopPropagation();
      }}
    >
      <select className={`select ${CONTROL_CLASSES} pr-10 ${className}`} {...props} />
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m4 6 4 4 4-4" />
      </svg>
    </div>
  );
}

/** Style for an <option> that shows a dot of this color before its label. */
export function optionDot(color: string): React.CSSProperties {
  return { '--option-dot': color } as React.CSSProperties;
}
