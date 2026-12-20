import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as enquiriesPOST } from "@/app/api/enquiries/route";
import { POST as autoPrepPOST } from "@/app/api/staff/auto-prep/route";
import { POST as convertPOST } from "@/app/api/staff/convert-enquiry/route";
import { DELETE as manageDELETE, PATCH as managePATCH, POST as managePOST } from "@/app/api/staff/manage/route";
import { GET as uploadGET } from "@/app/uploads/[file]/route";
import { ensureSeeded } from "@/db/seed";
import { getCatalog } from "@/lib/catalog";
import { addDaysISO, todayISO } from "@/lib/dates";
import { clearRateLimits } from "@/lib/rate-limit";
import { legacyUploadDirectory, uploadDirectory, uploadFilePath } from "@/lib/uploads";
import {
  authenticateAsStaff,
  buildRequest,
  jsonRequest,
  signOutTestStaff,
  uniqueIp,
} from "../helpers/api";
import { cleanupTestData, closePool, countRows, sql } from "../helpers/db";
import { clearTestCookies } from "../shims/next-headers";

type Json = Record<string, any>;
const MARKER = "__T__ acid";

async function cleanupAutoPrepRows() {
  await sql("DELETE FROM planning_items WHERE notes LIKE 'Auto-prep%'");
}

beforeAll(async () => {
  await ensureSeeded();
  await cleanupTestData();
  await cleanupAutoPrepRows();
});

beforeEach(async () => {
  clearRateLimits();
  clearTestCookies();
  await authenticateAsStaff();
});

afterEach(async () => {
  signOutTestStaff();
  await cleanupAutoPrepRows();
  await cleanupTestData();
});

afterAll(async () => {
  clearTestCookies();
  await cleanupAutoPrepRows();
  await cleanupTestData();
  await closePool();
});

function postManage(body: unknown) {
  return managePOST(jsonRequest("/api/staff/manage", body, { method: "POST", ip: uniqueIp() }));
}

function patchManage(body: unknown) {
  return managePATCH(jsonRequest("/api/staff/manage", body, { method: "PATCH", ip: uniqueIp() }));
}

function deleteManage(body: unknown) {
  return manageDELETE(jsonRequest("/api/staff/manage", body, { method: "DELETE", ip: uniqueIp() }));
}

async function createdRow(response: Response): Promise<Json> {
  expect(response.status).toBe(201);
  return ((await response.json()) as { row: Json }).row;
}

async function expectJsonError(response: Response, status: number, code: string): Promise<Json> {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const body = (await response.json()) as Json;
  expect(body.code).toBe(code);
  expect(typeof body.error).toBe("string");
  return body;
}

