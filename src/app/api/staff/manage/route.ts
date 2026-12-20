import { eq, inArray, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  dishEquipment,
  dishIngredients,
  dishes,
  enquiries,
  equipment,
  eventEquipment,
  events,
  expenses,
  packageDishes,
  packages,
  payments,
  payouts,
  planningItems,
  purchases,
  staffMembers,
  stockItems,
  vendors,
  type ChecklistItem,
} from "@/db/schema";
import { jsonNoStore, readJson, withApi } from "@/lib/api";
import { getStaffSession } from "@/lib/auth";
import { cleanRichText, roundMoney, slugify } from "@/lib/content";
import { badRequest, conflict, notFound, unauthorized } from "@/lib/errors";
import { audit, type Logger } from "@/lib/logger";
import {
  deleteEnvelopeSchema,
  dishPatchSchema,
  dishPostSchema,
  isSimpleResource,
  manageEnvelopeSchema,
  packagePatchSchema,
  packagePostSchema,
  simpleCreateSchemas,
  simpleUpdateSchemas,
  validateInput,
  validatePackageWindow,
  validateSimpleCreate,
  validateSimpleUpdate,
  type SimpleResource,
} from "@/lib/validation";

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Row = Record<string, unknown>;

const simpleTables = {
  vendors,
  stockItems,
  equipment,
  events,
  eventEquipment,
  payments,
  staffMembers,
  expenses,
  planningItems,
  enquiries,
  purchases,
  payouts,
} as const satisfies Record<SimpleResource, unknown>;

function defaultChecklist(): ChecklistItem[] {
  return [
    { id: "advance", label: "Booking advance received", done: false },
    { id: "stock", label: "Stock ordered", done: false },
    { id: "staff", label: "Staff assigned", done: false },
    { id: "rentals", label: "Rentals confirmed", done: false },
    { id: "dispatch", label: "Vehicle loaded", done: false },
  ];
}

function parseId(value: unknown): number {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;
  if (!Number.isInteger(numeric) || numeric <= 0 || numeric > 1_000_000_000) {
    throw badRequest("Record id is required");
  }
  return numeric;
}

function requireSimpleResource(value: string): SimpleResource {
  if (!isSimpleResource(value)) throw badRequest("Unknown resource");
  return value;
}

function normalizeIngredients(
  items: { stockItemId: number; quantityPerPlate: number }[],
): { stockItemId: number; quantityPerPlate: number }[] {
  const deduped = new Map<number, number>();
  for (const item of items) {
    if (item.quantityPerPlate > 0) deduped.set(item.stockItemId, item.quantityPerPlate);
  }
  return [...deduped].map(([stockItemId, quantityPerPlate]) => ({ stockItemId, quantityPerPlate }));
}

function normalizeEquipmentLinks(
  items: { equipmentId: number; quantityPer100Plates: number }[],
): { equipmentId: number; quantityPer100Plates: number }[] {
  const deduped = new Map<number, number>();
  for (const item of items) {
    if (item.quantityPer100Plates > 0) deduped.set(item.equipmentId, item.quantityPer100Plates);
  }
  return [...deduped].map(([equipmentId, quantityPer100Plates]) => ({ equipmentId, quantityPer100Plates }));
}

const REFERENCE_ERROR = "A referenced record does not exist or is still in use";

async function requireExistingIds(
  tx: DbTransaction,
  table: PgTable,
  column: PgColumn,
  ids: unknown[],
  message = REFERENCE_ERROR,
) {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  if (unique.some((id) => typeof id !== "number" || !Number.isInteger(id) || id <= 0)) {
    throw badRequest(message);
  }
  const numericIds = unique as number[];
  const rows = await tx
    .select({ id: column })
    .from(table)
    .where(inArray(column, numericIds));
  if (rows.length !== numericIds.length) throw badRequest(message);
}

async function requireOptionalId(
  tx: DbTransaction,
  table: PgTable,
  column: PgColumn,
  value: unknown,
  message = REFERENCE_ERROR,
) {
  if (value === null || value === undefined) return;
  await requireExistingIds(tx, table, column, [value], message);
}

