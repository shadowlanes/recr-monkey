import { AuthProvider } from './components/auth/auth-provider';
import type { Metadata, Viewport } from 'next'
import { Bricolage_Grotesque, DM_Sans, DM_Mono } from 'next/font/google'
import './globals.css'

const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['500', '700', '800'],
  variable: '--font-bricolage',
});
const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
});
// DM Mono ships 300/400/500 only: money uses font-medium, never bold
const dmMono = DM_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-dm-mono',
});

const DESCRIPTION =
  'One number for your monthly spend, a 30-day view of what charges next, and every subscription in its own currency.';

// Favicons come from the file convention: icon.svg, favicon.ico, apple-icon.png
// (all rendered from the LoopMark in components/ui/logo.tsx).
export const metadata: Metadata = {
  metadataBase: new URL('https://recr.shadowlanes.com'),
  title: {
    default: 'recr — know what your subscriptions cost',
    template: '%s · recr',
  },
  description: DESCRIPTION,
  applicationName: 'recr',
  appleWebApp: { title: 'recr', statusBarStyle: 'default' },
  openGraph: {
    type: 'website',
    siteName: 'recr',
    title: 'recr — know what your subscriptions cost',
    description: DESCRIPTION,
    url: '/',
  },
  twitter: {
    card: 'summary',
    title: 'recr — know what your subscriptions cost',
    description: DESCRIPTION,
  },
}

// Matches --bg in globals.css (metadata can't read CSS variables). Light only.
export const viewport: Viewport = {
  themeColor: '#f5f2fa',
  colorScheme: 'light',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className={`${bricolage.variable} ${dmSans.variable} ${dmMono.variable}`}>
        <AuthProvider>
          <main>{children}</main>
        </AuthProvider>
      </body>
    </html>
  )
}
