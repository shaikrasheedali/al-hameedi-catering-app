import { compare } from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { staffUsers } from "@/db/schema";
import { enforceRateLimit, jsonNoStore, readJson, throwRateLimited, withApi } from "@/lib/api";
import { createStaffToken, staffCookie, STAFF_COOKIE_MAX_AGE_SECONDS } from "@/lib/auth";
import { unauthorized } from "@/lib/errors";
import { audit } from "@/lib/logger";
import { peekRateLimit, rateLimit, rateLimitRules, resetRateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";

/**
 * Constant-cost bcrypt hash used when a username does not exist so that
 * response timing does not reveal whether an account is registered.
 */
const DUMMY_PASSWORD_HASH = "$2b$10$D31FoLL4zpprIsdecqzGmefSbc86IMoP7ZJYqoYySNdYka4t5uL9K";

export const POST = withApi(
  "POST /api/auth/login",
  async (request, { log, ip }) => {
    enforceRateLimit(`login-attempts:${ip}`, rateLimitRules.loginAttempts(), log);

    const input = await readJson(request, loginSchema, { message: "Enter your username and password." });
    const username = input.username.trim().toLowerCase();
    const failureKey = `login-failures:${ip}:${username}`;
    const failureRule = rateLimitRules.loginFailures();
    const failureState = peekRateLimit(failureKey, failureRule);
    if (!failureState.allowed) {
      throwRateLimited(failureState.retryAfterSeconds, log, { bucket: "login-failures" });
    }

    await ensureSeeded();
    const [user] = await db.select().from(staffUsers).where(eq(staffUsers.username, username)).limit(1);
    const passwordMatches = await compare(input.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !passwordMatches) {
      const failure = rateLimit(failureKey, failureRule);
      log.warn("auth.login.failed", {
        username,
        reason: user ? "bad_password" : "unknown_user",
        failures: failure.used,
        remaining: failure.remaining,
      });
      audit(log, "auth.login.failed", { username, reason: user ? "bad_password" : "unknown_user" });
      throw unauthorized("Username or password is incorrect");
    }

    resetRateLimit(failureKey);
    const token = await createStaffToken({ sub: String(user.id), username: user.username, name: user.displayName });
    const response = jsonNoStore({ user: { name: user.displayName, username: user.username } });
    response.cookies.set(staffCookie, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: STAFF_COOKIE_MAX_AGE_SECONDS,
      path: "/",
    });
    audit(log, "auth.login", { userId: user.id, username: user.username });
    return response;
  },
  { fallbackMessage: "Sign in is temporarily unavailable" },
);
