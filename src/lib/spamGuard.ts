import { isTrustedOrigin } from './seo';

/**
 * Filtro anti-bot per i form pubblici (newsletter, contatti).
 *
 * Un bot che invia il JSON direttamente all'API salta l'honeypot: qui controlliamo anche
 * l'origine, il tempo di compilazione (`_ts` impostato dal browser al caricamento della
 * pagina), il contenuto e la frequenza per IP / email / globale.
 */

const MIN_FILL_MS = 3_000;
const MAX_FILL_MS = 24 * 60 * 60_000;

const IP_WINDOW_MS = 10 * 60_000;
const IP_MAX = 3;
const IP_DAY_WINDOW_MS = 24 * 60 * 60_000;
const IP_DAY_MAX = 6;
const EMAIL_WINDOW_MS = 24 * 60 * 60_000;
const EMAIL_MAX = 2;
const GLOBAL_WINDOW_MS = 60 * 60_000;
const GLOBAL_MAX = 30;

const URL_PATTERN = /(https?:\/\/|www\.)\S+/gi;
const NON_LATIN =
  /[Ѐ-ӿ֐-ۿ฀-๿぀-ヿ一-鿿가-힯]/;

const SPAM_PATTERNS: RegExp[] = [
  /\bbacklinks?\b/i,
  /\bguest\s*post/i,
  /\bseo\s+(services?|agency|expert|package|optimi[sz]ation)\b/i,
  /\bfirst\s+page\s+(of|on)\s+google\b/i,
  /\b(crypto|bitcoin|forex|binance|casino|betting|viagra|cialis|porn|xxx|escort)\b/i,
  /\bweb\s*traffic\b/i,
  /\b(dear|hello)\s+(sir|madam|business owner|website owner)\b/i,
  /\[url=|<a\s+href|\[link=/i,
];

/** Domini usa-e-getta tipici delle iscrizioni automatiche. */
const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.info',
  'sharklasers.com',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'trashmail.com',
  'getnada.com',
  'dispostable.com',
  'maildrop.cc',
  'mailnesia.com',
  'throwawaymail.com',
  'fakeinbox.com',
  'spamgourmet.com',
  'mintemail.com',
  'emailondeck.com',
]);

const ipHits = new Map<string, number[]>();
const ipDailyHits = new Map<string, number[]>();
const emailHits = new Map<string, number[]>();
let globalHits: number[] = [];

export type SpamCheckInput = {
  request: Request;
  clientAddress?: string;
  timestamp?: unknown;
  email?: string;
  name?: string;
  texts?: Array<string | undefined>;
};

export type SpamCheckResult = {
  ok: boolean;
  ip: string;
  reason?: string;
  rateLimited?: boolean;
};

export function getClientIp(request: Request, clientAddress?: string): string {
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  return clientAddress || 'unknown';
}

function isBlockedIp(ip: string): boolean {
  const blocked = (process.env.SPAM_BLOCKED_IPS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return blocked.some((prefix) => ip.startsWith(prefix));
}

function hitLimit(
  map: Map<string, number[]>,
  key: string,
  windowMs: number,
  max: number,
  now: number,
): boolean {
  const recent = (map.get(key) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  map.set(key, recent);
  if (map.size > 5_000) {
    for (const [k, times] of map) {
      if (!times.some((t) => now - t < windowMs)) map.delete(k);
    }
  }
  return recent.length > max;
}

/** Nomi generati dai bot: stringhe casuali tipo "xKjQwPzRtY" senza spazi né vocali sensate. */
function looksRandom(value: string): boolean {
  const v = value.trim();
  if (v.length < 8 || /\s/.test(v)) return false;
  const upperInside = (v.slice(1).match(/[A-Z]/g) || []).length;
  const vowels = (v.match(/[aeiouyàèéìòù]/gi) || []).length;
  return upperInside >= 3 || (v.length >= 10 && vowels / v.length < 0.15);
}

function emailReason(email: string): string | null {
  const [local = '', domain = ''] = email.toLowerCase().split('@');
  if (DISPOSABLE_DOMAINS.has(domain)) return 'disposable-email';
  // Gmail con molti punti nel nome locale: tecnica classica per iscrivere più volte la stessa casella
  if ((domain === 'gmail.com' || domain === 'googlemail.com') && (local.match(/\./g) || []).length >= 4) {
    return 'gmail-dot-trick';
  }
  return null;
}

function contentReason(name: string, texts: string[]): string | null {
  if (name.length > 80) return 'name-too-long';
  if (/https?:\/\/|www\./i.test(name)) return 'url-in-name';
  if (name && looksRandom(name)) return 'random-name';

  const all = [name, ...texts].join('\n');
  if (NON_LATIN.test(all)) return 'non-latin-script';
  if ((all.match(URL_PATTERN) || []).length > 2) return 'too-many-links';
  for (const pattern of SPAM_PATTERNS) {
    if (pattern.test(all)) return `pattern:${pattern.source.slice(0, 30)}`;
  }
  return null;
}

/**
 * `ok: false` senza `rateLimited` = bot: rispondere 200 senza fare nulla, così il bot non
 * capisce di essere stato filtrato. `rateLimited: true` = rispondere 429.
 */
export function checkSubmission(input: SpamCheckInput): SpamCheckResult {
  const ip = getClientIp(input.request, input.clientAddress);
  const now = Date.now();

  if (isBlockedIp(ip)) return { ok: false, ip, reason: 'blocked-ip' };
  if (!isTrustedOrigin(input.request)) return { ok: false, ip, reason: 'bad-origin' };

  const ts = Number(input.timestamp);
  if (!Number.isFinite(ts) || ts <= 0) return { ok: false, ip, reason: 'missing-timestamp' };
  const elapsed = now - ts;
  if (elapsed < MIN_FILL_MS) return { ok: false, ip, reason: 'too-fast' };
  if (elapsed > MAX_FILL_MS) return { ok: false, ip, reason: 'stale-form' };

  const email = (input.email || '').trim().toLowerCase();
  const badEmail = email ? emailReason(email) : null;
  if (badEmail) return { ok: false, ip, reason: badEmail };

  const badContent = contentReason(
    (input.name || '').trim(),
    (input.texts || []).map((t) => (t || '').trim()).filter(Boolean),
  );
  if (badContent) return { ok: false, ip, reason: badContent };

  if (hitLimit(ipHits, ip, IP_WINDOW_MS, IP_MAX, now)) {
    return { ok: false, ip, reason: 'ip-rate-limit', rateLimited: true };
  }
  if (hitLimit(ipDailyHits, ip, IP_DAY_WINDOW_MS, IP_DAY_MAX, now)) {
    return { ok: false, ip, reason: 'ip-daily-limit', rateLimited: true };
  }
  if (email && hitLimit(emailHits, email, EMAIL_WINDOW_MS, EMAIL_MAX, now)) {
    return { ok: false, ip, reason: 'email-rate-limit', rateLimited: true };
  }
  globalHits = globalHits.filter((t) => now - t < GLOBAL_WINDOW_MS);
  if (globalHits.length >= GLOBAL_MAX) {
    return { ok: false, ip, reason: 'global-rate-limit', rateLimited: true };
  }
  globalHits.push(now);

  return { ok: true, ip };
}

export function logBlocked(source: string, result: SpamCheckResult, email?: string): void {
  console.warn(`[spam-guard] ${source} bloccato: ${result.reason} ip=${result.ip} email=${email || '-'}`);
}
