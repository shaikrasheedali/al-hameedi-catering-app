import { readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as loginRoute from "@/app/api/auth/login/route";
import * as logoutRoute from "@/app/api/auth/logout/route";
import { GET as catalogGET } from "@/app/api/catalog/route";
import * as clientLogsRoute from "@/app/api/client-logs/route";
import * as enquiriesRoute from "@/app/api/enquiries/route";
import * as healthRoute from "@/app/api/health/route";
import { GET as healthGET } from "@/app/api/health/route";
import { DELETE as manageDELETE, PATCH as managePATCH, POST as managePOST } from "@/app/api/staff/manage/route";
import * as autoPrepRoute from "@/app/api/staff/auto-prep/route";
import * as backupRoute from "@/app/api/staff/backup/route";
import * as convertRoute from "@/app/api/staff/convert-enquiry/route";
import * as dataRoute from "@/app/api/staff/data/route";
import * as manageRoute from "@/app/api/staff/manage/route";
import { POST as uploadPOST } from "@/app/api/staff/upload/route";
import * as uploadRoute from "@/app/api/staff/upload/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as enquiriesPOST } from "@/app/api/enquiries/route";
import { ensureSeeded } from "@/db/seed";
import { cleanRichText, isSafeAssetUrl } from "@/lib/content";
import { addDaysISO, todayISO } from "@/lib/dates";
import { uploadFilePath } from "@/lib/uploads";
import { clearRateLimits } from "@/lib/rate-limit";
import { proxy } from "@/proxy";
import nextConfig from "../../next.config";
import {
  BASE_URL,
  authenticateAsStaff,
  buildRequest,
  jsonRequest,
  readJsonBody,
  signOutTestStaff,
  uniqueIp,
} from "../helpers/api";
import { cleanupTestData, closePool, countRows, sql } from "../helpers/db";
import { clearTestCookies } from "../shims/next-headers";

const MARKER = "__T__ pen";
const uploadedUrls: string[] = [];

async function rawRequest(
  pathname: string,
  rawBody: string,
  options: { method?: string; contentType?: string | null; ip?: string } = {},
) {
  const headers: Record<string, string> = { "x-forwarded-for": options.ip ?? uniqueIp() };
  if (options.contentType !== null) headers["content-type"] = options.contentType ?? "application/json";
  return new NextRequest(new URL(pathname, BASE_URL), {
    method: options.method ?? "POST",
    headers,
    body: rawBody,
  });
}

function enquiryBody(overrides: Record<string, unknown> = {}) {
  return {
    name: `${MARKER} enquiry`,
    phone: "+91 98765 43210",
    eventDate: addDaysISO(todayISO(), 14),
    guests: 80,
    eventType: "Wedding",
    location: "Community Hall",
    message: "Please share a menu and quote.",
    ...overrides,
  };
}

function uploadRequest(file: File, ip = uniqueIp()) {
  const form = new FormData();
  form.append("file", file);
  return new NextRequest(new URL("/api/staff/upload", BASE_URL), {
    method: "POST",
    body: form,
    headers: { "x-forwarded-for": ip },
  });
}

async function makePng(): Promise<Buffer> {
  return sharp({ create: { width: 32, height: 32, channels: 3, background: { r: 30, g: 120, b: 200 } } })
    .png()
    .toBuffer();
}

async function cleanupAutoPrepRows() {
  await sql("DELETE FROM planning_items WHERE notes LIKE 'Auto-prep from%'");
}

beforeAll(async () => {
  await ensureSeeded();
  await cleanupTestData();
});

beforeEach(() => {
  clearTestCookies();
  clearRateLimits();
});

afterEach(async () => {
  clearTestCookies();
  clearRateLimits();
  signOutTestStaff();
  for (const url of uploadedUrls.splice(0)) {
    await unlink(uploadFilePath(path.basename(url))).catch(() => undefined);
  }
  delete (Object.prototype as Record<string, unknown>).alHameediPolluted;
  await cleanupTestData();
});

afterAll(async () => {
  clearTestCookies();
  await cleanupAutoPrepRows();
  await cleanupTestData();
  await closePool();
});

describe("SQL injection resistance", () => {
  it("does not bypass login with SQL injection payloads and keeps staff_users intact", async () => {
    const payloads = [
      "founder' --",
      "' OR '1'='1' --",
      "founder' OR '1'='1",
      '"; DROP TABLE staff_users; --',
      "admin'/*",
    ];
    for (const username of payloads) {
      const response = await loginPOST(
        jsonRequest("/api/auth/login", { username, password: "hameedi2026" }, { ip: uniqueIp() }),
      );
      expect(response.status, username).toBe(401);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(await response.json()).toEqual({ error: "Username or password is incorrect", code: "UNAUTHORIZED" });
    }
    const [table] = await sql<{ reg: string | null }>("SELECT to_regclass('public.staff_users')::text AS reg");
    expect(table.reg).toBe("staff_users");
    expect(await countRows("staff_users", "username = 'founder'")).toBe(1);
  });

  it("stores SQL injection strings literally in enquiries without touching schema", async () => {
    const sqliName = `${MARKER} sql'; DROP TABLE enquiries; --`;
    const sqliLocation = "Hall'); DELETE FROM dishes; --";
    const sqliMessage = "x'); UPDATE staff_users SET username = 'owned'; --";
    const response = await enquiriesPOST(
      jsonRequest(
        "/api/enquiries",
        enquiryBody({ name: sqliName, location: sqliLocation, message: sqliMessage }),
        { ip: uniqueIp() },
      ),
    );
    expect(response.status).toBe(201);
    const body = await readJsonBody<{ ok: boolean; enquiry: { id: number } }>(response);
    expect(body.ok).toBe(true);
    const [row] = await sql<{ name: string; location: string; message: string }>(
      "SELECT name, location, message FROM enquiries WHERE id = $1",
      [body.enquiry.id],
    );
    expect(row).toEqual({ name: sqliName, location: sqliLocation, message: sqliMessage });
    const [tables] = await sql<{ enquiries: string | null; dishes: string | null; users: string | null }>(
      "SELECT to_regclass('public.enquiries')::text AS enquiries, to_regclass('public.dishes')::text AS dishes, to_regclass('public.staff_users')::text AS users",
    );
    expect(tables).toEqual({ enquiries: "enquiries", dishes: "dishes", users: "staff_users" });
    expect(await countRows("staff_users", "username = 'owned'")).toBe(0);
  });

  it("rejects SQL injection payloads in manage ids and resources without altering data", async () => {
    await authenticateAsStaff();
    const before = {
      dishes: await countRows("dishes"),
      vendors: await countRows("vendors"),
      packages: await countRows("packages"),
    };

    const badIds: unknown[] = [
      "1 OR 1=1",
      "1; DROP TABLE dishes; --",
      "1' UNION SELECT * FROM staff_users --",
      "abc",
      "",
      0,
      -7,
      1.5,
      [1],
      { id: 1 },
    ];
    for (const id of badIds) {
      const patch = await managePATCH(
        jsonRequest(
          "/api/staff/manage",
          { resource: "dishes", id, data: { name: "hijacked" } },
          { method: "PATCH", ip: uniqueIp() },
        ),
      );
      expect([400, 404], JSON.stringify(id)).toContain(patch.status);
      if (patch.status === 400) {
        const body = await readJsonBody(patch);
        expect(["Invalid request data", "Record id is required"]).toContain(body.error);
      }
      const del = await manageDELETE(
        jsonRequest("/api/staff/manage", { resource: "dishes", id }, { method: "DELETE", ip: uniqueIp() }),
      );
      expect([400, 404], `delete ${JSON.stringify(id)}`).toContain(del.status);
    }

    const badResource = await managePATCH(
      jsonRequest(
        "/api/staff/manage",
        { resource: "dishes; DROP TABLE dishes; --", id: 1, data: { name: "x" } },
        { method: "PATCH", ip: uniqueIp() },
      ),
    );
    expect(badResource.status).toBe(400);
    expect(await readJsonBody(badResource)).toMatchObject({ error: "Unknown resource", code: "BAD_REQUEST" });

    const unknownIdDelete = await manageDELETE(
      jsonRequest("/api/staff/manage", { resource: "dishes", id: 999_999_999 }, { method: "DELETE", ip: uniqueIp() }),
    );
    expect(unknownIdDelete.status).toBe(404);
    expect(await readJsonBody(unknownIdDelete)).toEqual({ error: "Record not found", code: "NOT_FOUND" });

    expect(await countRows("dishes")).toBe(before.dishes);
    expect(await countRows("vendors")).toBe(before.vendors);
    expect(await countRows("packages")).toBe(before.packages);
  });
});

describe("cross-site scripting and HTML sanitisation", () => {
  const DISH_XSS =
    '<script>alert("x")</script><p onclick="evil()" style="color:red">Hello <strong>world</strong> <a href="javascript:alert(1)">link</a></p>' +
    '<img src=x onerror=alert(2)><iframe src="https://evil.example"></iframe><svg onload=alert(3)></svg>' +
    '<ul><li>Item</li></ul><h1>Not allowed</h1>';

  it("sanitises dish descriptions on create and update and strips dangerous URLs", async () => {
    await authenticateAsStaff();
    const created = await managePOST(
      jsonRequest(
        "/api/staff/manage",
        {
          resource: "dishes",
          data: {
            name: `${MARKER} xss dish`,
            slug: "zz-test-pen-xss-dish",
            category: "Test",
            description: DISH_XSS,
            price: 299,
          },
        },
        { ip: uniqueIp() },
      ),
    );
    expect(created.status).toBe(201);
    const createdBody = await readJsonBody<{ row: { id: number; description: string } }>(created);
    const dishId = createdBody.row.id;
    const stored = createdBody.row.description;
    expect(stored).toBe(cleanRichText(DISH_XSS));
    expect(stored).toContain("<p>Hello <strong>world</strong>");
    expect(stored).toContain("<ul><li>Item</li></ul>");
    expect(stored).not.toMatch(/<script|<img|<iframe|<svg|<h1|<a\b/i);
    expect(stored).not.toMatch(/onclick|onerror|onload|javascript:|style=/i);
    expect(stored).not.toContain("alert(");

    const patchPayload = '<h2>Title</h2><p style="color:red">Safe <em>em</em></p><script>bad()</script>';
    const patched = await managePATCH(
      jsonRequest(
        "/api/staff/manage",
        { resource: "dishes", id: dishId, data: { description: patchPayload } },
        { method: "PATCH", ip: uniqueIp() },
      ),
    );
    expect(patched.status).toBe(200);
    const [row] = await sql<{ description: string }>("SELECT description FROM dishes WHERE id = $1", [dishId]);
    expect(row.description).toBe(cleanRichText(patchPayload));
    expect(row.description).toContain("<h2>Title</h2>");
    expect(row.description).toContain("<em>em</em>");
    expect(row.description).not.toMatch(/<script|style=|bad\(/i);

    const catalogResponse = await catalogGET(buildRequest("/api/catalog"));
    expect(catalogResponse.status).toBe(200);
    const catalogText = await catalogResponse.text();
    expect(catalogText).not.toContain('<script>alert("x")</script>');
    expect(catalogText).not.toContain("onerror=alert");

    for (const badUrl of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "//evil.example/x.png",
      "/uploads/../secret.png",
      "/uploads/a b.png",
      "http://example.com/space here.png",
    ]) {
      expect(isSafeAssetUrl(badUrl), badUrl).toBe(false);
      const rejected = await managePOST(
        jsonRequest(
          "/api/staff/manage",
          {
            resource: "dishes",
            data: { name: `${MARKER} bad url`, category: "Test", price: 100, imageUrl: badUrl },
          },
          { ip: uniqueIp() },
        ),
      );
      expect(rejected.status, badUrl).toBe(400);
      expect(await readJsonBody(rejected)).toMatchObject({ error: "Invalid dish data", code: "BAD_REQUEST" });
    }

    const badVideo = await managePATCH(
      jsonRequest(
        "/api/staff/manage",
        { resource: "dishes", id: dishId, data: { videoUrl: "javascript:alert(1)" } },
        { method: "PATCH", ip: uniqueIp() },
      ),
    );
    expect(badVideo.status).toBe(400);
  });

  it("sanitises package descriptions on create and update", async () => {
    await authenticateAsStaff();
    const xss = '<p onmouseover="steal()">Feast</p><script>steal()</script><blockquote>Quote</blockquote>';
    const created = await managePOST(
      jsonRequest(
        "/api/staff/manage",
        {
          resource: "packages",
          data: {
            name: `${MARKER} xss package`,
            slug: "zz-test-pen-xss-package",
            description: xss,
            basePrice: 400,
            minPlates: 50,
            maxPlates: 200,
            minDiscount: 0,
            maxDiscount: 10,
          },
        },
        { ip: uniqueIp() },
      ),
    );
    expect(created.status).toBe(201);
    const body = await readJsonBody<{ row: { id: number; description: string } }>(created);
    expect(body.row.description).toBe(cleanRichText(xss));
    expect(body.row.description).toContain("<p>Feast</p>");
    expect(body.row.description).toContain("<blockquote>Quote</blockquote>");
    expect(body.row.description).not.toMatch(/script|onmouseover|steal/i);

    const patched = await managePATCH(
      jsonRequest(
        "/api/staff/manage",
        {
          resource: "packages",
          id: body.row.id,
          data: { description: '<em>Updated</em><img src=x onerror=alert(1)>' },
        },
        { method: "PATCH", ip: uniqueIp() },
      ),
    );
    expect(patched.status).toBe(200);
    const [row] = await sql<{ description: string }>("SELECT description FROM packages WHERE id = $1", [body.row.id]);
    expect(row.description).toBe("<em>Updated</em>");
  });
});

describe("mass assignment and prototype pollution", () => {
  it("strips unknown fields from manage payloads and never honours injected ids", async () => {
    await authenticateAsStaff();
    const response = await managePOST(
      jsonRequest(
        "/api/staff/manage",
        {
          resource: "vendors",
          id: 424242,
          extraTopLevel: "ignored",
          data: {
            id: 424242,
            createdAt: "1999-01-01T00:00:00.000Z",
            name: `${MARKER} mass vendor`,
            category: "Food",
            phone: "9999999999",
            whatsapp: "9999999999",
            notes: "ok",
            isAdmin: true,
            role: "admin",
          },
        },
        { ip: uniqueIp() },
      ),
    );
    expect(response.status).toBe(201);
    const body = await readJsonBody<{ row: Record<string, unknown> }>(response);
    expect(body.row.id).not.toBe(424242);
    expect(body.row.name).toBe(`${MARKER} mass vendor`);
    expect(body.row).not.toHaveProperty("isAdmin");
    expect(body.row).not.toHaveProperty("role");
    expect(body.row).not.toHaveProperty("extraTopLevel");
    const createdAt = body.row.createdAt as string | undefined;
    if (createdAt) expect(String(createdAt)).not.toContain("1999-01-01");

    const dish = await managePOST(
      jsonRequest(
        "/api/staff/manage",
        {
          resource: "dishes",
          data: {
            id: 1,
            name: `${MARKER} mass dish`,
            slug: "zz-test-pen-mass-dish",
            category: "Test",
            price: 120,
            ingredients: [{ stockItemId: 1, quantityPerPlate: 99 }],
            createdAt: "1999-01-01T00:00:00.000Z",
          },
        },
        { ip: uniqueIp() },
      ),
    );
    expect(dish.status).toBe(201);
    const dishBody = await readJsonBody<{ row: { id: number; createdAt: unknown } }>(dish);
    expect(dishBody.row.id).not.toBe(1);
    expect(String(dishBody.row.createdAt)).not.toContain("1999-01-01");
    const links = await sql<{ count: number }>(
      "SELECT count(*)::int AS count FROM dish_ingredients WHERE dish_id = $1",
      [dishBody.row.id],
    );
    expect(links[0].count).toBe(0);
  });

  it("is not vulnerable to __proto__ / constructor prototype pollution through request bodies", async () => {
    const payload =
      '{"username":"founder","password":"wrong","__proto__":{"alHameediPolluted":"login"},"constructor":{"prototype":{"alHameediPolluted":"login2"}}}';
    const login = await loginPOST(await rawRequest("/api/auth/login", payload, { ip: uniqueIp() }));
    expect(login.status).toBe(401);

    const enquiryRaw =
      '{"name":"' +
      `${MARKER} proto` +
      '","phone":"9876543210","eventDate":"' +
      addDaysISO(todayISO(), 5) +
      '","guests":40,"message":"__proto__ probe","__proto__":{"alHameediPolluted":"enquiry"},"constructor":{"prototype":{"alHameediPolluted":"enquiry2"}}}';
    const enquiry = await enquiriesPOST(await rawRequest("/api/enquiries", enquiryRaw, { ip: uniqueIp() }));
    expect(enquiry.status).toBe(201);

    await authenticateAsStaff();
    const manageRaw =
      '{"resource":"vendors","__proto__":{"alHameediPolluted":"manage"},"data":{"name":"' +
      `${MARKER} proto vendor` +
      '","category":"Food","phone":"1","whatsapp":"1","__proto__":{"alHameediPolluted":"manage2"}}}';
    const manage = await managePOST(await rawRequest("/api/staff/manage", manageRaw, { ip: uniqueIp() }));
    expect(manage.status).toBe(201);

    expect(({} as Record<string, unknown>).alHameediPolluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).alHameediPolluted).toBeUndefined();
    expect(([] as unknown as Record<string, unknown>).alHameediPolluted).toBeUndefined();
  });

  it("uses the last duplicate JSON key and rejects parameter-polluted arrays", async () => {
    const duplicateLogin =
      '{"username":"founder","username":"does-not-exist","password":"hameedi2026"}';
    const login = await loginPOST(await rawRequest("/api/auth/login", duplicateLogin, { ip: uniqueIp() }));
    expect(login.status).toBe(401);
    expect(login.headers.get("set-cookie")).toBeNull();

    const pollutedEnquiry = await enquiriesPOST(
      jsonRequest(
        "/api/enquiries",
        enquiryBody({ guests: [50], name: ["array-name"], packageId: [1], dishIds: "not-an-array" }),
        { ip: uniqueIp() },
      ),
    );
    expect(pollutedEnquiry.status).toBe(400);
    expect((await readJsonBody(pollutedEnquiry)).code).toBe("BAD_REQUEST");
  });
});

