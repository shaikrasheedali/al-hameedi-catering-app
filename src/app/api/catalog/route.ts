import { NextResponse } from "next/server";
import { withApi } from "@/lib/api";
import { getCatalog } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export const GET = withApi(
  "GET /api/catalog",
  async (_request, { log }) => {
    const catalog = await getCatalog();
    log.debug("catalog.loaded", {
      dishes: catalog.dishes.length,
      packages: catalog.packages.length,
      stockItems: catalog.stockItems.length,
      equipment: catalog.equipment.length,
    });
    return NextResponse.json(catalog, {
      headers: { "Cache-Control": "no-store" },
    });
  },
  { fallbackMessage: "Catalog is temporarily unavailable" },
);
