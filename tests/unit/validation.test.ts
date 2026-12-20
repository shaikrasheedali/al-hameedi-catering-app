import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import {
  SIMPLE_RESOURCES,
  clientLogSchema,
  convertEnquirySchema,
  dateISOSchema,
  deleteEnvelopeSchema,
  dishCreateSchema,
  dishPatchSchema,
  dishPostSchema,
  dishUpdateSchema,
  enquirySchema,
  equipmentLinkSchema,
  idArraySchema,
  ingredientSchema,
  isSimpleResource,
  loginSchema,
  manageEnvelopeSchema,
  packageCreateSchema,
  packagePatchSchema,
  packagePostSchema,
  simpleCreateSchemas,
  simpleUpdateSchemas,
  validateInput,
  validatePackageWindow,
  validateSimpleCreate,
  validateSimpleUpdate,
} from "@/lib/validation";
import { addDaysISO, todayISO } from "@/lib/dates";

function issuesOf(value: unknown) {
  const result = dateISOSchema.safeParse(value);
  return result.success ? [] : result.error.issues;
}

function captureError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error("Expected function to throw");
}

describe("date and scalar schemas", () => {
  it("accepts valid ISO dates and rejects invalid calendar dates", () => {
    expect(dateISOSchema.parse(" 2026-12-18 ")).toBe("2026-12-18");
    expect(issuesOf("2026-02-30").length).toBeGreaterThan(0);
    expect(issuesOf("18-12-2026").length).toBeGreaterThan(0);
    expect(issuesOf(null).length).toBeGreaterThan(0);
  });

  it("validates login payloads", () => {
    expect(loginSchema.parse({ username: "  Founder ", password: "secret" })).toEqual({
      username: "Founder",
      password: "secret",
    });
    expect(loginSchema.safeParse({ username: "", password: "x" }).success).toBe(false);
    expect(loginSchema.safeParse({ username: "a", password: "" }).success).toBe(false);
    expect(loginSchema.safeParse({ username: "a".repeat(65), password: "x" }).success).toBe(false);
    expect(loginSchema.safeParse({ username: "a", password: "x".repeat(257) }).success).toBe(false);
  });

  it("validates conversion, client log and envelope payloads", () => {
    expect(convertEnquirySchema.parse({ enquiryId: "5" })).toEqual({ enquiryId: 5 });
    expect(convertEnquirySchema.safeParse({ enquiryId: 0 }).success).toBe(false);
    expect(convertEnquirySchema.safeParse({ enquiryId: -1 }).success).toBe(false);

    expect(clientLogSchema.parse({ level: "error", message: " Boom " })).toEqual({
      level: "error",
      message: "Boom",
    });
    expect(
      clientLogSchema.parse({
        level: "warn",
        message: "msg",
        source: "src",
        stack: "st",
        componentStack: "cs",
        url: "/x",
        context: { a: 1 },
      }),
    ).toMatchObject({ source: "src", context: { a: 1 } });
    expect(clientLogSchema.safeParse({ level: "debug", message: "nope" }).success).toBe(false);
    expect(clientLogSchema.safeParse({ level: "error", message: "" }).success).toBe(false);
    expect(clientLogSchema.safeParse({ level: "error", message: "x".repeat(1001) }).success).toBe(false);

    expect(manageEnvelopeSchema.parse({ resource: "vendors", id: 3 })).toEqual({ resource: "vendors", id: 3 });
    expect(manageEnvelopeSchema.safeParse({ resource: "" }).success).toBe(false);
    expect(deleteEnvelopeSchema.parse({ resource: "dishes", id: "9" })).toEqual({ resource: "dishes", id: "9" });
  });

  it("validates nested ingredient, equipment link and id arrays", () => {
    expect(ingredientSchema.parse({ stockItemId: "2", quantityPerPlate: "0.5" })).toEqual({
      stockItemId: 2,
      quantityPerPlate: 0.5,
    });
    expect(ingredientSchema.safeParse({ stockItemId: 0, quantityPerPlate: 1 }).success).toBe(false);
    expect(ingredientSchema.safeParse({ stockItemId: 1, quantityPerPlate: -1 }).success).toBe(false);
    expect(equipmentLinkSchema.parse({ equipmentId: 3, quantityPer100Plates: 2 })).toEqual({
      equipmentId: 3,
      quantityPer100Plates: 2,
    });
    expect(idArraySchema.parse([1, "2", "3"])).toEqual([1, 2, 3]);
    expect(idArraySchema.safeParse([0]).success).toBe(false);
    expect(idArraySchema.safeParse(Array.from({ length: 201 }, (_, i) => i + 1)).success).toBe(false);
  });
});

