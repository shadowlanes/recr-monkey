'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, GoogleTasksStatus } from '../lib/api-client';
import { useData } from './data-context';

// Coming back to an open tab checks again, but not on every glance.
const RECHECK_MS = 2 * 60 * 1000;
// A change here reaches Google in the background; its task is there by then.
const TASKS_MS = 3 * 1000;

interface GoogleTasksContextType {
  // null until loaded
  status: GoogleTasksStatus | null;
  // Why the last check on its own failed.
  problem: string | null;
  sync: () => Promise<void>;
  disconnect: () => Promise<void>;
}

const GoogleTasksContext = createContext<GoogleTasksContextType | undefined>(undefined);

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Google Tasks failed. Try again.');

/**
 * The Google Tasks connection. Opening the app syncs it, and coming back to
 * its tab loads whatever changed meanwhile, connected or not.
 */
export function GoogleTasksProvider({ children }: { children: React.ReactNode }) {
  const { reloadData, recurringPayments, bills } = useData();
  const [status, setStatus] = useState<GoogleTasksStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const checkedAt = useRef(0);
  const connected = status?.connection?.status === 'connected';

  // Loads the data even if nothing changed now or the sync failed: the server
  // also syncs by itself, and this page has not seen what that changed.
  const sync = useCallback(async () => {
    checkedAt.current = performance.now();
    try {
      setStatus((await api.syncGoogleTasks()).status);
      setProblem(null);
    } finally {
      await reloadData();
    }
  }, [reloadData]);

  useEffect(() => {
    const open = async () => {
      checkedAt.current = performance.now();
      const loaded = await api.getGoogleTasks();
      setStatus(loaded);
      if (loaded.connection?.status !== 'connected') return;
      const result = await api.syncGoogleTasks();
      setStatus(result.status);
      if (result.changed) await reloadData();
    };
    open().catch((error) => setProblem(messageOf(error)));
  }, [reloadData]);

  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState !== 'visible' || performance.now() - checkedAt.current < RECHECK_MS) return;
      if (connected) {
        sync().catch((error) => setProblem(messageOf(error)));
      } else {
        checkedAt.current = performance.now();
        void reloadData();
      }
    };
    document.addEventListener('visibilitychange', recheck);
    return () => document.removeEventListener('visibilitychange', recheck);
  }, [connected, sync, reloadData]);

  // Which charges have a task follows the payments.
  useEffect(() => {
    if (!connected) return;
    const timer = setTimeout(() => {
      api.getGoogleTasks().then(setStatus, () => {});
    }, TASKS_MS);
    return () => clearTimeout(timer);
  }, [connected, recurringPayments, bills]);

  // Ticks made since the last sync are taken in on the way out.
  const disconnect = async () => {
    await api.disconnectGoogleTasks();
    setStatus((current) => current && { ...current, connection: null, tasks: [] });
    setProblem(null);
    await reloadData();
  };

  return (
    <GoogleTasksContext.Provider value={{ status, problem, sync, disconnect }}>{children}</GoogleTasksContext.Provider>
  );
}

export function useGoogleTasks() {
  const context = useContext(GoogleTasksContext);
  if (!context) throw new Error('useGoogleTasks must be used within a GoogleTasksProvider');
  return context;
}
