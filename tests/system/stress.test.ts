import { readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { GET as catalogGET } from "@/app/api/catalog/route";
import { POST as clientLogsPOST } from "@/app/api/client-logs/route";
import { POST as enquiriesPOST } from "@/app/api/enquiries/route";
import { GET as healthGET } from "@/app/api/health/route";
import { POST as autoPrepPOST } from "@/app/api/staff/auto-prep/route";
import { POST as convertPOST } from "@/app/api/staff/convert-enquiry/route";
import { GET as dataGET } from "@/app/api/staff/data/route";
import { DELETE as manageDELETE, PATCH as managePATCH, POST as managePOST } from "@/app/api/staff/manage/route";
import { POST as uploadPOST } from "@/app/api/staff/upload/route";
import { db } from "@/db";
import { events } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { getCatalog } from "@/lib/catalog";
import { addDaysISO, todayISO } from "@/lib/dates";
import { uploadFilePath } from "@/lib/uploads";
import { clearRateLimits } from "@/lib/rate-limit";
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

const MARKER = "__T__ stress";
const uploadedUrls: string[] = [];

const ENV_KEYS = [
  "RATE_LIMIT_LOGIN_ATTEMPTS",
  "RATE_LIMIT_LOGIN_FAILURES",
  "RATE_LIMIT_ENQUIRY_MAX",
  "RATE_LIMIT_UPLOAD_MAX",
  "RATE_LIMIT_UPLOAD_WINDOW_MS",
  "RATE_LIMIT_CLIENT_LOG_MAX",
] as const;
const savedEnv = new Map<string, string | undefined>();

function resetEnv() {
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

async function cleanupAutoPrepRows() {
  await sql("DELETE FROM planning_items WHERE notes LIKE 'Auto-prep from%'");
}

function enquiryPayload(index: number, overrides: Record<string, unknown> = {}) {
  return {
    name: `${MARKER} enquiry ${index}`,
    phone: `+91 90000 ${String(10000 + index).slice(-5)}`,
    eventDate: addDaysISO(todayISO(), 20 + (index % 10)),
    guests: 80 + index,
    eventType: "Wedding",
    location: "Stress Hall",
    message: `Stress probe ${index}`,
    ...overrides,
  };
}

function uploadRequest(file: File, ip: string): NextRequest {
  const form = new FormData();
  form.append("file", file, file.name);
  return new NextRequest(new URL("/api/staff/upload", BASE_URL), {
    method: "POST",
    body: form,
    headers: { "x-forwarded-for": ip },
  });
}

beforeAll(async () => {
  for (const key of ENV_KEYS) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
  await ensureSeeded();
  await cleanupTestData();
  await cleanupAutoPrepRows();
});

beforeEach(async () => {
  clearTestCookies();
  clearRateLimits();
  resetEnv();
  for (const key of ENV_KEYS) delete process.env[key];
  await authenticateAsStaff();
});

afterEach(async () => {
  clearTestCookies();
  clearRateLimits();
  signOutTestStaff();
  resetEnv();
  for (const url of uploadedUrls.splice(0)) {
    await unlink(uploadFilePath(path.basename(url))).catch(() => undefined);
  }
  await cleanupTestData();
  await cleanupAutoPrepRows();
});

afterAll(async () => {
  clearTestCookies();
  resetEnv();
  await cleanupTestData();
  await cleanupAutoPrepRows();
  await closePool();
});

describe("concurrent public reads", () => {
  it("serves parallel health and catalog requests without failures or shared-state corruption", async () => {
    const health = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        healthGET(buildRequest("/api/health", { ip: uniqueIp(), headers: { "x-request-id": `stress-health-${index}` } })),
      ),
    );
    for (const [index, response] of health.entries()) {
      expect(response.status).toBe(200);
      expect(response.headers.get("x-request-id")).toBe(`stress-health-${index}`);
      expect(await response.json()).toEqual({
        status: "ok",
        service: "Al-Hameedi Caterings",
        database: "connected",
      });
    }

    const catalog = await Promise.all(
      Array.from({ length: 15 }, (_, index) => catalogGET(buildRequest("/api/catalog", { ip: uniqueIp() }))),
    );
    const payloads = await Promise.all(catalog.map((response) => response.json()));
    for (const [index, response] of catalog.entries()) {
      expect(response.status).toBe(200);
      expect(response.headers.get("x-request-id")).toBeTruthy();
      const body = payloads[index] as { dishes: Array<{ id: number }>; packages: Array<{ id: number }> };
      expect(body.dishes.length).toBeGreaterThanOrEqual(20);
      expect(body.packages.length).toBeGreaterThanOrEqual(1);
    }
    // Every concurrent response must see the same catalog snapshot.
    expect(payloads[0]).toEqual(payloads[payloads.length - 1]);
    const ids = new Set(payloads.flatMap((payload) => (payload as { dishes: Array<{ id: number }> }).dishes.map((dish) => dish.id)));
    expect(ids.size).toBe((payloads[0] as { dishes: unknown[] }).dishes.length);
  });

  it("handles a burst of client-log submissions with distinct request ids", async () => {
    process.env.RATE_LIMIT_CLIENT_LOG_MAX = "100";
    const responses = await Promise.all(
      Array.from({ length: 25 }, (_, index) =>
        clientLogsPOST(
          jsonRequest(
            "/api/client-logs",
            {
              level: index % 3 === 0 ? "error" : "warn",
              message: `${MARKER} client log ${index}`,
              source: "stress-test",
            },
            { ip: uniqueIp() },
          ),
        ),
      ),
    );
    for (const response of responses) {
      expect([200, 202, 204]).toContain(response.status);
      expect(response.headers.get("x-request-id")).toBeTruthy();
      await response.text();
    }
  });
});

