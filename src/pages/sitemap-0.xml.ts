import type { APIRoute } from 'astro';

export const prerender = false;

// Legacy URL from the old @astrojs/sitemap setup: keep it reachable for
// crawlers that still have it, but point them at the single canonical sitemap.
export const GET: APIRoute = ({ redirect }) => redirect('/sitemap.xml', 301);