describe("public enquiry schema", () => {
  const base = {
    name: "Ayesha Khan",
    phone: "+91 98765 43210",
    eventDate: addDaysISO(todayISO(), 20),
    guests: "250",
    dishIds: [1, "2"],
  };

  it("parses and normalises a valid enquiry", () => {
    const parsed = enquirySchema.parse(base);
    expect(parsed).toMatchObject({
      name: "Ayesha Khan",
      guests: 250,
      dishIds: [1, 2],
    });
    expect(enquirySchema.parse({ ...base, location: "", message: "" })).toMatchObject({
      location: "",
      message: "",
    });
    expect(enquirySchema.parse({ ...base, eventType: " Reception " }).eventType).toBe("Reception");
    expect(enquirySchema.safeParse({ ...base, eventType: "" }).success).toBe(false);
  });

  it("rejects past dates, dates too far ahead and invalid guest counts", () => {
    expect(enquirySchema.safeParse({ ...base, eventDate: addDaysISO(todayISO(), -1) }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...base, eventDate: addDaysISO(todayISO(), 3651) }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...base, eventDate: addDaysISO(todayISO(), 3650) }).success).toBe(true);
    expect(enquirySchema.safeParse({ ...base, guests: 0 }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...base, guests: 10001 }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...base, guests: 1.5 }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...base, guests: "abc" }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...base, name: "A" }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...base, dishIds: Array.from({ length: 101 }, (_, i) => i + 1) }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...base, packageId: 0 }).success).toBe(false);
    expect(enquirySchema.parse({ ...base, packageId: 4 }).packageId).toBe(4);
  });
});

