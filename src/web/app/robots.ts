import type { MetadataRoute } from 'next';
import { SITE_URL } from './lib/site';

export const dynamic = 'force-static';

// /authorize is not listed: crawlers must be able to open it to see its noindex.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/dashboard' },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
