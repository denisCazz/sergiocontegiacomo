import { defineMiddleware } from 'astro:middleware';
import { getSessionFromCookies } from './lib/auth';
import { canonicalRedirectUrl, isTrustedOrigin } from './lib/seo';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_PROTECTED = ['/api/admin', '/api/upload', '/api/auth', '/admin'];

export const onRequest = defineMiddleware(async (context, next) => {
  // At build time there is no real request (no headers, no host): nothing to check.
  if (context.isPrerendered) return next();

  const method = context.request.method;
  const { pathname } = context.url;

  if (method === 'GET' || method === 'HEAD') {
    const target = canonicalRedirectUrl(context.request);
    if (target) {
      return context.redirect(target, 301);
    }
  }

  if (
    !SAFE_METHODS.has(method) &&
    CSRF_PROTECTED.some((prefix) => pathname.startsWith(prefix)) &&
    !isTrustedOrigin(context.request)
  ) {
    return new Response(JSON.stringify({ error: 'Origine non consentita' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (pathname.startsWith('/admin') && !pathname.startsWith('/admin/login')) {
    const session = getSessionFromCookies(context.cookies);
    if (!session) {
      return context.redirect('/admin/login');
    }
  }

  const response = await next();

  if (pathname.startsWith('/admin') || pathname.startsWith('/api')) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return response;
});
