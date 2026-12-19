import React from 'react';
import Link from 'next/link';
import Logo from './logo';

/** A page of plain reading: the privacy policy and the terms. */
export default function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: React.ReactNode;
}) {
  return (
    <div className="max-w-[720px] mx-auto px-4 sm:px-6 pb-14">
      <header className="py-5 mb-6">
        <Link href="/" aria-label="recr — Home">
          <Logo />
        </Link>
      </header>
      <main>
        <h1 className="font-display font-extrabold tracking-tight text-4xl mb-2">{title}</h1>
        <p className="text-sm text-muted mb-8">Last updated {updated}</p>
        {children}
      </main>
      <LegalFooter />
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8 text-[15px] leading-relaxed text-ink-soft [&_a]:font-semibold [&_a]:text-accent [&_a]:underline [&_li]:mt-1.5 [&_p+p]:mt-3 [&_ul+p]:mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mt-2">
      <h2 className="font-display font-extrabold text-xl tracking-tight text-ink mb-2">{title}</h2>
      {children}
    </section>
  );
}

/** Where to write about either page. */
export function Contact() {
  return (
    <p>
      Open an issue at{' '}
      <a href="https://github.com/shadowlanes/recr-monkey/issues">github.com/shadowlanes/recr-monkey</a>. Issues are
      public, so leave personal details out and ask to be contacted instead.
    </p>
  );
}

export function LegalFooter() {
  return (
    <footer className="mt-16 pt-6 border-t border-line flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted">
      <span>© {new Date().getFullYear()} recr</span>
      <Link href="/privacy" className="underline hover:text-ink">
        Privacy
      </Link>
      <Link href="/terms" className="underline hover:text-ink">
        Terms
      </Link>
    </footer>
  );
}
