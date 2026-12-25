'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { api, User } from '../../lib/api-client';

type AuthContextType = {
  user: User | null;
  loading: boolean;
  // Rejects when it fails: the user is still signed in then.
  signOut: () => Promise<void>;
  // These resolve to what went wrong, or null.
  signInWithEmail: (email: string, password: string) => Promise<string | null>;
  signUpWithEmail: (email: string, password: string, name: string) => Promise<string | null>;
  // stayOnPage: come back to this page and its query (OAuth consent), not the dashboard.
  signInWithGoogle: (stayOnPage?: boolean) => Promise<string | null>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const getUser = async () => {
      try {
        const currentUser = await api.getUser();
        if (currentUser) setUser((current) => current ?? currentUser);
      } catch (error) {
        console.error('Error fetching user:', error);
      } finally {
        setLoading(false);
      }
    };

    getUser();
  }, []);

  const signOut = async () => {
    await api.signOut();
    setUser(null);
  };

  const attempt = async (request: () => Promise<void>) => {
    try {
      await request();
      return null;
    } catch (error) {
      return (error as Error).message;
    }
  };

  const signInWithEmail = (email: string, password: string) =>
    attempt(async () => setUser((await api.signIn(email, password)).user));

  const signUpWithEmail = (email: string, password: string, name: string) =>
    attempt(async () => setUser((await api.signUp(email, password, name)).user));

  const signInWithGoogle = (stayOnPage = false) =>
    attempt(async () => {
      // Without the error of an earlier try, which is not part of a signed query.
      const here = new URL(window.location.href);
      here.searchParams.delete('error');
      here.searchParams.delete('error_description');
      const target = stayOnPage ? here.href : `${here.origin}/dashboard`;
      window.location.href = await api.signInWithGoogle(target, here.href);
    });

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      signOut,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