function hasField(data: Row, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(data, field);
}

async function assertSimpleReferences(tx: DbTransaction, resource: SimpleResource, data: Row) {
  if (resource === "stockItems" || resource === "equipment") {
    if (hasField(data, "vendorId")) {
      await requireOptionalId(tx, vendors, vendors.id, data.vendorId);
    }
    return;
  }
  if (resource === "purchases") {
    if (hasField(data, "vendorId")) {
      await requireOptionalId(tx, vendors, vendors.id, data.vendorId);
    }
    if (hasField(data, "stockItemId")) {
      await requireOptionalId(tx, stockItems, stockItems.id, data.stockItemId);
    }
    return;
  }
  if (resource === "payouts") {
    if (hasField(data, "staffMemberId")) {
      await requireOptionalId(tx, staffMembers, staffMembers.id, data.staffMemberId);
    }
    if (hasField(data, "eventId")) {
      await requireOptionalId(tx, events, events.id, data.eventId);
    }
    return;
  }
  if (resource === "eventEquipment") {
    if (hasField(data, "eventId")) {
      await requireOptionalId(tx, events, events.id, data.eventId);
    }
    if (hasField(data, "equipmentId")) {
      await requireOptionalId(tx, equipment, equipment.id, data.equipmentId);
    }
    return;
  }
  if (resource === "payments") {
    if (hasField(data, "eventId")) {
      await requireOptionalId(tx, events, events.id, data.eventId);
    }
    return;
  }
  if (resource === "planningItems") {
    if (hasField(data, "vendorId")) {
      await requireOptionalId(tx, vendors, vendors.id, data.vendorId);
    }
    if (hasField(data, "stockItemId")) {
      await requireOptionalId(tx, stockItems, stockItems.id, data.stockItemId);
    }
    if (hasField(data, "equipmentId")) {
      await requireOptionalId(tx, equipment, equipment.id, data.equipmentId);
    }
    if (hasField(data, "sourceEventIds")) {
      const sourceEventIds = Array.isArray(data.sourceEventIds) ? data.sourceEventIds : [];
      const uniqueEventIds = [...new Set(sourceEventIds)];
      await requireExistingIds(
        tx,
        events,
        events.id,
        uniqueEventIds,
        "One or more selected source events no longer exist",
      );
      data.sourceEventIds = uniqueEventIds;
    }
  }
}

function auditManage(
  log: Logger,
  action: "create" | "update" | "delete",
  actor: string,
  resource: string,
  recordId: number,
  extra: Record<string, unknown> = {},
) {
  audit(log, `manage.${action}`, { actor, resource, recordId, ...extra });
}

async function syncPurchaseExpense(tx: DbTransaction, row: typeof purchases.$inferSelect) {
  const [existing] = await tx
    .select({ id: expenses.id })
    .from(expenses)
    .where(eq(expenses.purchaseId, row.id))
    .limit(1);
  if (row.paid > 0) {
    const values = {
      category: "Raw Materials",
      description: "Vendor raw material purchase",
      amount: row.paid,
      expenseDate: row.purchaseDate,
      paymentMode: row.paymentMode,
      recurring: false,
    };
    if (existing) await tx.update(expenses).set(values).where(eq(expenses.id, existing.id));
    else await tx.insert(expenses).values({ ...values, purchaseId: row.id });
  } else if (existing) {
    await tx.delete(expenses).where(eq(expenses.id, existing.id));
  }
}

async function syncPayoutExpense(tx: DbTransaction, row: typeof payouts.$inferSelect) {
  const [existing] = await tx
    .select({ id: expenses.id })
    .from(expenses)
    .where(eq(expenses.payoutId, row.id))
    .limit(1);
  const values = {
    category: "Staff Payroll",
    description: `${row.role}: ${row.payeeName}`,
    amount: row.amount,
    expenseDate: row.paidAt,
    paymentMode: row.paymentMode,
    recurring: false,
  };
  if (existing) await tx.update(expenses).set(values).where(eq(expenses.id, existing.id));
  else await tx.insert(expenses).values({ ...values, payoutId: row.id });
}

