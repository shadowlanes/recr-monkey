import type { MetadataRoute } from 'next';
import { SITE_URL } from './lib/site';

export const dynamic = 'force-static';

/** The pages anyone can read without an account. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/privacy', '/terms'].map((path) => ({ url: `${SITE_URL}${path}` }));
}
