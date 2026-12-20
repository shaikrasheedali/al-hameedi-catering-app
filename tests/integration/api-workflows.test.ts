import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, stat, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import ffmpegPath from "ffmpeg-static";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as convertPOST } from "@/app/api/staff/convert-enquiry/route";
import { POST as autoPrepPOST } from "@/app/api/staff/auto-prep/route";
import { POST as uploadPOST } from "@/app/api/staff/upload/route";
import { db } from "@/db";
import {
  dishEquipment,
  dishIngredients,
  dishes,
  enquiries,
  equipment,
  events,
  stockItems,
  vendors,
  type MenuSelection,
} from "@/db/schema";
import { getCatalog, type CatalogDish } from "@/lib/catalog";
import { addDaysISO, todayISO } from "@/lib/dates";
import { uploadFilePath } from "@/lib/uploads";
import { clearRateLimits } from "@/lib/rate-limit";
import { BASE_URL, authenticateAsStaff, buildRequest, jsonRequest, readJsonBody, signOutTestStaff, uniqueIp } from "../helpers/api";
import { cleanupTestData, closePool, sql } from "../helpers/db";
import { clearTestCookies } from "../shims/next-headers";

const execute = promisify(execFile);
const MARKER = "__T__ workflow";
const uploadedUrls: string[] = [];
const tempDirs: string[] = [];
let ffmpegAvailable = false;

const UPLOAD_ENV_KEYS = ["RATE_LIMIT_UPLOAD_MAX", "RATE_LIMIT_UPLOAD_WINDOW_MS"];
const savedUploadEnv = new Map<string, string | undefined>();

beforeAll(async () => {
  for (const key of UPLOAD_ENV_KEYS) {
    savedUploadEnv.set(key, process.env[key]);
    delete process.env[key];
  }
  await cleanupTestData();
  try {
    if (ffmpegPath) await execute(ffmpegPath, ["-version"], { windowsHide: true });
    ffmpegAvailable = Boolean(ffmpegPath);
  } catch {
    ffmpegAvailable = false;
  }
});

beforeEach(async () => {
  clearRateLimits();
  clearTestCookies();
  await authenticateAsStaff();
});

afterEach(async () => {
  signOutTestStaff();
  clearRateLimits();
  for (const key of UPLOAD_ENV_KEYS) {
    const value = savedUploadEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const url of uploadedUrls.splice(0)) {
    await unlink(uploadFilePath(path.basename(url))).catch(() => undefined);
  }
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  await cleanupTestData();
  await sql("DELETE FROM planning_items WHERE notes LIKE 'Auto-prep from%'");
});

afterAll(async () => {
  await cleanupTestData();
  await sql("DELETE FROM planning_items WHERE notes LIKE 'Auto-prep from%'");
  await closePool();
});

async function createEnquiry(overrides: Partial<typeof enquiries.$inferInsert> = {}) {
  const [row] = await db
    .insert(enquiries)
    .values({
      name: `${MARKER} client`,
      phone: "919876543210",
      eventDate: addDaysISO(todayISO(), 12),
      guests: 120,
      eventType: "Wedding",
      location: "Grand Royal Hall",
      message: `${MARKER} message`,
      menuItems: [],
      quotedTotal: 50_000,
      perPlate: 416.67,
      status: "New",
      ...overrides,
    })
    .returning();
  return row;
}

function expectedEquipment(dishList: CatalogDish[], menuItems: MenuSelection[], guests: number): Map<number, number> {
  const dishMap = new Map(dishList.map((dish) => [dish.id, dish]));
  const totals = new Map<number, number>();
  for (const item of menuItems) {
    const dish = dishMap.get(item.dishId);
    for (const rental of dish?.rentals ?? []) {
      const quantity = Math.ceil((rental.quantityPer100Plates * guests) / 100);
      if (quantity > 0) totals.set(rental.equipmentId, (totals.get(rental.equipmentId) ?? 0) + quantity);
    }
  }
  return totals;
}

