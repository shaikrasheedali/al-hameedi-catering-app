import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearRateLimits,
  peekRateLimit,
  rateLimit,
  rateLimitRules,
  rateLimitStoreSize,
  resetRateLimit,
} from "@/lib/rate-limit";

const RULE = { limit: 3, windowMs: 10_000 };
const ENV_KEYS = [
  "RATE_LIMIT_DISABLED",
  "RATE_LIMIT_LOGIN_FAILURES",
  "RATE_LIMIT_LOGIN_WINDOW_MS",
  "RATE_LIMIT_LOGIN_ATTEMPTS",
  "RATE_LIMIT_LOGIN_ATTEMPTS_WINDOW_MS",
  "RATE_LIMIT_ENQUIRY_MAX",
  "RATE_LIMIT_ENQUIRY_WINDOW_MS",
  "RATE_LIMIT_UPLOAD_MAX",
  "RATE_LIMIT_UPLOAD_WINDOW_MS",
  "RATE_LIMIT_CLIENT_LOG_MAX",
  "RATE_LIMIT_CLIENT_LOG_WINDOW_MS",
];
const savedEnv = new Map<string, string | undefined>();

beforeEach(() => {
  clearRateLimits();
  for (const key of ENV_KEYS) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(() => {
  clearRateLimits();
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("sliding-window rate limiter", () => {
  it("reports empty state without consuming quota", () => {
    const state = peekRateLimit("key", RULE, 1_000);
    expect(state).toMatchObject({
      allowed: true,
      limit: 3,
      remaining: 3,
      used: 0,
      resetAt: 11_000,
      retryAfterSeconds: 10,
    });
    expect(rateLimitStoreSize()).toBe(0);
  });

  it("allows requests up to the limit and blocks the next one", () => {
    const t = 1_000;
    expect(rateLimit("key", RULE, t)).toMatchObject({ allowed: true, remaining: 2, used: 1 });
    expect(rateLimit("key", RULE, t + 1)).toMatchObject({ allowed: true, remaining: 1, used: 2 });
    expect(rateLimit("key", RULE, t + 2)).toMatchObject({ allowed: true, remaining: 0, used: 3 });
    const blocked = rateLimit("key", RULE, t + 3);
    expect(blocked).toMatchObject({ allowed: false, remaining: 0, used: 3 });
    expect(blocked.retryAfterSeconds).toBe(10);
    expect(rateLimitStoreSize()).toBe(1);
    expect(peekRateLimit("key", RULE, t + 4).allowed).toBe(false);
  });

  it("prunes expired entries as the window slides", () => {
    expect(rateLimit("key", RULE, 1_000).allowed).toBe(true);
    expect(rateLimit("key", RULE, 5_000).allowed).toBe(true);
    expect(rateLimit("key", RULE, 9_500).allowed).toBe(true);
    expect(rateLimit("key", RULE, 10_000).allowed).toBe(false); // 1000 still within 10000 window
    expect(rateLimit("key", RULE, 11_001).allowed).toBe(true); // first entry expired
    expect(rateLimit("key", RULE, 15_001).allowed).toBe(true); // second entry expired
    expect(rateLimit("key", RULE, 15_002).allowed).toBe(false); // 9500 + 10000 = 19500 still active
    expect(rateLimit("key", RULE, 19_501).allowed).toBe(true);
  });

  it("tracks separate keys independently and resets single keys", () => {
    rateLimit("a", RULE, 100);
    rateLimit("b", RULE, 100);
    expect(rateLimitStoreSize()).toBe(2);
    resetRateLimit("a");
    expect(rateLimitStoreSize()).toBe(1);
    expect(peekRateLimit("a", RULE, 100).used).toBe(0);
    expect(peekRateLimit("b", RULE, 100).used).toBe(1);
    resetRateLimit("missing");
    clearRateLimits();
    expect(rateLimitStoreSize()).toBe(0);
  });

  it("can be disabled through RATE_LIMIT_DISABLED", () => {
    process.env.RATE_LIMIT_DISABLED = "true";
    for (let index = 0; index < 10; index++) {
      expect(rateLimit("key", RULE, 100).allowed).toBe(true);
    }
    expect(rateLimitStoreSize()).toBe(0);
    process.env.RATE_LIMIT_DISABLED = "1";
    expect(rateLimit("key", { limit: 1, windowMs: 1_000 }, 100)).toMatchObject({ allowed: true, remaining: 1 });
    process.env.RATE_LIMIT_DISABLED = "0";
    expect(rateLimit("key", { limit: 1, windowMs: 1_000 }, 100).allowed).toBe(true);
    expect(rateLimit("key", { limit: 1, windowMs: 1_000 }, 100).allowed).toBe(false);
  });

  it("evicts the oldest key when the tracked key cap is exceeded", () => {
    const now = Date.now();
    const rule = { limit: 5, windowMs: 60_000 };
    for (let index = 0; index < 10_002; index++) {
      rateLimit(`bulk-${index}`, rule, now);
    }
    expect(rateLimitStoreSize()).toBeLessThanOrEqual(10_000);
  });
});

describe("rateLimitRules", () => {
  it("uses production defaults when no environment overrides are set", () => {
    expect(rateLimitRules.loginFailures()).toEqual({ limit: 8, windowMs: 600_000 });
    expect(rateLimitRules.loginAttempts()).toEqual({ limit: 60, windowMs: 300_000 });
    expect(rateLimitRules.enquiries()).toEqual({ limit: 30, windowMs: 600_000 });
    expect(rateLimitRules.uploads()).toEqual({ limit: 30, windowMs: 600_000 });
    expect(rateLimitRules.clientLogs()).toEqual({ limit: 40, windowMs: 60_000 });
  });

  it("honours environment overrides and ignores invalid values", () => {
    process.env.RATE_LIMIT_LOGIN_FAILURES = "4";
    process.env.RATE_LIMIT_LOGIN_WINDOW_MS = "1234";
    process.env.RATE_LIMIT_LOGIN_ATTEMPTS = "0";
    process.env.RATE_LIMIT_LOGIN_ATTEMPTS_WINDOW_MS = "nope";
    process.env.RATE_LIMIT_ENQUIRY_MAX = "7";
    process.env.RATE_LIMIT_ENQUIRY_WINDOW_MS = "999";
    process.env.RATE_LIMIT_UPLOAD_MAX = "2";
    process.env.RATE_LIMIT_UPLOAD_WINDOW_MS = "-5";
    process.env.RATE_LIMIT_CLIENT_LOG_MAX = "11.9";
    process.env.RATE_LIMIT_CLIENT_LOG_WINDOW_MS = "3000";

    expect(rateLimitRules.loginFailures()).toEqual({ limit: 4, windowMs: 1234 });
    expect(rateLimitRules.loginAttempts()).toEqual({ limit: 60, windowMs: 300_000 });
    expect(rateLimitRules.enquiries()).toEqual({ limit: 7, windowMs: 999 });
    expect(rateLimitRules.uploads()).toEqual({ limit: 2, windowMs: 600_000 });
    expect(rateLimitRules.clientLogs()).toEqual({ limit: 11, windowMs: 3000 });
  });
});
