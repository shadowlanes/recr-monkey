'use client';

import { useEffect, useState } from 'react';
import Button from './button';

interface SaveBarProps {
  /** The form the Save button submits. */
  formId: string;
  saving: boolean;
  onDiscard: () => void;
}

/** A plain click on a link that would leave this page in this tab. */
function leavesPage(e: MouseEvent): boolean {
  const link = e.target instanceof Element ? e.target.closest('a') : null;
  if (!link || link.target === '_blank' || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
    return false;
  }
  return link.href !== window.location.href;
}

/**
 * Floats at the bottom of the viewport while a form has unsaved changes, so
 * Save is always in reach however long the page is. The first click on a link
 * that would lose them only warns here; the second goes. Closing or reloading
 * the tab asks the browser to confirm.
 */
export default function SaveBar({ formId, saving, onDiscard }: SaveBarProps) {
  const [warned, setWarned] = useState(false);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  useEffect(() => {
    if (warned) return;
    const holdBack = (e: MouseEvent) => {
      if (!leavesPage(e)) return;
      e.preventDefault();
      setWarned(true);
    };
    // Before the link's own handler, which leaves a prevented click alone.
    document.addEventListener('click', holdBack, true);
    return () => document.removeEventListener('click', holdBack, true);
  }, [warned]);

  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className="fixed z-30 inset-x-4 mx-auto max-w-[640px] flex items-center gap-2 bg-ink text-bg rounded-full pl-6 pr-2 py-2 shadow-float motion-safe:animate-[notice-in_.16s_ease-out] max-sm:pl-4"
      style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
    >
      <span aria-live="polite" className="flex-1 text-sm font-semibold">
        {warned ? 'Not saved yet. Click again to leave without saving.' : 'Unsaved changes'}
      </span>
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
