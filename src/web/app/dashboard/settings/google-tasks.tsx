'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useGoogleTasks } from '../../contexts/google-tasks-context';
import { api } from '../../lib/api-client';
import Button from '../../components/ui/button';
import { useNotice } from '../../components/ui/notice';
import ErrorBanner from '../../components/ui/error-banner';

// How the trip to Google's consent page ended (?google-tasks=).
const NOT_CONNECTED: Record<string, string> = {
  cancelled: 'Google Tasks was not connected: you cancelled.',
  missing: 'Google Tasks was not connected: tick the box that lets recr manage your tasks, then allow.',
  failed: 'Connecting Google Tasks failed. Try again.',
};

const formatTime = (value: string) =>
  new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function GoogleTasks() {
  const { status, problem, sync, disconnect } = useGoogleTasks();
  const { notify } = useNotice();
  const outcome = useSearchParams().get('google-tasks');
  const [error, setError] = useState<string | null>(outcome ? (NOT_CONNECTED[outcome] ?? null) : null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Without a status, only a failure is worth a section.
  if (status ? !status.available : !problem && !error) return null;
  const connection = status?.connection;
  const lost = connection?.status === 'lost';

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    run(async () => {
      window.location.href = await api.connectGoogleTasks();
    });

  return (
    <section aria-labelledby="google-tasks-heading" className="mb-10">
      <h2 id="google-tasks-heading" className="font-display font-extrabold text-2xl tracking-tight mb-1.5">
        Google Tasks
      </h2>
      <p className="text-muted text-sm mb-3.5">
        What you pay yourself in the next 30 days becomes a task, two days ahead. It shows in Google Calendar too, and
        ticking it marks the charge paid here.
      </p>

      <ErrorBanner message={error ?? problem} className="mb-3.5" />

      {connection ? (
        <div className="card flex flex-wrap items-center gap-3.5 px-4.5 py-3.5">
          <span className="flex-[1_1_200px] min-w-0">
            <span className="block font-semibold truncate">{connection.email}</span>
            <span className={`block text-[12.5px] ${lost ? 'text-danger font-semibold' : 'text-muted'}`}>
              {lost
                ? 'Connection lost. Google no longer lets recr in.'
                : connection.last_synced_at
                  ? `Last synced ${formatTime(connection.last_synced_at)}`
                  : 'Not synced yet'}
            </span>
          </span>
          <span className="flex flex-wrap gap-2">
            {lost ? (
              <Button size="sm" onClick={connect} disabled={busy}>
                Reconnect
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => run(sync)} disabled={busy}>
                Sync now
              </Button>
            )}
            <Button
              variant="danger"
              size="sm"
              disabled={busy}
              onClick={() => {
                if (!confirming) return setConfirming(true);
                void run(async () => {
                  await disconnect();
                  setConfirming(false);
                  notify('Google Tasks disconnected');
                });
              }}
            >
              {confirming ? 'Confirm disconnect' : 'Disconnect'}
            </Button>
          </span>
        </div>
      ) : (
        status && (
          <Button onClick={connect} disabled={busy}>
            Connect Google Tasks
          </Button>
        )
      )}
      <p className="text-xs text-muted mt-2.5">
        {connection
          ? 'Changes you make here reach Google right away. Ticked tasks are picked up when you open recr, and every 6 hours. Disconnecting removes the open recr tasks from Google.'
          : 'If Google shows a box for your tasks, tick it. It covers all of them, as there is no smaller permission, but recr only uses its own list, “recr”.'}
      </p>
    </section>
  );
}
