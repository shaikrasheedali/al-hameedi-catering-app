import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { GET as catalogGET } from "@/app/api/catalog/route";
import { POST as enquiriesPOST } from "@/app/api/enquiries/route";
import { GET as healthGET } from "@/app/api/health/route";
import { GET as backupGET } from "@/app/api/staff/backup/route";
import { POST as convertPOST } from "@/app/api/staff/convert-enquiry/route";
import { GET as dataGET } from "@/app/api/staff/data/route";
import { DELETE as manageDELETE, PATCH as managePATCH, POST as managePOST } from "@/app/api/staff/manage/route";
import { ensureSeeded } from "@/db/seed";
import { jsonNoStore, withApi } from "@/lib/api";
import { cleanRichText, digitsOnly, isSafeAssetUrl, roundMoney, slugify } from "@/lib/content";
import { addDaysISO, todayISO } from "@/lib/dates";
import { serializeError, redact } from "@/lib/logger";
import { packageQuote, pricingCurve, type PackagePricing } from "@/lib/pricing";
import { clearRateLimits, rateLimit } from "@/lib/rate-limit";
import { enquirySchema, loginSchema } from "@/lib/validation";
import {
  BASE_URL,
  authenticateAsStaff,
  buildRequest,
  jsonRequest,
  readJsonBody,
  signOutTestStaff,
  uniqueIp,
} from "../helpers/api";
import { cleanupTestData, closePool, sql } from "../helpers/db";
import { clearTestCookies } from "../shims/next-headers";

const MARKER = "__T__ perf";

