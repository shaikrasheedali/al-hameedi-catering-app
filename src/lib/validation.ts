import { z, type ZodType } from "zod";
import { badRequest } from "@/lib/errors";
import { daysUntil, isValidDateISO } from "@/lib/dates";
import { isSafeAssetUrl } from "@/lib/content";

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);

const booleanField = z.union([
  z.boolean(),
  z.enum(["true", "false"]).transform((value) => value === "true"),
  z.literal(0).transform(() => false),
  z.literal(1).transform(() => true),
]);

const money = (max = 100_000_000_000) => z.coerce.number().finite().min(0).max(max);
const positiveMoney = (max = 100_000_000_000) => z.coerce.number().finite().gt(0).max(max);
const positiveInt = (max = 1_000_000_000) => z.coerce.number().int().min(1).max(max);
const nonNegativeInt = (max = 1_000_000_000) => z.coerce.number().int().min(0).max(max);

const nullableId = z.union([
  z.null(),
  z.literal(0).transform(() => null),
  z.literal("0").transform(() => null),
  z.literal("").transform(() => null),
  positiveInt(),
]);

export const dateISOSchema = z
  .string()
  .trim()
  .refine((value) => isValidDateISO(value), "Enter a valid date (YYYY-MM-DD)");

const assetUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => isSafeAssetUrl(value), "Enter a valid http(s) URL or upload path");

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug may only contain lowercase letters, numbers and hyphens")
  .optional();

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const loginSchema = z.object({
  username: trimmed(1, 64),
  password: z.string().min(1, "Password is required").max(256),
});
export type LoginInput = z.infer<typeof loginSchema>;

// ---------------------------------------------------------------------------
// Public enquiries
// ---------------------------------------------------------------------------

export const enquirySchema = z.object({
  name: trimmed(2, 120),
  phone: trimmed(1, 40),
  eventDate: dateISOSchema
    .refine((value) => daysUntil(value) >= 0, "Event date cannot be in the past")
    .refine((value) => daysUntil(value) <= 3650, "Event date is too far in the future"),
  guests: z.coerce.number().int().min(1).max(10000),
  eventType: trimmed(1, 80).optional(),
  location: trimmed(0, 240).optional(),
  message: trimmed(0, 2000).optional(),
  dishIds: z.array(positiveInt()).max(100).optional().default([]),
  packageId: z.union([z.null(), positiveInt()]).optional(),
});
export type EnquiryInput = z.infer<typeof enquirySchema>;

// ---------------------------------------------------------------------------
// Staff workflow
// ---------------------------------------------------------------------------

export const convertEnquirySchema = z.object({
  enquiryId: positiveInt(),
});

export const clientLogSchema = z.object({
  level: z.enum(["error", "warn", "info"]),
  message: trimmed(1, 1000),
  source: trimmed(0, 200).optional(),
  stack: trimmed(0, 4000).optional(),
  componentStack: trimmed(0, 4000).optional(),
  url: trimmed(0, 500).optional(),
  context: z.record(z.string(), z.unknown()).optional(),
});
export type ClientLogInput = z.infer<typeof clientLogSchema>;

// ---------------------------------------------------------------------------
// Staff manage: envelope + shared helpers
// ---------------------------------------------------------------------------

export const manageEnvelopeSchema = z.object({
  resource: trimmed(1, 60),
  id: z.union([z.number(), z.string()]).optional(),
  data: z.unknown().optional(),
  ingredients: z.unknown().optional(),
  equipmentLinks: z.unknown().optional(),
  dishIds: z.unknown().optional(),
});

export type ManageEnvelope = z.infer<typeof manageEnvelopeSchema>;

export const deleteEnvelopeSchema = z.object({
  resource: trimmed(1, 60),
  id: z.union([z.number(), z.string()]).optional(),
});

export const ingredientSchema = z.object({
  stockItemId: positiveInt(),
  quantityPerPlate: z.coerce.number().finite().min(0).max(1_000_000),
});

export const equipmentLinkSchema = z.object({
  equipmentId: positiveInt(),
  quantityPer100Plates: z.coerce.number().finite().min(0).max(1_000_000),
});