describe("malicious uploads and path traversal", () => {
  it("ignores traversal filenames and writes only a random WebP under the upload directory", async () => {
    await authenticateAsStaff();
    const png = await makePng();
    for (const filename of ["../../evil.png", "..\\..\\evil.png", "evil.html"]) {
      const response = await uploadPOST(
        uploadRequest(new File([new Uint8Array(png)], filename, { type: "image/png" })),
      );
      expect(response.status, filename).toBe(200);
      const body = await readJsonBody<{ url: string; format: string; bytes: number }>(response);
      expect(body.format).toBe("webp");
      expect(body.url).toMatch(/^\/uploads\/\d+-[a-f0-9]{16}\.webp$/);
      expect(body.url).not.toContain("evil");
      expect(body.url).not.toContain("..");
      uploadedUrls.push(body.url);
      const filePath = uploadFilePath(path.basename(body.url));
      const info = await stat(filePath);
      expect(info.isFile()).toBe(true);
      const header = await readFile(filePath);
      expect(header.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(header.subarray(8, 12).toString("ascii")).toBe("WEBP");
    }
  });

  it("re-encodes GIF/HTML polyglots so embedded markup never reaches disk", async () => {
    await authenticateAsStaff();
    const gif = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 255, g: 0, b: 0 } } })
      .gif()
      .toBuffer();
    const polyglot = Buffer.concat([gif, Buffer.from("<script>alert('polyglot')</script>")]);
    const response = await uploadPOST(
      uploadRequest(new File([new Uint8Array(polyglot)], "evil.html", { type: "image/gif" })),
    );
    expect(response.status).toBe(200);
    const body = await readJsonBody<{ url: string; format: string }>(response);
    expect(body.format).toBe("webp");
    uploadedUrls.push(body.url);
    const output = await readFile(uploadFilePath(path.basename(body.url)));
    expect(output.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(output.subarray(8, 12).toString("ascii")).toBe("WEBP");
    const text = output.toString("latin1");
    expect(text).not.toContain("<script");
    expect(text).not.toContain("polyglot");
  });

  it("rejects HTML/SVG/script MIME types even when the filename looks like an image", async () => {
    await authenticateAsStaff();
    for (const type of ["image/svg+xml", "text/html", "application/javascript"]) {
      const response = await uploadPOST(
        uploadRequest(new File(["<script>alert(1)</script>"], "photo.png", { type })),
      );
      expect(response.status, type).toBe(400);
      expect(await readJsonBody(response)).toMatchObject({
        error: expect.stringContaining("Only JPEG, PNG, WebP, GIF or AVIF images"),
        code: "BAD_REQUEST",
      });
    }
  });
});

