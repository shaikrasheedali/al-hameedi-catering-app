import { jsonNoStore, withApi } from "@/lib/api";
import { getStaffSession } from "@/lib/auth";
import { unauthorized } from "@/lib/errors";
import { getOperationsData } from "@/lib/operations";

export const dynamic = "force-dynamic";

export const GET = withApi(
  "GET /api/staff/data",
  async (_request, { log }) => {
    const session = await getStaffSession();
    if (!session) throw unauthorized();
    const data = await getOperationsData();
    log.debug("staff.data.loaded", {
      actor: session.username,
      dishes: data.dishes.length,
      packages: data.packages.length,
      events: data.events.length,
      enquiries: data.enquiries.length,
      purchases: data.purchases.length,
    });
    return jsonNoStore({ ...data, session });
  },
  { fallbackMessage: "Could not load operations data" },
);
