'use client';

import { useEffect } from 'react';
import Button from './button';

interface SaveBarProps {
  /** The form the Save button submits. */
  formId: string;
  dirty: boolean;
  saving: boolean;
  onDiscard: () => void;
}

/**
 * Floats at the bottom of the viewport once a form has unsaved changes, so
 * Save is always in reach however long the page is. Leaving the page with
 * changes asks the browser to confirm.
 */
export default function SaveBar({ formId, dirty, saving, onDiscard }: SaveBarProps) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!dirty) return null;

  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className="fixed z-30 inset-x-4 mx-auto max-w-[640px] flex items-center gap-2 bg-ink text-bg rounded-full pl-6 pr-2 py-2 shadow-float motion-safe:animate-[notice-in_.16s_ease-out] max-sm:pl-4"
      style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
    >
      <span className="flex-1 text-sm font-semibold">Unsaved changes</span>
      <button
        type="button"
        onClick={onDiscard}
        disabled={saving}
        className="rounded-full px-4 min-h-11 text-sm font-semibold cursor-pointer hover:bg-ink-soft disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-accent"
      >
        Discard
      </button>
      <Button type="submit" form={formId} disabled={saving}>
        Save changes
      </Button>
    </div>
  );
}
