import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { jsonNoStore, withApi } from "@/lib/api";
import { serializeError } from "@/lib/logger";

export const dynamic = "force-dynamic";

export const GET = withApi(
  "GET /api/health",
  async (_request, { log }) => {
    try {
      await db.execute(sql`select 1`);
      await ensureSeeded();
      return jsonNoStore({ status: "ok", service: "Al-Hameedi Caterings", database: "connected" });
    } catch (error) {
      log.error("health.check.failed", { error: serializeError(error) });
      return jsonNoStore(
        { status: "error", service: "Al-Hameedi Caterings", database: "unavailable" },
        503,
      );
    }
  },
  { fallbackMessage: "Health check failed" },
);