export const idArraySchema = z.array(positiveInt()).max(200);

const menuSelectionSchema = z.object({
  dishId: positiveInt(),
  name: trimmed(1, 200),
  quantity: z.coerce.number().int().min(1).max(1_000_000),
  unitPrice: money(100_000_000),
});

const checklistItemSchema = z.object({
  id: trimmed(1, 80),
  label: trimmed(1, 200),
  done: booleanField,
});

const menuItemsField = z.array(menuSelectionSchema).max(200);
const checklistField = z.array(checklistItemSchema).max(100);

// ---------------------------------------------------------------------------
// Dishes
// ---------------------------------------------------------------------------

const dishFields = {
  name: trimmed(1, 160),
  slug: slugSchema,
  category: trimmed(1, 80),
  description: z.string().max(20_000).optional(),
  price: positiveMoney(10_000_000),
  imageUrl: assetUrl.optional(),
  videoUrl: assetUrl.optional(),
  vegetarian: booleanField.optional(),
  spiceLevel: nonNegativeInt(3).optional(),
  featured: booleanField.optional(),
  published: booleanField.optional(),
};

export const dishCreateSchema = z.object({
  ...dishFields,
  description: dishFields.description.default(""),
  imageUrl: dishFields.imageUrl.default(""),
  videoUrl: dishFields.videoUrl.default(""),
  vegetarian: booleanField.default(true),
  spiceLevel: nonNegativeInt(3).default(1),
  featured: booleanField.default(false),
  published: booleanField.default(true),
});
export const dishUpdateSchema = z.object(dishFields).partial();

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

const packageFields = {
  name: trimmed(1, 160),
  slug: slugSchema,
  description: z.string().max(20_000).optional(),
  basePrice: positiveMoney(10_000_000),
  minPlates: positiveInt(1_000_000),
  maxPlates: positiveInt(1_000_000),
  minDiscount: money(95),
  maxDiscount: money(95),
  imageUrl: assetUrl.optional(),
  featured: booleanField.optional(),
  published: booleanField.optional(),
};

export type PackagePricingFields = {
  minPlates?: number;
  maxPlates?: number;
  minDiscount?: number;
  maxDiscount?: number;
  basePrice?: number;
};

export function validatePackageWindow(values: PackagePricingFields): string | null {
  if (values.minPlates !== undefined && values.maxPlates !== undefined && values.maxPlates <= values.minPlates) {
    return "Maximum plates must be greater than minimum plates";
  }
  if (values.minDiscount !== undefined && values.maxDiscount !== undefined && values.minDiscount > values.maxDiscount) {
    return "Minimum discount cannot exceed maximum discount";
  }
  if (values.basePrice !== undefined && values.basePrice <= 0) return "Base price must be greater than zero";
  return null;
}

const packageObject = z.object(packageFields);

export const packageCreateSchema = z.object({
  ...packageFields,
  description: packageFields.description.default(""),
  imageUrl: packageFields.imageUrl.default(""),
  featured: booleanField.default(false),
  published: booleanField.default(true),
}).superRefine((values, ctx) => {
  if (values.maxPlates <= values.minPlates) {
    ctx.addIssue({ code: "custom", path: ["maxPlates"], message: "Maximum plates must be greater than minimum plates" });
  }
  if (values.minDiscount > values.maxDiscount) {
    ctx.addIssue({ code: "custom", path: ["maxDiscount"], message: "Minimum discount cannot exceed maximum discount" });
  }
});

export const packageUpdateSchema = packageObject.partial();

export const dishPostSchema = z.object({
  data: dishCreateSchema,
  ingredients: z.array(ingredientSchema).max(100).optional().default([]),
  equipmentLinks: z.array(equipmentLinkSchema).max(100).optional().default([]),
});

export const packagePostSchema = z.object({
  data: packageCreateSchema,
  dishIds: idArraySchema.optional().default([]),
});

export const dishPatchSchema = z.object({
  data: dishUpdateSchema,
  ingredients: z.array(ingredientSchema).max(100).optional(),
  equipmentLinks: z.array(equipmentLinkSchema).max(100).optional(),
});

