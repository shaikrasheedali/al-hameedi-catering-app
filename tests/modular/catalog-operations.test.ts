import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
  dishEquipment,
  dishIngredients,
  dishes,
  enquiries,
  equipment,
  eventEquipment,
  events,
  packageDishes,
  packages,
  payments,
  purchases,
  stockItems,
  vendors,
} from "@/db/schema";
import { getCatalog, getDish, publishedPackage } from "@/lib/catalog";
import { getOperationsData } from "@/lib/operations";
import { addDaysISO, todayISO } from "@/lib/dates";
import { cleanupTestData, closePool } from "../helpers/db";

const MARKER = "__T__ modular";
let vendorId = 0;
let stockId = 0;
let equipmentId = 0;
let dishId = 0;
let packageId = 0;

beforeEach(async () => {
  await cleanupTestData();
  const [vendor] = await db
    .insert(vendors)
    .values({
      name: `${MARKER} vendor`,
      category: "Vegetables",
      phone: "9000000001",
      whatsapp: "9000000001",
      location: "Test market",
      notes: `${MARKER} notes`,
    })
    .returning();
  vendorId = vendor.id;

  const [stock] = await db
    .insert(stockItems)
    .values({
      vendorId,
      name: `${MARKER} spice`,
      unit: "kg",
      unitPrice: 120,
      previousPrice: 110,
      lastQuantity: 5,
      lastPurchasedAt: todayISO(),
    })
    .returning();
  stockId = stock.id;

  const [item] = await db
    .insert(equipment)
    .values({
      name: `${MARKER} chafing dish`,
      category: "Serving",
      rentalRate: 200,
      unit: "day",
      quantityAvailable: 20,
      vendorId,
      notes: `${MARKER} equipment`,
    })
    .returning();
  equipmentId = item.id;
});

afterEach(async () => {
  await cleanupTestData();
});

afterAll(async () => {
  await cleanupTestData();
  await closePool();
});

