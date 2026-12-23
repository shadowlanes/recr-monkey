'use client';

import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import AuthForm from '../components/auth/auth-form';
import { useAuth } from '../components/auth/auth-provider';
import Logo from '../components/ui/logo';

/** `/sign-in`, or `/sign-in?new` to start on creating an account. */
function SignIn() {
  const { user } = useAuth();
  const router = useRouter();
  const isNew = useSearchParams().has('new');

  useEffect(() => {
    if (user) router.replace('/dashboard');
  }, [user, router]);

  return <AuthForm startWithSignUp={isNew} />;
}

export default function SignInPage() {
  return (
    <div className="max-w-md mx-auto px-4">
      <header className="py-5 mb-8">
        <Link href="/" aria-label="recr — Home" className="inline-block">
          <Logo />
        </Link>
      </header>
      <Suspense>
        <SignIn />
      </Suspense>
    </div>
  );
}