describe("dish and package schemas", () => {
  it("applies dish create defaults and coerces booleans", () => {
    const created = dishCreateSchema.parse({
      name: "  Hyderabadi Biryani ",
      category: "Main Course",
      price: "450",
      vegetarian: "false",
      featured: 1,
      published: 0,
      imageUrl: "/uploads/biryani.webp",
      videoUrl: "https://example.com/v.mp4",
    });
    expect(created).toMatchObject({
      name: "Hyderabadi Biryani",
      price: 450,
      vegetarian: false,
      featured: true,
      published: false,
      spiceLevel: 1,
      description: "",
    });

    const defaults = dishCreateSchema.parse({ name: "Dal", category: "Main Course", price: 200 });
    expect(defaults).toMatchObject({
      description: "",
      imageUrl: "",
      videoUrl: "",
      vegetarian: true,
      spiceLevel: 1,
      featured: false,
      published: true,
    });

    expect(dishCreateSchema.safeParse({ name: "Dal", category: "Main Course", price: 0 }).success).toBe(false);
    expect(dishCreateSchema.safeParse({ name: "Dal", category: "Main Course", price: 100, spiceLevel: 4 }).success).toBe(false);
    expect(dishCreateSchema.safeParse({ name: "Dal", category: "Main Course", price: 100, slug: "Bad Slug" }).success).toBe(false);
    expect(dishCreateSchema.safeParse({ name: "Dal", category: "Main Course", price: 100, slug: "good-slug-2" }).success).toBe(true);
    expect(
      dishCreateSchema.safeParse({ name: "Dal", category: "Main Course", price: 100, imageUrl: "javascript:alert(1)" }).success,
    ).toBe(false);
  });

  it("validates partial dish updates and wrapper documents", () => {
    expect(dishUpdateSchema.parse({ price: 300, published: "true" })).toEqual({ price: 300, published: true });
    expect(dishUpdateSchema.parse({})).toEqual({});
    const wrapped = dishPostSchema.parse({
      data: { name: "Kebab", category: "Starters", price: 320, description: "<p>Spicy</p>" },
      ingredients: [{ stockItemId: 1, quantityPerPlate: 0.2 }],
    });
    expect(wrapped.ingredients).toHaveLength(1);
    expect(wrapped.equipmentLinks).toEqual([]);
    expect(dishPatchSchema.parse({ data: { published: false } })).toEqual({ data: { published: false } });
    expect(dishPatchSchema.parse({ data: {}, ingredients: [] }).ingredients).toEqual([]);
  });

  it("validates package windows on create and through validatePackageWindow", () => {
    const valid = {
      name: "Royal Dawat",
      basePrice: 650,
      minPlates: 100,
      maxPlates: 600,
      minDiscount: 0,
      maxDiscount: 20,
    };
    expect(packageCreateSchema.parse(valid)).toMatchObject({
      name: "Royal Dawat",
      description: "",
      imageUrl: "",
      featured: false,
      published: true,
    });

    const badPlates = packageCreateSchema.safeParse({ ...valid, maxPlates: 100 });
    expect(badPlates.success).toBe(false);
    if (!badPlates.success) {
      expect(badPlates.error.issues[0].path).toEqual(["maxPlates"]);
    }
    const badDiscount = packageCreateSchema.safeParse({ ...valid, minDiscount: 30, maxDiscount: 20 });
    expect(badDiscount.success).toBe(false);
    if (!badDiscount.success) {
      expect(badDiscount.error.issues[0].path).toEqual(["maxDiscount"]);
    }
    expect(packageCreateSchema.safeParse({ ...valid, minDiscount: 96 }).success).toBe(false);
    expect(packageCreateSchema.safeParse({ ...valid, basePrice: 0 }).success).toBe(false);

    expect(validatePackageWindow({ minPlates: 10, maxPlates: 10 })).toContain("Maximum plates");
    expect(validatePackageWindow({ minDiscount: 10, maxDiscount: 5 })).toContain("Minimum discount");
    expect(validatePackageWindow({ basePrice: 0 })).toContain("Base price");
    expect(validatePackageWindow({ basePrice: 10, minPlates: 5, maxPlates: 10, minDiscount: 0, maxDiscount: 5 })).toBeNull();
    expect(validatePackageWindow({})).toBeNull();
  });

  it("validates package patch and post documents", () => {
    expect(packagePatchSchema.parse({ data: { maxDiscount: 25 } })).toEqual({ data: { maxDiscount: 25 } });
    const post = packagePostSchema.parse({
      data: {
        name: "Eid Feast",
        basePrice: 550,
        minPlates: 50,
        maxPlates: 400,
        minDiscount: 5,
        maxDiscount: 15,
      },
    });
    expect(post.dishIds).toEqual([]);
    expect(packagePatchSchema.parse({ data: {}, dishIds: [1, 2] }).dishIds).toEqual([1, 2]);
  });
});

