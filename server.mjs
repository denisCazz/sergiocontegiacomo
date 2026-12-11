// Production entry point.
// Wraps the Astro node handler (standalone mode, autostart disabled) to add
// what the adapter does not do: gzip/brotli compression, long-lived caching
// for hashed assets, and security headers on every response (static included).
import http from 'node:http';
import compression from 'compression';

process.env.ASTRO_NODE_AUTOSTART = 'disabled';
const { handler } = await import('./dist/server/entry.mjs');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3000);

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
};

// Hashed build assets never change: cache for a year.
const IMMUTABLE = 'public, max-age=31536000, immutable';
// Other files in /public (logo, images, pdf, favicon): unversioned, cache 1 day.
const PUBLIC_FILE = 'public, max-age=86400, stale-while-revalidate=604800';
const STATIC_EXT = /\.(avif|webp|png|jpe?g|gif|svg|ico|pdf|woff2?|ttf|mp3|m4a|txt|xml|webmanifest)$/i;

const compress = compression({ threshold: 1024 });

// Prerendered pages are served by the static handler before Astro middleware
// runs, so the apex → www redirect must happen here for every path.
const APEX_HOST = 'sergiocontegiacomo.it';
const PRODUCTION_ORIGIN = 'https://www.sergiocontegiacomo.it';

function requestHost(req) {
  const raw = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  return raw.split(',')[0].trim().split(':')[0].toLowerCase();
}

function cachePolicyFor(pathname) {
  if (pathname.startsWith('/_astro/')) return IMMUTABLE;
  if (STATIC_EXT.test(pathname) && !pathname.startsWith('/api/')) return PUBLIC_FILE;
  return null;
}

const server = http.createServer((req, res) => {
  const pathname = (req.url || '/').split('?')[0];

  if (requestHost(req) === APEX_HOST) {
    res.writeHead(301, { Location: PRODUCTION_ORIGIN + (req.url || '/') });
    res.end();
    return;
  }

  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(name, value);
  }

  // The static handler of @astrojs/node always ends up sending
  // "Cache-Control: public, max-age=0": force our policy instead.
  const policy = cachePolicyFor(pathname);
  if (policy) {
    const setHeader = res.setHeader.bind(res);
    res.setHeader = (name, value) =>
      setHeader(name, String(name).toLowerCase() === 'cache-control' ? policy : value);
    setHeader('Cache-Control', policy);
  }

  compress(req, res, () => handler(req, res));
});

server.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
