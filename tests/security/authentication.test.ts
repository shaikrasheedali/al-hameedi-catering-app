import { compare } from "bcryptjs";
import { SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { GET as backupGET } from "@/app/api/staff/backup/route";
import { GET as dataGET } from "@/app/api/staff/data/route";
import { DELETE as manageDELETE, PATCH as managePATCH, POST as managePOST } from "@/app/api/staff/manage/route";
import { POST as autoPrepPOST } from "@/app/api/staff/auto-prep/route";
import { POST as convertPOST } from "@/app/api/staff/convert-enquiry/route";
import { POST as uploadPOST } from "@/app/api/staff/upload/route";
import { ensureSeeded } from "@/db/seed";
import {
  STAFF_COOKIE_MAX_AGE_SECONDS,
  createStaffToken,
  getStaffSession,
  staffCookie,
} from "@/lib/auth";
import { clearRateLimits } from "@/lib/rate-limit";
import {
  authenticateAsStaff,
  buildRequest,
  extractStaffCookie,
  jsonRequest,
  readJsonBody,
  signOutTestStaff,
  uniqueIp,
} from "../helpers/api";
import { cleanupTestData, closePool, countRows, sql } from "../helpers/db";
import { clearTestCookies, setTestCookie } from "../shims/next-headers";

const ENV_KEYS = [
  "RATE_LIMIT_LOGIN_FAILURES",
  "RATE_LIMIT_LOGIN_WINDOW_MS",
  "RATE_LIMIT_LOGIN_ATTEMPTS",
  "RATE_LIMIT_LOGIN_ATTEMPTS_WINDOW_MS",
] as const;
const originalEnv: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

const encoder = new TextEncoder();
const secretKey = () => encoder.encode(process.env.AUTH_SECRET as string);

function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
}

async function signWith(
  claims: Record<string, unknown>,
  options: { alg?: string; key?: Uint8Array; sub?: string | number | null; expireIn?: number | string } = {},
) {
  const builder = new SignJWT(claims)
    .setProtectedHeader({ alg: options.alg ?? "HS256" })
    .setIssuedAt();
  if (options.sub !== undefined && options.sub !== null) builder.setSubject(String(options.sub));
  if (options.expireIn !== undefined) builder.setExpirationTime(options.expireIn);
  return builder.sign(options.key ?? secretKey());
}

