'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, GoogleTasksStatus } from '../lib/api-client';
import { useData } from './data-context';

// Coming back to an open tab checks Google again, but not on every glance.
const RECHECK_MS = 2 * 60 * 1000;

interface GoogleTasksContextType {
  // null until loaded
  status: GoogleTasksStatus | null;
  sync: () => Promise<void>;
  disconnect: () => Promise<void>;
}

const GoogleTasksContext = createContext<GoogleTasksContextType | undefined>(undefined);

/** The Google Tasks connection. Opening the app syncs it, and loads what that changed. */
export function GoogleTasksProvider({ children }: { children: React.ReactNode }) {
  const { reloadData } = useData();
  const [status, setStatus] = useState<GoogleTasksStatus | null>(null);
  const checkedAt = useRef(0);

  const sync = useCallback(async () => {
    checkedAt.current = performance.now();
    const result = await api.syncGoogleTasks();
    setStatus(result.status);
    if (result.changed) await reloadData();
  }, [reloadData]);

  useEffect(() => {
    api
      .getGoogleTasks()
      .then((loaded) => {
        setStatus(loaded);
        if (loaded.connection?.status === 'connected') return sync();
      })
      // The app works without it; Settings shows what is wrong.
      .catch((error) => console.warn('Google Tasks:', error));
  }, [sync]);

  const connected = status?.connection?.status === 'connected';
  useEffect(() => {
    if (!connected) return;
    const recheck = () => {
      if (document.visibilityState !== 'visible' || performance.now() - checkedAt.current < RECHECK_MS) return;
      sync().catch((error) => console.warn('Google Tasks:', error));
    };
    document.addEventListener('visibilitychange', recheck);
    return () => document.removeEventListener('visibilitychange', recheck);
  }, [connected, sync]);

  const disconnect = async () => {
    await api.disconnectGoogleTasks();
    setStatus((current) => current && { ...current, connection: null, tasks: [] });
  };

  return <GoogleTasksContext.Provider value={{ status, sync, disconnect }}>{children}</GoogleTasksContext.Provider>;
}

export function useGoogleTasks() {
  const context = useContext(GoogleTasksContext);
  if (!context) throw new Error('useGoogleTasks must be used within a GoogleTasksProvider');
  return context;
}
