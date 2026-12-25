'use client';

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '../components/auth/auth-provider';
import { DataProvider, useData } from '../contexts/data-context';
import { GoogleTasksProvider } from '../contexts/google-tasks-context';
import { SettingsProvider, useSettings } from '../contexts/settings-context';
import { DISPLAY_CURRENCIES } from '../lib/money';
import Button, { buttonClass } from '../components/ui/button';
import { RadioPill } from '../components/ui/chip-group';
import EmptyState from '../components/ui/empty-state';
import ErrorBanner from '../components/ui/error-banner';
import { NoticeProvider, useNotice } from '../components/ui/notice';
import { NAV_ITEMS, newPaymentHref } from './routes';
import Logo from '../components/ui/logo';

function CurrencySwitch() {
  const { displayCurrency, setDisplayCurrency } = useSettings();
  return (
    <div className="flex rounded-full bg-surface shadow-card p-1" role="radiogroup" aria-label="Display currency">
      {DISPLAY_CURRENCIES.map((currency) => (
        <RadioPill
          key={currency}
          name="currency-switch"
          checked={displayCurrency === currency}
          onSelect={() => setDisplayCurrency(currency)}
          className={`rounded-full px-3.5 py-2 font-mono text-[13px] font-medium ${
            displayCurrency === currency ? 'bg-accent-soft text-ink' : 'text-muted hover:text-ink'
          }`}
        >
          {currency}
        </RadioPill>
      ))}
    </div>
  );
}

function AccountMenu() {
  const { user, signOut } = useAuth();
  const { notify } = useNotice();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onEscape);
    };
  }, [open]);

  if (!user) return null;
  const initial = (user.name || user.email || '?').charAt(0).toUpperCase();

  // Signed out, the gate goes to the landing page.
  const handleSignOut = () =>
    signOut().catch(() => notify('Signing out failed. You are still signed in; try again.', 'problem'));

  return (
    <div className="relative" ref={menuRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label="Account"
        className="w-11 h-11 rounded-full bg-cat-entertainment-soft text-cat-entertainment-ink font-bold text-[15px] cursor-pointer hover:opacity-85 transition-opacity"
      >
        {initial}
      </button>
      {open && (
        <div className="absolute right-0 top-13 z-40 min-w-56 bg-surface rounded-[20px] shadow-float p-2">
          <p className="px-3 py-2 text-xs text-muted truncate">{user.email}</p>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full text-left px-3 py-2 rounded-xl text-sm font-semibold text-ink hover:bg-hover cursor-pointer"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Nothing could be loaded: say so, or empty lists would read as "nothing tracked". */
function LoadFailed() {
  const { reloadData } = useData();
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    await reloadData();
    setBusy(false);
  };
  return (
    <EmptyState
      title="Couldn’t load your payments"
      message="They are safe, but recr could not be reached. Check your connection and try again."
      action={
        <Button onClick={retry} disabled={busy}>
          Try again
        </Button>
      }
    />
  );
}

function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isLoading, loaded, error } = useData();
  const { ratesFailed } = useSettings();
  const page = NAV_ITEMS.find(({ href }) => href === pathname);

  return (
    <div className="max-w-[1120px] mx-auto px-4 sm:px-6 pb-16">
      <header className="flex items-center gap-x-6 gap-y-4 flex-wrap py-5 mb-2">
        <Link href="/dashboard" aria-label="recr — Overview">
          <Logo />
        </Link>

        <nav
          aria-label="Main"
          className="flex gap-1 bg-surface shadow-card p-[5px] rounded-full order-3 sm:order-none max-sm:w-full max-sm:justify-between"
        >
          {NAV_ITEMS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? 'page' : undefined}
              className={`rounded-full px-4.5 py-2 text-sm font-semibold transition-colors max-sm:flex-1 max-sm:text-center max-sm:px-2 ${
                pathname === href ? 'bg-ink text-bg' : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2.5 ml-auto">
          <CurrencySwitch />
          <Link href={newPaymentHref(pathname)} className={buttonClass()}>
            <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Add
          </Link>
          <AccountMenu />
        </div>
      </header>

      {/* The pages with a tab show no title of their own. */}
      {page && <h1 className="sr-only">{page.label}</h1>}
      {!isLoading && !loaded ? (
        <LoadFailed />
      ) : (
        <>
          <ErrorBanner message={error} />
          <ErrorBanner
            message={ratesFailed ? 'Exchange rates could not be loaded, so totals are missing. Trying again…' : null}
          />
          {children}
        </>
      )}
    </div>
  );
}

export default function DashboardGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/');
    }
  }, [user, loading, router]);

  if (!user) {
    return null;
  }

  return (
    <NoticeProvider>
      <DataProvider>
        <SettingsProvider>
          <GoogleTasksProvider>
            <DashboardShell>{children}</DashboardShell>
          </GoogleTasksProvider>
        </SettingsProvider>
      </DataProvider>
    </NoticeProvider>
  );
}