function percentile(samples: number[], p: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function summarize(samples: number[]) {
  const mean = samples.reduce((total, value) => total + value, 0) / samples.length;
  return {
    count: samples.length,
    mean,
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
    max: Math.max(...samples),
  };
}

async function measure(run: () => Promise<unknown>, options: { warmup?: number; samples: number }): Promise<number[]> {
  for (let index = 0; index < (options.warmup ?? 2); index++) await run();
  const samples: number[] = [];
  for (let index = 0; index < options.samples; index++) {
    const started = performance.now();
    await run();
    samples.push(performance.now() - started);
  }
  return samples;
}

const ENV_KEYS = [
  "RATE_LIMIT_LOGIN_ATTEMPTS",
  "RATE_LIMIT_LOGIN_FAILURES",
  "RATE_LIMIT_ENQUIRY_MAX",
  "RATE_LIMIT_UPLOAD_MAX",
  "RATE_LIMIT_CLIENT_LOG_MAX",
  "RATE_LIMIT_DISABLED",
] as const;
const savedEnv = new Map<string, string | undefined>();

beforeAll(async () => {
  for (const key of ENV_KEYS) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
  await ensureSeeded();
  await cleanupTestData();
});

beforeEach(async () => {
  clearTestCookies();
  clearRateLimits();
  await authenticateAsStaff();
});

afterEach(async () => {
  clearTestCookies();
  clearRateLimits();
  signOutTestStaff();
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await cleanupTestData();
  await sql("DELETE FROM planning_items WHERE notes LIKE 'Auto-prep from%'");
});

afterAll(async () => {
  await cleanupTestData();
  await sql("DELETE FROM planning_items WHERE notes LIKE 'Auto-prep from%'");
  await closePool();
});

describe("API response latency budgets", () => {
  it("serves health, catalog and staff data within warm p95 budgets", async () => {
    const healthSamples = await measure(
      async () => {
        const response = await healthGET(buildRequest("/api/health", { ip: uniqueIp() }));
        expect(response.status).toBe(200);
      },
      { samples: 12 },
    );
    const health = summarize(healthSamples);
    expect(health.p95, `health p95=${health.p95.toFixed(1)}ms`).toBeLessThan(1500);

    let lastCatalogSize = 0;
    const catalogSamples = await measure(
      async () => {
        const response = await catalogGET(buildRequest("/api/catalog", { ip: uniqueIp() }));
        expect(response.status).toBe(200);
        const body = (await readJsonBody<{ dishes: unknown[]; packages: unknown[] }>(response));
        lastCatalogSize = body.dishes.length;
      },
      { samples: 12 },
    );
    const catalog = summarize(catalogSamples);
    expect(lastCatalogSize).toBeGreaterThanOrEqual(20);
    expect(catalog.p95, `catalog p95=${catalog.p95.toFixed(1)}ms`).toBeLessThan(1500);

    let dataBytes = 0;
    const dataSamples = await measure(
      async () => {
        const response = await dataGET(buildRequest("/api/staff/data", { ip: uniqueIp() }));
        expect(response.status).toBe(200);
        dataBytes = (await response.text()).length;
      },
      { samples: 10 },
    );
    const staffData = summarize(dataSamples);
    expect(dataBytes).toBeGreaterThan(1000);
    expect(staffData.p95, `staff data p95=${staffData.p95.toFixed(1)}ms`).toBeLessThan(2500);

    const backupSamples = await measure(
      async () => {
        const response = await backupGET(buildRequest("/api/staff/backup", { ip: uniqueIp() }));
        expect(response.status).toBe(200);
        await response.text();
      },
      { samples: 6 },
    );
    const backup = summarize(backupSamples);
    expect(backup.p95, `backup p95=${backup.p95.toFixed(1)}ms`).toBeLessThan(3000);
  });

  it("serves enquiry creation, login and manage mutations within warm p95 budgets", async () => {
    const enquirySamples = await measure(
      async () => {
        const response = await enquiriesPOST(
          jsonRequest(
            "/api/enquiries",
            {
              name: `${MARKER} enquiry`,
              phone: "+91 98765 43210",
              eventDate: addDaysISO(todayISO(), 21),
              guests: 100,
              eventType: "Wedding",
              location: "Community Hall",
              message: "Latency probe",
            },
            { ip: uniqueIp() },
          ),
        );
        expect(response.status).toBe(201);
        await response.text();
      },
      { samples: 8 },
    );
    const enquiry = summarize(enquirySamples);
    expect(enquiry.p95, `enquiry p95=${enquiry.p95.toFixed(1)}ms`).toBeLessThan(2000);

    const loginSamples = await measure(
      async () => {
        const response = await loginPOST(
          jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip: uniqueIp() }),
        );
        expect(response.status).toBe(200);
        await response.text();
      },
      { warmup: 1, samples: 5 },
    );
    const login = summarize(loginSamples);
    // bcrypt cost 10 deliberately dominates this endpoint.
    expect(login.p95, `login p95=${login.p95.toFixed(1)}ms`).toBeLessThan(3000);

    let createdId = 0;
    const createSamples = await measure(
      async () => {
        const response = await managePOST(
          jsonRequest(
            "/api/staff/manage",
            {
              resource: "vendors",
              data: {
                name: `${MARKER} vendor ${Date.now()}-${Math.random()}`,
                category: "Food",
                phone: "9999999999",
                whatsapp: "9999999999",
                notes: "latency",
              },
            },
            { ip: uniqueIp() },
          ),
        );
        expect(response.status).toBe(201);
        const body = await readJsonBody<{ row: { id: number } }>(response);
        createdId = body.row.id;
      },
      { samples: 8 },
    );
    const create = summarize(createSamples);
    expect(createdId).toBeGreaterThan(0);
    expect(create.p95, `manage create p95=${create.p95.toFixed(1)}ms`).toBeLessThan(2000);

    const patchSamples = await measure(
      async () => {
        const response = await managePATCH(
          jsonRequest(
            "/api/staff/manage",
            { resource: "vendors", id: createdId, data: { notes: "latency-updated" } },
            { method: "PATCH", ip: uniqueIp() },
          ),
        );
        expect(response.status).toBe(200);
        await response.text();
      },
      { samples: 8 },
    );
    const patch = summarize(patchSamples);
    expect(patch.p95, `manage patch p95=${patch.p95.toFixed(1)}ms`).toBeLessThan(2000);

    const deleteSamples = await measure(
      async () => {
        const response = await manageDELETE(
          jsonRequest(
            "/api/staff/manage",
            { resource: "vendors", id: createdId },
            { method: "DELETE", ip: uniqueIp() },
          ),
        );
        expect([200, 404]).toContain(response.status);
        await response.text();
      },
      { warmup: 0, samples: 2 },
    );
    expect(Math.min(...deleteSamples)).toBeLessThan(2000);
  });

  it("converts an enquiry into an event within the p95 budget", async () => {
    const enquiryIds: number[] = [];
    for (let index = 0; index < 6; index++) {
      const response = await enquiriesPOST(
        jsonRequest(
          "/api/enquiries",
          {
            name: `${MARKER} convert ${index}`,
            phone: "+91 90000 00000",
            eventDate: addDaysISO(todayISO(), 30),
            guests: 90,
            eventType: "Reception",
            location: "Banquet Hall",
            message: "Conversion latency probe",
          },
          { ip: uniqueIp() },
        ),
      );
      expect(response.status).toBe(201);
      const body = await readJsonBody<{ enquiry: { id: number } }>(response);
      enquiryIds.push(body.enquiry.id);
    }

    const samples: number[] = [];
    for (const enquiryId of enquiryIds) {
      const started = performance.now();
      const response = await convertPOST(
        jsonRequest("/api/staff/convert-enquiry", { enquiryId }, { ip: uniqueIp() }),
      );
      samples.push(performance.now() - started);
      expect([200, 201]).toContain(response.status);
      await response.text();
    }
    const convert = summarize(samples);
    expect(convert.p95, `convert p95=${convert.p95.toFixed(1)}ms`).toBeLessThan(2500);
  });
});

