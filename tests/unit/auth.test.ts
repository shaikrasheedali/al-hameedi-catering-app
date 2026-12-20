import { SignJWT } from "jose";
import { afterEach, describe, expect, it } from "vitest";
import {
  STAFF_COOKIE_MAX_AGE_SECONDS,
  createStaffToken,
  getStaffSession,
  requireStaff,
  staffCookie,
} from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { clearTestCookies, setTestCookie } from "../shims/next-headers";

const originalSecret = process.env.AUTH_SECRET;
const originalDatabaseUrl = process.env.DATABASE_URL;

afterEach(() => {
  clearTestCookies();
  if (originalSecret === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = originalSecret;
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
});

describe("staff authentication tokens", () => {
  it("uses a 12 hour cookie lifetime and a stable cookie name", () => {
    expect(STAFF_COOKIE_MAX_AGE_SECONDS).toBe(43_200);
    expect(staffCookie).toBe("al_hameedi_staff");
  });

  it("creates a verifiable HS256 JWT with staff claims", async () => {
    const token = await createStaffToken({ sub: "7", username: "founder", name: "Founder" });
    const parts = token.split(".");
    expect(parts).toHaveLength(3);
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as { alg: string };
    expect(header.alg).toBe("HS256");
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>;
    expect(payload).toMatchObject({ sub: "7", username: "founder", name: "Founder" });
    expect(typeof payload.iat).toBe("number");
    expect(typeof payload.exp).toBe("number");
    expect((payload.exp as number) - (payload.iat as number)).toBe(12 * 60 * 60);
  });

  it("returns null when no cookie is present", async () => {
    await expect(getStaffSession()).resolves.toBeNull();
  });

  it("reads and verifies the session from the staff cookie", async () => {
    const token = await createStaffToken({ sub: "1", username: "founder", name: "Founder" });
    setTestCookie(staffCookie, token);
    await expect(getStaffSession()).resolves.toEqual({ sub: "1", username: "founder", name: "Founder" });
    await expect(requireStaff()).resolves.toEqual({ sub: "1", username: "founder", name: "Founder" });
  });

  it("rejects tampered, expired, malformed and wrong-secret tokens", async () => {
    const valid = await createStaffToken({ sub: "1", username: "founder", name: "Founder" });
    setTestCookie(staffCookie, `${valid}tampered`);
    await expect(getStaffSession()).resolves.toBeNull();

    setTestCookie(staffCookie, "not-a-jwt");
    await expect(getStaffSession()).resolves.toBeNull();

    const secret = new TextEncoder().encode(process.env.AUTH_SECRET as string);
    const expired = await new SignJWT({ username: "founder", name: "Founder" })
      .setSubject("1")
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 1000)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(secret);
    setTestCookie(staffCookie, expired);
    await expect(getStaffSession()).resolves.toBeNull();

    const otherSecret = new TextEncoder().encode("a-completely-different-secret-value-000000");
    const foreign = await new SignJWT({ username: "founder", name: "Founder" })
      .setSubject("1")
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(otherSecret);
    setTestCookie(staffCookie, foreign);
    await expect(getStaffSession()).resolves.toBeNull();
  });

  it("rejects tokens with missing or invalid claims", async () => {
    const secret = new TextEncoder().encode(process.env.AUTH_SECRET as string);
    const sign = (claims: Record<string, unknown>, withSub: boolean) => {
      const builder = new SignJWT(claims)
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("1h");
      return (withSub ? builder.setSubject("1") : builder).sign(secret);
    };

    // Missing subject claim.
    setTestCookie(staffCookie, await sign({ username: "founder", name: "Founder" }, false));
    await expect(getStaffSession()).resolves.toBeNull();

    // Non-string username claim.
    setTestCookie(staffCookie, await sign({ username: 123, name: "Founder" }, true));
    await expect(getStaffSession()).resolves.toBeNull();

    // Non-string name claim.
    setTestCookie(staffCookie, await sign({ username: "founder", name: null }, true));
    await expect(getStaffSession()).resolves.toBeNull();
  });

  it("requireStaff throws a 401 AppError for missing or invalid sessions", async () => {
    await expect(requireStaff()).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    setTestCookie(staffCookie, "bad-token");
    const error = await requireStaff().then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).status).toBe(401);
  });

  it("falls back to DATABASE_URL when AUTH_SECRET is not configured", async () => {
    delete process.env.AUTH_SECRET;
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
    const token = await createStaffToken({ sub: "2", username: "founder", name: "Founder" });
    setTestCookie(staffCookie, token);
    await expect(getStaffSession()).resolves.toEqual({ sub: "2", username: "founder", name: "Founder" });
  });

  it("fails token creation and rejects sessions when no signing secret exists", async () => {
    delete process.env.AUTH_SECRET;
    delete process.env.DATABASE_URL;
    await expect(createStaffToken({ sub: "1", username: "founder", name: "Founder" })).rejects.toThrow(
      "AUTH_SECRET or DATABASE_URL is required",
    );
    setTestCookie(staffCookie, "any-token");
    await expect(getStaffSession()).resolves.toBeNull();
  });
});
