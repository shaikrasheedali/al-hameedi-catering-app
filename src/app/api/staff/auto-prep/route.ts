import { and, asc, eq, gte, like, sql } from "drizzle-orm";
import { db } from "@/db";
import { events, planningItems } from "@/db/schema";
import { jsonNoStore, withApi } from "@/lib/api";
import { getStaffSession } from "@/lib/auth";
import { getCatalog, type Catalog } from "@/lib/catalog";
import { todayISO } from "@/lib/dates";
import { unauthorized } from "@/lib/errors";
import { audit } from "@/lib/logger";

type Aggregate = {
  quantity: number;
  eventIds: Set<number>;
  targetDate: string;
  itemName: string;
  unit: string;
  cost: number;
  vendorId: number | null;
  refId: number;
};

type UpcomingEvent = typeof events.$inferSelect;

function buildAutoPrepRows(upcoming: UpcomingEvent[], catalog: Catalog) {
  const dishMap = new Map(catalog.dishes.map((dish) => [dish.id, dish]));
  const stockMap = new Map(catalog.stockItems.map((item) => [item.id, item]));
  const equipmentMap = new Map(catalog.equipment.map((item) => [item.id, item]));

  const stock = new Map<number, Aggregate>();
  const rentals = new Map<number, Aggregate>();
  const contributedEventIds = new Set<number>();

  for (const event of upcoming) {
    let eventContributed = false;
    for (const menuItem of event.menuItems) {
      const dish = dishMap.get(menuItem.dishId);
      if (!dish) continue;
      const plates = menuItem.quantity || event.guests;
      for (const ingredient of dish.ingredients) {
        const source = stockMap.get(ingredient.stockItemId);
        if (!source) continue;
        const needed = ingredient.quantityPerPlate * plates;
        if (needed <= 0) continue;
        const current = stock.get(source.id) ?? {
          quantity: 0,
          eventIds: new Set<number>(),
          targetDate: event.eventDate,
          itemName: source.name,
          unit: source.unit,
          cost: source.unitPrice,
          vendorId: source.vendorId,
          refId: source.id,
        };
        current.quantity += needed;
        current.eventIds.add(event.id);
        if (event.eventDate < current.targetDate) current.targetDate = event.eventDate;
        stock.set(source.id, current);
        eventContributed = true;
      }
      for (const rental of dish.rentals) {
        const source = equipmentMap.get(rental.equipmentId);
        if (!source) continue;
        const needed = Math.ceil((rental.quantityPer100Plates * plates) / 100);
        if (needed <= 0) continue;
        const current = rentals.get(source.id) ?? {
          quantity: 0,
          eventIds: new Set<number>(),
          targetDate: event.eventDate,
          itemName: source.name,
          unit: source.unit,
          cost: source.rentalRate,
          vendorId: source.vendorId,
          refId: source.id,
        };
        current.quantity += needed;
        current.eventIds.add(event.id);
        if (event.eventDate < current.targetDate) current.targetDate = event.eventDate;
        rentals.set(source.id, current);
        eventContributed = true;
      }
    }
    if (eventContributed) contributedEventIds.add(event.id);
  }

  const rows = [
    ...[...stock.values()].map((item) => ({
      vendorId: item.vendorId,
      stockItemId: item.refId,
      equipmentId: null,
      itemName: item.itemName,
      kind: "Stock",
      quantity: Math.ceil(item.quantity * 100) / 100,
      unit: item.unit,
      estimatedUnitCost: item.cost,
      targetDate: item.targetDate,
      purchased: false,
      notes: `Auto-prep from ${item.eventIds.size} confirmed event${item.eventIds.size === 1 ? "" : "s"}`,
      sourceEventIds: [...item.eventIds],
    })),
    ...[...rentals.values()].map((item) => ({
      vendorId: item.vendorId,
      stockItemId: null,
      equipmentId: item.refId,
      itemName: item.itemName,
      kind: "Rental",
      quantity: Math.ceil(item.quantity),
      unit: item.unit,
      estimatedUnitCost: item.cost,
      targetDate: item.targetDate,
      purchased: false,
      notes: `Auto-prep from ${item.eventIds.size} confirmed event${item.eventIds.size === 1 ? "" : "s"}`,
      sourceEventIds: [...item.eventIds],
    })),
  ];

  return {
    rows,
    result: {
      added: rows.length,
      eventsScanned: upcoming.length,
      eventsUsed: contributedEventIds.size,
      stockLines: stock.size,
      rentalLines: rentals.size,
    },
  };
}

export const POST = withApi(
  "POST /api/staff/auto-prep",
  async (_request, { log }) => {
    const session = await getStaffSession();
    if (!session) throw unauthorized();

    const today = todayISO();
    const catalog = await getCatalog(true);
    const result = await db.transaction(async (tx) => {
      // Serialize concurrent regenerations and event deletion so the
      // read→delete→insert sequence sees a stable set of confirmed events.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('al-hameedi-auto-prep'))`);
      const upcoming = await tx
        .select()
        .from(events)
        .where(and(gte(events.eventDate, today), eq(events.status, "Confirmed")))
        .orderBy(asc(events.eventDate));
      const { rows, result: summary } = buildAutoPrepRows(upcoming, catalog);
      await tx
        .delete(planningItems)
        .where(and(eq(planningItems.purchased, false), like(planningItems.notes, "Auto-prep%")));
      if (rows.length) await tx.insert(planningItems).values(rows);
      return summary;
    });

    audit(log, "auto_prep.generated", { actor: session.username, ...result, targetDate: today });
    return jsonNoStore({ ok: true, ...result });
  },
  { fallbackMessage: "Auto-prep failed" },
);