describe("concurrent writes and idempotency", () => {
  it("converts the same enquiry concurrently with exactly one event created", async () => {
    const created = await enquiriesPOST(
      jsonRequest("/api/enquiries", enquiryPayload(1), { ip: uniqueIp() }),
    );
    expect(created.status).toBe(201);
    const { enquiry } = await readJsonBody<{ enquiry: { id: number } }>(created);

    const responses = await Promise.all(
      Array.from({ length: 6 }, () =>
        convertPOST(jsonRequest("/api/staff/convert-enquiry", { enquiryId: enquiry.id }, { ip: uniqueIp() })),
      ),
    );
    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([200, 200, 200, 200, 200, 201]);
    const bodies = await Promise.all(
      responses.map((response) => response.json() as Promise<{ ok: boolean; eventId: number; alreadyConverted?: boolean }>),
    );
    const eventIds = new Set(bodies.map((body) => body.eventId));
    expect(eventIds.size).toBe(1);
    const eventId = [...eventIds][0];
    const createdBodies = bodies.filter((body) => !body.alreadyConverted);
    const convertedBodies = bodies.filter((body) => body.alreadyConverted === true);
    expect(createdBodies).toHaveLength(1);
    expect(convertedBodies).toHaveLength(5);

    const eventRows = await sql<{ id: number }>("SELECT id FROM events WHERE enquiry_id = $1", [enquiry.id]);
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0].id).toBe(eventId);
    const equipmentRows = await sql<{ count: number }>(
      "SELECT count(*)::int AS count FROM event_equipment WHERE event_id = $1",
      [eventId],
    );
    // A single conversion creates at most one row per equipment item.
    const distinctEquipment = await sql<{ count: number }>(
      "SELECT count(DISTINCT equipment_id)::int AS count FROM event_equipment WHERE event_id = $1",
      [eventId],
    );
    expect(equipmentRows[0].count).toBe(distinctEquipment[0].count);
    const [enquiryRow] = await sql<{ status: string; converted_event_id: number | null }>(
      "SELECT status, converted_event_id FROM enquiries WHERE id = $1",
      [enquiry.id],
    );
    expect(enquiryRow).toEqual({ status: "Converted", converted_event_id: eventId });
  });

  it("serialises concurrent auto-prep runs without duplicate planning lines", async () => {
    const catalog = await getCatalog(true);
    const dishWithStock = catalog.dishes.find((dish) => dish.ingredients.length > 0);
    expect(dishWithStock).toBeTruthy();
    const dish = dishWithStock as NonNullable<typeof dishWithStock>;
    const [event] = await db
      .insert(events)
      .values({
        clientName: `${MARKER} auto-prep event`,
        phone: "919000000000",
        eventDate: addDaysISO(todayISO(), 3),
        location: "Stress Venue",
        guests: 150,
        eventType: "Wedding",
        status: "Confirmed",
        totalQuote: 50_000,
        notes: `${MARKER} auto-prep`,
        menuItems: [{ dishId: dish.id, name: dish.name, quantity: 150, unitPrice: dish.price }],
        prepChecklist: [],
      })
      .returning();
    expect(event.id).toBeGreaterThan(0);

    await cleanupAutoPrepRows();
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => autoPrepPOST(jsonRequest("/api/staff/auto-prep", {}, { ip: uniqueIp() }))),
    );
    const bodies: Array<{
      ok: boolean;
      added: number;
      eventsScanned: number;
      eventsUsed: number;
      stockLines: number;
      rentalLines: number;
    }> = [];
    for (const response of responses) {
      expect(response.status).toBe(200);
      bodies.push(await response.json());
    }
    const expectedAdded = bodies[0].added;
    expect(expectedAdded).toBeGreaterThan(0);
    for (const body of bodies) {
      expect(body).toMatchObject({ ok: true, added: expectedAdded });
      expect(body.eventsScanned).toBeGreaterThanOrEqual(1);
      expect(body.eventsUsed).toBeGreaterThanOrEqual(1);
      expect(body.eventsUsed).toBeLessThanOrEqual(body.eventsScanned);
    }

    const rows = await sql<{
      kind: string;
      stock_item_id: number | null;
      equipment_id: number | null;
      source_event_ids: number[];
    }>("SELECT kind, stock_item_id, equipment_id, source_event_ids FROM planning_items WHERE notes LIKE 'Auto-prep from%'");
    expect(rows).toHaveLength(expectedAdded);
    const keys = rows.map((row) => `${row.kind}:${row.stock_item_id ?? "n"}:${row.equipment_id ?? "n"}`);
    expect(new Set(keys).size).toBe(rows.length);
    const matching = rows.filter((row) => row.source_event_ids.includes(event.id));
    expect(matching.length).toBeGreaterThan(0);
  });

  it("allows only one of several concurrent creates sharing a unique slug", async () => {
    const slug = "zz-test-stress-unique-slug";
    const payload = {
      resource: "dishes",
      data: { name: `${MARKER} slug race`, slug, category: "Stress", price: 199 },
    };
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => managePOST(jsonRequest("/api/staff/manage", payload, { ip: uniqueIp() }))),
    );
    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    for (const response of responses) {
      if (response.status === 409) {
        expect(await response.json()).toEqual({
          error: "A record with that value already exists",
          code: "CONFLICT",
        });
      } else {
        await response.text();
      }
    }
    const rows = await sql<{ count: number }>(
      "SELECT count(*)::int AS count FROM dishes WHERE slug = $1",
      [slug],
    );
    expect(rows[0].count).toBe(1);
  });

  it("processes concurrent image uploads into unique WebP files", async () => {
    const png = await sharp({ create: { width: 48, height: 48, channels: 3, background: { r: 10, g: 140, b: 60 } } })
      .png()
      .toBuffer();
    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        uploadPOST(uploadRequest(new File([new Uint8Array(png)], `parallel-${index}.png`, { type: "image/png" }), uniqueIp())),
      ),
    );
    const urls: string[] = [];
    for (const response of responses) {
      expect(response.status).toBe(200);
      const body = await readJsonBody<{ url: string; format: string; bytes: number }>(response);
      expect(body.format).toBe("webp");
      expect(body.bytes).toBeGreaterThan(0);
      expect(body.url).toMatch(/^\/uploads\/\d+-[a-f0-9]{16}\.webp$/);
      uploadedUrls.push(body.url);
      urls.push(body.url);
    }
    expect(new Set(urls).size).toBe(5);
    for (const url of urls) {
      const filePath = uploadFilePath(path.basename(url));
      const info = await stat(filePath);
      expect(info.size).toBeGreaterThan(0);
      const header = await readFile(filePath);
      expect(header.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(header.subarray(8, 12).toString("ascii")).toBe("WEBP");
    }
  });
});