async function tokenVariants() {
  const expired = await signWith(
    { username: "founder", name: "Founder" },
    { sub: "1", expireIn: Math.floor(Date.now() / 1000) - 60 },
  );
  const foreign = await signWith(
    { username: "founder", name: "Founder" },
    { sub: "1", expireIn: "1h", key: encoder.encode("attacker-controlled-secret-key-000000000000") },
  );
  const valid = await createStaffToken({ sub: "1", username: "founder", name: "Founder" });
  const hs512 = await signWith(
    { username: "founder", name: "Founder" },
    { sub: "1", expireIn: "1h", alg: "HS512" },
  );
  const noneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const nonePayload = Buffer.from(
    JSON.stringify({
      sub: "1",
      username: "founder",
      name: "Founder",
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url");
  const unsigned = `${noneHeader}.${nonePayload}.`;
  const tampered = `${valid.slice(0, -3)}${valid.endsWith("aaa") ? "bbb" : "aaa"}`;
  return { valid, expired, foreign, hs512, unsigned, tampered };
}

beforeAll(async () => {
  await ensureSeeded();
  await cleanupTestData();
});

beforeEach(() => {
  clearTestCookies();
  clearRateLimits();
});

afterEach(() => {
  clearTestCookies();
  clearRateLimits();
  signOutTestStaff();
  restoreEnv();
});

afterAll(async () => {
  clearTestCookies();
  await cleanupTestData();
  await closePool();
});

describe("JWT verification hardening", () => {
  it("rejects algorithm confusion (HS512, alg=none) even with the real secret", async () => {
    const variants = await tokenVariants();
    for (const token of [variants.hs512, variants.unsigned, variants.tampered, variants.foreign, variants.expired]) {
      setTestCookie(staffCookie, token);
      await expect(getStaffSession()).resolves.toBeNull();
    }
  });

  it("accepts only the pinned HS256 token and rejects malformed or non-string claims", async () => {
    const variants = await tokenVariants();
    setTestCookie(staffCookie, variants.valid);
    await expect(getStaffSession()).resolves.toEqual({ sub: "1", username: "founder", name: "Founder" });

    const badClaims = [
      { username: "founder", name: "Founder" }, // missing sub
      { username: 123, name: "Founder" }, // non-string username
      { username: "founder", name: ["Founder"] }, // non-string name
      { username: "", name: "Founder" }, // empty username is still string but sub must exist
    ];
    for (const [index, claims] of badClaims.entries()) {
      const token = await signWith(claims, { sub: index === 0 ? undefined : "1", expireIn: "1h" });
      setTestCookie(staffCookie, token);
      await expect(getStaffSession()).resolves.toBeNull();
    }

    // Numeric subject claim must be rejected as non-string.
    const numericSub = await new SignJWT({ username: "founder", name: "Founder" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("1")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(secretKey());
    const [header, payload, signature] = numericSub.split(".");
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    decoded.sub = 1;
    const reEncoded = `${header}.${Buffer.from(JSON.stringify(decoded)).toString("base64url")}.${signature}`;
    setTestCookie(staffCookie, reEncoded);
    await expect(getStaffSession()).resolves.toBeNull();
  });
});

describe("forged cookies are rejected by every staff endpoint", () => {
  function buildStaffCalls() {
    return [
      { name: "GET /api/staff/data", invoke: () => dataGET(buildRequest("/api/staff/data")) },
      { name: "GET /api/staff/backup", invoke: () => backupGET(buildRequest("/api/staff/backup")) },
      {
        name: "POST /api/staff/auto-prep",
        invoke: () => autoPrepPOST(jsonRequest("/api/staff/auto-prep", {}, { ip: uniqueIp() })),
      },
      {
        name: "POST /api/staff/convert-enquiry",
        invoke: () => convertPOST(jsonRequest("/api/staff/convert-enquiry", { enquiryId: 1 }, { ip: uniqueIp() })),
      },
      {
        name: "POST /api/staff/manage",
        invoke: () =>
          managePOST(
            jsonRequest(
              "/api/staff/manage",
              { resource: "vendors", data: { name: "__T__ forged vendor", category: "X", phone: "1", whatsapp: "1" } },
              { ip: uniqueIp() },
            ),
          ),
      },
      {
        name: "PATCH /api/staff/manage",
        invoke: () =>
          managePATCH(
            jsonRequest(
              "/api/staff/manage",
              { resource: "vendors", id: 1, data: { notes: "hacked" } },
              { method: "PATCH", ip: uniqueIp() },
            ),
          ),
      },
      {
        name: "DELETE /api/staff/manage",
        invoke: () =>
          manageDELETE(
            jsonRequest("/api/staff/manage", { resource: "vendors", id: 1 }, { method: "DELETE", ip: uniqueIp() }),
          ),
      },
      {
        name: "POST /api/staff/upload",
        invoke: () => uploadPOST(buildRequest("/api/staff/upload", { method: "POST", ip: uniqueIp() })),
      },
    ];
  }

  it("returns 401 without any cookie and creates no records", async () => {
    await cleanupTestData();
    const before = {
      dishes: await countRows("dishes"),
      vendors: await countRows("vendors"),
      events: await countRows("events"),
      planning: await countRows("planning_items"),
    };
    for (const call of buildStaffCalls()) {
      const response = await call.invoke();
      expect(response.status, call.name).toBe(401);
      expect(response.headers.get("cache-control"), call.name).toBe("no-store");
      expect(response.headers.get("x-request-id"), call.name).toBeTruthy();
      const body = await readJsonBody(response);
      expect(body, call.name).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
    }
    expect(await countRows("dishes")).toBe(before.dishes);
    expect(await countRows("vendors")).toBe(before.vendors);
    expect(await countRows("events")).toBe(before.events);
    expect(await countRows("planning_items")).toBe(before.planning);
  });

  it("returns 401 for tampered, expired, foreign-signed, HS512 and alg=none tokens on every endpoint", async () => {
    const variants = await tokenVariants();
    const badTokens = [
      ["tampered", variants.tampered],
      ["expired", variants.expired],
      ["foreign", variants.foreign],
      ["hs512", variants.hs512],
      ["alg-none", variants.unsigned],
      ["garbage", "not-a-jwt"],
    ] as const;
    for (const [label, token] of badTokens) {
      setTestCookie(staffCookie, token);
      for (const call of buildStaffCalls()) {
        const response = await call.invoke();
        expect(response.status, `${label} ${call.name}`).toBe(401);
        const body = await readJsonBody(response);
        expect(body.code, `${label} ${call.name}`).toBe("UNAUTHORIZED");
      }
    }
    // Sanity check: the genuine token still works on a read endpoint.
    setTestCookie(staffCookie, variants.valid);
    const ok = await dataGET(buildRequest("/api/staff/data"));
    expect(ok.status).toBe(200);
  });
});

describe("login hardening", () => {
  it("stores bcrypt hashes with adequate cost and never exposes them", async () => {
    const [founder] = await sql<{ password_hash: string }>(
      "SELECT password_hash FROM staff_users WHERE username = 'founder'",
    );
    expect(founder).toBeTruthy();
    expect(founder.password_hash).toMatch(/^\$2[aby]\$\d{2}\$/);
    const cost = Number(founder.password_hash.split("$")[2]);
    expect(cost).toBeGreaterThanOrEqual(10);
    expect(founder.password_hash).not.toContain("hameedi2026");
    await expect(compare("hameedi2026", founder.password_hash)).resolves.toBe(true);

    const response = await loginPOST(
      jsonRequest("/api/auth/login", { username: " Founder ", password: "hameedi2026" }, { ip: uniqueIp() }),
    );
    expect(response.status).toBe(200);
    const bodyText = await response.text();
    expect(bodyText).not.toMatch(/\$2[aby]\$/);
    expect(bodyText).not.toMatch(/password/i);
    expect(JSON.parse(bodyText)).toEqual({ user: { name: expect.any(String), username: "founder" } });

    const token = extractStaffCookie(response) as string;
    expect(token).toBeTruthy();
    setTestCookie(staffCookie, token);
    expect(await getStaffSession()).toMatchObject({ username: "founder" });
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Path=\//i);
    expect(setCookie).toContain(`Max-Age=${STAFF_COOKIE_MAX_AGE_SECONDS}`);
    expect(setCookie).not.toMatch(/Secure/i);
  });

  it("never leaks password hashes or secrets from staff data and backup endpoints", async () => {
    await authenticateAsStaff();
    const dataText = await (await dataGET(buildRequest("/api/staff/data"))).text();
    expect(dataText).not.toMatch(/\$2[aby]\$/);
    expect(dataText).not.toMatch(/password_hash|passwordHash/i);
    expect(dataText).not.toContain("hameedi2026");
    expect(dataText).not.toContain(process.env.AUTH_SECRET as string);

    const backupResponse = await backupGET(buildRequest("/api/staff/backup"));
    expect(backupResponse.status).toBe(200);
    expect(backupResponse.headers.get("cache-control")).toBe("private, no-store");
    const backupText = await backupResponse.text();
    expect(backupText).not.toMatch(/\$2[aby]\$/);
    expect(backupText).not.toMatch(/password_hash|passwordHash/i);
    expect(backupText).not.toContain("hameedi2026");
    expect(backupText).not.toContain(process.env.AUTH_SECRET as string);
    if (process.env.DATABASE_URL) expect(backupText).not.toContain(process.env.DATABASE_URL);
    const backup = JSON.parse(backupText) as { staffUsers: Record<string, unknown>[] };
    expect(backup.staffUsers.length).toBeGreaterThan(0);
    for (const user of backup.staffUsers) {
      expect(Object.keys(user).sort()).toEqual(["createdAt", "displayName", "id", "username"]);
    }
  });

  it("gives identical generic failures for unknown users and bad passwords without setting cookies", async () => {
    const badPassword = await loginPOST(
      jsonRequest("/api/auth/login", { username: "founder", password: "definitely-wrong" }, { ip: uniqueIp() }),
    );
    const unknownUser = await loginPOST(
      jsonRequest("/api/auth/login", { username: "no-such-staff-user", password: "definitely-wrong" }, { ip: uniqueIp() }),
    );
    for (const response of [badPassword, unknownUser]) {
      expect(response.status).toBe(401);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({
        error: "Username or password is incorrect",
        code: "UNAUTHORIZED",
      });
    }
  });

  it("performs a bcrypt comparison even for unknown users (timing equalisation)", async () => {
    const sample = async (username: string) => {
      const samples: number[] = [];
      for (let index = 0; index < 3; index++) {
        const started = performance.now();
        const response = await loginPOST(
          jsonRequest("/api/auth/login", { username, password: "wrong-password-timing" }, { ip: uniqueIp() }),
        );
        samples.push(performance.now() - started);
        expect(response.status).toBe(401);
      }
      samples.sort((a, b) => a - b);
      return samples[1];
    };
    const existingMedian = await sample("founder");
    const unknownMedian = await sample("timing-probe-user-does-not-exist");
    // Both paths must pay for a cost-10 bcrypt comparison.
    expect(existingMedian).toBeGreaterThan(10);
    expect(unknownMedian).toBeGreaterThan(10);
    const ratio = unknownMedian / existingMedian;
    expect(ratio).toBeGreaterThan(0.4);
    expect(ratio).toBeLessThan(2.5);
  });

  it("shares the failure bucket across username casing/whitespace variants and locks before password check", async () => {
    process.env.RATE_LIMIT_LOGIN_FAILURES = "2";
    process.env.RATE_LIMIT_LOGIN_ATTEMPTS = "100";
    const ip = uniqueIp();
    const fail = (username: string, password: string) =>
      loginPOST(jsonRequest("/api/auth/login", { username, password }, { ip }));

    expect((await fail("Founder", "wrong-1")).status).toBe(401);
    expect((await fail(" FOUNDER ", "wrong-2")).status).toBe(401);

    // Even the correct credentials are rejected while the bucket is locked.
    const locked = await fail(" founder ", "hameedi2026");
    expect(locked.status).toBe(429);
    expect(Number(locked.headers.get("retry-after"))).toBeGreaterThan(0);
    const body = await locked.json();
    expect(body.code).toBe("RATE_LIMITED");
    expect(body.details.retryAfterSeconds).toBeGreaterThan(0);

    // Another username from the same IP is unaffected by the failure bucket.
    expect((await fail("other-user", "wrong")).status).toBe(401);
  });

  it("clears the failure counter after a successful sign-in", async () => {
    process.env.RATE_LIMIT_LOGIN_FAILURES = "2";
    process.env.RATE_LIMIT_LOGIN_ATTEMPTS = "100";
    const ip = uniqueIp();
    const attempt = (username: string, password: string) =>
      loginPOST(jsonRequest("/api/auth/login", { username, password }, { ip }));

    // One failure is recorded, then a successful sign-in clears the bucket.
    expect((await attempt("founder", "wrong")).status).toBe(401);
    const success = await attempt("founder", "hameedi2026");
    expect(success.status).toBe(200);
    // After the reset, a full two-failure budget is available again.
    expect((await attempt("founder", "wrong")).status).toBe(401);
    expect((await attempt("founder", "wrong")).status).toBe(401);
    expect((await attempt("founder", "wrong")).status).toBe(429);
  });

  it("enforces the per-IP total attempt budget even with valid credentials", async () => {
    process.env.RATE_LIMIT_LOGIN_ATTEMPTS = "2";
    process.env.RATE_LIMIT_LOGIN_FAILURES = "100";
    const ip = uniqueIp();
    const attempt = () =>
      loginPOST(jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip }));
    expect((await attempt()).status).toBe(200);
    expect((await attempt()).status).toBe(200);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });

  it("clears the staff cookie on logout with a hardened expiry header", async () => {
    const login = await loginPOST(
      jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip: uniqueIp() }),
    );
    const token = extractStaffCookie(login) as string;
    setTestCookie(staffCookie, token);

    const logout = await logoutPOST(buildRequest("/api/auth/logout", { method: "POST", ip: uniqueIp() }));
    expect(logout.status).toBe(200);
    expect(await logout.json()).toEqual({ ok: true });
    const header = logout.headers.get("set-cookie") ?? "";
    expect(header).toContain(`${staffCookie}=;`);
    expect(header).toMatch(/Expires=Thu, 01 Jan 1970 00:00:00 GMT/i);
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=lax/i);
    expect(header).toMatch(/Path=\//i);
    expect(logout.headers.get("cache-control")).toBe("no-store");
  });
});