async function lockEventForPayment(tx: DbTransaction, eventId: number) {
  const [event] = await tx
    .select({ id: events.id, totalQuote: events.totalQuote })
    .from(events)
    .where(eq(events.id, eventId))
    .limit(1)
    .for("update");
  return event ?? null;
}

async function assertPaymentFitsEventQuote(
  tx: DbTransaction,
  event: { id: number; totalQuote: number },
  amount: number,
  excludePaymentId?: number,
) {
  // Events without a quote yet (0) may still collect an advance.
  if (event.totalQuote <= 0) return;
  const rows = await tx
    .select({ id: payments.id, amount: payments.amount })
    .from(payments)
    .where(eq(payments.eventId, event.id));
  const alreadyPaid = rows
    .filter((row) => row.id !== excludePaymentId)
    .reduce((sum, row) => sum + Number(row.amount), 0);
  if (roundMoney(alreadyPaid + amount) > roundMoney(event.totalQuote)) {
    throw badRequest("Payment amount cannot exceed the remaining event balance");
  }
}

async function createSimple(tx: DbTransaction, resource: SimpleResource, rawData: unknown): Promise<Row> {
  if (resource === "payments") {
    const input = validateInput(simpleCreateSchemas.payments, rawData ?? {}, "Invalid payment data");
    await assertSimpleReferences(tx, "payments", input as unknown as Row);
    const event = await lockEventForPayment(tx, input.eventId);
    if (!event) throw badRequest("A referenced record does not exist or is still in use");
    await assertPaymentFitsEventQuote(tx, event, input.amount);
    const [row] = await tx.insert(payments).values(input).returning();
    return row as unknown as Row;
  }

  if (resource === "purchases") {
    const input = validateInput(simpleCreateSchemas.purchases, rawData ?? {}, "Invalid purchase data");
    const total = roundMoney(input.quantity * input.unitPrice);
    if (input.paid > total) throw badRequest("Paid amount cannot exceed the purchase total");
    await assertSimpleReferences(tx, "purchases", input as unknown as Row);
    const [row] = await tx
      .insert(purchases)
      .values({
        vendorId: input.vendorId,
        stockItemId: input.stockItemId,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        total,
        paid: input.paid,
        paymentMode: input.paymentMode,
        purchaseDate: input.purchaseDate,
        notes: input.notes,
      })
      .returning();
    if (input.stockItemId) {
      const [existing] = await tx.select().from(stockItems).where(eq(stockItems.id, input.stockItemId)).limit(1);
      if (existing) {
        await tx
          .update(stockItems)
          .set({
            previousPrice: existing.unitPrice,
            unitPrice: input.unitPrice,
            lastQuantity: input.quantity,
            lastPurchasedAt: input.purchaseDate,
          })
          .where(eq(stockItems.id, input.stockItemId));
      }
    }
    await syncPurchaseExpense(tx, row);
    return row as unknown as Row;
  }

  if (resource === "payouts") {
    const input = validateInput(simpleCreateSchemas.payouts, rawData ?? {}, "Invalid payout data");
    await assertSimpleReferences(tx, "payouts", input as unknown as Row);
    const [row] = await tx
      .insert(payouts)
      .values({
        staffMemberId: input.staffMemberId,
        payeeName: input.payeeName,
        role: input.role,
        amount: input.amount,
        advanceDeducted: input.advanceDeducted,
        paymentMode: input.paymentMode,
        paidAt: input.paidAt,
        eventId: input.eventId,
        notes: input.notes,
      })
      .returning();
    await syncPayoutExpense(tx, row);
    return row as unknown as Row;
  }

  if (resource === "events") {
    const input = validateInput(simpleCreateSchemas.events, rawData ?? {}, "Invalid event data");
    const [row] = await tx
      .insert(events)
      .values({
        clientName: input.clientName,
        phone: input.phone,
        eventDate: input.eventDate,
        deliveryTime: input.deliveryTime,
        location: input.location,
        guests: input.guests,
        eventType: input.eventType,
        status: input.status,
        totalQuote: input.totalQuote,
        notes: input.notes,
        menuItems: input.menuItems,
        prepChecklist: input.prepChecklist ?? defaultChecklist(),
      })
      .returning();
    return row as unknown as Row;
  }

  const values = validateSimpleCreate(resource, rawData ?? {});
  await assertSimpleReferences(tx, resource, values);
  const table = simpleTables[resource];
  const [row] = (await (tx.insert(table as never).values(values as never).returning() as unknown as Promise<Row[]>));
  return row;
}

