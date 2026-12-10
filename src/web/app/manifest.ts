import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

// Colors mirror --bg / --accent in globals.css (manifests can't read CSS variables).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'recr',
    short_name: 'recr',
    description: 'Know what your subscriptions actually cost.',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#f5f2fa',
    theme_color: '#f5f2fa',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  };
}
