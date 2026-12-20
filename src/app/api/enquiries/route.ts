import { db } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { enquiries, type MenuSelection } from "@/db/schema";
import { enforceRateLimit, jsonNoStore, readJson, withApi } from "@/lib/api";
import { getCatalog } from "@/lib/catalog";
import { digitsOnly, roundMoney } from "@/lib/content";
import { badRequest } from "@/lib/errors";
import { audit } from "@/lib/logger";
import { packageQuote } from "@/lib/pricing";
import { rateLimitRules } from "@/lib/rate-limit";
import { enquirySchema } from "@/lib/validation";

export const POST = withApi(
  "POST /api/enquiries",
  async (request, { log, ip }) => {
    enforceRateLimit(`enquiries:${ip}`, rateLimitRules.enquiries(), log);

    const input = await readJson(request, enquirySchema, {
      message: "Please check the enquiry details and try again.",
    });
    const phone = digitsOnly(input.phone);
    if (phone.length < 10 || phone.length > 15) {
      throw badRequest("Please enter a valid phone number (10 to 15 digits).", {
        issues: [{ path: "phone", message: "Enter a phone number with 10 to 15 digits" }],
      });
    }

    await ensureSeeded();
    const catalog = await getCatalog();
    const requestedIds = new Set(input.dishIds);
    const selected = catalog.dishes.filter((dish) => requestedIds.has(dish.id));
    const pkg = input.packageId
      ? catalog.packages.find((item) => item.id === input.packageId)
      : undefined;
    const message = input.message?.trim() ?? "";
    if (!pkg && selected.length === 0 && !message) {
      throw badRequest("Select a menu or tell us how we can help with your event.");
    }

    const menuItems: MenuSelection[] = selected.map((dish) => ({
      dishId: dish.id,
      name: dish.name,
      quantity: input.guests,
      unitPrice: dish.price,
    }));
    const menuTotal = roundMoney(
      menuItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
    );
    let quotedTotal = menuTotal;
    if (pkg) {
      const quote = packageQuote(pkg, input.guests);
      quotedTotal = roundMoney(quote.total + menuTotal);
    }
    const perPlate = roundMoney(quotedTotal / input.guests);

    const [row] = await db
      .insert(enquiries)
      .values({
        name: input.name,
        phone,
        eventDate: input.eventDate,
        guests: input.guests,
        eventType: input.eventType?.trim() || "Celebration",
        location: input.location?.trim() || "",
        message,
        menuItems,
        packageId: pkg?.id ?? null,
        packageName: pkg?.name ?? "",
        quotedTotal,
        perPlate,
        status: "New",
      })
      .returning();

    audit(log, "enquiry.created", {
      enquiryId: row.id,
      guests: input.guests,
      packageId: pkg?.id ?? null,
      dishCount: menuItems.length,
      quotedTotal,
    });
    return jsonNoStore(
      {
        ok: true,
        enquiry: row,
        menuItems,
        quote: { total: quotedTotal, perPlate, guests: input.guests },
      },
      201,
    );
  },
  { fallbackMessage: "We could not save your enquiry. Please call or WhatsApp us." },
);