describe("rate limiting under concurrency", () => {
  it("enforces the login attempt budget exactly under parallel requests", async () => {
    process.env.RATE_LIMIT_LOGIN_ATTEMPTS = "3";
    process.env.RATE_LIMIT_LOGIN_FAILURES = "100";
    const ip = uniqueIp();
    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        loginPOST(jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip })),
      ),
    );
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(3);
    expect(statuses.filter((status) => status === 429)).toHaveLength(7);
    for (const response of responses) {
      if (response.status === 429) {
        expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
        expect((await response.json()).code).toBe("RATE_LIMITED");
      } else {
        await response.text();
      }
    }
    // A different IP is unaffected.
    const otherIp = await loginPOST(
      jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip: uniqueIp() }),
    );
    expect(otherIp.status).toBe(200);
    await otherIp.text();
  });

  it("enforces the enquiry budget exactly and stores only accepted submissions", async () => {
    process.env.RATE_LIMIT_ENQUIRY_MAX = "2";
    const ip = uniqueIp();
    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        enquiriesPOST(jsonRequest("/api/enquiries", enquiryPayload(index), { ip })),
      ),
    );
    expect(responses.filter((response) => response.status === 201)).toHaveLength(2);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(6);
    for (const response of responses) {
      if (response.status === 429) {
        expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
      }
      await response.text();
    }
    const stored = await sql<{ count: number }>(
      "SELECT count(*)::int AS count FROM enquiries WHERE name LIKE $1",
      [`${MARKER} enquiry %`],
    );
    expect(stored[0].count).toBe(2);
  });

  it("counts concurrent failed logins against the per-username failure bucket", async () => {
    process.env.RATE_LIMIT_LOGIN_FAILURES = "3";
    process.env.RATE_LIMIT_LOGIN_ATTEMPTS = "100";
    const ip = uniqueIp();
    const responses = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        loginPOST(
          jsonRequest("/api/auth/login", { username: index % 2 === 0 ? "founder" : " FOUNDER ", password: "wrong" }, { ip }),
        ),
      ),
    );
    // Failures are counted after the asynchronous bcrypt comparison, so an
    // in-flight parallel burst may all reach the comparison; every response
    // must be a clean 401/429 and the failure bucket must be locked afterwards.
    const unauthorizedCount = responses.filter((response) => response.status === 401).length;
    const limitedCount = responses.filter((response) => response.status === 429).length;
    expect(unauthorizedCount).toBeGreaterThanOrEqual(3);
    expect(unauthorizedCount + limitedCount).toBe(6);
    for (const response of responses) await response.text();

    // The failure bucket now holds at least 3 failures, so even the correct
    // password is rejected from the same IP until the window expires.
    const locked = await loginPOST(
      jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip }),
    );
    expect(locked.status).toBe(429);
    expect(locked.headers.get("retry-after")).toBeTruthy();
    expect((await locked.json()).code).toBe("RATE_LIMITED");
  });
});