describe("simple resource schemas", () => {
  const validPayloads: Record<string, Record<string, unknown>> = {
    vendors: { name: "Fresh Farms", category: "Vegetables", phone: "9876543210", whatsapp: "9876543210" },
    stockItems: { name: "Basmati Rice", unit: "kg", unitPrice: 120, lastPurchasedAt: "2026-12-01" },
    equipment: { name: "Chafing Dish", category: "Serving", rentalRate: 250 },
    events: {
      clientName: "Client Event",
      phone: "9876543210",
      eventDate: "2026-12-25",
      location: "Hyderabad",
      guests: 200,
    },
    eventEquipment: { eventId: 1, equipmentId: 1, quantity: 4, returnDate: "2026-12-26" },
    payments: { eventId: 1, amount: 25_000, paymentMode: "UPI", paidAt: "2026-12-18" },
    staffMembers: { name: "Waiter One", role: "Waiter" },
    expenses: {
      category: "Fuel",
      description: "Delivery van diesel",
      amount: 2500,
      expenseDate: "2026-12-18",
      paymentMode: "Cash",
    },
    planningItems: {
      itemName: "Rice",
      quantity: 25,
      unit: "kg",
      estimatedUnitCost: 95,
      targetDate: "2026-12-22",
    },
    enquiries: { name: "Walk In", phone: "9876543210", eventDate: "2026-12-30", guests: 100 },
    purchases: { quantity: 10, unitPrice: 50, purchaseDate: "2026-12-18" },
    payouts: { payeeName: "Chef Ali", role: "Chef", amount: 4000, paymentMode: "UPI", paidAt: "2026-12-18" },
  };

  it("exposes every simple resource consistently", () => {
    expect(SIMPLE_RESOURCES.sort()).toEqual(Object.keys(validPayloads).sort());
    for (const resource of SIMPLE_RESOURCES) {
      expect(isSimpleResource(resource)).toBe(true);
      expect(validPayloads[resource]).toBeDefined();
      expect(simpleCreateSchemas[resource]).toBeDefined();
      expect(simpleUpdateSchemas[resource]).toBeDefined();
    }
    expect(isSimpleResource("dishes")).toBe(false);
    expect(isSimpleResource("")).toBe(false);
  });

  it("creates defaults for every simple resource", () => {
    expect(validateSimpleCreate("vendors", validPayloads.vendors)).toEqual({
      name: "Fresh Farms",
      category: "Vegetables",
      phone: "9876543210",
      whatsapp: "9876543210",
      location: "",
      notes: "",
    });
    expect(validateSimpleCreate("stockItems", validPayloads.stockItems)).toMatchObject({
      vendorId: null,
      unitPrice: 120,
      lastPurchasedAt: "2026-12-01",
    });
    expect(validateSimpleCreate("equipment", validPayloads.equipment)).toEqual({
      name: "Chafing Dish",
      category: "Serving",
      rentalRate: 250,
      unit: "day",
      vendorId: null,
      notes: "",
    });
    expect(validateSimpleCreate("events", validPayloads.events)).toMatchObject({
      deliveryTime: "12:00",
      eventType: "Celebration",
      status: "Confirmed",
      totalQuote: 0,
      notes: "",
      menuItems: [],
    });
    expect(validateSimpleCreate("events", validPayloads.events).prepChecklist).toBeUndefined();
    expect(validateSimpleCreate("eventEquipment", validPayloads.eventEquipment)).toMatchObject({ returned: false });
    expect(validateSimpleCreate("payments", validPayloads.payments)).toMatchObject({ note: "" });
    expect(validateSimpleCreate("staffMembers", validPayloads.staffMembers)).toEqual({
      name: "Waiter One",
      role: "Waiter",
      phone: "",
      monthlySalary: 0,
      active: true,
    });
    expect(validateSimpleCreate("expenses", validPayloads.expenses)).toMatchObject({ recurring: false });
    expect(validateSimpleCreate("planningItems", validPayloads.planningItems)).toMatchObject({
      vendorId: null,
      stockItemId: null,
      equipmentId: null,
      kind: "Stock",
      purchased: false,
      notes: "",
      sourceEventIds: [],
    });
    expect(validateSimpleCreate("enquiries", validPayloads.enquiries)).toMatchObject({
      eventType: "Celebration",
      location: "",
      message: "",
      status: "New",
      quotedTotal: 0,
    });
    expect(validateSimpleCreate("purchases", validPayloads.purchases)).toMatchObject({
      vendorId: null,
      stockItemId: null,
      paid: 0,
      paymentMode: "Cash",
      notes: "",
    });
    expect(validateSimpleCreate("payouts", validPayloads.payouts)).toMatchObject({
      staffMemberId: null,
      advanceDeducted: 0,
      eventId: null,
      notes: "",
    });
  });

  it("normalises nullable ids, optional fields and boolean flags", () => {
    for (const empty of [null, 0, "0", ""]) {
      expect(validateSimpleCreate("stockItems", { ...validPayloads.stockItems, vendorId: empty })).toMatchObject({
        vendorId: null,
      });
    }
    expect(validateSimpleCreate("stockItems", { ...validPayloads.stockItems, vendorId: "4" })).toMatchObject({ vendorId: 4 });
    expect(
      validateSimpleCreate("events", {
        ...validPayloads.events,
        guests: "150",
        totalQuote: "50000",
        menuItems: [{ dishId: "1", name: "Biryani", quantity: "150", unitPrice: "450" }],
        prepChecklist: [{ id: "a", label: "Advance", done: 1 }],
      }),
    ).toMatchObject({
      guests: 150,
      totalQuote: 50000,
      menuItems: [{ dishId: 1, quantity: 150, unitPrice: 450 }],
      prepChecklist: [{ id: "a", label: "Advance", done: true }],
    });
    expect(
      validateSimpleCreate("staffMembers", { ...validPayloads.staffMembers, active: "false" }).active,
    ).toBe(false);
    expect(
      validateSimpleCreate("planningItems", {
        ...validPayloads.planningItems,
        purchased: 1,
        sourceEventIds: ["1", 2],
        vendorId: "3",
      }),
    ).toMatchObject({ purchased: true, sourceEventIds: [1, 2], vendorId: 3 });
    expect(
      validateSimpleCreate("expenses", { ...validPayloads.expenses, recurring: "true" }).recurring,
    ).toBe(true);
  });

  it("does NOT leak create defaults into partial updates", () => {
    expect(validateSimpleUpdate("vendors", { name: "Renamed" })).toEqual({ name: "Renamed" });
    expect(validateSimpleUpdate("equipment", { rentalRate: 300 })).toEqual({ rentalRate: 300 });
    expect(validateSimpleUpdate("events", { status: "Cancelled" })).toEqual({ status: "Cancelled" });
    expect(validateSimpleUpdate("staffMembers", { active: false })).toEqual({ active: false });
    expect(validateSimpleUpdate("planningItems", { purchased: true })).toEqual({ purchased: true });
    expect(validateSimpleUpdate("purchases", { paid: 100 })).toEqual({ paid: 100 });
    expect(validateSimpleUpdate("payouts", { amount: 1500 })).toEqual({ amount: 1500 });
    expect(validateSimpleUpdate("eventEquipment", { returned: "true" })).toEqual({ returned: true });
    expect(validateSimpleUpdate("vendors", {})).toEqual({});
    expect(validateSimpleUpdate("stockItems", { lastPurchasedAt: "2026-11-30" })).toEqual({
      lastPurchasedAt: "2026-11-30",
    });
    expect(validateSimpleUpdate("stockItems", { vendorId: 0 })).toEqual({ vendorId: null });
    expect(validateSimpleUpdate("enquiries", { status: "Contacted" })).toEqual({ status: "Contacted" });
  });

  it("rejects invalid data with a 400 AppError carrying issue details", () => {
    const error = captureError(() => validateSimpleCreate("vendors", { name: "" }));
    expect(error.status).toBe(400);
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toBe("Invalid record data");
    const details = error.details as { issues: { path: string; message: string }[] };
    expect(details.issues.length).toBeGreaterThan(0);
    expect(details.issues.some((issue) => issue.path === "name")).toBe(true);

    const custom = captureError(() => validateInput(loginSchema, { username: "", password: "" }, "Bad login"));
    expect(custom.message).toBe("Bad login");
    expect(() => validateSimpleUpdate("vendors", { name: "" })).toThrow(AppError);
    expect(() => validateSimpleCreate("events", { ...validPayloads.events, eventDate: "bad-date" })).toThrow(AppError);
    expect(() => validateSimpleCreate("purchases", { ...validPayloads.purchases, quantity: 0 })).toThrow(AppError);
    expect(() =>
      validateSimpleCreate("planningItems", { ...validPayloads.planningItems, sourceEventIds: Array.from({ length: 101 }, (_, i) => i + 1) }),
    ).toThrow(AppError);
  });
});
