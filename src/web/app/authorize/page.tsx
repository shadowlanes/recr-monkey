'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../components/auth/auth-provider';
import AuthForm from '../components/auth/auth-form';
import Button from '../components/ui/button';
import Logo from '../components/ui/logo';
import LoadingAnimation from '../components/loading-animation';
import { api } from '../lib/api-client';

// OAuth sign-in and consent screen. better-auth's OAuth provider sends the
// browser here with a signed query (client, scopes, redirect URI, state, sig)
// both when the user must sign in and when it needs consent. Nothing is
// granted until the user clicks Allow; the provider re-checks the signature
// when the answer is posted back, so a tampered link cannot be approved.

const PERMISSIONS = [
  'Read your subscriptions and payment sources',
  'Add, change and delete subscriptions',
];

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="card p-7">{children}</div>
  );
}

function hostOf(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return '';
  }
}

function Consent() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const oauthQuery = params.toString();
  const clientId = params.get('client_id') || '';
  const signed = params.has('sig');
  const redirectHost = hostOf(params.get('redirect_uri') || '');

  const linkComplete = !!clientId && signed;

  const [clientName, setClientName] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const error = linkComplete ? failure : 'This link is missing the application it is for.';

  useEffect(() => {
    if (!user || !linkComplete) return;
    let cancelled = false;
    api
      .getOAuthClient(clientId)
      .then((info) => {
        if (!cancelled) setClientName(info.client_name || 'An assistant');
      })
      .catch(() => {
        if (!cancelled) setFailure('This application is not recognised.');
      });
    return () => {
      cancelled = true;
    };
  }, [user, clientId, linkComplete]);

  // Allow sends the assistant a code; Cancel sends it error=access_denied.
  const answer = async (accept: boolean) => {
    setWorking(true);
    try {
      window.location.href = await api.answerOAuthConsent(oauthQuery, accept);
    } catch {
      setFailure('Could not complete the connection. Try again from the assistant.');
      setWorking(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <LoadingAnimation size="large" />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <p className="text-muted text-sm mb-4 text-center">
          Sign in to connect an assistant to your account.
        </p>
        <AuthForm stayOnPage />
      </>
    );
  }

  if (error) {
    return (
      <Card>
        <h1 className="font-display font-extrabold text-xl tracking-tight mb-2">
          Can&apos;t connect this assistant
        </h1>
        <p className="text-sm text-muted mb-5">{error}</p>
        <Button variant="ghost" onClick={() => router.push('/dashboard')}>
          Go to dashboard
        </Button>
      </Card>
    );
  }

  if (!clientName) {
    return (
      <div className="flex justify-center py-16">
        <LoadingAnimation size="large" />
      </div>
    );
  }

  return (
    <Card>
      <h1 className="font-display font-extrabold text-xl tracking-tight mb-1 text-balance">
        <span className="text-accent">{clientName}</span> wants to access your account
      </h1>
      <p className="text-sm text-muted mb-5">
        Signed in as <span className="font-semibold text-ink">{user.email}</span>
      </p>

      <p className="text-xs font-bold uppercase tracking-wide text-muted mb-2">It will be able to</p>
      <ul className="bg-bg border border-line rounded-2xl mb-5">
        {PERMISSIONS.map((permission, index) => (
          <li
            key={permission}
            className={`px-3.5 py-2.5 text-sm font-medium ${index > 0 ? 'border-t border-line' : ''}`}
          >
            {permission}
          </li>
        ))}
      </ul>

      <p className="text-xs text-muted mb-5">
        After you allow, you return to{' '}
        <span className="font-mono text-ink">{redirectHost}</span>. You can disconnect it
        any time in Settings.
      </p>

      <div className="flex items-center gap-2.5">
        <span className="flex-1" />
        <Button variant="ghost" onClick={() => answer(false)} disabled={working}>
          Cancel
        </Button>
        <Button onClick={() => answer(true)} disabled={working}>
          Allow
        </Button>
      </div>
    </Card>
  );
}

export default function AuthorizePage() {
  return (
    <div className="max-w-md mx-auto px-4 pb-14">
      <header className="py-5 mb-8">
        <Logo />
      </header>
      <Suspense
        fallback={
          <div className="flex justify-center py-16">
            <LoadingAnimation size="large" />
          </div>
        }
      >
        <Consent />
      </Suspense>
    </div>
  );
}
