import type { Metadata } from 'next';

// Absolute: the parent payment layout's plain title would otherwise drop the
// root "%s · recr" template for this child.
export const metadata: Metadata = { title: { absolute: 'Add · recr' } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
