import { NextResponse } from "next/server";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { withApi } from "@/lib/api";
import { getStaffSession } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { unauthorized } from "@/lib/errors";
import { audit } from "@/lib/logger";

export const dynamic = "force-dynamic";

export const GET = withApi(
  "GET /api/staff/backup",
  async (_request, { log }) => {
    const session = await getStaffSession();
    if (!session) throw unauthorized();

    const tables = {
      vendors: schema.vendors,
      stockItems: schema.stockItems,
      purchases: schema.purchases,
      dishes: schema.dishes,
      dishIngredients: schema.dishIngredients,
      equipment: schema.equipment,
      dishEquipment: schema.dishEquipment,
      packages: schema.packages,
      packageDishes: schema.packageDishes,
      enquiries: schema.enquiries,
      events: schema.events,
      eventEquipment: schema.eventEquipment,
      payments: schema.payments,
      staffMembers: schema.staffMembers,
      payouts: schema.payouts,
      expenses: schema.expenses,
      planningItems: schema.planningItems,
    };

    const staffUserRows = await db
      .select({
        id: schema.staffUsers.id,
        username: schema.staffUsers.username,
        displayName: schema.staffUsers.displayName,
        createdAt: schema.staffUsers.createdAt,
      })
      .from(schema.staffUsers);

    const backup: Record<string, unknown> = {
      application: "Al-Hameedi Caterings",
      exportedAt: new Date().toISOString(),
      version: 1,
      staffUsers: staffUserRows,
    };
    const counts: Record<string, number> = { staffUsers: staffUserRows.length };
    for (const [name, table] of Object.entries(tables)) {
      const rows = (await db.select().from(table as never)) as unknown[];
      backup[name] = rows;
      counts[name] = rows.length;
    }

    audit(log, "backup.exported", { actor: session.username, counts });
    return new NextResponse(JSON.stringify(backup, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="al-hameedi-backup-${todayISO()}.json"`,
        "Cache-Control": "private, no-store",
      },
    });
  },
  { fallbackMessage: "Could not create backup" },
);