describe("mixed concurrent workload", () => {
  it("keeps all endpoints healthy and data consistent under a mixed burst", async () => {
    process.env.RATE_LIMIT_CLIENT_LOG_MAX = "50";

    const healthTasks = Array.from({ length: 6 }, () =>
      healthGET(buildRequest("/api/health", { ip: uniqueIp() })),
    );
    const catalogTasks = Array.from({ length: 4 }, () =>
      catalogGET(buildRequest("/api/catalog", { ip: uniqueIp() })),
    );
    const enquiryTasks = Array.from({ length: 4 }, (_, index) =>
      enquiriesPOST(jsonRequest("/api/enquiries", enquiryPayload(100 + index), { ip: uniqueIp() })),
    );
    const staffDataTasks = Array.from({ length: 2 }, () =>
      dataGET(buildRequest("/api/staff/data", { ip: uniqueIp() })),
    );
    const loginTasks = Array.from({ length: 2 }, () =>
      loginPOST(jsonRequest("/api/auth/login", { username: "founder", password: "hameedi2026" }, { ip: uniqueIp() })),
    );
    const logTasks = Array.from({ length: 4 }, (_, index) =>
      clientLogsPOST(
        jsonRequest("/api/client-logs", { level: "warn", message: `${MARKER} mixed log ${index}` }, { ip: uniqueIp() }),
      ),
    );
    const manageTask = (async () => {
      const created = await managePOST(
        jsonRequest(
          "/api/staff/manage",
          {
            resource: "vendors",
            data: {
              name: `${MARKER} mixed vendor`,
              category: "Food",
              phone: "9000000000",
              whatsapp: "9000000000",
            },
          },
          { ip: uniqueIp() },
        ),
      );
      expect(created.status).toBe(201);
      const { row } = await readJsonBody<{ row: { id: number } }>(created);
      const patched = await managePATCH(
        jsonRequest(
          "/api/staff/manage",
          { resource: "vendors", id: row.id, data: { notes: "mixed" } },
          { method: "PATCH", ip: uniqueIp() },
        ),
      );
      expect(patched.status).toBe(200);
      await patched.text();
      const deleted = await manageDELETE(
        jsonRequest(
          "/api/staff/manage",
          { resource: "vendors", id: row.id },
          { method: "DELETE", ip: uniqueIp() },
        ),
      );
      expect(deleted.status).toBe(200);
      await deleted.text();
      return [created, patched, deleted];
    })();

    const all = await Promise.all([
      Promise.all(healthTasks),
      Promise.all(catalogTasks),
      Promise.all(enquiryTasks),
      Promise.all(staffDataTasks),
      Promise.all(loginTasks),
      Promise.all(logTasks),
      manageTask,
    ]);
    const responses = all.flat() as Response[];
    const requestIds = responses.map((response) => response.headers.get("x-request-id"));
    expect(requestIds.every((id) => typeof id === "string" && id.length > 0)).toBe(true);
    expect(new Set(requestIds).size).toBe(responses.length);

    for (const response of all[0]) {
      expect(response.status).toBe(200);
      await response.text();
    }
    for (const response of all[1]) {
      expect(response.status).toBe(200);
      await response.text();
    }
    for (const response of all[2]) {
      expect(response.status).toBe(201);
      await response.text();
    }
    for (const response of all[3]) {
      expect(response.status).toBe(200);
      await response.text();
    }
    for (const response of all[4]) {
      expect(response.status).toBe(200);
      await response.text();
    }
    for (const response of all[5]) {
      expect([200, 202, 204]).toContain(response.status);
      await response.text();
    }

    const enquiryCount = await sql<{ count: number }>(
      "SELECT count(*)::int AS count FROM enquiries WHERE name LIKE $1",
      [`${MARKER} enquiry 10%`],
    );
    expect(enquiryCount[0].count).toBe(4);
    const vendorCount = await sql<{ count: number }>(
      "SELECT count(*)::int AS count FROM vendors WHERE name = $1",
      [`${MARKER} mixed vendor`],
    );
    expect(vendorCount[0].count).toBe(0);
    // No request may leave a 5xx footprint in the database-backed workload.
    expect(responses.some((response) => response.status >= 500)).toBe(false);
  });
});
