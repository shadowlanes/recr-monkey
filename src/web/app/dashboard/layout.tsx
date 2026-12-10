import type { Metadata } from 'next';
import DashboardGate from './dashboard-gate';

// Re-declare the template: a plain string title here would drop it for child routes.
export const metadata: Metadata = {
  title: { default: 'Overview', template: '%s · recr' },
};

// Server layout so routes can export metadata; the auth gate + shell are client-side.
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <DashboardGate>{children}</DashboardGate>;
}