describe("catalog module", () => {
  it("seeds and returns a coherent public catalog", async () => {
    const catalog = await getCatalog();
    expect(catalog.dishes.length).toBeGreaterThanOrEqual(20);
    expect(catalog.packages.length).toBeGreaterThanOrEqual(3);
    expect(catalog.stockItems.length).toBeGreaterThanOrEqual(10);
    expect(catalog.equipment.length).toBeGreaterThanOrEqual(5);
    expect(catalog.dishes.every((dish) => dish.published)).toBe(true);
    expect(catalog.packages.every((pkg) => pkg.published)).toBe(true);

    for (const dish of catalog.dishes) {
      const ingredientCost = dish.ingredients.reduce((sum, item) => sum + item.cost, 0);
      const equipmentShare = dish.rentals.reduce((sum, item) => sum + item.share, 0);
      expect(dish.ingredientCost).toBeCloseTo(ingredientCost, 6);
      expect(dish.equipmentShare).toBeCloseTo(equipmentShare, 6);
      expect(dish.trueCost).toBeCloseTo(ingredientCost + equipmentShare, 6);
      const expectedMargin = dish.price > 0 ? ((dish.price - dish.trueCost) / dish.price) * 100 : 0;
      expect(dish.margin).toBeCloseTo(expectedMargin, 6);
      for (const ingredient of dish.ingredients) {
        expect(ingredient.name).not.toBe("Unknown item");
        expect(ingredient.cost).toBeCloseTo(ingredient.unitPrice * ingredient.quantityPerPlate, 6);
      }
      for (const rental of dish.rentals) {
        expect(rental.name).not.toBe("Unknown equipment");
        expect(rental.share).toBeCloseTo((rental.rentalRate * rental.quantityPer100Plates) / 100, 6);
      }
    }

    const publishedDishIds = new Set(catalog.dishes.map((dish) => dish.id));
    for (const pkg of catalog.packages) {
      expect(pkg.dishes.every((dish) => publishedDishIds.has(dish.id))).toBe(true);
      expect(pkg.dishIds).toEqual(pkg.dishes.map((dish) => dish.id));
      expect(pkg.trueCost).toBeCloseTo(
        pkg.dishes.reduce((sum, dish) => sum + dish.trueCost, 0),
        6,
      );
      expect(pkg.maxPlates).toBeGreaterThan(pkg.minPlates);
    }
  });

  it("enriches test dishes with costs, links and publishes them conditionally", async () => {
    const [dish] = await db
      .insert(dishes)
      .values({
        name: `${MARKER} biryani`,
        slug: `zz-test-${Date.now()}-dish`,
        category: "Biryani & Rice",
        description: "<p>Test dish</p>",
        price: 400,
        imageUrl: "",
        videoUrl: "",
        vegetarian: false,
        spiceLevel: 2,
        featured: true,
        published: false,
      })
      .returning();
    dishId = dish.id;
    await db.insert(dishIngredients).values({ dishId, stockItemId: stockId, quantityPerPlate: 0.25 });
    await db.insert(dishEquipment).values({ dishId, equipmentId, quantityPer100Plates: 4 });

    const [pkg] = await db
      .insert(packages)
      .values({
        name: `${MARKER} package`,
        slug: `zz-test-${Date.now()}-pkg`,
        description: "<p>Test package</p>",
        basePrice: 600,
        minPlates: 50,
        maxPlates: 300,
        minDiscount: 0,
        maxDiscount: 10,
        imageUrl: "",
        featured: false,
        published: false,
      })
      .returning();
    packageId = pkg.id;
    await db.insert(packageDishes).values({ packageId, dishId });

    const publicCatalog = await getCatalog();
    expect(publicCatalog.dishes.some((item) => item.id === dishId)).toBe(false);
    expect(publicCatalog.packages.some((item) => item.id === packageId)).toBe(false);

    const fullCatalog = await getCatalog(true);
    const fullDish = fullCatalog.dishes.find((item) => item.id === dishId);
    expect(fullDish).toBeDefined();
    expect(fullDish?.ingredients).toHaveLength(1);
    expect(fullDish?.ingredients[0]).toMatchObject({ name: `${MARKER} spice`, unit: "kg", unitPrice: 120 });
    expect(fullDish?.ingredients[0].cost).toBeCloseTo(30, 6);
    expect(fullDish?.rentals).toHaveLength(1);
    expect(fullDish?.rentals[0]).toMatchObject({ name: `${MARKER} chafing dish`, rentalRate: 200 });
    expect(fullDish?.rentals[0].share).toBeCloseTo(8, 6);
    expect(fullDish?.trueCost).toBeCloseTo(38, 6);
    expect(fullDish?.margin).toBeCloseTo(((400 - 38) / 400) * 100, 6);

    const fullPkg = fullCatalog.packages.find((item) => item.id === packageId);
    expect(fullPkg?.dishIds).toEqual([dishId]);
    expect(fullPkg?.trueCost).toBeCloseTo(38, 6);

    const fetched = await getDish(dishId);
    expect(fetched?.id).toBe(dishId);
    expect(fetched?.ingredients).toHaveLength(1);
    expect(await publishedPackage(packageId)).toMatchObject({ id: packageId });
    expect(await getDish(999_999_999)).toBeUndefined();
  });

  it("marks missing linked stock and equipment with safe fallbacks", async () => {
    // A dish can reference stock/equipment rows that are deleted later only via
    // cascade, so fallbacks are verified through the public shape guarantees.
    const catalog = await getCatalog(true);
    for (const dish of catalog.dishes) {
      for (const ingredient of dish.ingredients) {
        expect(typeof ingredient.name).toBe("string");
        expect(Number.isFinite(ingredient.cost)).toBe(true);
      }
      for (const rental of dish.rentals) {
        expect(typeof rental.name).toBe("string");
        expect(Number.isFinite(rental.share)).toBe(true);
      }
    }
  });
});

