import { hash } from "bcryptjs";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { toDateISO } from "@/lib/dates";
import { logger, serializeError } from "@/lib/logger";
import {
  dishEquipment,
  dishIngredients,
  dishes,
  enquiries,
  equipment,
  eventEquipment,
  events,
  expenses,
  packageDishes,
  packages,
  payments,
  payouts,
  planningItems,
  purchases,
  staffMembers,
  staffUsers,
  stockItems,
  vendors,
  type MenuSelection,
} from "@/db/schema";

const seedLog = logger.child({ component: "seed" });

const day = (offset: number) => {
  const value = new Date();
  value.setHours(12, 0, 0, 0);
  value.setDate(value.getDate() + offset);
  return toDateISO(value);
};

const img = (id: number, width = 1200) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=${width}&h=800`;

const vendorSeed = [
  ["Green Leaf Vegetables", "Vegetables", "919849201101", "919849201101", "Moazzam Jahi Market", "Farm lots arrive before 6 AM; inspect green chilli and coriander."],
  ["Deccan Fruit Mandi", "Fruits", "919848312244", "919848312244", "Kothapet Fruit Market", "Seasonal fruit for sharbats and dessert garnishes."],
  ["Al-Noor Meat Suppliers", "Meat", "919701144520", "919701144520", "Rein Bazar", "Halal-certified, cleaned and event-cut portions on request."],
  ["Hyderabad Spice House", "Spices", "919652007731", "919652007731", "Begum Bazar", "Whole spices ground in small batches for dum cooking."],
  ["Moon Dairy & Foods", "Dairy", "919000418829", "919000418829", "Malakpet", "Morning delivery of milk, curd, paneer and pure ghee."],
  ["Safa Tent & Catering Rentals", "Tent & Equipment", "919885566201", "919885566201", "Chandrayangutta", "Vessels, chafing dishes, counters and full tent-house setup."],
  ["Deccan Fuel & Transport", "Transport", "919392715560", "919392715560", "Falaknuma", "Tempo hire and event-day gas cylinder delivery."],
] as const;

const stockSeed = [
  ["Chicken curry cut", "Al-Noor Meat Suppliers", "kg", 238, 225, 42],
  ["Mutton with bone", "Al-Noor Meat Suppliers", "kg", 690, 675, 18],
  ["Fish fillets", "Al-Noor Meat Suppliers", "kg", 360, 360, 8],
  ["Basmati rice", "Hyderabad Spice House", "kg", 132, 128, 120],
  ["Sona masoori rice", "Hyderabad Spice House", "kg", 66, 64, 80],
  ["Onion", "Green Leaf Vegetables", "kg", 29, 34, 90],
  ["Tomato", "Green Leaf Vegetables", "kg", 32, 28, 45],
  ["Ginger garlic paste", "Hyderabad Spice House", "kg", 118, 118, 15],
  ["Green chilli", "Green Leaf Vegetables", "kg", 72, 68, 8],
  ["Coriander", "Green Leaf Vegetables", "bunch", 18, 15, 45],
  ["Mint", "Green Leaf Vegetables", "bunch", 22, 20, 30],
  ["Potato", "Green Leaf Vegetables", "kg", 27, 25, 35],
  ["Brinjal", "Green Leaf Vegetables", "kg", 44, 40, 18],
  ["Sweet corn", "Green Leaf Vegetables", "kg", 84, 80, 12],
  ["Biryani masala", "Hyderabad Spice House", "kg", 540, 520, 5],
  ["Red chilli powder", "Hyderabad Spice House", "kg", 315, 300, 8],
  ["Turmeric powder", "Hyderabad Spice House", "kg", 230, 230, 4],
  ["Whole garam masala", "Hyderabad Spice House", "kg", 820, 790, 3],
  ["Saffron", "Hyderabad Spice House", "g", 285, 275, 80],
  ["Refined oil", "Hyderabad Spice House", "liter", 142, 138, 45],
  ["Pure ghee", "Moon Dairy & Foods", "liter", 650, 625, 12],
  ["Curd", "Moon Dairy & Foods", "kg", 76, 72, 32],
  ["Milk", "Moon Dairy & Foods", "liter", 58, 56, 40],
  ["Paneer", "Moon Dairy & Foods", "kg", 365, 350, 16],
  ["Butter", "Moon Dairy & Foods", "kg", 510, 500, 8],
  ["Cream", "Moon Dairy & Foods", "liter", 285, 275, 8],
  ["Sugar", "Hyderabad Spice House", "kg", 46, 45, 50],
  ["Bread loaf", "Moon Dairy & Foods", "unit", 48, 48, 20],
  ["Apricots dried", "Deccan Fruit Mandi", "kg", 620, 590, 6],
  ["Lemon", "Deccan Fruit Mandi", "kg", 92, 85, 12],
  ["Pineapple", "Deccan Fruit Mandi", "unit", 85, 80, 24],
  ["Rooh Afza syrup", "Deccan Fruit Mandi", "liter", 210, 210, 12],
  ["Wheat flour", "Hyderabad Spice House", "kg", 43, 42, 60],
  ["Maida", "Hyderabad Spice House", "kg", 39, 38, 40],
  ["Chana dal", "Hyderabad Spice House", "kg", 104, 98, 25],
  ["Cashew nuts", "Hyderabad Spice House", "kg", 880, 850, 5],
] as const;

const dishSeed = [
  ["Chicken 65", "Starters", 145, "Crisp boneless chicken tempered with curry leaf, yoghurt and our bright Deccan chilli masala.", 7593267, false, 3, true],
  ["Hyderabadi Chicken Kebab", "Starters", 175, "Hand-shaped chicken mince, browned on the griddle with mint, green chilli and toasted spices.", 34484975, false, 2, false],
  ["Mutton Shami Kebab", "Starters", 210, "Slow-cooked mutton and chana dal patties with a soft centre and delicately crisp edges.", 14731635, false, 2, true],
  ["Paneer Tikka", "Starters", 155, "Smoky paneer cubes marinated overnight in hung curd, saffron and roasted gram masala.", 17294717, true, 2, true],
  ["Crispy Corn Pepper Fry", "Starters", 105, "Golden sweet corn tossed with crushed pepper, onion petals and a lively lime finish.", 32083366, true, 2, false],
  ["Fish Apollo", "Starters", 225, "Tender fish fillets flash-fried with garlic, chilli and curry leaf; served with mint chutney.", 37976940, false, 3, false],
  ["Chicken Korma", "Main Course", 165, "A gentle, aromatic chicken curry layered with browned onion, cashew and whole garam masala.", 32699777, false, 2, true],
  ["Mutton Rogan Josh", "Main Course", 245, "Slow-braised mutton in a deep red gravy of Kashmiri chilli, ginger and warming spices.", 14731635, false, 3, true],
  ["Andhra Chicken Curry", "Main Course", 175, "A robust home-style curry with black pepper, curry leaf and a bright tamarind finish.", 7593267, false, 3, false],
  ["Bagara Baingan", "Main Course", 120, "Baby brinjal simmered in a nutty sesame gravy, balanced with tamarind and caramelised onion.", 32083366, true, 2, false],
  ["Dalcha Gosht", "Main Course", 225, "Hyderabadi mutton and chana dal cooked together until rich, silky and deeply savoury.", 17294714, false, 2, false],
  ["Paneer Butter Masala", "Main Course", 160, "Soft paneer in a velvet tomato and cashew gravy with butter, cream and kasuri methi.", 32699777, true, 1, false],
  ["Hyderabadi Chicken Dum Biryani", "Biryani & Rice", 235, "Kachchi-style chicken and aged basmati sealed under dough, with saffron, mint and fried onion.", 34484975, false, 3, true],
  ["Mutton Dum Biryani", "Biryani & Rice", 325, "Our signature dum biryani: tender mutton, fragrant rice and whole spices layered by hand.", 14731635, false, 3, true],
  ["Zafrani Veg Biryani", "Biryani & Rice", 175, "Seasonal vegetables and paneer layered with basmati, saffron milk and crisp brown onion.", 7593267, true, 2, true],
  ["Bagara Rice", "Biryani & Rice", 95, "Fluffy rice tempered with whole spices, green chilli, mint and a touch of pure ghee.", 7593267, true, 1, false],
  ["Ghee Rice", "Biryani & Rice", 105, "Fragrant short-grain rice finished with ghee, cashew, fried onion and gentle whole spice.", 17294717, true, 1, false],
  ["Rumali Roti", "Breads", 22, "Paper-thin rotis stretched to order and folded hot from the inverted griddle.", 17294717, true, 0, false],
  ["Butter Naan", "Breads", 38, "Leavened naan baked until blistered, brushed generously with butter and served immediately.", 32699777, true, 0, false],
  ["Sheermal", "Breads", 45, "A lightly sweet saffron milk bread with a tender crumb—the traditional partner to korma.", 17294714, true, 0, false],
  ["Double Ka Meetha", "Desserts", 85, "Crisp fried bread soaked in saffron milk, topped with rabri and roasted cashew.", 17294717, true, 0, true],
  ["Qubani Ka Meetha", "Desserts", 90, "Hyderabad’s beloved stewed apricot dessert with malai and a whisper of cardamom.", 37976940, true, 0, false],
  ["Gulab Jamun", "Desserts", 65, "Warm milk dumplings in rose-cardamom syrup, soft at the centre and never cloying.", 32699777, true, 0, false],
  ["Kaddu Ki Kheer", "Desserts", 80, "Slow-reduced milk and bottle gourd pudding with cardamom, saffron and toasted nuts.", 37976940, true, 0, false],
  ["Rooh Afza Sharbat", "Beverages", 42, "Chilled rose sharbat with basil seed and a bright squeeze of lemon, served over ice.", 17294717, true, 0, false],
  ["Masala Chaas", "Beverages", 38, "Whisked curd cooler with roasted cumin, mint, black salt and fresh coriander.", 32083366, true, 0, false],
  ["Fresh Lime Cooler", "Beverages", 45, "Fresh-pressed lemon, mint and a choice of sweet or salted finish for warm celebrations.", 17294714, true, 0, false],
] as const;

const equipmentSeed = [
  ["Dum deg 40 kg", "Cooking Vessel", 850, "day", 8, "Safa Tent & Catering Rentals", "Heavy-bottom lidded deg for sealed biryani cooking."],
  ["Copper handi 20 litre", "Cooking Vessel", 420, "day", 12, "Safa Tent & Catering Rentals", "For korma, dalcha and dessert reduction."],
  ["Chafing dish gold lid", "Service", 280, "day", 36, "Safa Tent & Catering Rentals", "Includes fuel holder and water pan."],
  ["Live chaat counter", "Service Counter", 1800, "day", 4, "Safa Tent & Catering Rentals", "Counter, sneeze guard and garnish bowls."],
  ["Biryani serving counter", "Service Counter", 1400, "day", 6, "Safa Tent & Catering Rentals", "Insulated rice well with service shelf."],
  ["Tandoor on wheels", "Cooking Equipment", 2200, "day", 3, "Safa Tent & Catering Rentals", "Transport and coal included; operator separate."],
  ["German pavilion tent", "Tent House", 12500, "event", 2, "Safa Tent & Catering Rentals", "Weatherproof canopy for up to 500 guests."],
  ["Round dining table", "Tent House", 180, "day", 70, "Safa Tent & Catering Rentals", "Eight-guest table with linen."],
  ["Golden banquet chair", "Tent House", 55, "day", 600, "Safa Tent & Catering Rentals", "Padded seat and washable cover."],
  ["Hot food transport box", "Transport", 350, "day", 16, "Deccan Fuel & Transport", "Insulated box for safe event delivery."],
] as const;

const globalForSeed = globalThis as typeof globalThis & { __alHameediSeed?: Promise<void> };

async function seedDatabase() {
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(dishes);
  if (count > 0) {
    seedLog.debug("db.seed.skipped", { existingDishes: count });
    return;
  }
  const startedAt = Date.now();
  seedLog.info("db.seed.started");

  await db.insert(staffUsers).values({
    username: "founder",
    passwordHash: await hash("hameedi2026", 10),
    displayName: "Al-Hameedi Founder",
  });

  const vendorRows = await db.insert(vendors).values(vendorSeed.map((v) => ({
    name: v[0], category: v[1], phone: v[2], whatsapp: v[3], location: v[4], notes: v[5],
  }))).returning();
  const vendorByName = new Map(vendorRows.map((v) => [v.name, v]));

  const stockRows = await db.insert(stockItems).values(stockSeed.map((s, index) => ({
    name: s[0], vendorId: vendorByName.get(s[1])!.id, unit: s[2], unitPrice: s[3],
    previousPrice: s[4], lastQuantity: s[5], lastPurchasedAt: day(-((index % 12) + 2)),
  }))).returning();
  const stockByName = new Map(stockRows.map((s) => [s.name, s]));

  await db.insert(purchases).values(stockRows.slice(0, 24).map((s, index) => {
    const total = Number((s.lastQuantity * s.unitPrice).toFixed(2));
    const paidRatio = index % 5 === 0 ? 0.5 : index % 7 === 0 ? 0.75 : 1;
    return {
      vendorId: s.vendorId, stockItemId: s.id, quantity: s.lastQuantity,
      unitPrice: s.unitPrice, total, paid: Math.round(total * paidRatio),
      paymentMode: (["Cash", "UPI", "Bank Transfer"] as const)[index % 3],
      purchaseDate: day(-((index % 12) + 2)), notes: paidRatio < 1 ? "Balance due on next delivery" : "Settled in full",
    };
  }));

  const dishRows = await db.insert(dishes).values(dishSeed.map((d) => ({
    name: d[0], slug: d[0].toLowerCase().replace(/[^a-z0-9]+/g, "-"), category: d[1], price: d[2],
    description: `<p>${d[3]}</p>`, imageUrl: img(d[4]), vegetarian: d[5], spiceLevel: d[6], featured: d[7],
  }))).returning();
  const dishByName = new Map(dishRows.map((d) => [d.name, d]));

  const ingredientFor = (dishName: string): [string, number][] => {
    const isMutton = /Mutton|Gosht/.test(dishName);
    const isChicken = /Chicken/.test(dishName);
    const isPaneer = /Paneer/.test(dishName);
    const base: [string, number][] = [["Onion", 0.045], ["Refined oil", 0.018], ["Ginger garlic paste", 0.009]];
    if (/Biryani/.test(dishName)) base.push(["Basmati rice", 0.16], ["Curd", 0.04], ["Mint", 0.12], ["Biryani masala", 0.008], ["Saffron", 0.00006]);
    else if (/Rice/.test(dishName)) base.push([/Ghee/.test(dishName) ? "Sona masoori rice" : "Basmati rice", 0.13], ["Pure ghee", 0.012]);
    else if (/Naan|Roti|Sheermal/.test(dishName)) base.push(["Wheat flour", 0.065], ["Maida", 0.025], [/Sheermal/.test(dishName) ? "Milk" : "Butter", 0.012]);
    else if (/Double Ka/.test(dishName)) base.push(["Bread loaf", 0.09], ["Milk", 0.12], ["Sugar", 0.025], ["Cashew nuts", 0.008]);
    else if (/Qubani/.test(dishName)) base.push(["Apricots dried", 0.055], ["Sugar", 0.022], ["Cream", 0.02]);
    else if (/Kheer/.test(dishName)) base.push(["Milk", 0.15], ["Sugar", 0.024], ["Cashew nuts", 0.007]);
    else if (/Jamun/.test(dishName)) base.push(["Milk", 0.04], ["Sugar", 0.03], ["Pure ghee", 0.008]);
    else if (/Sharbat/.test(dishName)) base.push(["Rooh Afza syrup", 0.035], ["Lemon", 0.015], ["Sugar", 0.008]);
    else if (/Chaas/.test(dishName)) base.push(["Curd", 0.14], ["Mint", 0.08], ["Coriander", 0.04]);
    else if (/Lime/.test(dishName)) base.push(["Lemon", 0.045], ["Mint", 0.06], ["Sugar", 0.015]);
    else if (/Corn/.test(dishName)) base.push(["Sweet corn", 0.11], ["Green chilli", 0.008], ["Lemon", 0.006]);
    else if (/Baingan/.test(dishName)) base.push(["Brinjal", 0.12], ["Tomato", 0.04], ["Red chilli powder", 0.005]);
    else if (/Shami|Dalcha/.test(dishName)) base.push(["Chana dal", 0.025], ["Whole garam masala", 0.003], ["Red chilli powder", 0.004]);
    else base.push(["Tomato", 0.035], ["Curd", 0.025], ["Red chilli powder", 0.004], ["Whole garam masala", 0.002]);
    if (isMutton) base.push(["Mutton with bone", 0.115]);
    else if (isChicken) base.push(["Chicken curry cut", /Biryani/.test(dishName) ? 0.13 : 0.105]);
    else if (isPaneer) base.push(["Paneer", 0.09]);
    if (/Fish/.test(dishName)) base.push(["Fish fillets", 0.12]);
    return base;
  };

  await db.insert(dishIngredients).values(dishRows.flatMap((dish) =>
    ingredientFor(dish.name).map(([name, quantityPerPlate]) => ({
      dishId: dish.id, stockItemId: stockByName.get(name)!.id, quantityPerPlate,
    }))));

  const equipmentRows = await db.insert(equipment).values(equipmentSeed.map((e) => ({
    name: e[0], category: e[1], rentalRate: e[2], unit: e[3], quantityAvailable: e[4],
    vendorId: vendorByName.get(e[5])!.id, notes: e[6],
  }))).returning();
  const equipmentByName = new Map(equipmentRows.map((e) => [e.name, e]));
  const links: { dishId: number; equipmentId: number; quantityPer100Plates: number }[] = [];
  for (const dish of dishRows) {
    const names = dish.category === "Biryani & Rice" ? ["Dum deg 40 kg", "Biryani serving counter"]
      : dish.category === "Breads" ? ["Tandoor on wheels", "Chafing dish gold lid"]
      : dish.category === "Beverages" ? ["Live chaat counter"]
      : ["Copper handi 20 litre", "Chafing dish gold lid"];
    for (const name of names) links.push({ dishId: dish.id, equipmentId: equipmentByName.get(name)!.id, quantityPer100Plates: name.includes("deg") || name.includes("Tandoor") ? 2 : 4 });
  }
  await db.insert(dishEquipment).values(links);

  const packageRows = await db.insert(packages).values([
    { name: "Biryani Dawath", slug: "biryani-dawath", description: "<p>A generous Hyderabadi gathering built around our sealed dum biryani, with kebabs, cooling sides and a traditional sweet finish.</p>", basePrice: 495, minPlates: 50, maxPlates: 500, minDiscount: 2, maxDiscount: 18, imageUrl: img(34484975), featured: true },
    { name: "Shahi Shaadi", slug: "shahi-shaadi", description: "<p>An abundant wedding table: two live starters, signature biryani, slow-cooked mains, fresh breads, dessert and welcome drinks.</p>", basePrice: 795, minPlates: 100, maxPlates: 1000, minDiscount: 3, maxDiscount: 20, imageUrl: img(17294714), featured: true },
    { name: "Dawat-e-Khas", slug: "dawat-e-khas", description: "<p>A balanced vegetarian celebration with smoky starters, fragrant rice, rich mains and two classic Hyderabadi desserts.</p>", basePrice: 425, minPlates: 40, maxPlates: 400, minDiscount: 2, maxDiscount: 15, imageUrl: img(32083366), featured: false },
  ]).returning();
  const packageByName = new Map(packageRows.map((p) => [p.name, p]));
  const bundle: Record<string, string[]> = {
    "Biryani Dawath": ["Hyderabadi Chicken Dum Biryani", "Chicken 65", "Bagara Baingan", "Rumali Roti", "Double Ka Meetha", "Masala Chaas"],
    "Shahi Shaadi": ["Mutton Dum Biryani", "Mutton Shami Kebab", "Paneer Tikka", "Chicken Korma", "Butter Naan", "Qubani Ka Meetha", "Rooh Afza Sharbat"],
    "Dawat-e-Khas": ["Zafrani Veg Biryani", "Paneer Tikka", "Crispy Corn Pepper Fry", "Paneer Butter Masala", "Sheermal", "Double Ka Meetha", "Kaddu Ki Kheer", "Fresh Lime Cooler"],
  };
  await db.insert(packageDishes).values(Object.entries(bundle).flatMap(([pkg, names]) =>
    names.map((name) => ({ packageId: packageByName.get(pkg)!.id, dishId: dishByName.get(name)!.id }))));

  const menuFor = (names: string[], guests: number): MenuSelection[] => names.map((name) => {
    const dish = dishByName.get(name)!;
    return { dishId: dish.id, name, quantity: guests, unitPrice: dish.price };
  });
  const eventRows = await db.insert(events).values([
    { clientName: "Ayesha & Zubair", phone: "919812345001", eventDate: day(0), deliveryTime: "19:30", location: "Falaknuma Palace Lawns", guests: 280, eventType: "Wedding", status: "Confirmed", totalQuote: 195300, menuItems: menuFor(bundle["Shahi Shaadi"], 280), prepChecklist: [{ id: "1", label: "Marinate meats", done: true }, { id: "2", label: "Load vehicles", done: true }, { id: "3", label: "Chafing fuel", done: false }, { id: "4", label: "Final tasting", done: false }], notes: "Two separate vegetarian counters. Bride entry service at 8:15 PM." },
    { clientName: "Mohammed Irfan", phone: "919812345002", eventDate: day(0), deliveryTime: "12:45", location: "Safa Function Hall, Malakpet", guests: 120, eventType: "Aqeeqah", status: "Confirmed", totalQuote: 55200, menuItems: menuFor(bundle["Biryani Dawath"], 120), prepChecklist: [{ id: "1", label: "Rice soaked", done: true }, { id: "2", label: "Dessert chilled", done: true }, { id: "3", label: "Dispatch", done: false }], notes: "Lunch service must finish before 2:30 PM." },
    { clientName: "Sana Fatima", phone: "919812345003", eventDate: day(2), deliveryTime: "18:00", location: "Chandrayangutta Community Hall", guests: 180, eventType: "Engagement", status: "Confirmed", totalQuote: 75600, menuItems: menuFor(bundle["Dawat-e-Khas"], 180), prepChecklist: [{ id: "1", label: "Confirm hall access", done: true }, { id: "2", label: "Buy produce", done: false }, { id: "3", label: "Assign waiters", done: false }], notes: "Fully vegetarian; add a Jain paneer portion for 12 guests." },
    { clientName: "Arkam Technologies", phone: "919812345004", eventDate: day(6), deliveryTime: "13:00", location: "HITEC City, Plot 42", guests: 350, eventType: "Corporate Lunch", status: "Confirmed", totalQuote: 148750, menuItems: menuFor(bundle["Biryani Dawath"], 350), prepChecklist: [{ id: "1", label: "Share invoice", done: true }, { id: "2", label: "Security gate pass", done: false }, { id: "3", label: "Rental confirmation", done: false }], notes: "Individually labelled vegetarian meals for 40 attendees." },
    { clientName: "Rahman Family", phone: "919812345005", eventDate: day(12), deliveryTime: "20:00", location: "Moinabad Farmhouse", guests: 500, eventType: "Wedding", status: "Tentative", totalQuote: 318400, menuItems: menuFor(bundle["Shahi Shaadi"], 500), prepChecklist: [{ id: "1", label: "Advance received", done: true }, { id: "2", label: "Site visit", done: false }], notes: "Awaiting final tent layout and stage dimensions." },
  ]).returning();

  await db.insert(payments).values(eventRows.flatMap((event, index) => {
    const first = Math.round(event.totalQuote * (index === 4 ? 0.15 : 0.3));
    const second = index < 2 ? Math.round(event.totalQuote * 0.25) : 0;
    const rows = [{ eventId: event.id, amount: first, paymentMode: index % 2 ? "UPI" : "Bank Transfer", note: "Booking advance", paidAt: day(-10 - index) }];
    if (second) rows.push({ eventId: event.id, amount: second, paymentMode: "Cash", note: "Pre-event instalment", paidAt: day(-2) });
    return rows;
  }));

  await db.insert(eventEquipment).values(eventRows.slice(0, 4).flatMap((event, index) => [
    { eventId: event.id, equipmentId: equipmentByName.get("Chafing dish gold lid")!.id, quantity: Math.ceil(event.guests / 40), returnDate: day(index < 2 ? 1 : index + 3), returned: false },
    { eventId: event.id, equipmentId: equipmentByName.get(index % 2 ? "Biryani serving counter" : "German pavilion tent")!.id, quantity: index % 2 ? 2 : 1, returnDate: day(index < 2 ? 1 : index + 3), returned: false },
  ]));

  const enquiryRows = await db.insert(enquiries).values([
    { name: "Bilal Ahmed", phone: "919876501101", eventDate: day(9), guests: 220, eventType: "Nikah", location: "Mehdipatnam", message: "Would like one mutton biryani counter and two vegetarian mains.", menuItems: menuFor(["Mutton Dum Biryani", "Paneer Butter Masala", "Gulab Jamun"], 220), quotedTotal: 125400, perPlate: 570, status: "New" },
    { name: "Dr. Nida Khan", phone: "919876501102", eventDate: day(18), guests: 90, eventType: "Birthday", location: "Banjara Hills", message: "Please include a live starter counter and less-spicy food for children.", menuItems: menuFor(["Chicken 65", "Zafrani Veg Biryani", "Butter Naan", "Double Ka Meetha"], 90), quotedTotal: 55350, perPlate: 615, status: "New" },
    { name: "Sameer Shaik", phone: "919876501103", eventDate: day(26), guests: 650, eventType: "Wedding", location: "Rajendranagar", message: "Interested in Shahi Shaadi package with an extra chaas counter.", packageId: packageByName.get("Shahi Shaadi")!.id, packageName: "Shahi Shaadi", quotedTotal: 414000, perPlate: 636.75, menuItems: [], status: "New" },
  ]).returning();
  await db.insert(events).values({ enquiryId: enquiryRows[0].id, clientName: "Old Tasting Record", phone: "919876500000", eventDate: day(-8), deliveryTime: "19:00", location: "Al-Hameedi Kitchen", guests: 20, eventType: "Tasting", status: "Completed", totalQuote: 9000, menuItems: [], prepChecklist: [] });

  const staffRows = await db.insert(staffMembers).values([
    { name: "Abdul Rasheed", role: "Cooks & Other Staff", phone: "919812440001", monthlySalary: 32000 },
    { name: "Salman Khan", role: "Cooks & Other Staff", phone: "919812440002", monthlySalary: 26000 },
    { name: "Imran Pasha", role: "Waiters", phone: "919812440003", monthlySalary: 18000 },
    { name: "Feroz Alam", role: "Waiters", phone: "919812440004", monthlySalary: 18000 },
    { name: "Javed Akhtar", role: "Delivery", phone: "919812440005", monthlySalary: 21000 },
    { name: "Green Leaf Vegetables", role: "Suppliers", phone: "919849201101", monthlySalary: 0 },
  ]).returning();
  const payoutRows = await db.insert(payouts).values(staffRows.slice(0, 5).map((member, index) => ({
    staffMemberId: member.id, payeeName: member.name, role: member.role,
    amount: index < 2 ? member.monthlySalary : 1200 + index * 150,
    advanceDeducted: index === 1 ? 2500 : 0, paymentMode: index % 2 ? "Cash" : "UPI",
    paidAt: day(-3 - index), eventId: index > 1 ? eventRows[0].id : null,
    notes: index < 2 ? "Monthly kitchen payroll" : "Event duty settlement",
  }))).returning();

  const purchaseRows = await db.select().from(purchases);
  await db.insert(expenses).values([
    ...purchaseRows.map((purchase) => ({ category: "Raw Materials", description: "Vendor raw material purchase", amount: purchase.paid, expenseDate: purchase.purchaseDate, paymentMode: purchase.paymentMode, recurring: false, purchaseId: purchase.id })),
    ...payoutRows.map((payout) => ({ category: "Staff Payroll", description: `${payout.role}: ${payout.payeeName}`, amount: payout.amount, expenseDate: payout.paidAt, paymentMode: payout.paymentMode, recurring: false, payoutId: payout.id })),
    { category: "Utilities/Overhead", description: "Central kitchen monthly rent", amount: 28000, expenseDate: day(-4), paymentMode: "Bank Transfer", recurring: true },
    { category: "Utilities/Overhead", description: "Commercial gas cylinders", amount: 12600, expenseDate: day(-6), paymentMode: "UPI", recurring: true },
    { category: "Utilities/Overhead", description: "Electricity and water", amount: 8400, expenseDate: day(-9), paymentMode: "Bank Transfer", recurring: true },
    { category: "Transport", description: "Delivery tempo and diesel", amount: 7200, expenseDate: day(-2), paymentMode: "Cash", recurring: false },
    { category: "Tent & Equipment Rentals", description: "Safa rentals—recent wedding setup", amount: 32500, expenseDate: day(-5), paymentMode: "Bank Transfer", recurring: false },
    { category: "Utilities/Overhead", description: "Deg polishing and burner maintenance", amount: 3800, expenseDate: day(-12), paymentMode: "Cash", recurring: false },
  ]);

  await db.insert(planningItems).values([
    { vendorId: stockByName.get("Basmati rice")!.vendorId, stockItemId: stockByName.get("Basmati rice")!.id, itemName: "Basmati rice", quantity: 80, unit: "kg", estimatedUnitCost: 132, targetDate: day(1), notes: "Reserve aged rice for next three events" },
    { vendorId: stockByName.get("Chicken curry cut")!.vendorId, stockItemId: stockByName.get("Chicken curry cut")!.id, itemName: "Chicken curry cut", quantity: 45, unit: "kg", estimatedUnitCost: 238, targetDate: day(1), notes: "Confirm curry-cut portion size" },
    { vendorId: equipmentByName.get("Chafing dish gold lid")!.vendorId, equipmentId: equipmentByName.get("Chafing dish gold lid")!.id, itemName: "Chafing dish gold lid", kind: "Rental", quantity: 8, unit: "day", estimatedUnitCost: 280, targetDate: day(2), notes: "Check lids and fuel holders" },
  ]);
  seedLog.info("db.seed.completed", { durationMs: Date.now() - startedAt, dishes: dishRows.length, packages: packageRows.length, events: eventRows.length });
}

export async function ensureSeeded() {
  if (!globalForSeed.__alHameediSeed) {
    globalForSeed.__alHameediSeed = seedDatabase().catch((error) => {
      globalForSeed.__alHameediSeed = undefined;
      seedLog.error("db.seed.failed", { error: serializeError(error) });
      throw error;
    });
  }
  return globalForSeed.__alHameediSeed;
}
