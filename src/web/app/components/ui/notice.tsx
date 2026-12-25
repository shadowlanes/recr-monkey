'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

type Tone = 'done' | 'problem';

interface NoticeContextType {
  /** Shows a short, non-blocking message ("Bill posted") that fades on its own. */
  notify: (message: string, tone?: Tone) => void;
  /** Marks a row (by id) to glow once where it next renders, e.g. a payment just added. */
  highlight: (id: string) => void;
  highlightedId: string | null;
}

const NoticeContext = createContext<NoticeContextType | undefined>(undefined);

export function useNotice() {
  const context = useContext(NoticeContext);
  if (context === undefined) {
    throw new Error('useNotice must be used within a NoticeProvider');
  }
  return context;
}

const NOTICE_MS = 4000;
const HIGHLIGHT_MS = 2500;

export function NoticeProvider({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState<{ text: string; tone: Tone; key: number } | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const counter = useRef(0);

  const notify = useCallback((text: string, tone: Tone = 'done') => {
    counter.current += 1;
    setMessage({ text, tone, key: counter.current });
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    if (!highlightedId) return;
    const timer = setTimeout(() => setHighlightedId(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightedId]);

  return (
    <NoticeContext.Provider value={{ notify, highlight: setHighlightedId, highlightedId }}>
      {children}
      {/* Always mounted, so screen readers announce each new message. */}
      <div
        role="status"
        aria-live="polite"
        className="fixed z-40 bottom-4 right-4 left-4 sm:left-auto flex justify-end pointer-events-none"
      >
        {message && (
          <p
            key={message.key}
            className="flex items-center gap-2.5 bg-ink text-bg rounded-2xl px-4.5 py-3 text-sm font-medium shadow-float motion-safe:animate-[notice-in_.16s_ease-out]"
          >
            <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${message.tone === 'done' ? 'text-cat-health' : 'text-danger-soft'}`}>
              <path d={message.tone === 'done' ? 'M5 12l5 5L19 7' : 'M12 6v7M12 17.5v.5'} />
            </svg>
            {message.text}
          </p>
        )}
      </div>
    </NoticeContext.Provider>
  );
}

/** Class for a row that should glow once after being added or saved. */
export const FLASH_CLASS = 'motion-safe:animate-[row-flash_2.5s_ease-out]';
