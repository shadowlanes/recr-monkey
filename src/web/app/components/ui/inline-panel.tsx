'use client';

import React, { useEffect, useRef } from 'react';

interface InlinePanelProps {
  /** Names the region for assistive tech (and tests). */
  label: string;
  /** Esc closes the panel. */
  onClose: () => void;
  children: React.ReactNode;
  /** White instead of tinted, for a panel on a tinted row. */
  onTint?: boolean;
  className?: string;
}

const FOCUSABLE = 'input:not([type="hidden"]), select, textarea';

/**
 * A small form that opens in place, inside the page's own flow: no overlay,
 * no second scroll. Focuses its first field on open, closes on Esc and hands
 * focus back to whatever opened it.
 */
export default function InlinePanel({ label, onClose, children, onTint = false, className = '' }: InlinePanelProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const panel = ref.current;
    return () => {
      // Only take focus back if it was inside the panel (or was lost with it).
      const active = document.activeElement;
      const lost = !active || active === document.body || panel?.contains(active);
      if (lost && opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
      className={`${onTint ? 'bg-surface' : 'bg-hover'} border-[1.5px] border-accent-soft rounded-[20px] p-4 motion-safe:animate-[panel-in_.16s_ease-out] ${className}`}
    >
      {children}
    </div>
  );
}
