import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSeeded } from "@/db/seed";
import {
  dishEquipment,
  dishIngredients,
  dishes,
  equipment,
  packageDishes,
  packages,
  stockItems,
} from "@/db/schema";

export async function getCatalog(includeUnpublished = false) {
  await ensureSeeded();
  const [dishRows, ingredientRows, equipmentLinks, equipmentRows, stockRows, packageRows, packageLinks] = await Promise.all([
    db.select().from(dishes).orderBy(asc(dishes.id)),
    db.select().from(dishIngredients),
    db.select().from(dishEquipment),
    db.select().from(equipment),
    db.select().from(stockItems),
    db.select().from(packages).orderBy(asc(packages.id)),
    db.select().from(packageDishes),
  ]);
  const stockMap = new Map(stockRows.map((item) => [item.id, item]));
  const equipmentMap = new Map(equipmentRows.map((item) => [item.id, item]));

  const enrichedDishes = dishRows.filter((dish) => includeUnpublished || dish.published).map((dish) => {
    const ingredients = ingredientRows.filter((link) => link.dishId === dish.id).map((link) => {
      const stock = stockMap.get(link.stockItemId);
      return {
        ...link,
        name: stock?.name ?? "Unknown item",
        unit: stock?.unit ?? "unit",
        unitPrice: stock?.unitPrice ?? 0,
        cost: (stock?.unitPrice ?? 0) * link.quantityPerPlate,
      };
    });
    const rentals = equipmentLinks.filter((link) => link.dishId === dish.id).map((link) => {
      const item = equipmentMap.get(link.equipmentId);
      return {
        ...link,
        name: item?.name ?? "Unknown equipment",
        rentalRate: item?.rentalRate ?? 0,
        share: (item?.rentalRate ?? 0) * link.quantityPer100Plates / 100,
      };
    });
    const ingredientCost = ingredients.reduce((sum, item) => sum + item.cost, 0);
    const equipmentShare = rentals.reduce((sum, item) => sum + item.share, 0);
    const trueCost = ingredientCost + equipmentShare;
    const margin = dish.price > 0 ? ((dish.price - trueCost) / dish.price) * 100 : 0;
    return { ...dish, ingredients, rentals, ingredientCost, equipmentShare, trueCost, margin };
  });
  const dishMap = new Map(enrichedDishes.map((dish) => [dish.id, dish]));
  const enrichedPackages = packageRows.filter((pkg) => includeUnpublished || pkg.published).map((pkg) => {
    const items = packageLinks.filter((link) => link.packageId === pkg.id)
      .map((link) => dishMap.get(link.dishId))
      .filter((dish): dish is NonNullable<typeof dish> => Boolean(dish));
    const trueCost = items.reduce((sum, dish) => sum + dish.trueCost, 0);
    return { ...pkg, dishes: items, dishIds: items.map((dish) => dish.id), trueCost };
  });
  return { dishes: enrichedDishes, packages: enrichedPackages, stockItems: stockRows, equipment: equipmentRows };
}

export type Catalog = Awaited<ReturnType<typeof getCatalog>>;
export type CatalogDish = Catalog["dishes"][number];
export type CatalogPackage = Catalog["packages"][number];

export async function getDish(id: number) {
  const catalog = await getCatalog(true);
  return catalog.dishes.find((dish) => dish.id === id);
}

export async function publishedPackage(id: number) {
  const [pkg] = await db.select().from(packages).where(eq(packages.id, id)).limit(1);
  return pkg;
}
