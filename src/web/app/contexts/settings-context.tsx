'use client';

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useNotice } from '../components/ui/notice';
import { api } from '../lib/api-client';
import { Rates } from '../lib/money';

const RATES_RETRY_MS = 15 * 1000;

interface SettingsContextType {
  /** USD-based exchange rates; null until loaded */
  rates: Rates | null;
  /** Loading the rates failed; it is tried again until it works. */
  ratesFailed: boolean;
  displayCurrency: string;
  setDisplayCurrency: (currency: string) => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

const CURRENCY_CACHE_KEY = 'displayCurrency';

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { notify } = useNotice();
  const [rates, setRates] = useState<Rates | null>(null);
  const [ratesFailed, setRatesFailed] = useState(false);
  const [displayCurrency, setDisplayCurrencyState] = useState(() => localStorage.getItem(CURRENCY_CACHE_KEY) || 'USD');
  // The last one picked here: an answer about an earlier one must not undo it.
  const picked = useRef<string | null>(null);

  const show = (currency: string) => {
    setDisplayCurrencyState(currency);
    try {
      localStorage.setItem(CURRENCY_CACHE_KEY, currency);
    } catch {}
  };

  useEffect(() => {
    let retry: ReturnType<typeof setTimeout>;
    const load = () => {
      api.getRates().then(
        (loaded) => {
          setRates(loaded);
          setRatesFailed(false);
        },
        (error) => {
          console.error('Failed to load exchange rates:', error);
          setRatesFailed(true);
          retry = setTimeout(load, RATES_RETRY_MS);
        },
      );
    };
    load();
    return () => clearTimeout(retry);
  }, []);

  useEffect(() => {
    api
      .getPreferences()
      .then((prefs) => {
        if (picked.current === null) show(prefs.display_currency);
      })
      .catch((error) => console.error('Failed to load preferences:', error));
  }, []);

  // Optimistic update; the server write follows
  const setDisplayCurrency = (currency: string) => {
    const previous = displayCurrency;
    picked.current = currency;
    show(currency);
    api.updatePreferences({ display_currency: currency }).catch(() => {
      if (picked.current !== currency) return;
      show(previous);
      notify('Changing the display currency failed. Try again.', 'problem');
    });
  };

  return (
    <SettingsContext.Provider value={{ rates, ratesFailed, displayCurrency, setDisplayCurrency }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (context === undefined) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
}
