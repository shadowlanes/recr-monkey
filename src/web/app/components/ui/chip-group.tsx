'use client';

import { useId } from 'react';

/** A radio button drawn as a pill. The real input covers it, so clicks and arrow keys just work. */
export function RadioPill({
  name,
  checked,
  onSelect,
  className,
  children,
}: {
  /** Shared by the pills of one group. */
  name: string;
  checked: boolean;
  onSelect: () => void;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`relative cursor-pointer transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent has-[:focus-visible]:outline-offset-2 ${className}`}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onSelect}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      />
      {children}
    </label>
  );
}

interface ChipGroupProps<T extends string> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  'aria-label': string;
}

export default function ChipGroup<T extends string>({ options, value, onChange, ...aria }: ChipGroupProps<T>) {
  const name = useId();
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" {...aria}>
      {options.map((option) => (
        <RadioPill
          key={option.value}
          name={name}
          checked={option.value === value}
          onSelect={() => onChange(option.value)}
          className={`rounded-full px-4 py-2 text-[13.5px] border-[1.5px] ${
            option.value === value
              ? 'bg-accent-soft border-accent text-ink font-bold'
              : 'bg-surface border-line text-muted font-semibold hover:text-ink'
          }`}
        >
          {option.label}
        </RadioPill>
      ))}
    </div>
  );
}