export const POST = withApi(
  "POST /api/staff/manage",
  async (request, { log }) => {
    const session = await getStaffSession();
    if (!session) throw unauthorized();

    const body = await readJson(request, manageEnvelopeSchema, { message: "Invalid request data" });
    const resource = body.resource;

    if (resource === "dishes") {
      const parsed = validateInput(dishPostSchema, body, "Invalid dish data");
      const data = parsed.data;
      const row = await db.transaction(async (tx) => {
        const ingredients = normalizeIngredients(parsed.ingredients);
        const equipmentLinks = normalizeEquipmentLinks(parsed.equipmentLinks);
        await requireExistingIds(tx, stockItems, stockItems.id, ingredients.map((item) => item.stockItemId));
        await requireExistingIds(tx, equipment, equipment.id, equipmentLinks.map((item) => item.equipmentId));
        const [created] = await tx
          .insert(dishes)
          .values({
            name: data.name,
            slug: data.slug ?? slugify(data.name),
            category: data.category,
            description: cleanRichText(data.description),
            price: data.price,
            imageUrl: data.imageUrl,
            videoUrl: data.videoUrl,
            vegetarian: data.vegetarian,
            spiceLevel: data.spiceLevel,
            featured: data.featured,
            published: data.published,
          })
          .returning();
        if (ingredients.length) {
          await tx.insert(dishIngredients).values(ingredients.map((item) => ({ ...item, dishId: created.id })));
        }
        if (equipmentLinks.length) {
          await tx.insert(dishEquipment).values(equipmentLinks.map((item) => ({ ...item, dishId: created.id })));
        }
        return created;
      });
      auditManage(log, "create", session.username, "dishes", row.id, {
        ingredientCount: parsed.ingredients.length,
        equipmentLinkCount: parsed.equipmentLinks.length,
      });
      return jsonNoStore({ ok: true, row }, 201);
    }

    if (resource === "packages") {
      const parsed = validateInput(packagePostSchema, body, "Invalid package data");
      const data = parsed.data;
      const dishIds = [...new Set(parsed.dishIds)];
      const row = await db.transaction(async (tx) => {
        await requireExistingIds(tx, dishes, dishes.id, dishIds);
        const [created] = await tx
          .insert(packages)
          .values({
            name: data.name,
            slug: data.slug ?? slugify(data.name),
            description: cleanRichText(data.description),
            basePrice: data.basePrice,
            minPlates: data.minPlates,
            maxPlates: data.maxPlates,
            minDiscount: data.minDiscount,
            maxDiscount: data.maxDiscount,
            imageUrl: data.imageUrl,
            featured: data.featured,
            published: data.published,
          })
          .returning();
        if (dishIds.length) {
          await tx.insert(packageDishes).values(dishIds.map((dishId) => ({ packageId: created.id, dishId })));
        }
        return created;
      });
      auditManage(log, "create", session.username, "packages", row.id, { dishCount: dishIds.length });
      return jsonNoStore({ ok: true, row }, 201);
    }

    const simple = requireSimpleResource(resource);
    const row = await db.transaction(async (tx) => createSimple(tx, simple, body.data));
    auditManage(log, "create", session.username, simple, Number(row.id));
    return jsonNoStore({ ok: true, row }, 201);
  },
  { fallbackMessage: "Could not save record" },
);

