'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from './components/auth/auth-provider';
import { buttonClass } from './components/ui/button';
import Logo from './components/ui/logo';
import ChargeStory from './landing/charge-story';
import MonthLoop from './landing/month-loop';
import ToolsDemo from './landing/tools-demo';
import { REDUCED_MOTION } from './landing/use-media-query';

const WRAP = 'max-w-[1200px] mx-auto px-5 lg:px-9';
const BIG = 'min-h-[54px] px-4 sm:px-7 sm:text-[17px] whitespace-nowrap';

function showStory(event: React.MouseEvent) {
  event.preventDefault();
  const calm = window.matchMedia(REDUCED_MOTION).matches;
  document.getElementById('how')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
}

export default function Home() {
  const { user } = useAuth();
  const router = useRouter();

  // Signed-in users belong in the dashboard. Everyone else sees the page at
  // once, without waiting for the backend to say who they are.
  useEffect(() => {
    if (user) router.replace('/dashboard');
  }, [user, router]);

  if (user) return null;

  return (
    <>
      <div className="bg-hero overflow-hidden">
        <header className={`${WRAP} py-5 flex items-center justify-between`}>
          <Logo />
          <Link href="/sign-in" className={buttonClass('ghost')}>
            Sign in
          </Link>
        </header>
        <div className={`${WRAP} grid min-[821px]:grid-cols-[1fr_1.08fr] gap-8 items-center pt-3 pb-12`}>
          <div className="min-w-0">
            <h1 className="font-display font-extrabold tracking-tight leading-none text-[clamp(38px,4.7vw,60px)]">
              <span className="block">Subscriptions renew quietly.</span> <span className="block">recr keeps count.</span>
            </h1>
            <p className="text-ink-soft text-[17px] lg:text-[19px] leading-relaxed mt-5 mb-7 max-w-[33em]">
              They charge on different days, to different cards, in different currencies, so the total is anyone’s
              guess. recr puts every subscription and bill in one place, with one monthly number and a list of what’s
              due next.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/sign-in?new" className={buttonClass('primary', 'md', `${BIG} max-sm:flex-1`)}>
                Create an account
              </Link>
              <a href="#how" onClick={showStory} className={buttonClass('ghost', 'md', `${BIG} max-sm:flex-1`)}>
                See how it works
              </a>
            </div>
          </div>
          <MonthLoop />
        </div>
      </div>

      <ChargeStory />

      <section className={`${WRAP} py-16 lg:py-28`}>
        <h2 className="font-display font-extrabold tracking-tight leading-[1.06] text-[clamp(30px,4vw,50px)] max-w-[16em] mb-10 text-balance">
          It works with the tools you already check
        </h2>
        <ToolsDemo />
      </section>

      <div className="bg-accent-deep text-on-accent">
        <section className={`${WRAP} py-16 lg:py-28 flex flex-wrap items-end justify-between gap-7`}>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.06] text-[clamp(38px,6vw,76px)] max-w-[11em] text-balance">
            So, what’s your number?
          </h2>
          <div>
            <Link href="/sign-in?new" className={buttonClass('ghost', 'md', BIG)}>
              Create an account
            </Link>
            <p className="text-[15px] mt-3">Free, takes a minute.</p>
          </div>
        </section>
        <footer className={`${WRAP} pb-7 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-hero`}>
          {/* The year of the build, which may not be the browser's */}
          <span suppressHydrationWarning>© {new Date().getFullYear()} recr</span>
          <Link href="/privacy" className="underline hover:text-on-accent">
            Privacy
          </Link>
          <Link href="/terms" className="underline hover:text-on-accent">
            Terms
          </Link>
          <span className="sm:ml-auto">Amounts and rates shown are examples.</span>
        </footer>
      </div>
    </>
  );
}
