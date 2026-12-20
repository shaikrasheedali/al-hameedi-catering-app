import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as staffDataGET } from "@/app/api/staff/data/route";
import { GET as backupGET } from "@/app/api/staff/backup/route";
import { todayISO } from "@/lib/dates";
import { clearRateLimits } from "@/lib/rate-limit";
import { authenticateAsStaff, buildRequest, readJsonBody, signOutTestStaff, uniqueIp } from "../helpers/api";
import { cleanupTestData, closePool } from "../helpers/db";
import { clearTestCookies, setTestCookie } from "../shims/next-headers";

beforeEach(() => {
  clearRateLimits();
  clearTestCookies();
});

afterEach(async () => {
  signOutTestStaff();
  await cleanupTestData();
});

afterAll(async () => {
  clearTestCookies();
  await closePool();
});

describe("staff authentication guard", () => {
  it("rejects unauthenticated and forged requests to protected endpoints", async () => {
    const dataResponse = await staffDataGET(buildRequest("/api/staff/data", { ip: uniqueIp() }));
    expect(dataResponse.status).toBe(401);
    expect(dataResponse.headers.get("Cache-Control")).toBe("no-store");
    expect(await dataResponse.json()).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });

    setTestCookie("al_hameedi_staff", "forged.jwt.token");
    const forged = await staffDataGET(buildRequest("/api/staff/data", { ip: uniqueIp() }));
    expect(forged.status).toBe(401);

    const backup = await backupGET(buildRequest("/api/staff/backup", { ip: uniqueIp() }));
    expect(backup.status).toBe(401);
    expect(await backup.json()).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
  });

  it("accepts a valid staff session cookie", async () => {
    await authenticateAsStaff();
    const response = await staffDataGET(buildRequest("/api/staff/data", { ip: uniqueIp() }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as Record<string, unknown> & {
      dishes: unknown[];
      packages: unknown[];
      events: { id: number; paid: number; balance: number; equipment: unknown[] }[];
      enquiries: unknown[];
      purchases: { vendorName: string; itemName: string; pending: number }[];
      stockItems: unknown[];
      equipment: unknown[];
      vendors: unknown[];
      staffMembers: unknown[];
      payouts: unknown[];
      expenses: unknown[];
      planningItems: unknown[];
      payments: unknown[];
      session: { sub: string; username: string; name: string };
    };
    expect(body.session).toEqual({ sub: "1", username: "founder", name: expect.any(String) });
    expect(body.dishes.length).toBeGreaterThanOrEqual(20);
    expect(body.packages.length).toBeGreaterThanOrEqual(3);
    expect(body.events.length).toBeGreaterThanOrEqual(4);
    expect(body.enquiries.length).toBeGreaterThanOrEqual(3);
    expect(body.purchases.length).toBeGreaterThanOrEqual(5);
    expect(body.vendors.length).toBeGreaterThanOrEqual(5);
    expect(body.staffMembers.length).toBeGreaterThanOrEqual(3);
    for (const event of body.events) {
      expect(typeof event.paid).toBe("number");
      expect(typeof event.balance).toBe("number");
      expect(Array.isArray(event.equipment)).toBe(true);
    }
    for (const purchase of body.purchases) {
      expect(typeof purchase.vendorName).toBe("string");
      expect(typeof purchase.pending).toBe("number");
    }
  });
});

describe("GET /api/staff/backup", () => {
  it("exports a complete JSON backup without password hashes", async () => {
    await authenticateAsStaff();
    const response = await backupGET(buildRequest("/api/staff/backup", { ip: uniqueIp() }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe(
      `attachment; filename="al-hameedi-backup-${todayISO()}.json"`,
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("x-request-id")).toBeTruthy();

    const text = await response.text();
    expect(text).not.toContain("passwordHash");
    expect(text).not.toContain("password_hash");
    expect(text).not.toContain("$2b$");
    const backup = JSON.parse(text) as Record<string, unknown> & { staffUsers: Record<string, unknown>[] };
    expect(backup.application).toBe("Al-Hameedi Caterings");
    expect(backup.version).toBe(1);
    expect(new Date(String(backup.exportedAt)).toString()).not.toBe("Invalid Date");
    expect(backup.staffUsers.length).toBeGreaterThanOrEqual(1);
    expect(backup.staffUsers[0]).toEqual(
      expect.objectContaining({
        id: expect.any(Number),
        username: expect.any(String),
        displayName: expect.any(String),
      }),
    );
    expect(Object.keys(backup.staffUsers[0]).sort()).toEqual(["createdAt", "displayName", "id", "username"]);

    const tables = [
      "vendors",
      "stockItems",
      "purchases",
      "dishes",
      "dishIngredients",
      "equipment",
      "dishEquipment",
      "packages",
      "packageDishes",
      "enquiries",
      "events",
      "eventEquipment",
      "payments",
      "staffMembers",
      "payouts",
      "expenses",
      "planningItems",
    ];
    for (const table of tables) {
      expect(Array.isArray(backup[table])).toBe(true);
    }
    expect((backup.dishes as unknown[]).length).toBeGreaterThanOrEqual(20);
    expect((backup.packages as unknown[]).length).toBeGreaterThanOrEqual(3);
  });

  it("returns a sanitized error payload when the session is missing", async () => {
    setTestCookie("al_hameedi_staff", "");
    const response = await backupGET(buildRequest("/api/staff/backup", { ip: uniqueIp() }));
    expect(response.status).toBe(401);
    expect(await readJsonBody(response)).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
  });
});
