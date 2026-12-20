import {
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export type MenuSelection = {
  dishId: number;
  name: string;
  quantity: number;
  unitPrice: number;
};

export type ChecklistItem = { id: string; label: string; done: boolean };

export const staffUsers = pgTable("staff_users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const vendors = pgTable("vendors", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  phone: text("phone").notNull(),
  whatsapp: text("whatsapp").notNull(),
  location: text("location").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const stockItems = pgTable("stock_items", {
  id: serial("id").primaryKey(),
  vendorId: integer("vendor_id").references(() => vendors.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  unit: text("unit").notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 2, mode: "number" }).notNull(),
  previousPrice: numeric("previous_price", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
  lastQuantity: numeric("last_quantity", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
  lastPurchasedAt: date("last_purchased_at").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const purchases = pgTable("purchases", {
  id: serial("id").primaryKey(),
  vendorId: integer("vendor_id").references(() => vendors.id, { onDelete: "set null" }),
  stockItemId: integer("stock_item_id").references(() => stockItems.id, { onDelete: "set null" }),
  quantity: numeric("quantity", { precision: 12, scale: 3, mode: "number" }).notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 2, mode: "number" }).notNull(),
  total: numeric("total", { precision: 12, scale: 2, mode: "number" }).notNull(),
  paid: numeric("paid", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
  paymentMode: text("payment_mode").notNull().default("Cash"),
  purchaseDate: date("purchase_date").notNull(),
  notes: text("notes").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const dishes = pgTable("dishes", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  category: text("category").notNull(),
  description: text("description").notNull().default(""),
  price: numeric("price", { precision: 12, scale: 2, mode: "number" }).notNull(),
  imageUrl: text("image_url").notNull().default(""),
  videoUrl: text("video_url").notNull().default(""),
  vegetarian: boolean("vegetarian").notNull().default(true),
  spiceLevel: integer("spice_level").notNull().default(1),
  featured: boolean("featured").notNull().default(false),
  published: boolean("published").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const dishIngredients = pgTable("dish_ingredients", {
  id: serial("id").primaryKey(),
  dishId: integer("dish_id").notNull().references(() => dishes.id, { onDelete: "cascade" }),
  stockItemId: integer("stock_item_id").notNull().references(() => stockItems.id, { onDelete: "cascade" }),
  quantityPerPlate: numeric("quantity_per_plate", { precision: 12, scale: 4, mode: "number" }).notNull(),
});

export const equipment = pgTable("equipment", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  rentalRate: numeric("rental_rate", { precision: 12, scale: 2, mode: "number" }).notNull(),
  unit: text("unit").notNull().default("day"),
  quantityAvailable: integer("quantity_available").notNull().default(1),
  vendorId: integer("vendor_id").references(() => vendors.id, { onDelete: "set null" }),
  notes: text("notes").notNull().default(""),
});

export const dishEquipment = pgTable("dish_equipment", {
  id: serial("id").primaryKey(),
  dishId: integer("dish_id").notNull().references(() => dishes.id, { onDelete: "cascade" }),
  equipmentId: integer("equipment_id").notNull().references(() => equipment.id, { onDelete: "cascade" }),
  quantityPer100Plates: numeric("quantity_per_100_plates", { precision: 12, scale: 2, mode: "number" }).notNull(),
});

export const packages = pgTable("packages", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description").notNull().default(""),
  basePrice: numeric("base_price", { precision: 12, scale: 2, mode: "number" }).notNull(),
  minPlates: integer("min_plates").notNull(),
  maxPlates: integer("max_plates").notNull(),
  minDiscount: numeric("min_discount", { precision: 6, scale: 2, mode: "number" }).notNull(),
  maxDiscount: numeric("max_discount", { precision: 6, scale: 2, mode: "number" }).notNull(),
  imageUrl: text("image_url").notNull().default(""),
  featured: boolean("featured").notNull().default(false),
  published: boolean("published").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const packageDishes = pgTable("package_dishes", {
  id: serial("id").primaryKey(),
  packageId: integer("package_id").notNull().references(() => packages.id, { onDelete: "cascade" }),
  dishId: integer("dish_id").notNull().references(() => dishes.id, { onDelete: "cascade" }),
});

export const enquiries = pgTable("enquiries", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  eventDate: date("event_date").notNull(),
  guests: integer("guests").notNull(),
  eventType: text("event_type").notNull().default("Celebration"),
  location: text("location").notNull().default(""),
  message: text("message").notNull().default(""),
  menuItems: jsonb("menu_items").$type<MenuSelection[]>().notNull().default([]),
  packageId: integer("package_id").references(() => packages.id, { onDelete: "set null" }),
  packageName: text("package_name").notNull().default(""),
  quotedTotal: numeric("quoted_total", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
  perPlate: numeric("per_plate", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
  status: text("status").notNull().default("New"),
  convertedEventId: integer("converted_event_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  enquiryId: integer("enquiry_id").references(() => enquiries.id, { onDelete: "set null" }),
  clientName: text("client_name").notNull(),
  phone: text("phone").notNull(),
  eventDate: date("event_date").notNull(),
  deliveryTime: text("delivery_time").notNull().default("12:00"),
  location: text("location").notNull(),
  guests: integer("guests").notNull(),
  eventType: text("event_type").notNull().default("Celebration"),
  status: text("status").notNull().default("Confirmed"),
  totalQuote: numeric("total_quote", { precision: 14, scale: 2, mode: "number" }).notNull(),
  notes: text("notes").notNull().default(""),
  menuItems: jsonb("menu_items").$type<MenuSelection[]>().notNull().default([]),
  prepChecklist: jsonb("prep_checklist").$type<ChecklistItem[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const eventEquipment = pgTable("event_equipment", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  equipmentId: integer("equipment_id").notNull().references(() => equipment.id, { onDelete: "cascade" }),
  quantity: integer("quantity").notNull(),
  returnDate: date("return_date").notNull(),
  returned: boolean("returned").notNull().default(false),
});

export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
  paymentMode: text("payment_mode").notNull(),
  note: text("note").notNull().default(""),
  paidAt: date("paid_at").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const staffMembers = pgTable("staff_members", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  phone: text("phone").notNull().default(""),
  monthlySalary: numeric("monthly_salary", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
  active: boolean("active").notNull().default(true),
});

export const payouts = pgTable("payouts", {
  id: serial("id").primaryKey(),
  staffMemberId: integer("staff_member_id").references(() => staffMembers.id, { onDelete: "set null" }),
  payeeName: text("payee_name").notNull(),
  role: text("role").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2, mode: "number" }).notNull(),
  advanceDeducted: numeric("advance_deducted", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
  paymentMode: text("payment_mode").notNull(),
  paidAt: date("paid_at").notNull(),
  eventId: integer("event_id").references(() => events.id, { onDelete: "set null" }),
  notes: text("notes").notNull().default(""),
});

export const expenses = pgTable("expenses", {
  id: serial("id").primaryKey(),
  category: text("category").notNull(),
  description: text("description").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2, mode: "number" }).notNull(),
  expenseDate: date("expense_date").notNull(),
  paymentMode: text("payment_mode").notNull(),
  recurring: boolean("recurring").notNull().default(false),
  purchaseId: integer("purchase_id").references(() => purchases.id, { onDelete: "set null" }),
  payoutId: integer("payout_id").references(() => payouts.id, { onDelete: "set null" }),
});

export const planningItems = pgTable("planning_items", {
  id: serial("id").primaryKey(),
  vendorId: integer("vendor_id").references(() => vendors.id, { onDelete: "set null" }),
  stockItemId: integer("stock_item_id").references(() => stockItems.id, { onDelete: "set null" }),
  equipmentId: integer("equipment_id").references(() => equipment.id, { onDelete: "set null" }),
  itemName: text("item_name").notNull(),
  kind: text("kind").notNull().default("Stock"),
  quantity: numeric("quantity", { precision: 14, scale: 3, mode: "number" }).notNull(),
  unit: text("unit").notNull(),
  estimatedUnitCost: numeric("estimated_unit_cost", { precision: 12, scale: 2, mode: "number" }).notNull(),
  targetDate: date("target_date").notNull(),
  purchased: boolean("purchased").notNull().default(false),
  notes: text("notes").notNull().default(""),
  sourceEventIds: jsonb("source_event_ids").$type<number[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
