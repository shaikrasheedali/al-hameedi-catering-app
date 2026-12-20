/**
 * In-memory sliding-window rate limiter used to protect authentication,
 * enquiry submission, uploads and client-side log ingestion from abuse.
 *
 * State lives on `globalThis` so it survives Next.js hot reloads in development.
 */

export type RateLimitRule = { limit: number; windowMs: number };
export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  used: number;
  resetAt: number;
  retryAfterSeconds: number;
};

type Bucket = number[];

const globalForRateLimit = globalThis as typeof globalThis & { __alHameediRateLimit?: Map<string, Bucket> };
const MAX_TRACKED_KEYS = 10_000;

function store(): Map<string, Bucket> {
  if (!globalForRateLimit.__alHameediRateLimit) globalForRateLimit.__alHameediRateLimit = new Map();
  return globalForRateLimit.__alHameediRateLimit;
}

function prune(entries: Bucket, now: number, windowMs: number): Bucket {
  return entries.filter((timestamp) => timestamp > now - windowMs);
}

function evictIfNeeded(map: Map<string, Bucket>): void {
  if (map.size <= MAX_TRACKED_KEYS) return;
  const oldest = map.keys().next().value;
  if (oldest !== undefined) map.delete(oldest);
}

/** Read the current state for a key without consuming quota. */
export function peekRateLimit(key: string, rule: RateLimitRule, now: number = Date.now()): RateLimitResult {
  const entries = prune(store().get(key) ?? [], now, rule.windowMs);
  const used = entries.length;
  const resetAt = used ? entries[0] + rule.windowMs : now + rule.windowMs;
  return {
    allowed: used < rule.limit,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - used),
    used,
    resetAt,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
  };
}

/** Consume one unit of quota for a key. Returns whether the request is allowed. */
export function rateLimit(key: string, rule: RateLimitRule, now: number = Date.now()): RateLimitResult {
  if (process.env.RATE_LIMIT_DISABLED === "1" || process.env.RATE_LIMIT_DISABLED === "true") {
    return { allowed: true, limit: rule.limit, remaining: rule.limit, used: 0, resetAt: now + rule.windowMs, retryAfterSeconds: 0 };
  }
  const map = store();
  const entries = prune(map.get(key) ?? [], now, rule.windowMs);
  const allowed = entries.length < rule.limit;
  if (allowed) entries.push(now);
  map.delete(key);
  map.set(key, entries);
  evictIfNeeded(map);
  const used = entries.length;
  const resetAt = used ? entries[0] + rule.windowMs : now + rule.windowMs;
  return {
    allowed,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - used),
    used,
    resetAt,
    retryAfterSeconds: allowed ? Math.max(1, Math.ceil((resetAt - now) / 1000)) : Math.max(1, Math.ceil((resetAt - now) / 1000)),
  };
}

/** Remove a key (for example after a successful sign-in clears failed attempts). */
export function resetRateLimit(key: string): void {
  store().delete(key);
}

/** Clear all tracked buckets (used by tests). */
export function clearRateLimits(): void {
  store().clear();
}

export function rateLimitStoreSize(): number {
  return store().size;
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/** Central rate-limit rules. Limits can be tuned through environment variables. */
export const rateLimitRules = {
  loginFailures: (): RateLimitRule => ({
    limit: positiveInt(process.env.RATE_LIMIT_LOGIN_FAILURES, 8),
    windowMs: positiveInt(process.env.RATE_LIMIT_LOGIN_WINDOW_MS, 10 * 60 * 1000),
  }),
  loginAttempts: (): RateLimitRule => ({
    limit: positiveInt(process.env.RATE_LIMIT_LOGIN_ATTEMPTS, 60),
    windowMs: positiveInt(process.env.RATE_LIMIT_LOGIN_ATTEMPTS_WINDOW_MS, 5 * 60 * 1000),
  }),
  enquiries: (): RateLimitRule => ({
    limit: positiveInt(process.env.RATE_LIMIT_ENQUIRY_MAX, 30),
    windowMs: positiveInt(process.env.RATE_LIMIT_ENQUIRY_WINDOW_MS, 10 * 60 * 1000),
  }),
  uploads: (): RateLimitRule => ({
    limit: positiveInt(process.env.RATE_LIMIT_UPLOAD_MAX, 30),
    windowMs: positiveInt(process.env.RATE_LIMIT_UPLOAD_WINDOW_MS, 10 * 60 * 1000),
  }),
  clientLogs: (): RateLimitRule => ({
    limit: positiveInt(process.env.RATE_LIMIT_CLIENT_LOG_MAX, 40),
    windowMs: positiveInt(process.env.RATE_LIMIT_CLIENT_LOG_WINDOW_MS, 60 * 1000),
  }),
};