export const packagePatchSchema = z.object({
  data: packageUpdateSchema,
  dishIds: idArraySchema.optional(),
});

// ---------------------------------------------------------------------------
// Simple resources
// ---------------------------------------------------------------------------

export const simpleCreateSchemas = {
  vendors: z.object({
    name: trimmed(1, 160),
    category: trimmed(1, 80),
    phone: trimmed(1, 40),
    whatsapp: trimmed(1, 40),
    location: trimmed(0, 240).default(""),
    notes: trimmed(0, 2000).default(""),
  }),
  stockItems: z.object({
    vendorId: nullableId.optional().default(null),
    name: trimmed(1, 160),
    unit: trimmed(1, 20),
    unitPrice: money(),
    previousPrice: money().optional(),
    lastQuantity: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
    lastPurchasedAt: dateISOSchema,
  }),
  equipment: z.object({
    name: trimmed(1, 160),
    category: trimmed(1, 80),
    rentalRate: money(),
    unit: trimmed(1, 20).optional().default("day"),
    quantityAvailable: nonNegativeInt().optional(),
    vendorId: nullableId.optional().default(null),
    notes: trimmed(0, 2000).optional().default(""),
  }),
  events: z.object({
    clientName: trimmed(1, 160),
    phone: trimmed(1, 40),
    eventDate: dateISOSchema,
    deliveryTime: trimmed(1, 20).optional().default("12:00"),
    location: trimmed(1, 240),
    guests: positiveInt(1_000_000),
    eventType: trimmed(1, 80).optional().default("Celebration"),
    status: trimmed(1, 40).optional().default("Confirmed"),
    totalQuote: money().optional().default(0),
    notes: trimmed(0, 4000).optional().default(""),
    menuItems: menuItemsField.optional().default([]),
    prepChecklist: checklistField.optional(),
  }),
  eventEquipment: z.object({
    eventId: positiveInt(),
    equipmentId: positiveInt(),
    quantity: positiveInt(),
    returnDate: dateISOSchema,
    returned: booleanField.optional().default(false),
  }),
  payments: z.object({
    eventId: positiveInt(),
    amount: positiveMoney(),
    paymentMode: trimmed(1, 40),
    note: trimmed(0, 500).optional().default(""),
    paidAt: dateISOSchema,
  }),
  staffMembers: z.object({
    name: trimmed(1, 160),
    role: trimmed(1, 80),
    phone: trimmed(0, 40).optional().default(""),
    monthlySalary: money().optional().default(0),
    active: booleanField.optional().default(true),
  }),
  expenses: z.object({
    category: trimmed(1, 80),
    description: trimmed(1, 500),
    amount: money(),
    expenseDate: dateISOSchema,
    paymentMode: trimmed(1, 40),
    recurring: booleanField.optional().default(false),
  }),
  planningItems: z.object({
    vendorId: nullableId.optional().default(null),
    stockItemId: nullableId.optional().default(null),
    equipmentId: nullableId.optional().default(null),
    itemName: trimmed(1, 200),
    kind: trimmed(1, 40).optional().default("Stock"),
    quantity: z.coerce.number().finite().min(0).max(1_000_000_000),
    unit: trimmed(1, 20),
    estimatedUnitCost: money(),
    targetDate: dateISOSchema,
    purchased: booleanField.optional().default(false),
    notes: trimmed(0, 2000).optional().default(""),
    sourceEventIds: z.array(positiveInt()).max(100).optional().default([]),
  }),
  enquiries: z.object({
    name: trimmed(2, 120),
    phone: trimmed(1, 40),
    eventDate: dateISOSchema,
    guests: positiveInt(10_000),
    eventType: trimmed(1, 80).optional().default("Celebration"),
    location: trimmed(0, 240).optional().default(""),
    message: trimmed(0, 2000).optional().default(""),
    status: trimmed(1, 40).optional().default("New"),
    quotedTotal: money().optional().default(0),
  }),
  purchases: z.object({
    vendorId: nullableId.optional().default(null),
    stockItemId: nullableId.optional().default(null),
    quantity: z.coerce.number().finite().gt(0).max(1_000_000_000),
    unitPrice: money(),
    paid: money().optional().default(0),
    paymentMode: trimmed(1, 40).optional().default("Cash"),
    purchaseDate: dateISOSchema,
    notes: trimmed(0, 2000).optional().default(""),
  }),
  payouts: z.object({
    staffMemberId: nullableId.optional().default(null),
    payeeName: trimmed(1, 160),
    role: trimmed(1, 80),
    amount: money(),
    advanceDeducted: money().optional().default(0),
    paymentMode: trimmed(1, 40),
    paidAt: dateISOSchema,
    eventId: nullableId.optional().default(null),
    notes: trimmed(0, 2000).optional().default(""),
  }),
} as const;