describe("transactional manage mutations (ACID)", () => {
  it("rolls back parent rows when child foreign keys fail, then keeps working", async () => {
    const slug = `zz-test-acid-rollback-${Date.now()}`;
    const dishesBefore = await countRows("dishes");
    const badDish = await postManage({
      resource: "dishes",
      data: { name: `${MARKER} rolled back dish`, slug, category: "Starters", price: 250 },
      ingredients: [{ stockItemId: 999_999_999, quantityPerPlate: 0.25 }],
    });
    const dishError = await expectJsonError(badDish, 400, "BAD_REQUEST");
    expect(dishError.error).not.toMatch(/foreign key|constraint|postgres|detail/i);
    expect(await countRows("dishes")).toBe(dishesBefore);
    expect(await sql("SELECT id FROM dishes WHERE slug = $1", [slug])).toHaveLength(0);

    const packagesBefore = await countRows("packages");
    const [seedDish] = await sql<{ id: number }>("SELECT id FROM dishes ORDER BY id LIMIT 1");
    const badPackage = await postManage({
      resource: "packages",
      data: {
        name: `${MARKER} rolled back package`,
        slug: `zz-test-acid-pkg-${Date.now()}`,
        basePrice: 600,
        minPlates: 50,
        maxPlates: 200,
        minDiscount: 2,
        maxDiscount: 15,
      },
      dishIds: [seedDish.id, 999_999_999],
    });
    await expectJsonError(badPackage, 400, "BAD_REQUEST");
    expect(await countRows("packages")).toBe(packagesBefore);
    expect(await sql("SELECT id FROM packages WHERE name = $1", [`${MARKER} rolled back package`])).toHaveLength(0);
    expect(await countRows("package_dishes", "package_id NOT IN (SELECT id FROM packages)")).toBe(0);

    const purchasesBefore = await countRows("purchases");
    const expensesBefore = await countRows("expenses");
    const [vendor] = await sql<{ id: number }>("SELECT id FROM vendors ORDER BY id LIMIT 1");
    const badPurchase = await postManage({
      resource: "purchases",
      data: {
        vendorId: vendor.id,
        stockItemId: 999_999_999,
        quantity: 5,
        unitPrice: 120,
        paid: 100,
        purchaseDate: todayISO(),
        notes: `${MARKER} rolled back purchase`,
      },
    });
    await expectJsonError(badPurchase, 400, "BAD_REQUEST");
    expect(await countRows("purchases")).toBe(purchasesBefore);
    expect(await countRows("expenses")).toBe(expensesBefore);
    expect(await sql("SELECT id FROM purchases WHERE notes = $1", [`${MARKER} rolled back purchase`])).toHaveLength(0);

    const badPayment = await postManage({
      resource: "payments",
      data: { eventId: 999_999_999, amount: 500, paymentMode: "Cash", paidAt: todayISO() },
    });
    await expectJsonError(badPayment, 400, "BAD_REQUEST");

    // The pool is healthy after rollbacks and a valid create still commits.
    const good = await postManage({
      resource: "dishes",
      data: { name: `${MARKER} committed dish`, slug, category: "Starters", price: 250 },
    });
    const row = await createdRow(good);
    expect(row.slug).toBe(slug);
    expect((await deleteManage({ resource: "dishes", id: row.id })).status).toBe(200);
  });

  it("blocks deletes while references exist and allows deletes once dependencies are removed", async () => {
    const vendor = await createdRow(
      await postManage({
        resource: "vendors",
        data: { name: `${MARKER} linked vendor`, category: "Dairy", phone: "9000000300", whatsapp: "9000000300" },
      }),
    );
    const stock = await createdRow(
      await postManage({
        resource: "stockItems",
        data: { vendorId: vendor.id, name: `${MARKER} linked stock`, unit: "kg", unitPrice: 80, lastPurchasedAt: todayISO() },
      }),
    );
    const dish = await createdRow(
      await postManage({
        resource: "dishes",
        data: { name: `${MARKER} linked dish`, slug: `zz-test-acid-dish-${Date.now()}`, category: "Starters", price: 200 },
        ingredients: [{ stockItemId: stock.id, quantityPerPlate: 0.2 }],
      }),
    );

    const vendorConflict = await expectJsonError(
      await deleteManage({ resource: "vendors", id: vendor.id }),
      409,
      "CONFLICT",
    );
    expect(vendorConflict.error).toContain("still reference");
    const stockConflict = await expectJsonError(
      await deleteManage({ resource: "stockItems", id: stock.id }),
      409,
      "CONFLICT",
    );
    expect(stockConflict.error).toContain("still reference");
    expect(await sql("SELECT id FROM vendors WHERE id = $1", [vendor.id])).toHaveLength(1);
    expect(await sql("SELECT id FROM stock_items WHERE id = $1", [stock.id])).toHaveLength(1);

    expect((await deleteManage({ resource: "dishes", id: dish.id })).status).toBe(200);
    expect((await deleteManage({ resource: "stockItems", id: stock.id })).status).toBe(200);
    expect((await deleteManage({ resource: "vendors", id: vendor.id })).status).toBe(200);

    const equipment = await createdRow(
      await postManage({
        resource: "equipment",
        data: { name: `${MARKER} linked equipment`, category: "Tent & Equipment", rentalRate: 250 },
      }),
    );
    // Equipment vendor references block vendor deletion too.
    const equipmentVendor = await createdRow(
      await postManage({
        resource: "vendors",
        data: { name: `${MARKER} equipment vendor`, category: "Tent & Equipment", phone: "9000000301", whatsapp: "9000000301" },
      }),
    );
    const linkedEquipment = await createdRow(
      await postManage({
        resource: "equipment",
        data: { name: `${MARKER} vendor equipment`, category: "Tent & Equipment", rentalRate: 300, vendorId: equipmentVendor.id },
      }),
    );
    await expectJsonError(await deleteManage({ resource: "vendors", id: equipmentVendor.id }), 409, "CONFLICT");

    const linkedDish = await createdRow(
      await postManage({
        resource: "dishes",
        data: { name: `${MARKER} rental dish`, slug: `zz-test-acid-rental-${Date.now()}`, category: "Starters", price: 210 },
        equipmentLinks: [{ equipmentId: equipment.id, quantityPer100Plates: 2 }],
      }),
    );
    const dishConflict = await expectJsonError(
      await deleteManage({ resource: "equipment", id: equipment.id }),
      409,
      "CONFLICT",
    );
    expect(dishConflict.error).toContain("still reference");
    expect((await deleteManage({ resource: "dishes", id: linkedDish.id })).status).toBe(200);

    const event = await createdRow(
      await postManage({
        resource: "events",
        data: {
          clientName: `${MARKER} equipment event`,
          phone: "9000000302",
          eventDate: addDaysISO(todayISO(), 10),
          location: "Acid Hall",
          guests: 60,
        },
      }),
    );
    await createdRow(
      await postManage({
        resource: "eventEquipment",
        data: { eventId: event.id, equipmentId: equipment.id, quantity: 2, returnDate: addDaysISO(todayISO(), 11) },
      }),
    );
    const equipmentConflict = await expectJsonError(
      await deleteManage({ resource: "equipment", id: equipment.id }),
      409,
      "CONFLICT",
    );
    expect(equipmentConflict.error).toContain("still reference");
    expect(await sql("SELECT id FROM equipment WHERE id = $1", [equipment.id])).toHaveLength(1);

    expect((await deleteManage({ resource: "events", id: event.id })).status).toBe(200);
    expect((await deleteManage({ resource: "equipment", id: equipment.id })).status).toBe(200);
    expect((await deleteManage({ resource: "equipment", id: linkedEquipment.id })).status).toBe(200);
    expect((await deleteManage({ resource: "vendors", id: equipmentVendor.id })).status).toBe(200);
  });

  it("deleting an event resets its enquiry, cascades rows and cleans planning references atomically", async () => {
    const catalog = await getCatalog(true);
    const dish = catalog.dishes.find((item) => item.ingredients.length > 0 && item.rentals.length > 0);
    expect(dish).toBeTruthy();
    const eventDate = addDaysISO(todayISO(), 15);
    const enquiryRes = await enquiriesPOST(
      jsonRequest("/api/enquiries", {
        name: `${MARKER} converted client`,
        phone: "9876543210",
        eventDate,
        guests: 120,
        eventType: "Wedding",
        location: "Acid Hall",
        message: `${MARKER} convert me`,
        dishIds: [dish!.id],
      }, { ip: uniqueIp() }),
    );
    expect(enquiryRes.status).toBe(201);
    const enquiry = ((await enquiryRes.json()) as { enquiry: { id: number } }).enquiry;
    const converted = await convertPOST(
      jsonRequest("/api/staff/convert-enquiry", { enquiryId: enquiry.id }, { ip: uniqueIp() }),
    );
    expect(converted.status).toBe(201);
    const { eventId } = (await converted.json()) as { eventId: number };

    const event = await sql<{ menu_items: { dishId: number }[]; client_name: string; guests: number }>(
      "SELECT menu_items, client_name, guests FROM events WHERE id = $1",
      [eventId],
    );
    expect(event[0].client_name).toBe(`${MARKER} converted client`);

    const payment = await createdRow(
      await postManage({
        resource: "payments",
        data: { eventId, amount: 5000, paymentMode: "Card", paidAt: todayISO(), note: `${MARKER} payment` },
      }),
    );
    expect(payment.eventId).toBe(eventId);

    const prep = await autoPrepPOST(jsonRequest("/api/staff/auto-prep", {}, { ip: uniqueIp() }));
    expect(prep.status).toBe(200);
    const prepBody = (await prep.json()) as { eventsUsed: number; eventsScanned: number };
    expect(prepBody.eventsUsed).toBeGreaterThanOrEqual(1);
    expect(prepBody.eventsUsed).toBeLessThanOrEqual(prepBody.eventsScanned);

    const autoRows = await sql<{ id: number; item_name: string; purchased: boolean }>(
      "SELECT id, item_name, purchased FROM planning_items WHERE source_event_ids @> $1::jsonb AND notes LIKE 'Auto-prep%' ORDER BY id",
      [JSON.stringify([eventId])],
    );
    expect(autoRows.length).toBeGreaterThan(0);
    const purchasedRow = autoRows[0];
    await sql("UPDATE planning_items SET purchased = true WHERE id = $1", [purchasedRow.id]);

    const manualPlan = await createdRow(
      await postManage({
        resource: "planningItems",
        data: {
          itemName: `${MARKER} manual plan`,
          quantity: 2,
          unit: "kg",
          estimatedUnitCost: 50,
          targetDate: eventDate,
          sourceEventIds: [eventId],
        },
      }),
    );

    const equipmentBefore = await countRows("event_equipment", "event_id = $1", [eventId]);
    expect(equipmentBefore).toBeGreaterThan(0);

    expect((await deleteManage({ resource: "events", id: eventId })).status).toBe(200);
    expect(await sql("SELECT id FROM events WHERE id = $1", [eventId])).toHaveLength(0);
    expect(await countRows("event_equipment", "event_id = $1", [eventId])).toBe(0);
    expect(await countRows("payments", "event_id = $1", [eventId])).toBe(0);

    const [resetEnquiry] = await sql<{ status: string; converted_event_id: number | null }>(
      "SELECT status, converted_event_id FROM enquiries WHERE id = $1",
      [enquiry.id],
    );
    expect(resetEnquiry).toEqual({ status: "New", converted_event_id: null });

    // No planning line – purchased, manual or auto-generated – still points to the deleted event.
    expect(
      await sql("SELECT id FROM planning_items WHERE source_event_ids @> $1::jsonb", [JSON.stringify([eventId])]),
    ).toHaveLength(0);
    // Unpurchased auto-prep lines that included the event are removed entirely.
    for (const row of autoRows.filter((item) => item.id !== purchasedRow.id)) {
      expect(await sql("SELECT id FROM planning_items WHERE id = $1", [row.id])).toHaveLength(0);
    }
    // Purchased history survives with scrubbed source ids and refreshed notes.
    const keptPurchased = await sql<{ purchased: boolean; source_event_ids: number[]; notes: string }>(
      "SELECT purchased, source_event_ids, notes FROM planning_items WHERE id = $1",
      [purchasedRow.id],
    );
    // Purchased history survives with scrubbed source ids and refreshed notes if it was single-event.
    expect(keptPurchased[0].purchased).toBe(true);
    expect(keptPurchased[0].source_event_ids).not.toContain(eventId);
    if (keptPurchased[0].source_event_ids.length === 0) {
      expect(keptPurchased[0].notes).toBe("Auto-prep purchased (source event removed)");
    }
    const [keptManual] = await sql<{ source_event_ids: number[] }>(
      "SELECT source_event_ids FROM planning_items WHERE id = $1",
      [manualPlan.id],
    );
    expect(keptManual.source_event_ids).toEqual([]);
  });

  it("serializes concurrent auto-prep and event deletion without dangling planning references", async () => {
    const catalog = await getCatalog(true);
    const dish = catalog.dishes.find((item) => item.ingredients.length > 0);
    expect(dish).toBeTruthy();
    const event = await createdRow(
      await postManage({
        resource: "events",
        data: {
          clientName: `${MARKER} race event`,
          phone: "9000000310",
          eventDate: addDaysISO(todayISO(), 8),
          location: "Race Hall",
          guests: 90,
          status: "Confirmed",
          menuItems: [{ dishId: dish!.id, name: dish!.name, quantity: 90, unitPrice: dish!.price }],
        },
      }),
    );

    const [prep, removal] = await Promise.all([
      autoPrepPOST(jsonRequest("/api/staff/auto-prep", {}, { ip: uniqueIp() })),
      deleteManage({ resource: "events", id: event.id }),
    ]);
    expect([prep.status, removal.status]).toEqual([200, 200]);
    expect(await sql("SELECT id FROM events WHERE id = $1", [event.id])).toHaveLength(0);
    expect(
      await sql("SELECT id FROM planning_items WHERE source_event_ids @> $1::jsonb", [JSON.stringify([event.id])]),
    ).toHaveLength(0);
  });

  it("keeps duplicate slug and invalid enum-style updates transactional", async () => {
    const slug = `zz-test-acid-unique-${Date.now()}`;
    const first = await createdRow(
      await postManage({
        resource: "dishes",
        data: { name: `${MARKER} unique dish`, slug, category: "Starters", price: 180 },
      }),
    );
    const duplicate = await postManage({
      resource: "dishes",
      data: { name: `${MARKER} duplicate dish`, slug, category: "Starters", price: 180 },
    });
    const error = await expectJsonError(duplicate, 409, "CONFLICT");
    expect(error.error).toBe("A record with that value already exists");

    const patch = await patchManage({
      resource: "dishes",
      id: first.id,
      data: { name: `${MARKER} renamed dish`, description: "<p>safe</p><script>bad()</script>" },
      ingredients: [{ stockItemId: 999_999_999, quantityPerPlate: 1 }],
    });
    await expectJsonError(patch, 400, "BAD_REQUEST");
    const [unchanged] = await sql<{ name: string; description: string }>(
      "SELECT name, description FROM dishes WHERE id = $1",
      [first.id],
    );
    expect(unchanged.name).toBe(`${MARKER} unique dish`);
    expect(unchanged.description).toBe("");
    expect(await sql("SELECT id FROM dish_ingredients WHERE dish_id = $1", [first.id])).toHaveLength(0);
  });

  it("validates foreign-key and source-event references on create and update without partial writes", async () => {
    const today = todayISO();
    const future = addDaysISO(today, 12);
    const [seedVendor] = await sql<{ id: number }>("SELECT id FROM vendors ORDER BY id LIMIT 1");
    const [seedStock] = await sql<{ id: number }>("SELECT id FROM stock_items ORDER BY id LIMIT 1");
    const [seedEquipment] = await sql<{ id: number }>("SELECT id FROM equipment ORDER BY id LIMIT 1");
    const [seedStaff] = await sql<{ id: number }>("SELECT id FROM staff_members ORDER BY id LIMIT 1");

    const event = await createdRow(
      await postManage({
        resource: "events",
        data: {
          clientName: `${MARKER} ref event`,
          phone: "9000000320",
          eventDate: future,
          location: "Ref Hall",
          guests: 40,
        },
      }),
    );
    const stock = await createdRow(
      await postManage({
        resource: "stockItems",
        data: { vendorId: seedVendor.id, name: `${MARKER} ref stock`, unit: "kg", unitPrice: 70, lastPurchasedAt: today },
      }),
    );
    const rental = await createdRow(
      await postManage({
        resource: "equipment",
        data: { name: `${MARKER} ref rental`, category: "Service", rentalRate: 150, vendorId: seedVendor.id },
      }),
    );
    const eventRental = await createdRow(
      await postManage({
        resource: "eventEquipment",
        data: { eventId: event.id, equipmentId: rental.id, quantity: 1, returnDate: future },
      }),
    );
    const payment = await createdRow(
      await postManage({
        resource: "payments",
        data: { eventId: event.id, amount: 1000, paymentMode: "Cash", paidAt: today },
      }),
    );
    const purchase = await createdRow(
      await postManage({
        resource: "purchases",
        data: {
          vendorId: seedVendor.id,
          stockItemId: stock.id,
          quantity: 2,
          unitPrice: 70,
          paid: 140,
          purchaseDate: today,
          notes: `${MARKER} ref purchase`,
        },
      }),
    );
    const payout = await createdRow(
      await postManage({
        resource: "payouts",
        data: {
          staffMemberId: seedStaff.id,
          payeeName: `${MARKER} ref payee`,
          role: "Helper",
          amount: 800,
          paymentMode: "Cash",
          paidAt: today,
          eventId: event.id,
          notes: `${MARKER} ref payout`,
        },
      }),
    );
    const plan = await createdRow(
      await postManage({
        resource: "planningItems",
        data: {
          vendorId: seedVendor.id,
          stockItemId: stock.id,
          itemName: `${MARKER} ref plan`,
          quantity: 1,
          unit: "kg",
          estimatedUnitCost: 70,
          targetDate: future,
          sourceEventIds: [event.id],
        },
      }),
    );

    const missing = 999_999_999;
    const basePlan = {
      itemName: `${MARKER} invalid plan`,
      quantity: 1,
      unit: "kg",
      estimatedUnitCost: 70,
      targetDate: future,
    };
    const invalidCreates: Array<[string, Json, boolean]> = [
      [
        "stockItems",
        { vendorId: missing, name: `${MARKER} orphan stock`, unit: "kg", unitPrice: 70, lastPurchasedAt: today },
        false,
      ],
      ["equipment", { name: `${MARKER} orphan rental`, category: "Service", rentalRate: 150, vendorId: missing }, false],
      [
        "eventEquipment",
        { eventId: missing, equipmentId: rental.id, quantity: 1, returnDate: future },
        false,
      ],
      [
        "eventEquipment",
        { eventId: event.id, equipmentId: missing, quantity: 1, returnDate: future },
        false,
      ],
      ["payments", { eventId: missing, amount: 100, paymentMode: "Cash", paidAt: today }, false],
      [
        "purchases",
        { vendorId: missing, stockItemId: stock.id, quantity: 1, unitPrice: 20, purchaseDate: today },
        false,
      ],
      [
        "purchases",
        { vendorId: seedVendor.id, stockItemId: missing, quantity: 1, unitPrice: 20, purchaseDate: today },
        false,
      ],
      [
        "payouts",
        { staffMemberId: missing, payeeName: `${MARKER} orphan payout`, role: "Helper", amount: 100, paymentMode: "Cash", paidAt: today },
        false,
      ],
      [
        "payouts",
        { staffMemberId: seedStaff.id, payeeName: `${MARKER} orphan payout`, role: "Helper", amount: 100, paymentMode: "Cash", paidAt: today, eventId: missing },
        false,
      ],
      ["planningItems", { ...basePlan, vendorId: missing }, false],
      ["planningItems", { ...basePlan, stockItemId: missing }, false],
      ["planningItems", { ...basePlan, equipmentId: missing }, false],
      ["planningItems", { ...basePlan, sourceEventIds: [missing] }, true],
    ];
    const countsBefore = await Promise.all(
      ["stock_items", "equipment", "event_equipment", "payments", "purchases", "payouts", "expenses", "planning_items"].map(
        (table) => countRows(table),
      ),
    );
    for (const [resource, data, isSourceEvent] of invalidCreates) {
      const response = await postManage({ resource, data });
      const body = await expectJsonError(response, 400, "BAD_REQUEST");
      if (isSourceEvent) expect(body.error).toContain("source events");
      else expect(body.error).toBe("A referenced record does not exist or is still in use");
      expect(body.error).not.toMatch(/foreign key|constraint|postgres|detail/i);
    }
    const countsAfter = await Promise.all(
      ["stock_items", "equipment", "event_equipment", "payments", "purchases", "payouts", "expenses", "planning_items"].map(
        (table) => countRows(table),
      ),
    );
    expect(countsAfter).toEqual(countsBefore);

    const invalidPatches: Array<[string, number, Json]> = [
      ["stockItems", stock.id, { vendorId: missing }],
      ["equipment", rental.id, { vendorId: missing }],
      ["eventEquipment", eventRental.id, { equipmentId: missing }],
      ["payments", payment.id, { eventId: missing }],
      ["purchases", purchase.id, { vendorId: missing }],
      ["purchases", purchase.id, { stockItemId: missing }],
      ["payouts", payout.id, { staffMemberId: missing }],
      ["payouts", payout.id, { eventId: missing }],
      ["planningItems", plan.id, { vendorId: missing }],
      ["planningItems", plan.id, { stockItemId: missing }],
      ["planningItems", plan.id, { equipmentId: missing }],
      ["planningItems", plan.id, { sourceEventIds: [missing] }],
    ];
    for (const [resource, id, data] of invalidPatches) {
      const response = await patchManage({ resource, id, data });
      await expectJsonError(response, 400, "BAD_REQUEST");
    }

    const [stockRow] = await sql<{ vendor_id: number | null }>("SELECT vendor_id FROM stock_items WHERE id = $1", [stock.id]);
    expect(stockRow.vendor_id).toBe(seedVendor.id);
    const [rentalRow] = await sql<{ vendor_id: number | null }>("SELECT vendor_id FROM equipment WHERE id = $1", [rental.id]);
    expect(rentalRow.vendor_id).toBe(seedVendor.id);
    const [eventRentalRow] = await sql<{ equipment_id: number; quantity: number }>(
      "SELECT equipment_id, quantity FROM event_equipment WHERE id = $1",
      [eventRental.id],
    );
    expect(eventRentalRow).toEqual({ equipment_id: rental.id, quantity: 1 });
    const [paymentRow] = await sql<{ event_id: number }>("SELECT event_id FROM payments WHERE id = $1", [payment.id]);
    expect(paymentRow.event_id).toBe(event.id);
    const [purchaseRow] = await sql<{ vendor_id: number | null; stock_item_id: number | null; paid: string }>(
      "SELECT vendor_id, stock_item_id, paid FROM purchases WHERE id = $1",
      [purchase.id],
    );
    expect(purchaseRow).toMatchObject({ vendor_id: seedVendor.id, stock_item_id: stock.id });
    expect(Number(purchaseRow.paid)).toBe(140);
    expect(await sql("SELECT id FROM expenses WHERE purchase_id = $1", [purchase.id])).toHaveLength(1);
    const [payoutRow] = await sql<{ staff_member_id: number | null; event_id: number | null; amount: string }>(
      "SELECT staff_member_id, event_id, amount FROM payouts WHERE id = $1",
      [payout.id],
    );
    expect(payoutRow).toMatchObject({ staff_member_id: seedStaff.id, event_id: event.id });
    expect(Number(payoutRow.amount)).toBe(800);
    expect(await sql("SELECT id FROM expenses WHERE payout_id = $1", [payout.id])).toHaveLength(1);
    const [planRow] = await sql<{
      vendor_id: number | null;
      stock_item_id: number | null;
      equipment_id: number | null;
      source_event_ids: number[];
    }>("SELECT vendor_id, stock_item_id, equipment_id, source_event_ids FROM planning_items WHERE id = $1", [plan.id]);
    expect(planRow).toMatchObject({
      vendor_id: seedVendor.id,
      stock_item_id: stock.id,
      equipment_id: null,
      source_event_ids: [event.id],
    });
  });

  it("deduplicates valid sourceEventIds and preserves references across concurrent event deletes", async () => {
    const future = addDaysISO(todayISO(), 18);
    const createEvent = (label: string) =>
      postManage({
        resource: "events",
        data: {
          clientName: `${MARKER} ${label}`,
          phone: "9000000330",
          eventDate: future,
          location: "Shared Hall",
          guests: 30,
        },
      });
    const eventA = await createdRow(await createEvent("shared A"));
    const eventB = await createdRow(await createEvent("shared B"));

    const plan = await createdRow(
      await postManage({
        resource: "planningItems",
        data: {
          itemName: `${MARKER} shared plan`,
          quantity: 4,
          unit: "kg",
          estimatedUnitCost: 60,
          targetDate: future,
          sourceEventIds: [eventA.id, eventA.id, eventB.id],
        },
      }),
    );
    expect(plan.sourceEventIds).toEqual([eventA.id, eventB.id]);

    const [deleteA, deleteB] = await Promise.all([
      deleteManage({ resource: "events", id: eventA.id }),
      deleteManage({ resource: "events", id: eventB.id }),
    ]);
    expect([deleteA.status, deleteB.status]).toEqual([200, 200]);
    const [planAfter] = await sql<{ source_event_ids: number[] }>(
      "SELECT source_event_ids FROM planning_items WHERE id = $1",
      [plan.id],
    );
    expect(planAfter.source_event_ids).toEqual([]);
  });

  it("caps payments at the event quote on create and update, including concurrent writes", async () => {
    const today = todayISO();
    const future = addDaysISO(today, 9);
    const makeEvent = async (label: string, totalQuote: number) =>
      createdRow(
        await postManage({
          resource: "events",
          data: {
            clientName: `${MARKER} ${label}`,
            phone: "9000000340",
            eventDate: future,
            location: "Quote Hall",
            guests: 25,
            totalQuote,
          },
        }),
      );
    const event = await makeEvent("capped quote", 5000);
    const first = await createdRow(
      await postManage({
        resource: "payments",
        data: { eventId: event.id, amount: 4000, paymentMode: "UPI", paidAt: today, note: `${MARKER} first` },
      }),
    );

    const overCreate = await postManage({
      resource: "payments",
      data: { eventId: event.id, amount: 1001, paymentMode: "Cash", paidAt: today },
    });
    const overError = await expectJsonError(overCreate, 400, "BAD_REQUEST");
    expect(overError.error).toContain("remaining event balance");
    expect(await countRows("payments", "event_id = $1", [event.id])).toBe(1);

    const overPatch = await patchManage({ resource: "payments", id: first.id, data: { amount: 5001 } });
    await expectJsonError(overPatch, 400, "BAD_REQUEST");
    const [unchanged] = await sql<{ amount: string }>("SELECT amount FROM payments WHERE id = $1", [first.id]);
    expect(Number(unchanged.amount)).toBe(4000);

    const exactPatch = await patchManage({ resource: "payments", id: first.id, data: { amount: 5000 } });
    expect(exactPatch.status).toBe(200);

    const otherEvent = await makeEvent("smaller quote", 3000);
    const movePatch = await patchManage({ resource: "payments", id: first.id, data: { eventId: otherEvent.id } });
    await expectJsonError(movePatch, 400, "BAD_REQUEST");
    const [notMoved] = await sql<{ event_id: number }>("SELECT event_id FROM payments WHERE id = $1", [first.id]);
    expect(notMoved.event_id).toBe(event.id);

    const raceEvent = await makeEvent("race quote", 5000);
    const responses = await Promise.all([
      postManage({
        resource: "payments",
        data: { eventId: raceEvent.id, amount: 3000, paymentMode: "UPI", paidAt: today },
      }),
      postManage({
        resource: "payments",
        data: { eventId: raceEvent.id, amount: 3000, paymentMode: "Cash", paidAt: today },
      }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 400]);
    const [raceSum] = await sql<{ total: string; count: string }>(
      "SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM payments WHERE event_id = $1",
      [raceEvent.id],
    );
    expect(Number(raceSum.total)).toBe(3000);
    expect(Number(raceSum.count)).toBe(1);
  });
});

describe("uploaded file route", () => {
  const cleanupFiles: string[] = [];

  afterEach(async () => {
    for (const file of cleanupFiles.splice(0)) {
      await unlink(file).catch(() => undefined);
    }
  });

  it("serves durable files and falls back to the legacy directory with immutable caching", async () => {
    const name = `zz-test-${Date.now()}-${randomBytes(4).toString("hex")}.webp`;
    const durablePath = uploadFilePath(name);
    await mkdir(uploadDirectory(), { recursive: true });
    await writeFile(durablePath, Buffer.from("RIFF0000WEBPdurable"));
    cleanupFiles.push(durablePath);

    const durable = await uploadGET(buildRequest(`/uploads/${name}`), { params: Promise.resolve({ file: name }) });
    expect(durable.status).toBe(200);
    expect(durable.headers.get("Content-Type")).toBe("image/webp");
    expect(durable.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(durable.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(Buffer.from(await durable.arrayBuffer()).toString("utf8")).toBe("RIFF0000WEBPdurable");

    const legacyName = `zz-test-legacy-${Date.now()}-${randomBytes(4).toString("hex")}.webp`;
    const legacyPath = path.join(legacyUploadDirectory(), legacyName);
    await mkdir(legacyUploadDirectory(), { recursive: true });
    await writeFile(legacyPath, Buffer.from("RIFF0000WEBPlegacy!"));
    cleanupFiles.push(legacyPath);
    const legacy = await uploadGET(buildRequest(`/uploads/${legacyName}`), {
      params: Promise.resolve({ file: legacyName }),
    });
    expect(legacy.status).toBe(200);
    expect(legacy.headers.get("Content-Type")).toBe("image/webp");
    expect(Buffer.from(await legacy.arrayBuffer()).toString("utf8")).toBe("RIFF0000WEBPlegacy!");
  });

  it("rejects traversal names, unsupported extensions and missing files without caching", async () => {
    for (const file of ["../secret.webp", "nested/file.webp", "evil.js", "missing.webp"]) {
      const response = await uploadGET(buildRequest(`/uploads/${file}`), { params: Promise.resolve({ file }) });
      expect(response.status, file).toBe(404);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ error: "File not found", code: "NOT_FOUND" });
    }
  });
});