describe("POST /api/staff/convert-enquiry", () => {
  it("requires authentication and validates the enquiry id", async () => {
    signOutTestStaff();
    const anonymous = await convertPOST(jsonRequest("/api/staff/convert-enquiry", { enquiryId: 1 }, { ip: uniqueIp() }));
    expect(anonymous.status).toBe(401);
    expect((await readJsonBody(anonymous)).code).toBe("UNAUTHORIZED");

    await authenticateAsStaff();
    for (const body of [{}, { enquiryId: 0 }, { enquiryId: -2 }, { enquiryId: "abc" }, { enquiryId: 1.5 }, { enquiryId: null }]) {
      const response = await convertPOST(jsonRequest("/api/staff/convert-enquiry", body, { ip: uniqueIp() }));
      expect(response.status).toBe(400);
      const parsed = await readJsonBody(response);
      expect(parsed.code).toBe("BAD_REQUEST");
      expect(parsed.error).toBe("A valid enquiry id is required.");
    }

    const missing = await convertPOST(jsonRequest("/api/staff/convert-enquiry", { enquiryId: 999_999_999 }, { ip: uniqueIp() }));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Enquiry not found", code: "NOT_FOUND" });
  });

  it("converts an enquiry with stored menu items into a confirmed event with rentals", async () => {
    const catalog = await getCatalog(true);
    const dish = catalog.dishes.find((item) => item.rentals.length > 0);
    expect(dish).toBeDefined();
    const guests = 130;
    const menuItems: MenuSelection[] = [
      { dishId: dish!.id, name: dish!.name, quantity: guests, unitPrice: dish!.price },
      { dishId: 999_999_999, name: "Removed dish", quantity: guests, unitPrice: 100 },
    ];
    const eventDate = addDaysISO(todayISO(), 17);
    const enquiry = await createEnquiry({
      eventDate,
      guests,
      menuItems,
      quotedTotal: 88_000,
      perPlate: 676.92,
      location: "Grand Royal Hall",
      message: `${MARKER} no nuts`,
    });

    const response = await convertPOST(
      jsonRequest("/api/staff/convert-enquiry", { enquiryId: enquiry.id }, { ip: uniqueIp() }),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as { ok: boolean; eventId: number; alreadyConverted?: boolean };
    expect(body).toEqual({ ok: true, eventId: expect.any(Number) });
    expect(body.alreadyConverted).toBeUndefined();

    const [event] = await sql<Record<string, unknown>>("SELECT * FROM events WHERE id = $1", [body.eventId]);
    expect(event).toMatchObject({
      enquiry_id: enquiry.id,
      client_name: enquiry.name,
      phone: enquiry.phone,
      location: "Grand Royal Hall",
      guests,
      event_type: "Wedding",
      status: "Confirmed",
      delivery_time: "12:00",
      notes: `${MARKER} no nuts`,
      total_quote: "88000.00",
    });
    expect((event.menu_items as MenuSelection[]).map((item) => item.dishId)).toEqual([dish!.id, 999_999_999]);
    const checklist = event.prep_checklist as { id: string; label: string; done: boolean }[];
    expect(checklist.map((item) => item.id)).toEqual(["advance", "stock", "staff", "rentals", "dispatch"]);
    expect(checklist.every((item) => item.done === false)).toBe(true);

    const equipmentRows = await sql<{ equipment_id: number; quantity: number; return_date: Date | string; returned: boolean }>(
      "SELECT equipment_id, quantity, return_date, returned FROM event_equipment WHERE event_id = $1 ORDER BY equipment_id",
      [body.eventId],
    );
    const expected = expectedEquipment(catalog.dishes, [{ dishId: dish!.id, name: dish!.name, quantity: guests, unitPrice: dish!.price }], guests);
    expect(expected.size).toBeGreaterThan(0);
    expect(equipmentRows).toHaveLength(expected.size);
    for (const row of equipmentRows) {
      expect(row.quantity).toBe(expected.get(row.equipment_id));
      expect(row.returned).toBe(false);
      const returnDate = row.return_date instanceof Date ? row.return_date.toISOString().slice(0, 10) : String(row.return_date);
      // pg date columns parse to a Date at local midnight; compare through to_char to avoid TZ issues.
      void returnDate;
    }
    const returnRows = await sql<{ return_date: string }>(
      "SELECT to_char(return_date, 'YYYY-MM-DD') AS return_date FROM event_equipment WHERE event_id = $1",
      [body.eventId],
    );
    expect(returnRows.every((row) => row.return_date === addDaysISO(eventDate, 1))).toBe(true);

    const [updatedEnquiry] = await sql<{ status: string; converted_event_id: number | null }>(
      "SELECT status, converted_event_id FROM enquiries WHERE id = $1",
      [enquiry.id],
    );
    expect(updatedEnquiry).toEqual({ status: "Converted", converted_event_id: body.eventId });

    // Converting again is idempotent and does not duplicate events.
    const second = await convertPOST(
      jsonRequest("/api/staff/convert-enquiry", { enquiryId: enquiry.id }, { ip: uniqueIp() }),
    );
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ ok: true, eventId: body.eventId, alreadyConverted: true });
    const eventRows = await sql("SELECT id FROM events WHERE enquiry_id = $1", [enquiry.id]);
    expect(eventRows).toHaveLength(1);
  });

  it("falls back to package dishes and the default venue for empty enquiries", async () => {
    const catalog = await getCatalog(true);
    const pkg = catalog.packages.find((item) => item.dishes.length > 0);
    expect(pkg).toBeDefined();
    const guests = 75;
    const enquiry = await createEnquiry({
      guests,
      location: "",
      packageId: pkg!.id,
      packageName: pkg!.name,
      menuItems: [],
      message: "",
      quotedTotal: 45_000,
      perPlate: 600,
    });

    const response = await convertPOST(
      jsonRequest("/api/staff/convert-enquiry", { enquiryId: enquiry.id }, { ip: uniqueIp() }),
    );
    expect(response.status).toBe(201);
    const { eventId } = (await response.json()) as { eventId: number };
    const [event] = await sql<{ location: string; notes: string; menu_items: MenuSelection[] }>(
      "SELECT location, notes, menu_items FROM events WHERE id = $1",
      [eventId],
    );
    expect(event.location).toBe("Venue to be confirmed");
    expect(event.notes).toBe("");
    expect(event.menu_items).toEqual(
      pkg!.dishes.map((dish) => ({ dishId: dish.id, name: dish.name, quantity: guests, unitPrice: dish.price })),
    );
    const expected = expectedEquipment(
      catalog.dishes,
      pkg!.dishes.map((dish) => ({ dishId: dish.id, name: dish.name, quantity: guests, unitPrice: dish.price })),
      guests,
    );
    const rows = await sql<{ equipment_id: number; quantity: number }>(
      "SELECT equipment_id, quantity FROM event_equipment WHERE event_id = $1",
      [eventId],
    );
    expect(rows).toHaveLength(expected.size);
    for (const row of rows) expect(row.quantity).toBe(expected.get(row.equipment_id));
  });

  it("creates events without equipment when no rentals apply", async () => {
    const [plainDish] = await db
      .insert(dishes)
      .values({
        name: `${MARKER} plain rice`,
        slug: `zz-test-${Date.now()}-plain`,
        category: "Biryani & Rice",
        description: "",
        price: 200,
        imageUrl: "",
        videoUrl: "",
        vegetarian: true,
        spiceLevel: 1,
        featured: false,
        published: true,
      })
      .returning();
    const enquiry = await createEnquiry({
      guests: 40,
      menuItems: [{ dishId: plainDish.id, name: plainDish.name, quantity: 40, unitPrice: 200 }],
      location: "",
    });
    const response = await convertPOST(
      jsonRequest("/api/staff/convert-enquiry", { enquiryId: enquiry.id }, { ip: uniqueIp() }),
    );
    expect(response.status).toBe(201);
    const { eventId } = (await response.json()) as { eventId: number };
    expect(await sql("SELECT id FROM event_equipment WHERE event_id = $1", [eventId])).toHaveLength(0);

    // An enquiry with neither menu items nor package dishes still converts cleanly.
    const empty = await createEnquiry({ guests: 20, menuItems: [], packageId: null });
    const emptyResponse = await convertPOST(
      jsonRequest("/api/staff/convert-enquiry", { enquiryId: empty.id }, { ip: uniqueIp() }),
    );
    expect(emptyResponse.status).toBe(201);
    const emptyBody = (await emptyResponse.json()) as { eventId: number };
    const [emptyEvent] = await sql<{ menu_items: unknown[]; location: string }>(
      "SELECT menu_items, location FROM events WHERE id = $1",
      [emptyBody.eventId],
    );
    expect(emptyEvent.menu_items).toEqual([]);
    expect(emptyEvent.location).toBe("Grand Royal Hall");
  });
});