export type SimpleResource = keyof typeof simpleCreateSchemas;
export const SIMPLE_RESOURCES = Object.keys(simpleCreateSchemas) as SimpleResource[];

type OptionalizeShape<S extends z.ZodRawShape> = {
  [K in keyof S]: z.ZodOptional<S[K] extends z.ZodDefault<infer Inner> ? Inner : S[K]>;
};

/**
 * Build a PATCH schema where every field is optional and NO create-time
 * defaults leak into omitted fields. Zod's `.partial()` still runs `.default()`
 * on missing keys, which would silently overwrite stored columns on update.
 */
function partialWithoutDefaults<S extends z.ZodRawShape>(schema: z.ZodObject<S>): z.ZodObject<OptionalizeShape<S>> {
  const next: Record<string, z.ZodType> = {};
  for (const [key, rawField] of Object.entries(schema.shape)) {
    const field = rawField as z.ZodType & {
      _zod?: { def?: { type?: string; innerType?: z.ZodType } };
    };
    const def = field._zod?.def;
    const base = def?.type === "default" && def.innerType ? def.innerType : field;
    next[key] = base.optional();
  }
  return z.object(next) as unknown as z.ZodObject<OptionalizeShape<S>>;
}

export const simpleUpdateSchemas = {
  vendors: partialWithoutDefaults(simpleCreateSchemas.vendors),
  stockItems: partialWithoutDefaults(simpleCreateSchemas.stockItems),
  equipment: partialWithoutDefaults(simpleCreateSchemas.equipment),
  events: partialWithoutDefaults(simpleCreateSchemas.events),
  eventEquipment: partialWithoutDefaults(simpleCreateSchemas.eventEquipment),
  payments: partialWithoutDefaults(simpleCreateSchemas.payments),
  staffMembers: partialWithoutDefaults(simpleCreateSchemas.staffMembers),
  expenses: partialWithoutDefaults(simpleCreateSchemas.expenses),
  planningItems: partialWithoutDefaults(simpleCreateSchemas.planningItems),
  enquiries: partialWithoutDefaults(simpleCreateSchemas.enquiries),
  purchases: partialWithoutDefaults(simpleCreateSchemas.purchases),
  payouts: partialWithoutDefaults(simpleCreateSchemas.payouts),
} as const;

export function isSimpleResource(value: string): value is SimpleResource {
  return (SIMPLE_RESOURCES as string[]).includes(value);
}

/** Validate a nested value and translate Zod issues into a 400 AppError. */
export function validateInput<T>(schema: ZodType<T>, value: unknown, message = "Invalid request data"): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw badRequest(message, {
      issues: parsed.error.issues.slice(0, 20).map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    });
  }
  return parsed.data;
}

/** Validate the payload for a simple resource create using its whitelisted schema. */
export function validateSimpleCreate(
  resource: SimpleResource,
  value: unknown,
  message = "Invalid record data",
): Record<string, unknown> {
  const schema = simpleCreateSchemas[resource] as unknown as ZodType<Record<string, unknown>>;
  return validateInput(schema, value, message);
}

/** Validate the payload for a simple resource update using its whitelisted schema. */
export function validateSimpleUpdate(
  resource: SimpleResource,
  value: unknown,
  message = "Invalid record data",
): Record<string, unknown> {
  const schema = simpleUpdateSchemas[resource] as unknown as ZodType<Record<string, unknown>>;
  return validateInput(schema, value, message);
}