describe("request hardening and CSRF defences", () => {
  it("rejects non-JSON content types on every JSON API (415) but accepts +json", async () => {
    for (const contentType of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) {
      const login = await loginPOST(
        await rawRequest("/api/auth/login", JSON.stringify({ username: "founder", password: "hameedi2026" }), {
          contentType,
          ip: uniqueIp(),
        }),
      );
      expect(login.status, contentType).toBe(415);
      expect(await readJsonBody(login)).toEqual({
        error: "Content-Type must be application/json",
        code: "UNSUPPORTED_MEDIA_TYPE",
      });

      const enquiry = await enquiriesPOST(
        await rawRequest("/api/enquiries", JSON.stringify(enquiryBody()), { contentType, ip: uniqueIp() }),
      );
      expect(enquiry.status, contentType).toBe(415);
    }

    await authenticateAsStaff();
    const manage = await managePOST(
      await rawRequest(
        "/api/staff/manage",
        JSON.stringify({ resource: "vendors", data: { name: `${MARKER} csrf`, category: "X", phone: "1", whatsapp: "1" } }),
        { contentType: "text/plain", ip: uniqueIp() },
      ),
    );
    expect(manage.status).toBe(415);

    const jsonCharset = await loginPOST(
      await rawRequest("/api/auth/login", JSON.stringify({ username: "founder", password: "hameedi2026" }), {
        contentType: "application/json; charset=utf-8",
        ip: uniqueIp(),
      }),
    );
    expect(jsonCharset.status).toBe(200);
    const vendorPatch = await managePATCH(
      await rawRequest(
        "/api/staff/manage",
        JSON.stringify({ resource: "vendors", id: 999_999_999, data: { notes: "noop" } }),
        { contentType: "application/merge-patch+json", method: "PATCH", ip: uniqueIp() },
      ),
    );
    expect(vendorPatch.status).toBe(404);
  });

  it("rejects oversized JSON bodies and deeply nested payloads without 500s", async () => {
    const huge = JSON.stringify(enquiryBody({ message: "A".repeat(1_100_000) }));
    const oversized = await enquiriesPOST(
      await rawRequest("/api/enquiries", huge, { ip: uniqueIp() }),
    );
    expect(oversized.status).toBe(413);
    expect(await readJsonBody(oversized)).toEqual({
      error: "Request body is too large",
      code: "PAYLOAD_TOO_LARGE",
    });

    const deep = "[".repeat(5000) + "0" + "]".repeat(5000);
    const deepResponse = await enquiriesPOST(await rawRequest("/api/enquiries", deep, { ip: uniqueIp() }));
    expect(deepResponse.status).toBe(400);
    const deepText = await deepResponse.text();
    expect(deepText).not.toMatch(/stack|node_modules|RangeError|at JSON\.parse/i);

    const malformed = await loginPOST(await rawRequest("/api/auth/login", "{not-json", { ip: uniqueIp() }));
    expect(malformed.status).toBe(400);
    expect(await readJsonBody(malformed)).toEqual({ error: "Invalid JSON body", code: "BAD_REQUEST" });
  });

  it("returns only operator-safe errors for constraint violations and missing references", async () => {
    await authenticateAsStaff();
    const payload = {
      resource: "dishes",
      data: { name: `${MARKER} dup slug`, slug: "zz-test-pen-dup-slug", category: "Test", price: 150 },
    };
    expect((await managePOST(jsonRequest("/api/staff/manage", payload, { ip: uniqueIp() }))).status).toBe(201);
    const duplicate = await managePOST(jsonRequest("/api/staff/manage", payload, { ip: uniqueIp() }));
    expect(duplicate.status).toBe(409);
    const duplicateText = await duplicate.text();
    expect(JSON.parse(duplicateText)).toEqual({
      error: "A record with that value already exists",
      code: "CONFLICT",
    });
    expect(duplicateText).not.toMatch(/duplicate key|constraint|dishes_|insert into|postgres/i);

    const missingVendor = await managePOST(
      jsonRequest(
        "/api/staff/manage",
        {
          resource: "stockItems",
          data: {
            vendorId: 999_999_999,
            name: `${MARKER} orphan stock`,
            unit: "kg",
            unitPrice: 50,
            lastPurchasedAt: todayISO(),
          },
        },
        { ip: uniqueIp() },
      ),
    );
    expect(missingVendor.status).toBe(400);
    const missingText = await missingVendor.text();
    expect(JSON.parse(missingText)).toEqual({
      error: "A referenced record does not exist or is still in use",
      code: "BAD_REQUEST",
    });
    expect(missingText).not.toMatch(/foreign key|constraint|stock_items|detail|postgres/i);
  });

  it("never includes stack traces, SQL or server secrets in error responses", async () => {
    await authenticateAsStaff();
    const responses: Response[] = [
      await loginPOST(jsonRequest("/api/auth/login", { username: "founder", password: "nope" }, { ip: uniqueIp() })),
      await enquiriesPOST(jsonRequest("/api/enquiries", enquiryBody({ guests: 0 }), { ip: uniqueIp() })),
      await managePOST(
        jsonRequest("/api/staff/manage", { resource: "nope", data: {} }, { ip: uniqueIp() }),
      ),
      await managePOST(
        jsonRequest("/api/staff/manage", { resource: "dishes", data: { name: "" } }, { ip: uniqueIp() }),
      ),
    ];
    for (const response of responses) {
      expect(response.status).toBeGreaterThanOrEqual(400);
      const text = await response.text();
      expect(text).not.toMatch(/node_modules|\.ts:\d+|at\s+[\w$.]+\s+\(|select\s+|insert\s+into|update\s+\w+\s+set|delete\s+from/i);
      expect(text).not.toContain(process.env.AUTH_SECRET as string);
      if (process.env.DATABASE_URL) expect(text).not.toContain(process.env.DATABASE_URL);
      expect(response.headers.get("x-powered-by")).toBeNull();
    }
  });

  it("exposes only the intended HTTP methods on every API route module", () => {
    const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"] as const;
    const expected: Array<[string, Record<string, unknown>, string[]]> = [
      ["auth/login", loginRoute, ["POST"]],
      ["auth/logout", logoutRoute, ["POST"]],
      ["catalog", { GET: catalogGET }, ["GET"]],
      ["client-logs", clientLogsRoute, ["POST"]],
      ["enquiries", enquiriesRoute, ["POST"]],
      ["health", healthRoute, ["GET"]],
      ["staff/auto-prep", autoPrepRoute, ["POST"]],
      ["staff/backup", backupRoute, ["GET"]],
      ["staff/convert-enquiry", convertRoute, ["POST"]],
      ["staff/data", dataRoute, ["GET"]],
      ["staff/manage", manageRoute, ["DELETE", "PATCH", "POST"]],
      ["staff/upload", uploadRoute, ["POST"]],
    ];
    for (const [name, module, methods] of expected) {
      const exported = HTTP_METHODS.filter((method) => typeof module[method] === "function").sort();
      expect(exported, name).toEqual([...methods].sort());
    }
  });

  it("documents the security headers, disabled powered-by header and restricted image hosts", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await (nextConfig.headers as () => Promise<Array<{ source: string; headers: Array<{ key: string; value: string }> }>>)();
    const globalRule = rules.find((rule) => rule.source === "/:path*");
    expect(globalRule).toBeTruthy();
    const headers = Object.fromEntries((globalRule?.headers ?? []).map((header) => [header.key, header.value]));
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=()");
    expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(headers["X-DNS-Prefetch-Control"]).toBe("off");
    expect(headers["Strict-Transport-Security"]).toBe("max-age=63072000; includeSubDomains; preload");

    const uploadRule = rules.find((rule) => rule.source === "/uploads/:path*");
    expect(uploadRule).toBeTruthy();
    const uploadHeaders = Object.fromEntries((uploadRule?.headers ?? []).map((header) => [header.key, header.value]));
    expect(uploadHeaders["Cache-Control"]).toBe("public, max-age=31536000, immutable");
    expect(uploadHeaders["X-Content-Type-Options"]).toBe("nosniff");
    expect(uploadHeaders["X-Frame-Options"]).toBe("DENY");
    expect(uploadHeaders["Cross-Origin-Opener-Policy"]).toBe("same-origin");

    // The CSP is generated per request in the proxy so every response carries a
    // fresh nonce that Next.js stamps onto framework and inline scripts.
    const proxyResponse = proxy(buildRequest("/"));
    const csp = proxyResponse.headers.get("content-security-policy") ?? "";
    const nonceMatch = /'nonce-([^']+)'/.exec(csp);
    expect(nonceMatch).toBeTruthy();
    const nonce = (nonceMatch as RegExpExecArray)[1];
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("script-src-attr 'none'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("ws:");
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(proxyResponse.headers.get("x-middleware-request-x-nonce")).toBe(nonce);

    const secondResponse = proxy(buildRequest("/"));
    expect(secondResponse.headers.get("content-security-policy")).not.toContain(nonce);

    const remotePatterns = (nextConfig.images?.remotePatterns ?? []) as Array<Record<string, unknown>>;
    expect(remotePatterns).toHaveLength(1);
    expect(remotePatterns[0]).toMatchObject({ protocol: "https", hostname: "images.pexels.com" });
    expect(remotePatterns.some((pattern) => pattern.hostname === "**" || pattern.hostname === "*")).toBe(false);
  });

  it("keeps health output minimal and free of infrastructure details", async () => {
    const response = await healthGET(buildRequest("/api/health"));
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      status: "ok",
      service: "Al-Hameedi Caterings",
      database: "connected",
    });
    expect(text).not.toMatch(/postgres|5432|host|version|stack/i);
  });
});
