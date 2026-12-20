import { eq } from "drizzle-orm";
import { db } from "@/db";
import { enquiries, eventEquipment, events, type ChecklistItem, type MenuSelection } from "@/db/schema";
import { jsonNoStore, readJson, withApi } from "@/lib/api";
import { getStaffSession } from "@/lib/auth";
import { getCatalog } from "@/lib/catalog";
import { addDaysISO } from "@/lib/dates";
import { notFound, unauthorized } from "@/lib/errors";
import { audit } from "@/lib/logger";
import { convertEnquirySchema } from "@/lib/validation";

const DEFAULT_CHECKLIST: ChecklistItem[] = [
  { id: "advance", label: "Booking advance received", done: false },
  { id: "stock", label: "Stock ordered", done: false },
  { id: "staff", label: "Staff assigned", done: false },
  { id: "rentals", label: "Rentals confirmed", done: false },
  { id: "dispatch", label: "Vehicle loaded", done: false },
];

export const POST = withApi(
  "POST /api/staff/convert-enquiry",
  async (request, { log }) => {
    const session = await getStaffSession();
    if (!session) throw unauthorized();

    const input = await readJson(request, convertEnquirySchema, {
      message: "A valid enquiry id is required.",
    });

    const catalog = await getCatalog(true);
    const result = await db.transaction(async (tx) => {
      const [enquiry] = await tx
        .select()
        .from(enquiries)
        .where(eq(enquiries.id, input.enquiryId))
        .limit(1)
        .for("update");
      if (!enquiry) throw notFound("Enquiry not found");
      if (enquiry.convertedEventId) {
        return { eventId: enquiry.convertedEventId, alreadyConverted: true as const, equipmentRows: 0, guests: enquiry.guests };
      }

      const pkg = enquiry.packageId
        ? catalog.packages.find((item) => item.id === enquiry.packageId)
        : undefined;
      const menuItems: MenuSelection[] = enquiry.menuItems.length
        ? enquiry.menuItems
        : (pkg?.dishes ?? []).map((dish) => ({
            dishId: dish.id,
            name: dish.name,
            quantity: enquiry.guests,
            unitPrice: dish.price,
          }));

      const [event] = await tx
        .insert(events)
        .values({
          enquiryId: enquiry.id,
          clientName: enquiry.name,
          phone: enquiry.phone,
          eventDate: enquiry.eventDate,
          location: enquiry.location || "Venue to be confirmed",
          guests: enquiry.guests,
          eventType: enquiry.eventType,
          totalQuote: enquiry.quotedTotal,
          notes: enquiry.message,
          menuItems,
          prepChecklist: DEFAULT_CHECKLIST,
          status: "Confirmed",
        })
        .returning();

      const quantities = new Map<number, number>();
      for (const item of menuItems) {
        const dish = catalog.dishes.find((entry) => entry.id === item.dishId);
        for (const rental of dish?.rentals ?? []) {
          const quantity = Math.ceil((rental.quantityPer100Plates * enquiry.guests) / 100);
          if (quantity > 0) {
            quantities.set(rental.equipmentId, (quantities.get(rental.equipmentId) ?? 0) + quantity);
          }
        }
      }

      let equipmentRows = 0;
      if (quantities.size) {
        const returnDate = addDaysISO(enquiry.eventDate, 1);
        const rows = [...quantities].map(([equipmentId, quantity]) => ({
          eventId: event.id,
          equipmentId,
          quantity,
          returnDate,
          returned: false,
        }));
        await tx.insert(eventEquipment).values(rows);
        equipmentRows = rows.length;
      }

      await tx
        .update(enquiries)
        .set({ status: "Converted", convertedEventId: event.id })
        .where(eq(enquiries.id, enquiry.id));

      return {
        eventId: event.id,
        alreadyConverted: false as const,
        equipmentRows,
        guests: enquiry.guests,
      };
    });

    if (!result.alreadyConverted) {
      audit(log, "enquiry.converted", {
        actor: session.username,
        enquiryId: input.enquiryId,
        eventId: result.eventId,
        equipmentRows: result.equipmentRows,
        guests: result.guests,
      });
    }
    return jsonNoStore(
      { ok: true, eventId: result.eventId, ...(result.alreadyConverted ? { alreadyConverted: true } : {}) },
      result.alreadyConverted ? 200 : 201,
    );
  },
  { fallbackMessage: "Conversion failed" },
);