describe("request wrapper and logging overhead", () => {
  it("adds negligible overhead per wrapped request and propagates request ids", async () => {
    let handled = 0;
    const handler = withApi("GET /api/__perf/probe", async (request, { requestId }) => {
      handled += 1;
      return jsonNoStore({ requestId, ok: true }, 200, { "x-handled-by": "probe" });
    });

    const samples: number[] = [];
    for (let index = 0; index < 150; index++) {
      const started = performance.now();
      const response = await handler(buildRequest("/api/__perf/probe", { ip: "10.0.0.1" }));
      samples.push(performance.now() - started);
      expect(response.status).toBe(200);
      expect(response.headers.get("x-request-id")).toBeTruthy();
      expect(response.headers.get("x-handled-by")).toBe("probe");
      await response.text();
    }
    expect(handled).toBe(150);
    const stats = summarize(samples);
    expect(stats.p95, `wrapper p95=${stats.p95.toFixed(2)}ms`).toBeLessThan(50);
    expect(stats.mean, `wrapper mean=${stats.mean.toFixed(2)}ms`).toBeLessThan(15);

    const echo = await handler(
      new NextRequest(new URL("/api/__perf/probe", BASE_URL), {
        headers: { "x-request-id": "perf-request-42", "x-forwarded-for": "10.0.0.2" },
      }),
    );
    expect(echo.headers.get("x-request-id")).toBe("perf-request-42");
    expect(await readJsonBody(echo)).toMatchObject({ requestId: "perf-request-42" });
  });

  it("handles malformed and oversized bodies quickly with sanitized errors", async () => {
    const handler = withApi("POST /api/__perf/echo", async (request) => {
      const { readJson } = await import("@/lib/api");
      const { z } = await import("zod");
      const data = await readJson(request, z.object({ value: z.string() }));
      return jsonNoStore({ ok: true, length: data.value.length });
    });

    const makeBad = () =>
      new NextRequest(new URL("/api/__perf/echo", BASE_URL), {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.3" },
        body: "{not-json",
      });
    const malformed = await measure(
      async () => {
        const response = await handler(makeBad());
        expect(response.status).toBe(400);
        await response.text();
      },
      { samples: 40 },
    );
    const stats = summarize(malformed);
    expect(stats.p95, `malformed p95=${stats.p95.toFixed(2)}ms`).toBeLessThan(100);

    const huge = JSON.stringify({ value: "x".repeat(1_200_000) });
    const started = performance.now();
    const tooLarge = await handler(
      new NextRequest(new URL("/api/__perf/echo", BASE_URL), {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.4" },
        body: huge,
      }),
    );
    const elapsed = performance.now() - started;
    expect(tooLarge.status).toBe(413);
    await tooLarge.text();
    expect(elapsed).toBeLessThan(500);
  });

  it("redacts and serialises log records at high throughput", () => {
    const sensitive = {
      username: "founder",
      password: "super-secret-password",
      token: "eyJhbGciOiJIUzI1NiJ9.payload.signature",
      cookie: "al_hameedi_staff=abc",
      databaseUrl: "postgresql://postgres:postgres@127.0.0.1:5432/app_db",
      nested: {
        authorization: "Bearer abc.def.ghi",
        note: "safe",
        list: [1, "two", { secret: "hidden" }, undefined, null],
      },
    };
    const iterations = 3000;
    const started = performance.now();
    let serializedLength = 0;
    for (let index = 0; index < iterations; index++) {
      const redacted = redact(sensitive) as Record<string, unknown>;
      serializedLength += JSON.stringify(redacted).length;
      expect(redacted.password).toBe("[REDACTED]");
    }
    const elapsed = performance.now() - started;
    expect(serializedLength).toBeGreaterThan(0);
    expect(elapsed, `redact x${iterations} took ${elapsed.toFixed(1)}ms`).toBeLessThan(1500);
    expect(elapsed / iterations).toBeLessThan(0.5);

    const error = new Error("database connection failed");
    const errorStarted = performance.now();
    for (let index = 0; index < 3000; index++) {
      const payload = serializeError(error);
      expect(payload.name).toBe("Error");
    }
    expect(performance.now() - errorStarted).toBeLessThan(1500);
  });
});

