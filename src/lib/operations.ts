import { asc, desc } from "drizzle-orm";
import { db } from "@/db";
import { ensureSeeded } from "@/db/seed";
import {
  enquiries,
  equipment,
  eventEquipment,
  events,
  expenses,
  payments,
  payouts,
  planningItems,
  purchases,
  staffMembers,
  stockItems,
  vendors,
} from "@/db/schema";
import { getCatalog } from "@/lib/catalog";

export async function getOperationsData() {
  await ensureSeeded();
  const [catalog, vendorRows, purchaseRows, enquiryRows, eventRows, paymentRows, equipmentReturnRows, staffRows, payoutRows, expenseRows, planningRows] = await Promise.all([
    getCatalog(true),
    db.select().from(vendors).orderBy(asc(vendors.name)),
    db.select().from(purchases).orderBy(desc(purchases.purchaseDate), desc(purchases.id)),
    db.select().from(enquiries).orderBy(desc(enquiries.createdAt)),
    db.select().from(events).orderBy(asc(events.eventDate), asc(events.deliveryTime)),
    db.select().from(payments).orderBy(desc(payments.paidAt), desc(payments.id)),
    db.select().from(eventEquipment).orderBy(asc(eventEquipment.returnDate)),
    db.select().from(staffMembers).orderBy(asc(staffMembers.role), asc(staffMembers.name)),
    db.select().from(payouts).orderBy(desc(payouts.paidAt), desc(payouts.id)),
    db.select().from(expenses).orderBy(desc(expenses.expenseDate), desc(expenses.id)),
    db.select().from(planningItems).orderBy(asc(planningItems.targetDate), asc(planningItems.vendorId)),
  ]);
  const dishMap = new Map(catalog.dishes.map((dish) => [dish.id, dish]));
  const enrichedEvents = eventRows.map((event) => {
    const eventPayments = paymentRows.filter((payment) => payment.eventId === event.id);
    const paid = eventPayments.reduce((sum, payment) => sum + payment.amount, 0);
    const estimatedCost = event.menuItems.reduce((sum, item) => sum + (dishMap.get(item.dishId)?.trueCost ?? 0) * event.guests, 0);
    const balance = Math.max(0, event.totalQuote - paid);
    const margin = event.totalQuote > 0 ? ((event.totalQuote - estimatedCost) / event.totalQuote) * 100 : 0;
    return {
      ...event,
      payments: eventPayments,
      paid,
      balance,
      estimatedCost,
      margin,
      equipment: equipmentReturnRows.filter((item) => item.eventId === event.id).map((item) => ({
        ...item,
        name: catalog.equipment.find((entry) => entry.id === item.equipmentId)?.name ?? "Rental item",
      })),
    };
  });
  const enrichedPurchases = purchaseRows.map((purchase) => ({
    ...purchase,
    vendorName: vendorRows.find((vendor) => vendor.id === purchase.vendorId)?.name ?? "Unknown vendor",
    itemName: catalog.stockItems.find((item) => item.id === purchase.stockItemId)?.name ?? "Stock item",
    pending: Math.max(0, purchase.total - purchase.paid),
  }));
  return {
    ...catalog,
    vendors: vendorRows,
    purchases: enrichedPurchases,
    enquiries: enquiryRows,
    events: enrichedEvents,
    payments: paymentRows,
    staffMembers: staffRows,
    payouts: payoutRows,
    expenses: expenseRows,
    planningItems: planningRows,
  };
}

export type OperationsData = Awaited<ReturnType<typeof getOperationsData>>;