describe("POST /api/staff/auto-prep", () => {
  it("requires authentication", async () => {
    signOutTestStaff();
    const response = await autoPrepPOST(buildRequest("/api/staff/auto-prep", { method: "POST", ip: uniqueIp() }));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
  });

  it("aggregates stock and rental needs from upcoming confirmed events only", async () => {
    const [vendor] = await db
      .insert(vendors)
      .values({ name: `${MARKER} supplier`, category: "Meat", phone: "9000000200", whatsapp: "9000000200" })
      .returning();
    const [stock] = await db
      .insert(stockItems)
      .values({
        vendorId: vendor.id,
        name: `${MARKER} chicken`,
        unit: "kg",
        unitPrice: 240,
        previousPrice: 230,
        lastQuantity: 25,
        lastPurchasedAt: todayISO(),
      })
      .returning();
    const [rental] = await db
      .insert(equipment)
      .values({
        name: `${MARKER} cauldron`,
        category: "Cooking Vessel",
        rentalRate: 500,
        unit: "day",
        quantityAvailable: 10,
        vendorId: vendor.id,
      })
      .returning();
    const [dish] = await db
      .insert(dishes)
      .values({
        name: `${MARKER} auto dish`,
        slug: `zz-test-${Date.now()}-auto`,
        category: "Main Course",
        description: "",
        price: 480,
        imageUrl: "",
        videoUrl: "",
        vegetarian: false,
        spiceLevel: 2,
        featured: false,
        published: true,
      })
      .returning();
    await db.insert(dishIngredients).values({ dishId: dish.id, stockItemId: stock.id, quantityPerPlate: 0.5 });
    const [zeroStock] = await db
      .insert(stockItems)
      .values({
        vendorId: vendor.id,
        name: `${MARKER} zero stock`,
        unit: "kg",
        unitPrice: 50,
        previousPrice: 50,
        lastQuantity: 1,
        lastPurchasedAt: todayISO(),
      })
      .returning();
    await db.insert(dishIngredients).values({ dishId: dish.id, stockItemId: zeroStock.id, quantityPerPlate: 0 });
    await db.insert(dishEquipment).values({ dishId: dish.id, equipmentId: rental.id, quantityPer100Plates: 2 });
    // A zero-quantity rental row must never create an equipment demand line.
    const [zeroRental] = await db
      .insert(equipment)
      .values({ name: `${MARKER} zero rental`, category: "Service", rentalRate: 100, unit: "day", quantityAvailable: 5 })
      .returning();
    await db.insert(dishEquipment).values({ dishId: dish.id, equipmentId: zeroRental.id, quantityPer100Plates: 0 });

    const firstDate = addDaysISO(todayISO(), 9);
    const secondDate = addDaysISO(todayISO(), 21);
    const baseEvent = {
      phone: "9000000201",
      location: "Hall",
      eventType: "Wedding",
      totalQuote: 10_000,
      prepChecklist: [],
      status: "Confirmed",
    };
    const [eventOne, eventTwo, tentative, past, ghost] = await db
      .insert(events)
      .values([
        {
          ...baseEvent,
          clientName: `${MARKER} event one`,
          eventDate: firstDate,
          guests: 100,
          menuItems: [{ dishId: dish.id, name: dish.name, quantity: 100, unitPrice: 480 }],
        },
        {
          ...baseEvent,
          clientName: `${MARKER} event two`,
          eventDate: secondDate,
          guests: 50,
          // Zero quantity falls back to the guest count.
          menuItems: [{ dishId: dish.id, name: dish.name, quantity: 0, unitPrice: 480 }],
        },
        {
          ...baseEvent,
          clientName: `${MARKER} tentative`,
          eventDate: firstDate,
          guests: 900,
          status: "Tentative",
          menuItems: [{ dishId: dish.id, name: dish.name, quantity: 900, unitPrice: 480 }],
        },
        {
          ...baseEvent,
          clientName: `${MARKER} past`,
          eventDate: addDaysISO(todayISO(), -3),
          guests: 700,
          menuItems: [{ dishId: dish.id, name: dish.name, quantity: 700, unitPrice: 480 }],
        },
        {
          ...baseEvent,
          clientName: `${MARKER} ghost dish`,
          eventDate: addDaysISO(todayISO(), 30),
          guests: 100,
          menuItems: [{ dishId: 999_999_999, name: "Ghost", quantity: 100, unitPrice: 100 }],
        },
      ])
      .returning();

    const [expectedUpcoming] = await sql<{ count: number }>(
      `SELECT count(*)::int AS count FROM events WHERE status = 'Confirmed' AND event_date >= $1`,
      [todayISO()],
    );
    // Our two confirmed events plus the future ghost-dish event; seeded events
    // may also qualify depending on the calendar date the suite runs on.
    expect(expectedUpcoming.count).toBeGreaterThanOrEqual(3);

    const response = await autoPrepPOST(buildRequest("/api/staff/auto-prep", { method: "POST", ip: uniqueIp() }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as {
      ok: boolean;
      added: number;
      eventsScanned: number;
      eventsUsed: number;
      stockLines: number;
      rentalLines: number;
    };
    expect(body.ok).toBe(true);
    expect(body.added).toBe(body.stockLines + body.rentalLines);
    expect(body.eventsScanned).toBe(expectedUpcoming.count);
    expect(Number.isInteger(body.eventsUsed)).toBe(true);
    expect(body.eventsUsed).toBeGreaterThanOrEqual(2);
    expect(body.eventsUsed).toBeLessThanOrEqual(body.eventsScanned);
    expect(body.stockLines).toBeGreaterThanOrEqual(1);
    expect(body.rentalLines).toBeGreaterThanOrEqual(1);

    const rows = await sql<{
      item_name: string;
      kind: string;
      quantity: string;
      unit: string;
      estimated_unit_cost: string;
      vendor_id: number | null;
      stock_item_id: number | null;
      equipment_id: number | null;
      target_date: string;
      purchased: boolean;
      notes: string;
      source_event_ids: number[];
    }>(
      `SELECT item_name, kind, quantity, unit, estimated_unit_cost, vendor_id, stock_item_id, equipment_id,
              to_char(target_date, 'YYYY-MM-DD') AS target_date, purchased, notes, source_event_ids
         FROM planning_items WHERE item_name IN ($1, $2) ORDER BY kind`,
      [`${MARKER} chicken`, `${MARKER} cauldron`],
    );
    const stockRow = rows.find((row) => row.kind === "Stock");
    const rentalRow = rows.find((row) => row.kind === "Rental");
    expect(rows).toHaveLength(2);
    expect(stockRow).toMatchObject({
      item_name: `${MARKER} chicken`,
      quantity: "75.000",
      unit: "kg",
      vendor_id: vendor.id,
      stock_item_id: stock.id,
      equipment_id: null,
      target_date: firstDate,
      purchased: false,
      notes: "Auto-prep from 2 confirmed events",
    });
    expect(Number(stockRow?.estimated_unit_cost)).toBe(240);
    expect([...(stockRow?.source_event_ids ?? [])].sort((a, b) => a - b)).toEqual(
      [eventOne.id, eventTwo.id].sort((a, b) => a - b),
    );
    expect(rentalRow).toMatchObject({
      item_name: `${MARKER} cauldron`,
      quantity: "3.000",
      unit: "day",
      vendor_id: vendor.id,
      stock_item_id: null,
      equipment_id: rental.id,
      target_date: firstDate,
      purchased: false,
      notes: "Auto-prep from 2 confirmed events",
    });
    expect(Number(rentalRow?.estimated_unit_cost)).toBe(500);
    // Zero-quantity rental lines and excluded events produce no rows for those items.
    const excluded = await sql(
      "SELECT id FROM planning_items WHERE item_name LIKE $1 OR source_event_ids @> $2::jsonb OR source_event_ids @> $3::jsonb OR source_event_ids @> $4::jsonb",
      [`${MARKER} zero%`, JSON.stringify([tentative.id]), JSON.stringify([past.id]), JSON.stringify([ghost.id])],
    );
    expect(excluded).toHaveLength(0);

    // Re-running after one event becomes tentative refreshes the auto-prep rows.
    await db.update(events).set({ status: "Tentative" }).where(eq(events.id, eventTwo.id));
    const rerun = await autoPrepPOST(buildRequest("/api/staff/auto-prep", { method: "POST", ip: uniqueIp() }));
    expect(rerun.status).toBe(200);
    const rerunBody = (await rerun.json()) as { eventsUsed: number; eventsScanned: number };
    expect(rerunBody.eventsUsed).toBeGreaterThanOrEqual(1);
    expect(rerunBody.eventsUsed).toBeLessThanOrEqual(rerunBody.eventsScanned);
    const refreshed = await sql<{ quantity: string; notes: string; source_event_ids: number[] }>(
      "SELECT quantity, notes, source_event_ids FROM planning_items WHERE item_name = $1 AND kind = 'Stock'",
      [`${MARKER} chicken`],
    );
    expect(refreshed).toHaveLength(1);
    expect(refreshed[0]).toMatchObject({ quantity: "50.000", notes: "Auto-prep from 1 confirmed event", source_event_ids: [eventOne.id] });
    const refreshedRental = await sql<{ quantity: string }>(
      "SELECT quantity FROM planning_items WHERE item_name = $1 AND kind = 'Rental'",
      [`${MARKER} cauldron`],
    );
    expect(refreshedRental).toHaveLength(1);
    expect(Number(refreshedRental[0].quantity)).toBe(2);

    // Purchased auto-prep rows are preserved when auto-prep regenerates.
    await sql("UPDATE planning_items SET purchased = true WHERE item_name = $1", [`${MARKER} chicken`]);
    const third = await autoPrepPOST(buildRequest("/api/staff/auto-prep", { method: "POST", ip: uniqueIp() }));
    expect(third.status).toBe(200);
    const thirdBody = (await third.json()) as { eventsUsed: number; eventsScanned: number };
    expect(thirdBody.eventsUsed).toBeGreaterThanOrEqual(1);
    expect(thirdBody.eventsUsed).toBeLessThanOrEqual(thirdBody.eventsScanned);
    const rowsAfter = await sql<{ purchased: boolean; quantity: string }>(
      "SELECT purchased, quantity FROM planning_items WHERE item_name = $1 AND kind = 'Stock' ORDER BY id",
      [`${MARKER} chicken`],
    );
    expect(rowsAfter.some((row) => row.purchased)).toBe(true);
    expect(rowsAfter.some((row) => !row.purchased)).toBe(true);
    const zeroRows = await sql("SELECT id FROM planning_items WHERE item_name LIKE $1", [`${MARKER} zero%`]);
    expect(zeroRows).toHaveLength(0);
  });
});

function uploadRequest(file: File | null, ip = uniqueIp(), filename = "upload.bin"): NextRequest {
  const form = new FormData();
  if (file) form.append("file", file, filename);
  return new NextRequest(new URL("/api/staff/upload", BASE_URL), {
    method: "POST",
    body: form,
    headers: { "x-forwarded-for": ip },
  });
}

describe("POST /api/staff/upload", () => {
  async function makePng(): Promise<Buffer> {
    return sharp({ create: { width: 96, height: 64, channels: 3, background: { r: 180, g: 40, b: 20 } } })
      .png()
      .toBuffer();
  }

  it("requires authentication", async () => {
    signOutTestStaff();
    const png = await makePng();
    const response = await uploadPOST(
      uploadRequest(new File([new Uint8Array(png)], "dish.png", { type: "image/png" })),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
  });

  it("rejects malformed multipart bodies, missing files, empty files and unsupported types", async () => {
    const broken = await uploadPOST(
      buildRequest("/api/staff/upload", {
        method: "POST",
        ip: uniqueIp(),
        headers: { "content-type": "multipart/form-data; boundary=missing" },
        body: "not multipart",
      }),
    );
    expect(broken.status).toBe(400);
    expect((await readJsonBody(broken)).error).toBe("Could not read the uploaded file");

    const missing = await uploadPOST(uploadRequest(null));
    expect(missing.status).toBe(400);
    expect((await readJsonBody(missing)).error).toBe("Choose an image or video");

    const wrongField = new FormData();
    wrongField.append("image", new File(["x"], "x.png", { type: "image/png" }));
    const noFile = await uploadPOST(
      new NextRequest(new URL("/api/staff/upload", BASE_URL), {
        method: "POST",
        body: wrongField,
        headers: { "x-forwarded-for": uniqueIp() },
      }),
    );
    expect(noFile.status).toBe(400);
    expect((await readJsonBody(noFile)).error).toBe("Choose an image or video");

    const empty = await uploadPOST(uploadRequest(new File([], "empty.png", { type: "image/png" })));
    expect(empty.status).toBe(400);
    expect((await readJsonBody(empty)).error).toBe("The uploaded file is empty");

    const unsupported = await uploadPOST(
      uploadRequest(new File(["hello"], "notes.txt", { type: "text/plain" })),
    );
    expect(unsupported.status).toBe(400);
    expect((await readJsonBody(unsupported)).error).toContain("Only JPEG, PNG, WebP, GIF or AVIF images");

    const htmlSpoof = await uploadPOST(
      uploadRequest(new File(["<script>alert(1)</script>"], "evil.svg", { type: "image/svg+xml" })),
    );
    expect(htmlSpoof.status).toBe(400);

    const fakeImage = await uploadPOST(
      uploadRequest(new File(["not really an image"], "fake.png", { type: "image/png" })),
    );
    expect(fakeImage.status).toBe(400);
    expect((await readJsonBody(fakeImage)).error).toBe(
      "Could not process the uploaded file. Please upload a valid image.",
    );
  });

  it("rejects files by declared content-length before parsing the body", async () => {
    const response = await uploadPOST(
      buildRequest("/api/staff/upload", {
        method: "POST",
        ip: uniqueIp(),
        headers: {
          "content-type": "multipart/form-data; boundary=big",
          "content-length": String(41 * 1024 * 1024 + 1),
        },
      }),
    );
    expect(response.status).toBe(413);
    expect((await readJsonBody(response)).code).toBe("PAYLOAD_TOO_LARGE");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects files larger than 40 MB", async () => {
    const huge = new File([new Uint8Array(40 * 1024 * 1024 + 1)], "huge.png", { type: "image/png" });
    const response = await uploadPOST(uploadRequest(huge));
    expect(response.status).toBe(413);
    expect((await readJsonBody(response)).error).toBe("File must be under 40 MB");
  });

  it("converts a valid image to WebP, stores it and serves the returned URL", async () => {
    const png = await makePng();
    const response = await uploadPOST(
      uploadRequest(new File([new Uint8Array(png)], "dish.png", { type: "image/png" })),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as { ok: boolean; url: string; format: string; bytes: number };
    expect(body.ok).toBe(true);
    expect(body.format).toBe("webp");
    expect(body.url).toMatch(/^\/uploads\/\d+-[a-f0-9]{16}\.webp$/);
    expect(body.bytes).toBeGreaterThan(0);
    uploadedUrls.push(body.url);

    const storedPath = uploadFilePath(path.basename(body.url));
    const info = await stat(storedPath);
    expect(info.size).toBe(body.bytes);
    const metadata = await sharp(await readFile(storedPath)).metadata();
    expect(metadata.format).toBe("webp");
    expect(metadata.width).toBe(96);
    expect(metadata.height).toBe(64);

    // The filename is not derived from the client-supplied name.
    expect(body.url).not.toContain("dish");
  });

  it("accepts a JPEG upload and produces a randomised WebP filename", async () => {
    const jpeg = await sharp({ create: { width: 200, height: 150, channels: 3, background: { r: 10, g: 100, b: 200 } } })
      .jpeg()
      .toBuffer();
    const response = await uploadPOST(
      uploadRequest(new File([new Uint8Array(jpeg)], "photo.jpeg", { type: "image/jpeg" })),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { url: string; format: string };
    uploadedUrls.push(body.url);
    expect(body.format).toBe("webp");
    expect(body.url.endsWith(".webp")).toBe(true);
  });

  it("rate limits uploads per staff session", async () => {
    process.env.RATE_LIMIT_UPLOAD_MAX = "1";
    const png = await makePng();
    const first = await uploadPOST(
      uploadRequest(new File([new Uint8Array(png)], "one.png", { type: "image/png" })),
    );
    expect(first.status).toBe(200);
    uploadedUrls.push(((await first.json()) as { url: string }).url);
    const second = await uploadPOST(
      uploadRequest(new File([new Uint8Array(png)], "two.png", { type: "image/png" })),
    );
    expect(second.status).toBe(429);
    expect(second.headers.get("Retry-After")).toBeTruthy();
    expect((await readJsonBody(second)).code).toBe("RATE_LIMITED");
  });

  it("rejects corrupt video data with a friendly error", async () => {
    const response = await uploadPOST(
      uploadRequest(new File(["not a video"], "clip.mp4", { type: "video/mp4" })),
    );
    expect(response.status).toBe(400);
    expect((await readJsonBody(response)).error).toBe("Video conversion failed. Please try another video file.");
  });

  it("transcodes a video upload to WebM when ffmpeg is available", async () => {
    if (!ffmpegAvailable) return;
    const dir = await mkdtemp(path.join(os.tmpdir(), "al-hameedi-video-"));
    tempDirs.push(dir);
    const source = path.join(dir, `${randomBytes(4).toString("hex")}.mp4`);
    // Generate a tiny valid MP4 clip using ffmpeg's built-in lavfi source.
    try {
      await execute(
        ffmpegPath as string,
        [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "color=c=blue:s=64x64:d=1",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-t",
          "1",
          "-movflags",
          "+faststart",
          source,
        ],
        { windowsHide: true, timeout: 20_000 },
      );
    } catch {
      // Fall back to a codec that is always compiled into the static build.
      await execute(
        ffmpegPath as string,
        ["-y", "-f", "lavfi", "-i", "color=c=blue:s=64x64:d=1", "-c:v", "mpeg4", "-t", "1", source],
        { windowsHide: true, timeout: 20_000 },
      );
    }
    const bytes = await readFile(source);
    expect(bytes.length).toBeGreaterThan(0);
    const response = await uploadPOST(
      uploadRequest(new File([new Uint8Array(bytes)], "clip.mp4", { type: "video/mp4" })),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; url: string; format: string; bytes: number };
    expect(body.ok).toBe(true);
    expect(body.format).toBe("webm");
    expect(body.url).toMatch(/^\/uploads\/\d+-[a-f0-9]{16}\.webm$/);
    expect(body.bytes).toBeGreaterThan(0);
    uploadedUrls.push(body.url);
    const storedPath = uploadFilePath(path.basename(body.url));
    expect((await stat(storedPath)).size).toBe(body.bytes);
  }, 90_000);
});
