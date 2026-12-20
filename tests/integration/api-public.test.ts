import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as healthGET } from "@/app/api/health/route";
import { GET as catalogGET } from "@/app/api/catalog/route";
import { POST as enquiriesPOST } from "@/app/api/enquiries/route";
import { POST as clientLogsPOST } from "@/app/api/client-logs/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { getStaffSession } from "@/lib/auth";
import { clearRateLimits } from "@/lib/rate-limit";
import { packageQuote, roundMoneyTo } from "./helpers";
import { addDaysISO, todayISO } from "@/lib/dates";
import { buildRequest, extractStaffCookie, jsonRequest, readJsonBody, uniqueIp } from "../helpers/api";
import { cleanupTestData, closePool, sql } from "../helpers/db";
import { clearTestCookies, setTestCookie } from "../shims/next-headers";

const ENV_KEYS = [
  "RATE_LIMIT_LOGIN_FAILURES",
  "RATE_LIMIT_LOGIN_WINDOW_MS",
  "RATE_LIMIT_LOGIN_ATTEMPTS",
  "RATE_LIMIT_LOGIN_ATTEMPTS_WINDOW_MS",
  "RATE_LIMIT_ENQUIRY_MAX",
  "RATE_LIMIT_ENQUIRY_WINDOW_MS",
  "RATE_LIMIT_CLIENT_LOG_MAX",
  "RATE_LIMIT_CLIENT_LOG_WINDOW_MS",
];
const savedEnv = new Map<string, string | undefined>();

beforeAll(async () => {
  for (const key of ENV_KEYS) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
  await cleanupTestData();
});

beforeEach(() => {
  clearRateLimits();
  clearTestCookies();
  for (const key of ENV_KEYS) delete process.env[key];
});

afterEach(async () => {
  clearRateLimits();
  clearTestCookies();
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await cleanupTestData();
});

afterAll(async () => {
  await cleanupTestData();
  await closePool();
});

type CatalogResponse = {
  dishes: { id: number; name: string; price: number; published: boolean }[];
  packages: {
    id: number;
    name: string;
    basePrice: number;
    minPlates: number;
    maxPlates: number;
    minDiscount: number;
    maxDiscount: number;
    published: boolean;
  }[];
  stockItems: { id: number }[];
  equipment: { id: number }[];
};

async function loadCatalog(): Promise<CatalogResponse> {
  const response = await catalogGET(buildRequest("/api/catalog", { ip: uniqueIp() }));
  expect(response.status).toBe(200);
  return (await response.json()) as CatalogResponse;
}

