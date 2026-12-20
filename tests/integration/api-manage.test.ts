import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DELETE as manageDELETE, PATCH as managePATCH, POST as managePOST } from "@/app/api/staff/manage/route";
import { ensureSeeded } from "@/db/seed";
import { clearRateLimits } from "@/lib/rate-limit";
import { addDaysISO, todayISO } from "@/lib/dates";
import {
  authenticateAsStaff,
  buildRequest,
  jsonRequest,
  readJsonBody,
  signOutTestStaff,
  uniqueIp,
} from "../helpers/api";
import { cleanupTestData, closePool, sql } from "../helpers/db";
import { clearTestCookies } from "../shims/next-headers";

type Json = Record<string, any>;
const MARKER = "__T__ manage";

let seedEventId = 0;
let seedVendorId = 0;
let seedStockId = 0;
let seedEquipmentId = 0;
let seedStaffId = 0;
let seedDishIds: number[] = [];

beforeAll(async () => {
  await ensureSeeded();
  await cleanupTestData();
  const [event] = await sql<{ id: number }>("SELECT id FROM events ORDER BY id LIMIT 1");
  const [vendor] = await sql<{ id: number }>("SELECT id FROM vendors ORDER BY id LIMIT 1");
  const [stock] = await sql<{ id: number; unit_price: string }>("SELECT id, unit_price FROM stock_items ORDER BY id LIMIT 1");
  const [equipment] = await sql<{ id: number }>("SELECT id FROM equipment ORDER BY id LIMIT 1");
  const [staff] = await sql<{ id: number }>("SELECT id FROM staff_members ORDER BY id LIMIT 1");
  const dishRows = await sql<{ id: number }>("SELECT id FROM dishes ORDER BY id LIMIT 3");
  seedEventId = event.id;
  seedVendorId = vendor.id;
  seedStockId = stock.id;
  seedEquipmentId = equipment.id;
  seedStaffId = staff.id;
  seedDishIds = dishRows.map((row) => row.id);
});

beforeEach(async () => {
  clearRateLimits();
  clearTestCookies();
  await authenticateAsStaff();
});

afterEach(async () => {
  signOutTestStaff();
  await cleanupTestData();
});

afterAll(async () => {
  clearTestCookies();
  await cleanupTestData();
  await closePool();
});

function postManage(body: unknown, ip = uniqueIp()) {
  return managePOST(jsonRequest("/api/staff/manage", body, { method: "POST", ip }));
}

function patchManage(body: unknown, ip = uniqueIp()) {
  return managePATCH(jsonRequest("/api/staff/manage", body, { method: "PATCH", ip }));
}

function deleteManage(body: unknown, ip = uniqueIp()) {
  return manageDELETE(jsonRequest("/api/staff/manage", body, { method: "DELETE", ip }));
}

async function expectJsonError(response: Response, status: number, code: string): Promise<Json> {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const body = (await response.json()) as Json;
  expect(body.code).toBe(code);
  expect(typeof body.error).toBe("string");
  return body;
}

describe("manage route guards and envelopes", () => {
  it("rejects unauthenticated mutations for every verb", async () => {
    signOutTestStaff();
    const post = await postManage({ resource: "vendors", data: { name: `${MARKER} anon` } });
    await expectJsonError(post, 401, "UNAUTHORIZED");
    const patch = await patchManage({ resource: "vendors", id: 1, data: { name: "x" } });
    await expectJsonError(patch, 401, "UNAUTHORIZED");
    const del = await deleteManage({ resource: "vendors", id: 1 });
    await expectJsonError(del, 401, "UNAUTHORIZED");
  });

  it("validates request envelopes and record ids", async () => {
    const invalid = await postManage({ resource: "" });
    await expectJsonError(invalid, 400, "BAD_REQUEST");

    const malformed = await managePOST(
      buildRequest("/api/staff/manage", {
        method: "POST",
        ip: uniqueIp(),
        headers: { "content-type": "application/json" },
        body: "{broken",
      }),
    );
    await expectJsonError(malformed, 400, "BAD_REQUEST");

    for (const id of [undefined, 0, -3, 1.5, "abc", "", 1_000_000_001]) {
      const response = await patchManage({ resource: "vendors", id, data: { name: "x" } });
      const body = await expectJsonError(response, 400, "BAD_REQUEST");
      expect(body.error).toBe("Record id is required");
    }
    const nullId = await patchManage({ resource: "vendors", id: null, data: { name: "x" } });
    expect((await expectJsonError(nullId, 400, "BAD_REQUEST")).error).toBe("Invalid request data");
    // Numeric string ids are accepted for simple resources.
    await expectJsonError(await patchManage({ resource: "vendors", id: "999999999", data: { name: "x" } }), 404, "NOT_FOUND");

    const unknownPost = await postManage({ resource: "settings", data: {} });
    expect((await expectJsonError(unknownPost, 400, "BAD_REQUEST")).error).toBe("Unknown resource");
    const unknownPatch = await patchManage({ resource: "settings", id: 1, data: {} });
    expect((await expectJsonError(unknownPatch, 400, "BAD_REQUEST")).error).toBe("Unknown resource");
    const unknownDelete = await deleteManage({ resource: "settings", id: 1 });
    expect((await expectJsonError(unknownDelete, 400, "BAD_REQUEST")).error).toBe("Unknown resource");
  });
});