describe("pure function throughput", () => {
  it("prices packages and builds curves quickly", () => {
    const pkg: PackagePricing = {
      basePrice: 650,
      minPlates: 50,
      maxPlates: 500,
      minDiscount: 0,
      maxDiscount: 18,
    };
    const iterations = 50_000;
    const started = performance.now();
    let total = 0;
    for (let index = 0; index < iterations; index++) {
      const quote = packageQuote(pkg, 50 + (index % 450));
      total += quote.total;
      if (quote.plates < 1) throw new Error("invalid quote");
    }
    const elapsed = performance.now() - started;
    expect(total).toBeGreaterThan(0);
    expect(iterations / (elapsed / 1000), `${Math.round(iterations / (elapsed / 1000))} quotes/sec`).toBeGreaterThan(50_000);

    const curveStarted = performance.now();
    for (let index = 0; index < 400; index++) {
      const curve = pricingCurve(pkg, 32);
      expect(curve).toHaveLength(32);
    }
    expect(performance.now() - curveStarted).toBeLessThan(1500);
  });

  it("sanitises rich text, slugs and phone numbers quickly", () => {
    const html =
      '<p onclick="evil()">Signature <strong>Biryani</strong> with <em>saffron</em></p>' +
      "<script>alert(1)</script><ul><li>Slow cooked</li><li>Hand ground spices</li></ul>" +
      '<img src=x onerror=alert(2)><blockquote>Chef special</blockquote>';
    const sanitizeIterations = 400;
    const sanitizeStarted = performance.now();
    for (let index = 0; index < sanitizeIterations; index++) {
      const cleaned = cleanRichText(html);
      if (cleaned.includes("<script")) throw new Error("sanitizer regression");
    }
    const sanitizeElapsed = performance.now() - sanitizeStarted;
    expect(sanitizeElapsed / sanitizeIterations).toBeLessThan(5);

    const slugIterations = 30_000;
    const slugStarted = performance.now();
    for (let index = 0; index < slugIterations; index++) {
      const slug = slugify("Hyderabadi Dum Biryani — Family Pack!");
      if (slug !== "hyderabadi-dum-biryani-family-pack") throw new Error(`unexpected slug ${slug}`);
    }
    expect(performance.now() - slugStarted).toBeLessThan(1500);

    const phoneIterations = 50_000;
    const phoneStarted = performance.now();
    for (let index = 0; index < phoneIterations; index++) {
      if (digitsOnly("+91 (98765) 43210") !== "919876543210") throw new Error("digitsOnly regression");
    }
    expect(performance.now() - phoneStarted).toBeLessThan(1000);

    const urlIterations = 20_000;
    const urlStarted = performance.now();
    for (let index = 0; index < urlIterations; index++) {
      if (!isSafeAssetUrl("/uploads/1700000000000-abcdef0123456789.webp")) throw new Error("safe url rejected");
      if (isSafeAssetUrl("javascript:alert(1)")) throw new Error("unsafe url accepted");
    }
    expect(performance.now() - urlStarted).toBeLessThan(1500);
    expect(roundMoney(1234.5678)).toBe(1234.57);
  });

  it("validates request payloads and consumes rate-limit tokens quickly", () => {
    const loginPayload = { username: "founder", password: "hameedi2026" };
    const enquiryPayload = {
      name: "Latency Probe",
      phone: "+91 98765 43210",
      eventDate: addDaysISO(todayISO(), 10),
      guests: 120,
      eventType: "Wedding",
      location: "Grand Hall",
      message: "Please share a quote",
      dishIds: [1, 2, 3],
      packageId: 1,
    };
    const loginIterations = 20_000;
    const loginStarted = performance.now();
    for (let index = 0; index < loginIterations; index++) {
      const parsed = loginSchema.safeParse(loginPayload);
      if (!parsed.success) throw new Error("login schema regression");
    }
    expect(performance.now() - loginStarted).toBeLessThan(2000);

    const enquiryIterations = 10_000;
    const enquiryStarted = performance.now();
    for (let index = 0; index < enquiryIterations; index++) {
      const parsed = enquirySchema.safeParse(enquiryPayload);
      if (!parsed.success) throw new Error("enquiry schema regression");
    }
    expect(performance.now() - enquiryStarted).toBeLessThan(2500);

    clearRateLimits();
    const rule = { limit: 1000, windowMs: 60_000 };
    const now = 1_700_000_000_000;
    const iterations = 60_000;
    const start = performance.now();
    for (let index = 0; index < iterations; index++) {
      const result = rateLimit(`perf:${index % 60}`, rule, now + index);
      if (!result.allowed || result.remaining < 0) throw new Error("rate limit regression");
    }
    const elapsed = performance.now() - start;
    expect(iterations / (elapsed / 1000), `rateLimit ${Math.round(iterations / (elapsed / 1000))} ops/sec`).toBeGreaterThan(20_000);
    clearRateLimits();
  });
});