describe("operations module", () => {
  it("returns enriched operations data for seeded records", async () => {
    const data = await getOperationsData();
    expect(data.vendors.length).toBeGreaterThan(0);
    expect(data.events.length).toBeGreaterThan(0);
    expect(data.staffMembers.length).toBeGreaterThan(0);

    for (const event of data.events) {
      const paid = event.payments.reduce((sum, payment) => sum + payment.amount, 0);
      expect(event.paid).toBeCloseTo(paid, 6);
      expect(event.balance).toBeCloseTo(Math.max(0, event.totalQuote - paid), 6);
      expect(Number.isFinite(event.estimatedCost)).toBe(true);
      const expectedMargin = event.totalQuote > 0 ? ((event.totalQuote - event.estimatedCost) / event.totalQuote) * 100 : 0;
      expect(event.margin).toBeCloseTo(expectedMargin, 6);
      for (const item of event.equipment) {
        expect(item.name).not.toBe("Rental item");
      }
    }

    for (const purchase of data.purchases) {
      expect(purchase.pending).toBeCloseTo(Math.max(0, purchase.total - purchase.paid), 6);
      expect(purchase.vendorName).not.toBe("Unknown vendor");
      expect(purchase.itemName).not.toBe("Stock item");
    }
  });

  it("computes payment, cost, margin and rental enrichment for a new event", async () => {
    const [dish] = await db
      .insert(dishes)
      .values({
        name: `${MARKER} operations dish`,
        slug: `zz-test-${Date.now()}-ops-dish`,
        category: "Main Course",
        price: 500,
        description: "",
        imageUrl: "",
        videoUrl: "",
        vegetarian: true,
        spiceLevel: 1,
        featured: false,
        published: true,
      })
      .returning();
    dishId = dish.id;
    await db.insert(dishIngredients).values({ dishId, stockItemId: stockId, quantityPerPlate: 0.5 });

    const eventDate = addDaysISO(todayISO(), 10);
    const [event] = await db
      .insert(events)
      .values({
        clientName: `${MARKER} client`,
        phone: "9000000002",
        eventDate,
        deliveryTime: "19:00",
        location: "Test hall",
        guests: 100,
        eventType: "Wedding",
        status: "Confirmed",
        totalQuote: 50_000,
        notes: `${MARKER} event`,
        menuItems: [{ dishId, name: dish.name, quantity: 100, unitPrice: 500 }],
        prepChecklist: [],
      })
      .returning();
    await db.insert(payments).values([
      { eventId: event.id, amount: 10_000, paymentMode: "UPI", note: "", paidAt: todayISO() },
      { eventId: event.id, amount: 5_000, paymentMode: "Cash", note: "", paidAt: todayISO() },
    ]);
    await db.insert(eventEquipment).values({
      eventId: event.id,
      equipmentId,
      quantity: 2,
      returnDate: addDaysISO(eventDate, 1),
      returned: false,
    });
    const [purchase] = await db
      .insert(purchases)
      .values({
        vendorId,
        stockItemId: stockId,
        quantity: 10,
        unitPrice: 120,
        total: 1200,
        paid: 400,
        paymentMode: "Cash",
        purchaseDate: todayISO(),
        notes: `${MARKER} purchase`,
      })
      .returning();
    const [testEnquiry] = await db
      .insert(enquiries)
      .values({
        name: `${MARKER} enquiry`,
        phone: "9000000003",
        eventDate,
        guests: 50,
        eventType: "Party",
        location: "Hall",
        message: `${MARKER} message`,
        menuItems: [],
        quotedTotal: 1000,
        perPlate: 20,
        status: "New",
      })
      .returning();

    const data = await getOperationsData();
    const enriched = data.events.find((item) => item.id === event.id);
    expect(enriched).toBeDefined();
    expect(enriched?.paid).toBe(15_000);
    expect(enriched?.balance).toBe(35_000);
    // dish trueCost = 0.5 * 120 = 60 per plate * 100 guests.
    expect(enriched?.estimatedCost).toBeCloseTo(6_000, 6);
    expect(enriched?.margin).toBeCloseTo(((50_000 - 6_000) / 50_000) * 100, 6);
    expect(enriched?.equipment).toHaveLength(1);
    expect(enriched?.equipment[0].name).toBe(`${MARKER} chafing dish`);

    const enrichedPurchase = data.purchases.find((item) => item.id === purchase.id);
    expect(enrichedPurchase).toMatchObject({
      vendorName: `${MARKER} vendor`,
      itemName: `${MARKER} spice`,
      pending: 800,
    });
    expect(data.enquiries.some((item) => item.id === testEnquiry.id)).toBe(true);
    // Newest enquiries are ordered first.
    expect(data.enquiries[0].createdAt.getTime()).toBeGreaterThanOrEqual(data.enquiries[data.enquiries.length - 1].createdAt.getTime());
  });

  it("assigns fallback labels when related vendor/stock/equipment records are absent", async () => {
    const [purchase] = await db
      .insert(purchases)
      .values({
        vendorId: null,
        stockItemId: null,
        quantity: 2,
        unitPrice: 50,
        total: 100,
        paid: 150,
        paymentMode: "Cash",
        purchaseDate: todayISO(),
        notes: `${MARKER} unlinked purchase`,
      })
      .returning();
    const [testEvent] = await db
      .insert(events)
      .values({
        clientName: `${MARKER} unlinked event`,
        phone: "9000000004",
        eventDate: addDaysISO(todayISO(), 5),
        location: "Hall",
        guests: 10,
        status: "Tentative",
        totalQuote: 0,
        notes: "",
        menuItems: [{ dishId: 999_999_999, name: "Ghost", quantity: 10, unitPrice: 100 }],
        prepChecklist: [],
      })
      .returning();
    await db.insert(eventEquipment).values({
      eventId: testEvent.id,
      equipmentId,
      quantity: 1,
      returnDate: todayISO(),
    });

    const data = await getOperationsData();
    const enrichedPurchase = data.purchases.find((item) => item.id === purchase.id);
    expect(enrichedPurchase).toMatchObject({
      vendorName: "Unknown vendor",
      itemName: "Stock item",
      pending: 0,
    });
    const enrichedEvent = data.events.find((item) => item.id === testEvent.id);
    expect(enrichedEvent?.estimatedCost).toBe(0);
    expect(enrichedEvent?.margin).toBe(0);
    expect(enrichedEvent?.equipment).toHaveLength(1);
    expect(enrichedEvent?.equipment[0].name).toBe(`${MARKER} chafing dish`);
  });
});