describe("dishes resource", () => {
  it("creates a dish with sanitized rich text, slug, ingredient and equipment links", async () => {
    const response = await postManage({
      resource: "dishes",
      data: {
        name: `  ${MARKER} Dum Biryani  `,
        category: "Biryani & Rice",
        description: `<p>Rich <strong>aroma</strong><script>alert("x")</script><a href="javascript:alert(1)" onclick="evil()">bad</a></p><img src=x onerror=alert(1)>`,
        price: "475.5",
        imageUrl: "/uploads/zz-dish.webp",
        vegetarian: "false",
        spiceLevel: 2,
        featured: 1,
        published: "true",
        // Unknown fields are stripped by the schema.
        isAdmin: true,
        id: 999_999,
      },
      ingredients: [
        { stockItemId: seedStockId, quantityPerPlate: 0.5 },
        { stockItemId: seedStockId, quantityPerPlate: 0.25 },
        { stockItemId: seedEquipmentId + 1, quantityPerPlate: 0 },
      ],
      equipmentLinks: [
        { equipmentId: seedEquipmentId, quantityPer100Plates: 3 },
        { equipmentId: seedEquipmentId, quantityPer100Plates: 5 },
        { equipmentId: seedEquipmentId + 1, quantityPer100Plates: 0 },
      ],
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { ok: boolean; row: Json };
    expect(body.ok).toBe(true);
    const row = body.row;
    expect(row).toMatchObject({
      name: `${MARKER} Dum Biryani`,
      slug: "t-manage-dum-biryani",
      category: "Biryani & Rice",
      price: 475.5,
      imageUrl: "/uploads/zz-dish.webp",
      videoUrl: "",
      vegetarian: false,
      spiceLevel: 2,
      featured: true,
      published: true,
    });
    expect(row.id).not.toBe(999_999);
    expect(row.description).toContain("<strong>aroma</strong>");
    expect(row.description).not.toContain("<script");
    expect(row.description).not.toContain("javascript:");
    expect(row.description).not.toContain("onclick");
    expect(row.description).not.toContain("onerror");

    const ingredients = await sql<{ stock_item_id: number; quantity_per_plate: string }>(
      "SELECT stock_item_id, quantity_per_plate FROM dish_ingredients WHERE dish_id = $1",
      [row.id],
    );
    expect(ingredients).toHaveLength(1);
    expect(Number(ingredients[0].quantity_per_plate)).toBeCloseTo(0.25, 4);
    const links = await sql<{ equipment_id: number; quantity_per_100_plates: string }>(
      "SELECT equipment_id, quantity_per_100_plates FROM dish_equipment WHERE dish_id = $1",
      [row.id],
    );
    expect(links).toHaveLength(1);
    expect(Number(links[0].quantity_per_100_plates)).toBeCloseTo(5, 2);

    // New dish is returned by the public catalog when published.
    const [stored] = await sql<{ published: boolean }>("SELECT published FROM dishes WHERE id = $1", [row.id]);
    expect(stored.published).toBe(true);
  });

  it("creates unpublished dishes with explicit slugs and validates inputs", async () => {
    const slug = `zz-test-manage-${Date.now()}`;
    const response = await postManage({
      resource: "dishes",
      data: {
        name: `${MARKER} Hidden Dish`,
        slug,
        category: "Starters",
        price: 300,
        published: false,
      },
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { row: Json };
    expect(body.row).toMatchObject({ slug, published: false, vegetarian: true, spiceLevel: 1, featured: false });

    const duplicate = await postManage({
      resource: "dishes",
      data: { name: `${MARKER} Duplicate`, slug, category: "Starters", price: 300 },
    });
    await expectJsonError(duplicate, 409, "CONFLICT");

    const invalidCases = [
      { name: `${MARKER} bad`, category: "Starters", price: 0 },
      { name: `${MARKER} bad`, category: "Starters", price: 100, imageUrl: "javascript:alert(1)" },
      { name: `${MARKER} bad`, category: "Starters", price: 100, slug: "Bad Slug" },
      { name: `${MARKER} bad`, category: "Starters", price: 100, spiceLevel: 5 },
      { name: "", category: "Starters", price: 100 },
    ];
    for (const data of invalidCases) {
      const bad = await postManage({ resource: "dishes", data });
      await expectJsonError(bad, 400, "BAD_REQUEST");
    }
    const tooManyLinks = await postManage({
      resource: "dishes",
      data: { name: `${MARKER} too many`, category: "Starters", price: 100 },
      ingredients: Array.from({ length: 101 }, () => ({ stockItemId: seedStockId, quantityPerPlate: 1 })),
    });
    await expectJsonError(tooManyLinks, 400, "BAD_REQUEST");
  });

  it("updates dishes, replaces links and handles missing records", async () => {
    const created = await postManage({
      resource: "dishes",
      data: { name: `${MARKER} Editable`, category: "Starters", price: 250, description: "<p>Old</p>" },
      ingredients: [{ stockItemId: seedStockId, quantityPerPlate: 0.1 }],
      equipmentLinks: [{ equipmentId: seedEquipmentId, quantityPer100Plates: 1 }],
    });
    const dishId = ((await created.json()) as { row: Json }).row.id as number;

    const noChanges = await patchManage({ resource: "dishes", id: dishId, data: {} });
    await expectJsonError(noChanges, 400, "BAD_REQUEST");

    const updated = await patchManage({
      resource: "dishes",
      id: dishId,
      data: { price: 325, description: "<p>New <b>taste</b></p><script>bad()</script>", published: false },
      ingredients: [{ stockItemId: seedStockId, quantityPerPlate: 0.4 }],
      equipmentLinks: [],
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toEqual({ ok: true });

    const [dishRow] = await sql<{ price: string; description: string; published: boolean }>(
      "SELECT price, description, published FROM dishes WHERE id = $1",
      [dishId],
    );
    expect(Number(dishRow.price)).toBe(325);
    expect(dishRow.published).toBe(false);
    expect(dishRow.description).toContain("<b>taste</b>");
    expect(dishRow.description).not.toContain("<script");
    const links = await sql("SELECT id FROM dish_equipment WHERE dish_id = $1", [dishId]);
    expect(links).toHaveLength(0);
    const ingredients = await sql<{ quantity_per_plate: string }>(
      "SELECT quantity_per_plate FROM dish_ingredients WHERE dish_id = $1",
      [dishId],
    );
    expect(ingredients).toHaveLength(1);
    expect(Number(ingredients[0].quantity_per_plate)).toBeCloseTo(0.4, 4);

    // Links-only patch is accepted even with an empty data object.
    const linksOnly = await patchManage({
      resource: "dishes",
      id: dishId,
      data: {},
      equipmentLinks: [{ equipmentId: seedEquipmentId, quantityPer100Plates: 2 }],
    });
    expect(linksOnly.status).toBe(200);
    expect(await sql("SELECT id FROM dish_equipment WHERE dish_id = $1", [dishId])).toHaveLength(1);

    await expectJsonError(await patchManage({ resource: "dishes", id: 999_999_999, data: { price: 100 } }), 404, "NOT_FOUND");
    await expectJsonError(await patchManage({ resource: "dishes", id: dishId, data: { price: -5 } }), 400, "BAD_REQUEST");
  });

  it("deletes dishes and reports missing records", async () => {
    const created = await postManage({
      resource: "dishes",
      data: { name: `${MARKER} Deletable`, category: "Breads", price: 60 },
    });
    const dishId = ((await created.json()) as { row: Json }).row.id as number;
    const deleted = await deleteManage({ resource: "dishes", id: dishId });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ ok: true });
    expect(await sql("SELECT id FROM dishes WHERE id = $1", [dishId])).toHaveLength(0);
    await expectJsonError(await deleteManage({ resource: "dishes", id: dishId }), 404, "NOT_FOUND");
    await expectJsonError(await deleteManage({ resource: "dishes" }), 400, "BAD_REQUEST");
  });
});

describe("packages resource", () => {
  const basePackage = () => ({
    name: `${MARKER} Royal Feast`,
    description: "<p>Feast <em>fit for royals</em></p><script>alert(1)</script>",
    basePrice: 650,
    minPlates: 100,
    maxPlates: 500,
    minDiscount: 0,
    maxDiscount: 20,
    imageUrl: "https://images.pexels.com/photos/1/a.jpeg",
    featured: true,
    published: true,
  });

  it("creates a package with deduplicated dishes and sanitized description", async () => {
    const response = await postManage({
      resource: "packages",
      data: basePackage(),
      dishIds: [seedDishIds[0], seedDishIds[1], seedDishIds[0], "not-valid"],
    });
    await expectJsonError(response, 400, "BAD_REQUEST");

    const valid = await postManage({
      resource: "packages",
      data: basePackage(),
      dishIds: [seedDishIds[0], seedDishIds[1], seedDishIds[0]],
    });
    expect(valid.status).toBe(201);
    const row = ((await valid.json()) as { row: Json }).row;
    expect(row).toMatchObject({
      name: `${MARKER} Royal Feast`,
      basePrice: 650,
      minPlates: 100,
      maxPlates: 500,
      minDiscount: 0,
      maxDiscount: 20,
      featured: true,
      published: true,
    });
    expect(row.slug).toContain("royal-feast");
    expect(row.description).toContain("<em>fit for royals</em>");
    expect(row.description).not.toContain("<script");
    const links = await sql<{ dish_id: number }>("SELECT dish_id FROM package_dishes WHERE package_id = $1", [row.id]);
    expect(links.map((link) => link.dish_id).sort()).toEqual([seedDishIds[0], seedDishIds[1]].sort());

    // Duplicate slug conflicts.
    const duplicate = await postManage({ resource: "packages", data: basePackage(), dishIds: [] });
    await expectJsonError(duplicate, 409, "CONFLICT");

    // Invalid windows and values.
    for (const data of [
      { ...basePackage(), maxPlates: 100 },
      { ...basePackage(), minDiscount: 25, maxDiscount: 20 },
      { ...basePackage(), basePrice: 0 },
      { ...basePackage(), maxDiscount: 96 },
    ]) {
      await expectJsonError(await postManage({ resource: "packages", data, dishIds: [] }), 400, "BAD_REQUEST");
    }
  });

  it("updates packages, validates merged pricing windows and replaces dishes", async () => {
    const created = await postManage({
      resource: "packages",
      data: { ...basePackage(), name: `${MARKER} Editable Package` },
      dishIds: [seedDishIds[0]],
    });
    const pkgId = ((await created.json()) as { row: Json }).row.id as number;

    const noChanges = await patchManage({ resource: "packages", id: pkgId, data: {} });
    await expectJsonError(noChanges, 400, "BAD_REQUEST");

    const updated = await patchManage({
      resource: "packages",
      id: pkgId,
      data: { maxDiscount: 25, description: "<p>Updated</p><iframe src=x></iframe>", maxPlates: 600 },
      dishIds: [seedDishIds[0], seedDishIds[1], seedDishIds[1]],
    });
    expect(updated.status).toBe(200);
    const [row] = await sql<{ max_plates: number; max_discount: string; description: string }>(
      "SELECT max_plates, max_discount, description FROM packages WHERE id = $1",
      [pkgId],
    );
    expect(row.max_plates).toBe(600);
    expect(Number(row.max_discount)).toBe(25);
    expect(row.description).toBe("<p>Updated</p>");
    const links = await sql<{ dish_id: number }>("SELECT dish_id FROM package_dishes WHERE package_id = $1", [pkgId]);
    expect(links.map((link) => link.dish_id).sort()).toEqual([seedDishIds[0], seedDishIds[1]].sort());

    // Merged window validation: lowering maxPlates below stored minPlates fails.
    const badWindow = await patchManage({ resource: "packages", id: pkgId, data: { maxPlates: 50 } });
    const windowError = await expectJsonError(badWindow, 400, "BAD_REQUEST");
    expect(windowError.error).toContain("Maximum plates");
    const badDiscount = await patchManage({ resource: "packages", id: pkgId, data: { minDiscount: 30 } });
    expect((await expectJsonError(badDiscount, 400, "BAD_REQUEST")).error).toContain("Minimum discount");

    // Clearing dishIds empties the join table.
    const cleared = await patchManage({ resource: "packages", id: pkgId, data: {}, dishIds: [] });
    expect(cleared.status).toBe(200);
    expect(await sql("SELECT dish_id FROM package_dishes WHERE package_id = $1", [pkgId])).toHaveLength(0);

    // An unknown package id is checked for existence before window validation.
    await expectJsonError(await patchManage({ resource: "packages", id: 999_999_999, data: { basePrice: 700 } }), 404, "NOT_FOUND");
    // Empty patches are rejected before hitting the database.
    const emptyUnknown = await patchManage({ resource: "packages", id: 999_999_999, data: {} });
    expect((await expectJsonError(emptyUnknown, 400, "BAD_REQUEST")).error).toBe("No changes were provided");
    await expectJsonError(await patchManage({ resource: "packages", id: 999_999_999, data: {}, dishIds: [] }), 404, "NOT_FOUND");
  });

  it("deletes packages and reports missing records", async () => {
    const created = await postManage({
      resource: "packages",
      data: { ...basePackage(), name: `${MARKER} Deletable Package` },
      dishIds: [seedDishIds[0]],
    });
    const pkgId = ((await created.json()) as { row: Json }).row.id as number;
    expect((await deleteManage({ resource: "packages", id: pkgId })).status).toBe(200);
    expect(await sql("SELECT id FROM packages WHERE id = $1", [pkgId])).toHaveLength(0);
    expect(await sql("SELECT id FROM package_dishes WHERE package_id = $1", [pkgId])).toHaveLength(0);
    await expectJsonError(await deleteManage({ resource: "packages", id: pkgId }), 404, "NOT_FOUND");
  });
});

describe("simple resources CRUD", () => {
  const today = todayISO();
  const future = addDaysISO(today, 21);

  function payloads(): Record<string, { create: Json; patch: Json; check?: (row: Json, patched: Json) => void }> {
    return {
      vendors: {
        create: {
          name: `${MARKER} Vendor`,
          category: "Vegetables",
          phone: "9000000100",
          whatsapp: "9000000100",
          extraIgnored: "yes",
          id: 123_456,
        },
        patch: { name: `${MARKER} Vendor Renamed` },
      },
      stockItems: {
        create: {
          vendorId: seedVendorId,
          name: `${MARKER} Paneer`,
          unit: "kg",
          unitPrice: 320,
          lastPurchasedAt: today,
        },
        patch: { unitPrice: 340, vendorId: 0 },
        check: (row, patched) => {
          expect(row.vendorId).toBe(seedVendorId);
          expect(patched.unitPrice).toBe(340);
          expect(patched.vendorId).toBeNull();
          expect(patched.name).toBe(`${MARKER} Paneer`);
        },
      },
      equipment: {
        create: { name: `${MARKER} Warmer`, category: "Serving", rentalRate: 180 },
        patch: { rentalRate: 210 },
        check: (_row, patched) => {
          expect(patched.unit).toBe("day");
          expect(patched.quantityAvailable).toBe(1);
        },
      },
      events: {
        create: {
          clientName: `${MARKER} Client`,
          phone: "9000000101",
          eventDate: future,
          location: "Test Banquet",
          guests: 150,
          eventType: "Wedding",
          totalQuote: 75000,
          notes: `${MARKER} event notes`,
        },
        patch: { status: "Cancelled" },
        check: (row, patched) => {
          expect(row.prepChecklist).toHaveLength(5);
          expect(row.deliveryTime).toBe("12:00");
          expect(patched.status).toBe("Cancelled");
          // Ensure defaults do not overwrite untouched fields.
          expect(patched.eventType).toBe("Wedding");
          expect(patched.clientName).toBe(`${MARKER} Client`);
          expect(patched.guests).toBe(150);
          expect(patched.totalQuote).toBe(75000);
          expect(patched.notes).toBe(`${MARKER} event notes`);
          expect(patched.prepChecklist).toHaveLength(5);
        },
      },
      eventEquipment: {
        create: {
          eventId: seedEventId,
          equipmentId: seedEquipmentId,
          quantity: 3,
          returnDate: future,
        },
        patch: { returned: "true" },
        check: (row, patched) => {
          expect(row.returned).toBe(false);
          expect(patched.returned).toBe(true);
          expect(patched.quantity).toBe(3);
        },
      },
      payments: {
        create: { eventId: seedEventId, amount: 5000, paymentMode: "UPI", paidAt: today },
        patch: { amount: 6500, note: `${MARKER} balance` },
        check: (_row, patched) => {
          expect(patched.amount).toBe(6500);
          expect(patched.note).toBe(`${MARKER} balance`);
          expect(patched.eventId).toBe(seedEventId);
        },
      },
      staffMembers: {
        create: { name: `${MARKER} Waiter`, role: "Waiter", phone: "9000000102", monthlySalary: 18000 },
        patch: { active: false },
        check: (row, patched) => {
          expect(row.active).toBe(true);
          expect(patched.active).toBe(false);
          expect(patched.monthlySalary).toBe(18000);
        },
      },
      expenses: {
        create: {
          category: "Fuel",
          description: `${MARKER} diesel`,
          amount: 2400,
          expenseDate: today,
          paymentMode: "Cash",
        },
        patch: { amount: 2600 },
        check: (_row, patched) => {
          expect(patched.recurring).toBe(false);
          expect(patched.amount).toBe(2600);
        },
      },
      planningItems: {
        create: {
          vendorId: seedVendorId,
          stockItemId: seedStockId,
          itemName: `${MARKER} Plan Item`,
          quantity: 12.5,
          unit: "kg",
          estimatedUnitCost: 95,
          targetDate: future,
        },
        patch: { purchased: true },
        check: (row, patched) => {
          expect(row.kind).toBe("Stock");
          expect(row.purchased).toBe(false);
          expect(patched.purchased).toBe(true);
          expect(patched.quantity).toBe(12.5);
        },
      },
      enquiries: {
        create: {
          name: `${MARKER} Enquiry`,
          phone: "9000000103",
          eventDate: future,
          guests: 90,
        },
        patch: { status: "Contacted" },
        check: (row, patched) => {
          expect(row.status).toBe("New");
          expect(row.eventType).toBe("Celebration");
          expect(patched.status).toBe("Contacted");
          expect(patched.name).toBe(`${MARKER} Enquiry`);
        },
      },
    };
  }

  it("creates, patches and deletes each simple resource without leaking defaults", async () => {
    const defs = payloads();
    for (const [resource, def] of Object.entries(defs)) {
      const created = await postManage({ resource, data: def.create });
      expect(created.status, `${resource} create`).toBe(201);
      const body = (await created.json()) as { ok: boolean; row: Json };
      expect(body.ok).toBe(true);
      const row = body.row;
      expect(Number.isInteger(row.id)).toBe(true);
      if (resource === "vendors") {
        expect(row.id).not.toBe(123_456);
        expect(row).not.toHaveProperty("extraIgnored");
        expect(row.location).toBe("");
      }
      if (resource === "events") {
        expect(row.status).toBe("Confirmed");
      }

      const noChanges = await patchManage({ resource, id: row.id, data: {} });
      await expectJsonError(noChanges, 400, "BAD_REQUEST");

      const patched = await patchManage({ resource, id: row.id, data: def.patch });
      expect(patched.status, `${resource} patch`).toBe(200);
      const patchedBody = (await patched.json()) as { ok: boolean; row: Json };
      expect(patchedBody.ok).toBe(true);
      def.check?.(row, patchedBody.row);

      const invalidPatch = await patchManage({ resource, id: row.id, data: { id: 1, bogus: true } });
      // Unknown keys are stripped, so the body has no recognised changes.
      await expectJsonError(invalidPatch, 400, "BAD_REQUEST");

      const deleted = await deleteManage({ resource, id: row.id });
      expect(deleted.status, `${resource} delete`).toBe(200);
      await expectJsonError(await deleteManage({ resource, id: row.id }), 404, "NOT_FOUND");
    }
  });

  it("stores explicit event menu and checklist payloads", async () => {
    const created = await postManage({
      resource: "events",
      data: {
        clientName: `${MARKER} Custom Event`,
        phone: "9000000111",
        eventDate: future,
        location: "Hall",
        guests: 100,
        menuItems: [
          { dishId: seedDishIds[0], name: "Dish A", quantity: 100, unitPrice: 450 },
          { dishId: seedDishIds[1], name: "Dish B", quantity: "100", unitPrice: "300" },
        ],
        prepChecklist: [{ id: "step-1", label: "Confirm vendor", done: 1 }],
      },
    });
    expect(created.status).toBe(201);
    const row = ((await created.json()) as { row: Json }).row;
    expect(row.menuItems).toHaveLength(2);
    expect(row.menuItems[1]).toMatchObject({ dishId: seedDishIds[1], quantity: 100, unitPrice: 300 });
    expect(row.prepChecklist).toEqual([{ id: "step-1", label: "Confirm vendor", done: true }]);
  });

  it("rejects invalid simple payloads and unknown record ids", async () => {
    await expectJsonError(await postManage({ resource: "vendors", data: { name: "" } }), 400, "BAD_REQUEST");
    await expectJsonError(
      await postManage({ resource: "stockItems", data: { name: "x", unit: "kg", unitPrice: -1, lastPurchasedAt: today } }),
      400,
      "BAD_REQUEST",
    );
    await expectJsonError(
      await postManage({ resource: "events", data: { clientName: "x", phone: "1", eventDate: "bad", location: "y", guests: 1 } }),
      400,
      "BAD_REQUEST",
    );
    await expectJsonError(
      await postManage({ resource: "purchases", data: { quantity: 10, unitPrice: 50, paid: 600, purchaseDate: today, notes: `${MARKER} overpaid` } }),
      400,
      "BAD_REQUEST",
    );
    await expectJsonError(await patchManage({ resource: "vendors", id: 999_999_999, data: { name: "Missing" } }), 404, "NOT_FOUND");
    await expectJsonError(await deleteManage({ resource: "vendors", id: 999_999_999 }), 404, "NOT_FOUND");
  });
});

describe("purchases and payouts expense synchronisation", () => {
  it("creates a purchase, updates stock, syncs the expense and handles paid states", async () => {
    const [beforeStock] = await sql<{ unit_price: string; previous_price: string }>(
      "SELECT unit_price, previous_price FROM stock_items WHERE id = $1",
      [seedStockId],
    );
    const created = await postManage({
      resource: "purchases",
      data: {
        vendorId: seedVendorId,
        stockItemId: seedStockId,
        quantity: 10,
        unitPrice: 55.5,
        paid: 200,
        paymentMode: "UPI",
        purchaseDate: todayISO(),
        notes: `${MARKER} purchase one`,
      },
    });
    expect(created.status).toBe(201);
    const purchase = ((await created.json()) as { row: Json }).row;
    expect(purchase.quantity).toBe(10);
    expect(purchase.total).toBe(555);
    expect(purchase.paid).toBe(200);

    const [stock] = await sql<{ unit_price: string; previous_price: string; last_quantity: string; last_purchased_at: string }>(
      "SELECT unit_price, previous_price, last_quantity, to_char(last_purchased_at, 'YYYY-MM-DD') AS last_purchased_at FROM stock_items WHERE id = $1",
      [seedStockId],
    );
    expect(Number(stock.unit_price)).toBe(55.5);
    expect(Number(stock.previous_price)).toBeCloseTo(Number(beforeStock.unit_price), 2);
    expect(Number(stock.last_quantity)).toBe(10);
    expect(stock.last_purchased_at.slice(0, 10)).toBe(todayISO());

    let expenses = await sql<{ id: number; amount: string; category: string; description: string; expense_date: string; payment_mode: string }>(
      "SELECT id, amount, category, description, expense_date, payment_mode FROM expenses WHERE purchase_id = $1",
      [purchase.id],
    );
    expect(expenses).toHaveLength(1);
    expect(Number(expenses[0].amount)).toBe(200);
    expect(expenses[0].category).toBe("Raw Materials");
    expect(expenses[0].description).toBe("Vendor raw material purchase");
    expect(expenses[0].payment_mode).toBe("UPI");

    // Increase quantity (total 1110), expense tracks the paid amount.
    const updated = await patchManage({
      resource: "purchases",
      id: purchase.id,
      data: { quantity: 20, paid: 500 },
    });
    expect(updated.status).toBe(200);
    const updatedRow = ((await updated.json()) as { row: Json }).row;
    expect(updatedRow.total).toBe(1110);
    expect(updatedRow.paid).toBe(500);
    const trackedExpenses = await sql<{ amount: string }>("SELECT amount FROM expenses WHERE purchase_id = $1", [purchase.id]);
    expect(trackedExpenses).toHaveLength(1);
    expect(Number(trackedExpenses[0].amount)).toBe(500);

    // Overpayment is rejected and leaves the stored row untouched.
    const overpaid = await patchManage({ resource: "purchases", id: purchase.id, data: { paid: 2000 } });
    await expectJsonError(overpaid, 400, "BAD_REQUEST");
    const [unchanged] = await sql<{ paid: string }>("SELECT paid FROM purchases WHERE id = $1", [purchase.id]);
    expect(Number(unchanged.paid)).toBe(500);

    // Setting paid to zero removes the synced expense.
    const zeroPaid = await patchManage({ resource: "purchases", id: purchase.id, data: { paid: 0 } });
    expect(zeroPaid.status).toBe(200);
    expect(await sql("SELECT id FROM expenses WHERE purchase_id = $1", [purchase.id])).toHaveLength(0);

    // Re-setting a paid amount recreates the expense, then delete removes both.
    const rePaid = await patchManage({ resource: "purchases", id: purchase.id, data: { paid: 100 } });
    expect(rePaid.status).toBe(200);
    expect(await sql("SELECT id FROM expenses WHERE purchase_id = $1", [purchase.id])).toHaveLength(1);
    expect((await deleteManage({ resource: "purchases", id: purchase.id })).status).toBe(200);
    expect(await sql("SELECT id FROM purchases WHERE id = $1", [purchase.id])).toHaveLength(0);
    expect(await sql("SELECT id FROM expenses WHERE purchase_id = $1", [purchase.id])).toHaveLength(0);

    await expectJsonError(await patchManage({ resource: "purchases", id: 999_999_999, data: { paid: 10 } }), 404, "NOT_FOUND");
    await expectJsonError(await patchManage({ resource: "purchases", id: 999_999_999, data: {} }), 400, "BAD_REQUEST");
    await expectJsonError(await deleteManage({ resource: "purchases", id: 999_999_999 }), 404, "NOT_FOUND");
  });

  it("creates a payout, syncs payroll expenses and deletes both together", async () => {
    const created = await postManage({
      resource: "payouts",
      data: {
        staffMemberId: seedStaffId,
        payeeName: `${MARKER} Chef Ali`,
        role: "Chef",
        amount: 4000,
        advanceDeducted: 500,
        paymentMode: "UPI",
        paidAt: todayISO(),
        eventId: seedEventId,
        notes: `${MARKER} payout`,
      },
    });
    expect(created.status).toBe(201);
    const payout = ((await created.json()) as { row: Json }).row;
    let expenses = await sql<{ id: number; amount: string; category: string; description: string }>(
      "SELECT id, amount, category, description FROM expenses WHERE payout_id = $1",
      [payout.id],
    );
    expect(expenses).toHaveLength(1);
    expect(Number(expenses[0].amount)).toBe(4000);
    expect(expenses[0].category).toBe("Staff Payroll");
    expect(expenses[0].description).toBe(`Chef: ${MARKER} Chef Ali`);

    const updated = await patchManage({ resource: "payouts", id: payout.id, data: { amount: 5200, role: "Head Chef" } });
    expect(updated.status).toBe(200);
    const updatedExpenses = await sql<{ amount: string; description: string }>(
      "SELECT amount, description FROM expenses WHERE payout_id = $1",
      [payout.id],
    );
    expect(Number(updatedExpenses[0].amount)).toBe(5200);
    expect(updatedExpenses[0].description).toBe(`Head Chef: ${MARKER} Chef Ali`);

    expect((await deleteManage({ resource: "payouts", id: payout.id })).status).toBe(200);
    expect(await sql("SELECT id FROM payouts WHERE id = $1", [payout.id])).toHaveLength(0);
    expect(await sql("SELECT id FROM expenses WHERE payout_id = $1", [payout.id])).toHaveLength(0);

    await expectJsonError(await patchManage({ resource: "payouts", id: 999_999_999, data: { amount: 10 } }), 404, "NOT_FOUND");
    await expectJsonError(await patchManage({ resource: "payouts", id: 999_999_999, data: {} }), 400, "BAD_REQUEST");
    await expectJsonError(await deleteManage({ resource: "payouts", id: 999_999_999 }), 404, "NOT_FOUND");
    await expectJsonError(await postManage({ resource: "payouts", data: { payeeName: "" } }), 400, "BAD_REQUEST");
  });
});
