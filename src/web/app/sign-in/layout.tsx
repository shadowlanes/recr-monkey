import type { Metadata } from 'next';
import { LegalFooter } from '../components/ui/legal-page';

export const metadata: Metadata = { title: 'Sign in' };

export default function SignInLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <div className="px-4 pb-14">
        <LegalFooter />
      </div>
    </>
  );
}