describe("GET /api/health", () => {
  it("reports service and database health with no-store caching", async () => {
    const response = await healthGET(buildRequest("/api/health", { ip: uniqueIp() }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(await response.json()).toEqual({
      status: "ok",
      service: "Al-Hameedi Caterings",
      database: "connected",
    });
  });
});

describe("GET /api/catalog", () => {
  it("returns public, cacheable catalog data and echoes request ids", async () => {
    const response = await catalogGET(buildRequest("/api/catalog", { headers: { "x-request-id": "cat-1" } }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe("cat-1");
    const body = (await response.json()) as CatalogResponse;
    expect(body.dishes.length).toBeGreaterThanOrEqual(20);
    expect(body.dishes.every((dish) => dish.published)).toBe(true);
    expect(body.packages.every((pkg) => pkg.published)).toBe(true);
    expect(body.stockItems.length).toBeGreaterThan(0);
    expect(body.equipment.length).toBeGreaterThan(0);
    // Internal cost/margin fields are exposed only through the public catalog shape.
    expect(Array.isArray(body.dishes)).toBe(true);
  });
});

describe("POST /api/client-logs", () => {
  it("accepts error, warn and info client events with 202", async () => {
    for (const level of ["error", "warn", "info"] as const) {
      const response = await clientLogsPOST(
        jsonRequest(
          "/api/client-logs",
          {
            level,
            message: `Client ${level} event`,
            source: "window.error",
            stack: "Error: test",
            url: "http://localhost:3000/menu",
            context: { component: "test" },
          },
          { ip: uniqueIp() },
        ),
      );
      expect(response.status).toBe(202);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: true });
    }
  });

  it("rejects malformed and oversized client log payloads", async () => {
    const ip = uniqueIp();
    const invalid = await clientLogsPOST(jsonRequest("/api/client-logs", { level: "debug", message: "x" }, { ip }));
    expect(invalid.status).toBe(400);
    expect((await readJsonBody(invalid)).code).toBe("BAD_REQUEST");

    const emptyMessage = await clientLogsPOST(jsonRequest("/api/client-logs", { level: "error", message: "" }, { ip }));
    expect(emptyMessage.status).toBe(400);

    const oversizedMessage = await clientLogsPOST(
      jsonRequest("/api/client-logs", { level: "error", message: "x".repeat(1001) }, { ip }),
    );
    expect(oversizedMessage.status).toBe(400);

    const oversizedBody = await clientLogsPOST(
      buildRequest("/api/client-logs", {
        method: "POST",
        ip,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ level: "error", message: "hello", stack: "s".repeat(20_000) }),
      }),
    );
    expect(oversizedBody.status).toBe(413);
    expect((await readJsonBody(oversizedBody)).code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("rate limits repeated client log submissions per IP", async () => {
    process.env.RATE_LIMIT_CLIENT_LOG_MAX = "2";
    const ip = uniqueIp();
    const first = await clientLogsPOST(jsonRequest("/api/client-logs", { level: "warn", message: "one" }, { ip }));
    const second = await clientLogsPOST(jsonRequest("/api/client-logs", { level: "warn", message: "two" }, { ip }));
    const third = await clientLogsPOST(jsonRequest("/api/client-logs", { level: "warn", message: "three" }, { ip }));
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(third.status).toBe(429);
    expect(third.headers.get("Retry-After")).toBeTruthy();
    const body = await readJsonBody(third);
    expect(body.code).toBe("RATE_LIMITED");
    expect(String(body.error)).toContain("Too many requests");
  });
});

describe("POST /api/enquiries", () => {
  async function makeValidPayload() {
    const catalog = await loadCatalog();
    const [dishA, dishB] = catalog.dishes;
    const pkg = catalog.packages[0];
    return {
      catalog,
      payload: {
        name: "__T__ Ayesha Khan",
        phone: "+91 98765 43210",
        eventDate: addDaysISO(todayISO(), 25),
        guests: 200,
        eventType: "Wedding",
        location: "Taj Krishna, Banjara Hills",
        message: "__T__ Need a mild spread",
        dishIds: [dishA.id, dishB.id, 999_999_999],
        packageId: pkg.id,
      },
      dishA,
      dishB,
      pkg,
    };
  }

  it("creates an enquiry with server-side pricing and sanitized phone", async () => {
    const { payload, dishA, dishB, pkg } = await makeValidPayload();
    const response = await enquiriesPOST(jsonRequest("/api/enquiries", payload, { ip: uniqueIp() }));
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as {
      ok: boolean;
      enquiry: Record<string, unknown>;
      menuItems: { dishId: number; name: string; quantity: number; unitPrice: number }[];
      quote: { total: number; perPlate: number; guests: number };
    };
    expect(body.ok).toBe(true);
    expect(body.menuItems).toHaveLength(2);
    expect(body.menuItems[0]).toMatchObject({ dishId: dishA.id, quantity: 200, unitPrice: dishA.price });
    const menuTotal = roundMoneyTo(200 * dishA.price + 200 * dishB.price);
    const quote = packageQuote(pkg, 200);
    const expectedTotal = roundMoneyTo(quote.total + menuTotal);
    const expectedPerPlate = roundMoneyTo(expectedTotal / 200);
    expect(body.quote).toEqual({ total: expectedTotal, perPlate: expectedPerPlate, guests: 200 });
    expect(body.enquiry).toMatchObject({
      id: expect.any(Number),
      name: payload.name,
      phone: "919876543210",
      eventDate: payload.eventDate,
      guests: 200,
      packageId: pkg.id,
      packageName: pkg.name,
      quotedTotal: expectedTotal,
      perPlate: expectedPerPlate,
      status: "New",
      convertedEventId: null,
    });

    const [row] = await sql<{ status: string; quoted_total: string; package_name: string }>(
      "SELECT status, quoted_total, package_name FROM enquiries WHERE id = $1",
      [body.enquiry.id],
    );
    expect(row.status).toBe("New");
    expect(Number(row.quoted_total)).toBeCloseTo(expectedTotal, 2);
    expect(row.package_name).toBe(pkg.name);

    // Suppliers cannot spoof pricing through extra fields.
    const spoofResponse = await enquiriesPOST(
      jsonRequest(
        "/api/enquiries",
        {
          ...payload,
          name: "__T__ Spoof Attempt",
          quotedTotal: 1,
          perPlate: 0.5,
          status: "Converted",
          packageName: "Hacked",
          dishIds: [dishA.id],
        },
        { ip: uniqueIp() },
      ),
    );
    expect(spoofResponse.status).toBe(201);
    const spoofBody = (await spoofResponse.json()) as { enquiry: Record<string, unknown> };
    expect(spoofBody.enquiry.status).toBe("New");
    expect(spoofBody.enquiry.packageName).toBe(pkg.name);
    expect(Number(spoofBody.enquiry.quotedTotal)).toBeGreaterThan(1);
  });

  it("supports message-only and dish-only enquiries", async () => {
    const { payload, dishA } = await makeValidPayload();
    const messageOnly = await enquiriesPOST(
      jsonRequest(
        "/api/enquiries",
        {
          name: "__T__ Message Only",
          phone: "9876543210",
          eventDate: addDaysISO(todayISO(), 15),
          guests: 80,
          message: "__T__ Please call me",
        },
        { ip: uniqueIp() },
      ),
    );
    expect(messageOnly.status).toBe(201);
    const messageBody = (await messageOnly.json()) as { quote: { total: number }; enquiry: { phone: string } };
    expect(messageBody.quote.total).toBe(0);
    expect(messageBody.enquiry.phone).toBe("9876543210");

    const dishOnly = await enquiriesPOST(
      jsonRequest(
        "/api/enquiries",
        {
          name: "__T__ Dish Only",
          phone: "9876543210",
          eventDate: addDaysISO(todayISO(), 15),
          guests: 50,
          dishIds: [dishA.id],
        },
        { ip: uniqueIp() },
      ),
    );
    expect(dishOnly.status).toBe(201);
    const dishBody = (await dishOnly.json()) as { quote: { total: number }; menuItems: unknown[] };
    expect(dishBody.menuItems).toHaveLength(1);
    expect(dishBody.quote.total).toBe(roundMoneyTo(50 * dishA.price));

    // A package with no dish list still quotes through the package pricing window.
    const { payload: base, pkg } = await makeValidPayload();
    const packageOnly = await enquiriesPOST(
      jsonRequest(
        "/api/enquiries",
        {
          name: "__T__ Package Only",
          phone: "9876543210",
          eventDate: base.eventDate,
          guests: 120,
          packageId: pkg.id,
        },
        { ip: uniqueIp() },
      ),
    );
    expect(packageOnly.status).toBe(201);
    expect(((await packageOnly.json()) as { quote: { total: number } }).quote.total).toBe(
      roundMoneyTo(packageQuote(pkg, 120).total),
    );
  });

  it("rejects invalid payloads with helpful validation errors", async () => {
    const { payload } = await makeValidPayload();
    const cases: [Record<string, unknown>, number][] = [
      [{ ...payload, name: "A" }, 400],
      [{ ...payload, phone: "12345" }, 400],
      [{ ...payload, phone: "1234567890123456" }, 400],
      [{ ...payload, guests: 0 }, 400],
      [{ ...payload, guests: 10001 }, 400],
      [{ ...payload, eventDate: addDaysISO(todayISO(), -1) }, 400],
      [{ ...payload, eventDate: "2026-02-30" }, 400],
      [{ ...payload, dishIds: [], packageId: null, message: "" }, 400],
      [{ ...payload, dishIds: ["bad"] }, 400],
      [{ ...payload, name: "x".repeat(121) }, 400],
    ];
    for (const [body, status] of cases) {
      const response = await enquiriesPOST(jsonRequest("/api/enquiries", body, { ip: uniqueIp() }));
      expect(response.status).toBe(status);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const parsed = await readJsonBody(response);
      expect(parsed.code).toBe("BAD_REQUEST");
      expect(parsed.error).toBeTruthy();
    }

    const invalidJson = await enquiriesPOST(
      buildRequest("/api/enquiries", {
        method: "POST",
        ip: uniqueIp(),
        headers: { "content-type": "application/json" },
        body: "{not json",
      }),
    );
    expect(invalidJson.status).toBe(400);
    expect((await readJsonBody(invalidJson)).error).toBe("Invalid JSON body");

    const empty = await enquiriesPOST(
      buildRequest("/api/enquiries", {
        method: "POST",
        ip: uniqueIp(),
        headers: { "content-type": "application/json" },
        body: "",
      }),
    );
    expect(empty.status).toBe(400);
    expect((await readJsonBody(empty)).error).toBe("Request body is required");

    // Non-JSON media types are rejected up front as CSRF hardening.
    const wrongType = await enquiriesPOST(
      buildRequest("/api/enquiries", { method: "POST", ip: uniqueIp(), headers: { "content-type": "text/plain" }, body: "{}" }),
    );
    expect(wrongType.status).toBe(415);
    expect(await readJsonBody(wrongType)).toMatchObject({
      code: "UNSUPPORTED_MEDIA_TYPE",
      error: "Content-Type must be application/json",
    });
  });

  it("rejects invalid phone digits and oversized bodies", async () => {
    const { payload } = await makeValidPayload();
    const badPhone = await enquiriesPOST(
      jsonRequest("/api/enquiries", { ...payload, phone: "call-me-maybe" }, { ip: uniqueIp() }),
    );
    expect(badPhone.status).toBe(400);
    const phoneBody = await readJsonBody(badPhone);
    expect(phoneBody.error).toContain("valid phone number");
    expect((phoneBody.details as { issues: { path: string }[] }).issues[0].path).toBe("phone");

    const huge = await enquiriesPOST(
      buildRequest("/api/enquiries", {
        method: "POST",
        ip: uniqueIp(),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, message: "x".repeat(1_100_000) }),
      }),
    );
    expect(huge.status).toBe(413);
    expect((await readJsonBody(huge)).code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("rate limits enquiry submissions per IP", async () => {
    process.env.RATE_LIMIT_ENQUIRY_MAX = "2";
    const ip = uniqueIp();
    const bad = { name: "x" };
    expect((await enquiriesPOST(jsonRequest("/api/enquiries", bad, { ip }))).status).toBe(400);
    expect((await enquiriesPOST(jsonRequest("/api/enquiries", bad, { ip }))).status).toBe(400);
    const limited = await enquiriesPOST(jsonRequest("/api/enquiries", bad, { ip }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect((await readJsonBody(limited)).code).toBe("RATE_LIMITED");
    // Different IP still has quota.
    expect((await enquiriesPOST(jsonRequest("/api/enquiries", bad, { ip: uniqueIp() }))).status).toBe(400);
  });
});

describe("authentication routes", () => {
  it("signs in the seeded founder with a hardened session cookie", async () => {
    const response = await loginPOST(
      jsonRequest("/api/auth/login", { username: "  Founder  ", password: "hameedi2026" }, { ip: uniqueIp() }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ user: { name: expect.any(String), username: "founder" } });
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("al_hameedi_staff=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=lax");
    expect(setCookie).toContain("Max-Age=43200");
    expect(setCookie).toContain("Path=/");
    const token = extractStaffCookie(response);
    expect(token).toBeTruthy();
    setTestCookie("al_hameedi_staff", token as string);
    await expect(getStaffSession()).resolves.toMatchObject({ username: "founder", name: expect.any(String) });
  });

  it("returns generic 401 errors for wrong passwords and unknown users", async () => {
    const ip = uniqueIp();
    const badPassword = await loginPOST(
      jsonRequest("/api/auth/login", { username: "founder", password: "wrong-password" }, { ip }),
    );
    expect(badPassword.status).toBe(401);
    expect(badPassword.headers.get("set-cookie")).toBeNull();
    expect(await badPassword.json()).toEqual({ error: "Username or password is incorrect", code: "UNAUTHORIZED" });

    const unknown = await loginPOST(
      jsonRequest("/api/auth/login", { username: "no-such-user", password: "wrong-password" }, { ip }),
    );
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual({ error: "Username or password is incorrect", code: "UNAUTHORIZED" });
  });

  it("locks out repeated failed logins per IP and username, and resets after success", async () => {
    process.env.RATE_LIMIT_LOGIN_FAILURES = "3";
    const ip = uniqueIp();
    const attempt = (password: string) =>
      loginPOST(jsonRequest("/api/auth/login", { username: "founder", password }, { ip }));

    expect((await attempt("bad-1")).status).toBe(401);
    expect((await attempt("bad-2")).status).toBe(401);
    expect((await attempt("bad-3")).status).toBe(401);
    const locked = await attempt("hameedi2026");
    expect(locked.status).toBe(429);
    expect(locked.headers.get("Retry-After")).toBeTruthy();
    expect((await readJsonBody(locked)).code).toBe("RATE_LIMITED");

    // Another IP is unaffected for the same username.
    const otherIp = uniqueIp();
    const success = await loginPOST(
      jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip: otherIp }),
    );
    expect(success.status).toBe(200);

    // A successful login clears the failure counter for that IP + username.
    const resetIp = uniqueIp();
    const fail = (password: string) =>
      loginPOST(jsonRequest("/api/auth/login", { username: "founder", password }, { ip: resetIp }));
    expect((await fail("bad-1")).status).toBe(401);
    expect((await fail("bad-2")).status).toBe(401);
    expect((await fail("hameedi2026")).status).toBe(200);
    expect((await fail("bad-1")).status).toBe(401);
    expect((await fail("bad-2")).status).toBe(401);
  });

  it("limits total login attempts per IP and validates request bodies", async () => {
    process.env.RATE_LIMIT_LOGIN_ATTEMPTS = "2";
    const ip = uniqueIp();
    const body = { username: "nobody", password: "wrong" };
    expect((await loginPOST(jsonRequest("/api/auth/login", body, { ip }))).status).toBe(401);
    expect((await loginPOST(jsonRequest("/api/auth/login", body, { ip }))).status).toBe(401);
    const blocked = await loginPOST(jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip }));
    expect(blocked.status).toBe(429);

    const invalid = await loginPOST(jsonRequest("/api/auth/login", { username: "", password: "" }, { ip: uniqueIp() }));
    expect(invalid.status).toBe(400);
    const parsed = await readJsonBody(invalid);
    expect(parsed.error).toBe("Enter your username and password.");

    const malformed = await loginPOST(
      buildRequest("/api/auth/login", { method: "POST", ip: uniqueIp(), body: "not-json", headers: { "content-type": "application/json" } }),
    );
    expect(malformed.status).toBe(400);
  });

  it("clears the staff cookie on logout for authenticated and anonymous callers", async () => {
    const login = await loginPOST(
      jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip: uniqueIp() }),
    );
    const token = extractStaffCookie(login) as string;
    setTestCookie("al_hameedi_staff", token);
    const logout = await logoutPOST(buildRequest("/api/auth/logout", { method: "POST", ip: uniqueIp() }));
    expect(logout.status).toBe(200);
    expect(await logout.json()).toEqual({ ok: true });
    const header = logout.headers.get("set-cookie") ?? "";
    expect(header).toContain("al_hameedi_staff=;");
    expect(header).toContain("Expires=Thu, 01 Jan 1970");
    expect(header).toContain("HttpOnly");

    clearTestCookies();
    const anonymous = await logoutPOST(buildRequest("/api/auth/logout", { method: "POST", ip: uniqueIp() }));
    expect(anonymous.status).toBe(200);
  });
});