export const PATCH = withApi(
  "PATCH /api/staff/manage",
  async (request, { log }) => {
    const session = await getStaffSession();
    if (!session) throw unauthorized();

    const body = await readJson(request, manageEnvelopeSchema, { message: "Invalid request data" });
    const resource = body.resource;
    const id = parseId(body.id);

    if (resource === "dishes") {
      const parsed = validateInput(dishPatchSchema, body, "Invalid dish data");
      const data = parsed.data;
      if (Object.keys(data).length === 0 && parsed.ingredients === undefined && parsed.equipmentLinks === undefined) {
        throw badRequest("No changes were provided");
      }
      await db.transaction(async (tx) => {
        const updates = {
          ...data,
          ...(data.description !== undefined ? { description: cleanRichText(data.description) } : {}),
          updatedAt: new Date(),
        };
        const ingredientRows =
          parsed.ingredients !== undefined ? normalizeIngredients(parsed.ingredients) : undefined;
        const equipmentRows =
          parsed.equipmentLinks !== undefined ? normalizeEquipmentLinks(parsed.equipmentLinks) : undefined;
        if (ingredientRows) {
          await requireExistingIds(tx, stockItems, stockItems.id, ingredientRows.map((item) => item.stockItemId));
        }
        if (equipmentRows) {
          await requireExistingIds(tx, equipment, equipment.id, equipmentRows.map((item) => item.equipmentId));
        }
        const updated = await tx.update(dishes).set(updates).where(eq(dishes.id, id)).returning({ id: dishes.id });
        if (!updated.length) throw notFound("Record not found");
        if (ingredientRows !== undefined) {
          await tx.delete(dishIngredients).where(eq(dishIngredients.dishId, id));
          if (ingredientRows.length) {
            await tx.insert(dishIngredients).values(ingredientRows.map((item) => ({ ...item, dishId: id })));
          }
        }
        if (equipmentRows !== undefined) {
          await tx.delete(dishEquipment).where(eq(dishEquipment.dishId, id));
          if (equipmentRows.length) {
            await tx.insert(dishEquipment).values(equipmentRows.map((item) => ({ ...item, dishId: id })));
          }
        }
      });
      auditManage(log, "update", session.username, "dishes", id, {
        fields: Object.keys(data),
        ingredientsUpdated: parsed.ingredients !== undefined,
        equipmentLinksUpdated: parsed.equipmentLinks !== undefined,
      });
      return jsonNoStore({ ok: true });
    }

    if (resource === "packages") {
      const parsed = validateInput(packagePatchSchema, body, "Invalid package data");
      const data = parsed.data;
      if (Object.keys(data).length === 0 && parsed.dishIds === undefined) {
        throw badRequest("No changes were provided");
      }
      await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(packages).where(eq(packages.id, id)).limit(1);
        if (!existing) throw notFound("Record not found");
        const windowError = validatePackageWindow({
          basePrice: data.basePrice ?? existing.basePrice,
          minPlates: data.minPlates ?? existing.minPlates,
          maxPlates: data.maxPlates ?? existing.maxPlates,
          minDiscount: data.minDiscount ?? existing.minDiscount,
          maxDiscount: data.maxDiscount ?? existing.maxDiscount,
        });
        if (windowError) throw badRequest(windowError);
        const dishIds = parsed.dishIds !== undefined ? [...new Set(parsed.dishIds)] : undefined;
        if (dishIds !== undefined) await requireExistingIds(tx, dishes, dishes.id, dishIds);
        const updates = {
          ...data,
          ...(data.description !== undefined ? { description: cleanRichText(data.description) } : {}),
          updatedAt: new Date(),
        };
        await tx.update(packages).set(updates).where(eq(packages.id, id));
        if (dishIds !== undefined) {
          await tx.delete(packageDishes).where(eq(packageDishes.packageId, id));
          if (dishIds.length) {
            await tx.insert(packageDishes).values(dishIds.map((dishId) => ({ packageId: id, dishId })));
          }
        }
      });
      auditManage(log, "update", session.username, "packages", id, {
        fields: Object.keys(data),
        dishesUpdated: parsed.dishIds !== undefined,
      });
      return jsonNoStore({ ok: true });
    }

    const simple = requireSimpleResource(resource);

    if (simple === "payments") {
      const data = validateInput(simpleUpdateSchemas.payments, body.data ?? {}, "Invalid payment data");
      if (Object.keys(data).length === 0) throw badRequest("No changes were provided");
      const row = await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(payments).where(eq(payments.id, id)).limit(1);
        if (!existing) throw notFound("Record not found");
        const targetEventId = data.eventId ?? existing.eventId;
        // Lock events before the payment row to match event deletion's lock order
        // and avoid deadlocks; lock multiple events in ascending id order.
        const eventIds = [...new Set([existing.eventId, targetEventId])].sort((a, b) => a - b);
        const lockedEvents = new Map<number, { id: number; totalQuote: number }>();
        for (const eventId of eventIds) {
          const locked = await lockEventForPayment(tx, eventId);
          if (locked) lockedEvents.set(eventId, locked);
        }
        const [current] = await tx.select().from(payments).where(eq(payments.id, id)).limit(1).for("update");
        if (!current) throw notFound("Record not found");
        const actualTargetId = data.eventId ?? current.eventId;
        if (!lockedEvents.has(actualTargetId)) {
          const locked = await lockEventForPayment(tx, actualTargetId);
          if (locked) lockedEvents.set(actualTargetId, locked);
        }
        const targetEvent = lockedEvents.get(actualTargetId);
        if (!targetEvent) throw badRequest("A referenced record does not exist or is still in use");
        await assertPaymentFitsEventQuote(tx, targetEvent, data.amount ?? current.amount, current.id);
        const [updated] = await tx.update(payments).set(data).where(eq(payments.id, id)).returning();
        if (!updated) throw notFound("Record not found");
        return updated;
      });
      auditManage(log, "update", session.username, "payments", id, { fields: Object.keys(data) });
      return jsonNoStore({ ok: true, row });
    }

    if (simple === "purchases") {
      const data = validateInput(simpleUpdateSchemas.purchases, body.data ?? {}, "Invalid purchase data");
      if (Object.keys(data).length === 0) throw badRequest("No changes were provided");
      const row = await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(purchases).where(eq(purchases.id, id)).limit(1).for("update");
        if (!existing) throw notFound("Record not found");
        const quantity = data.quantity ?? existing.quantity;
        const unitPrice = data.unitPrice ?? existing.unitPrice;
        const total = roundMoney(quantity * unitPrice);
        const paid = data.paid ?? existing.paid;
        if (paid > total) throw badRequest("Paid amount cannot exceed the purchase total");
        await assertSimpleReferences(tx, "purchases", data as unknown as Row);
        const [updated] = await tx
          .update(purchases)
          .set({ ...data, total })
          .where(eq(purchases.id, id))
          .returning();
        await syncPurchaseExpense(tx, updated);
        return updated;
      });
      auditManage(log, "update", session.username, "purchases", id, { fields: Object.keys(data) });
      return jsonNoStore({ ok: true, row });
    }

    if (simple === "payouts") {
      const data = validateInput(simpleUpdateSchemas.payouts, body.data ?? {}, "Invalid payout data");
      if (Object.keys(data).length === 0) throw badRequest("No changes were provided");
      const row = await db.transaction(async (tx) => {
        const [existing] = await tx.select({ id: payouts.id }).from(payouts).where(eq(payouts.id, id)).limit(1).for("update");
        if (!existing) throw notFound("Record not found");
        await assertSimpleReferences(tx, "payouts", data as unknown as Row);
        const [updated] = await tx.update(payouts).set(data).where(eq(payouts.id, id)).returning();
        if (!updated) throw notFound("Record not found");
        await syncPayoutExpense(tx, updated);
        return updated;
      });
      auditManage(log, "update", session.username, "payouts", id, { fields: Object.keys(data) });
      return jsonNoStore({ ok: true, row });
    }

    const data = validateSimpleUpdate(simple, body.data ?? {});
    if (Object.keys(data).length === 0) throw badRequest("No changes were provided");
    const table = simpleTables[simple];
    const updated = await db.transaction(async (tx) => {
      await assertSimpleReferences(tx, simple, data);
      const [row] = await (tx
        .update(table as never)
        .set(data as never)
        .where(eq(table.id, id))
        .returning() as unknown as Promise<Row[]>);
      if (!row) throw notFound("Record not found");
      return row;
    });
    auditManage(log, "update", session.username, simple, id, { fields: Object.keys(data) });
    return jsonNoStore({ ok: true, row: updated });
  },
  { fallbackMessage: "Could not update record" },
);

export const DELETE = withApi(
  "DELETE /api/staff/manage",
  async (request, { log }) => {
    const session = await getStaffSession();
    if (!session) throw unauthorized();

    const body = await readJson(request, deleteEnvelopeSchema, { message: "Invalid delete request" });
    const resource = body.resource;
    const id = parseId(body.id);

    if (resource === "dishes") {
      await db.transaction(async (tx) => {
        const [deleted] = await tx.delete(dishes).where(eq(dishes.id, id)).returning({ id: dishes.id });
        if (!deleted) throw notFound("Record not found");
      });
      auditManage(log, "delete", session.username, "dishes", id);
      return jsonNoStore({ ok: true });
    }

    if (resource === "packages") {
      await db.transaction(async (tx) => {
        const [deleted] = await tx.delete(packages).where(eq(packages.id, id)).returning({ id: packages.id });
        if (!deleted) throw notFound("Record not found");
      });
      auditManage(log, "delete", session.username, "packages", id);
      return jsonNoStore({ ok: true });
    }

    const simple = requireSimpleResource(resource);
    await db.transaction(async (tx) => {
      if (simple === "vendors") {
        const [locked] = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.id, id)).limit(1).for("update");
        if (!locked) throw notFound("Record not found");
        const [stockRef, purchaseRef, equipmentRef, planningRef] = await Promise.all([
          tx.select({ id: stockItems.id }).from(stockItems).where(eq(stockItems.vendorId, id)).limit(1),
          tx.select({ id: purchases.id }).from(purchases).where(eq(purchases.vendorId, id)).limit(1),
          tx.select({ id: equipment.id }).from(equipment).where(eq(equipment.vendorId, id)).limit(1),
          tx.select({ id: planningItems.id }).from(planningItems).where(eq(planningItems.vendorId, id)).limit(1),
        ]);
        if (stockRef.length || purchaseRef.length || equipmentRef.length || planningRef.length) {
          throw conflict("Cannot delete this vendor while stock items, purchases, equipment or planning lines still reference it");
        }
      }
      if (simple === "stockItems") {
        const [locked] = await tx.select({ id: stockItems.id }).from(stockItems).where(eq(stockItems.id, id)).limit(1).for("update");
        if (!locked) throw notFound("Record not found");
        const [ingredientRef, purchaseRef, planningRef] = await Promise.all([
          tx.select({ id: dishIngredients.id }).from(dishIngredients).where(eq(dishIngredients.stockItemId, id)).limit(1),
          tx.select({ id: purchases.id }).from(purchases).where(eq(purchases.stockItemId, id)).limit(1),
          tx.select({ id: planningItems.id }).from(planningItems).where(eq(planningItems.stockItemId, id)).limit(1),
        ]);
        if (ingredientRef.length || purchaseRef.length || planningRef.length) {
          throw conflict("Cannot delete this stock item while dishes, purchases or planning lines still reference it");
        }
      }
      if (simple === "equipment") {
        const [locked] = await tx.select({ id: equipment.id }).from(equipment).where(eq(equipment.id, id)).limit(1).for("update");
        if (!locked) throw notFound("Record not found");
        const [dishRef, eventRef, planningRef] = await Promise.all([
          tx.select({ id: dishEquipment.id }).from(dishEquipment).where(eq(dishEquipment.equipmentId, id)).limit(1),
          tx.select({ id: eventEquipment.id }).from(eventEquipment).where(eq(eventEquipment.equipmentId, id)).limit(1),
          tx.select({ id: planningItems.id }).from(planningItems).where(eq(planningItems.equipmentId, id)).limit(1),
        ]);
        if (dishRef.length || eventRef.length || planningRef.length) {
          throw conflict("Cannot delete this equipment while dishes, events or planning lines still reference it");
        }
      }
      if (simple === "purchases") {
        const [locked] = await tx.select({ id: purchases.id }).from(purchases).where(eq(purchases.id, id)).limit(1).for("update");
        if (!locked) throw notFound("Record not found");
        await tx.delete(expenses).where(eq(expenses.purchaseId, id));
        const [deleted] = await tx.delete(purchases).where(eq(purchases.id, id)).returning({ id: purchases.id });
        if (!deleted) throw notFound("Record not found");
        return;
      }
      if (simple === "payouts") {
        const [locked] = await tx.select({ id: payouts.id }).from(payouts).where(eq(payouts.id, id)).limit(1).for("update");
        if (!locked) throw notFound("Record not found");
        await tx.delete(expenses).where(eq(expenses.payoutId, id));
        const [deleted] = await tx.delete(payouts).where(eq(payouts.id, id)).returning({ id: payouts.id });
        if (!deleted) throw notFound("Record not found");
        return;
      }
      if (simple === "events") {
        const [locked] = await tx.select({ id: events.id }).from(events).where(eq(events.id, id)).limit(1).for("update");
        if (!locked) throw notFound("Record not found");
        // Serialize with auto-prep generation so the two transactions cannot
        // race and leave planning lines pointing at a deleted event.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('al-hameedi-auto-prep'))`);
        await tx
          .update(enquiries)
          .set({ convertedEventId: null, status: "New" })
          .where(eq(enquiries.convertedEventId, id));
        // Keep planning lines consistent with the remaining confirmed events.
        // Unpurchased auto-prep lines that included this event are stale and
        // are removed so the next auto-prep run regenerates exact quantities.
        const dependentPlanning = await tx
          .select({
            id: planningItems.id,
            purchased: planningItems.purchased,
            notes: planningItems.notes,
            sourceEventIds: planningItems.sourceEventIds,
          })
          .from(planningItems)
          .where(sql`${planningItems.sourceEventIds} @> ${JSON.stringify([id])}::jsonb`)
          .orderBy(planningItems.id)
          .for("update");
        for (const item of dependentPlanning) {
          const isAutoPrep = item.notes.startsWith("Auto-prep from");
          const remaining = (item.sourceEventIds ?? []).filter((eventId) => eventId !== id);
          if (isAutoPrep && !item.purchased) {
            await tx.delete(planningItems).where(eq(planningItems.id, item.id));
            continue;
          }
          const notes = isAutoPrep
            ? remaining.length
              ? `Auto-prep from ${remaining.length} confirmed event${remaining.length === 1 ? "" : "s"}`
              : "Auto-prep purchased (source event removed)"
            : item.notes;
          await tx.update(planningItems).set({ sourceEventIds: remaining, notes }).where(eq(planningItems.id, item.id));
        }
      }
      const table = simpleTables[simple];
      const [deleted] = await (tx
        .delete(table as never)
        .where(eq(table.id, id))
        .returning() as unknown as Promise<Row[]>);
      if (!deleted) throw notFound("Record not found");
    });
    auditManage(log, "delete", session.username, simple, id);
    return jsonNoStore({ ok: true });
  },
  { fallbackMessage: "Could not delete record" },
);
