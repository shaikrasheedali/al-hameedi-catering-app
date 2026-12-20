"use client";

import { Apple, ArrowDown, ArrowUp, Beef, Carrot, CookingPot, Egg, MessageCircle, Milk, Pencil, Phone, Plus, ReceiptText, Search, ShoppingBasket, Trash2, Warehouse } from "lucide-react";
import { useState } from "react";
import type { StaffActions, StaffData } from "./types";
import { Empty, Heading, Progress, StatusPill, VoiceButton } from "./ui";
import { RecordEditor } from "./RecordEditor";
import { daysBetweenISO, todayISO } from "@/lib/dates";
import { money, phoneLink, whatsappLink } from "@/lib/pricing";

const categoryIcons: Record<string, typeof Carrot> = { Vegetables: Carrot, Fruits: Apple, Meat: Beef, Spices: CookingPot, Dairy: Milk, "Tent & Equipment": Warehouse, Transport: ShoppingBasket };
const units = ["kg", "g", "liter", "crate", "bunch", "unit", "dozen"];
const unassigned = { value: 0, label: "Unassigned" };

export function SourcingBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const [tab, setTab] = useState<"Vendors" | "Items" | "Purchases">("Vendors");
  const [query, setQuery] = useState("");
  const [vendor, setVendor] = useState<StaffData["vendors"][number] | "new" | null>(null);
  const [item, setItem] = useState<StaffData["stockItems"][number] | "new" | null>(null);
  const [purchase, setPurchase] = useState<StaffData["purchases"][number] | "new" | null>(null);
  const vendorFields = [
    { key: "name", label: "Supplier / shop name", required: true },
    { key: "category", label: "Supplier category", type: "select" as const, options: ["Vegetables", "Fruits", "Meat", "Spices", "Dairy", "Tent & Equipment", "Transport"].map((value) => ({ value, label: value })) },
    { key: "phone", label: "Call number (country code + number)", type: "tel" as const, required: true },
    { key: "whatsapp", label: "WhatsApp number", type: "tel" as const, required: true },
    { key: "location", label: "Market / location", wide: true },
    { key: "notes", label: "Founder notes", type: "textarea" as const, wide: true },
  ];
  const itemFields = [
    { key: "name", label: "Raw material name", required: true },
    { key: "vendorId", label: "Vendor", type: "select" as const, options: [unassigned, ...data.vendors.map((entry) => ({ value: entry.id, label: entry.name }))] },
    { key: "unit", label: "Unit type", type: "select" as const, options: units.map((value) => ({ value, label: value })) },
    { key: "unitPrice", label: "Current unit price ₹", type: "number" as const, step: "0.01", min: 0, required: true },
    { key: "previousPrice", label: "Previous unit price ₹", type: "number" as const, step: "0.01", min: 0 },
    { key: "lastQuantity", label: "Last purchased quantity", type: "number" as const, step: "0.001", min: 0 },
    { key: "lastPurchasedAt", label: "Last purchase date", type: "date" as const, required: true },
  ];
  const purchaseFields = [
    { key: "stockItemId", label: "Stock item", type: "select" as const, options: [{ value: 0, label: "Unlisted / other stock" }, ...data.stockItems.map((stock) => ({ value: stock.id, label: `${stock.name} · ${stock.unit}` }))] },
    { key: "vendorId", label: "Vendor", type: "select" as const, options: [unassigned, ...data.vendors.map((entry) => ({ value: entry.id, label: entry.name }))] },
    { key: "quantity", label: "Quantity purchased", type: "number" as const, step: "0.001", min: 0.001, required: true },
    { key: "unitPrice", label: "Exact unit rate ₹", type: "number" as const, step: "0.01", min: 0, required: true },
    { key: "paid", label: "Amount paid now ₹", type: "number" as const, step: "0.01", min: 0, required: true },
    { key: "purchaseDate", label: "Purchase date", type: "date" as const, required: true },
    { key: "paymentMode", label: "Payment mode", type: "select" as const, options: ["Cash", "UPI", "Bank Transfer"].map((value) => ({ value, label: value })) },
    { key: "notes", label: "Batch notes", wide: true },
  ];
  const newPurchase = (): Record<string, unknown> => {
    const stock = data.stockItems[0];
    return {
      stockItemId: stock?.id ?? 0,
      vendorId: stock?.vendorId ?? data.vendors[0]?.id ?? 0,
      quantity: stock?.lastQuantity || 1,
      unitPrice: stock?.unitPrice || 0,
      paid: 0,
      purchaseDate: todayISO(),
      paymentMode: "UPI",
      notes: "",
    };
  };
  const syncPurchaseStock = (key: string, value: unknown): Record<string, unknown> | void => {
    if (key !== "stockItemId") return;
    const stock = data.stockItems.find((entry) => entry.id === Number(value));
    if (!stock) return;
    return {
      vendorId: stock.vendorId ?? data.vendors[0]?.id ?? 0,
      quantity: stock.lastQuantity || 1,
      unitPrice: stock.unitPrice || 0,
    };
  };
  const savePurchase = async (values: Record<string, unknown>) =>
    actions.save(
      "purchases",
      { ...values, total: Number(values.quantity) * Number(values.unitPrice) },
      purchase === "new" ? undefined : purchase?.id,
    );
  return (
    <section>
      <Heading
        eyebrow="Vendor & raw material sourcing"
        title="Buy smart. Spot every rise."
        speech={`${data.vendors.length} vendors, ${data.stockItems.length} stock items. Pending vendor dues ${money(data.purchases.reduce((sum, entry) => sum + entry.pending, 0))}.`}
        action={
          <button onClick={() => (tab === "Vendors" ? setVendor("new") : tab === "Items" ? setItem("new") : setPurchase("new"))} className="staff-btn staff-btn-primary">
            <Plus size={16} /> Add {tab === "Purchases" ? "purchase" : tab.slice(0, -1)}
          </button>
        }
      />
      <div className="mb-5 flex gap-2">
        {(["Vendors", "Items", "Purchases"] as const).map((entry) => (
          <button
            key={entry}
            onClick={() => setTab(entry)}
            aria-pressed={tab === entry}
            className={`min-h-12 flex-1 rounded-xl text-xs font-bold ${tab === entry ? "bg-[#173f35] text-white" : "staff-card"}`}
          >
            {entry}
          </button>
        ))}
      </div>
      {tab !== "Purchases" && (
        <label htmlFor="sourcing-search" className="relative mb-4 block">
          <span className="sr-only">Search {tab.toLowerCase()}</span>
          <Search className="absolute left-4 top-4 text-[#78847b]" size={17} />
          <input
            id="sourcing-search"
            name="query"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="staff-input pl-11"
            placeholder={`Search ${tab.toLowerCase()}…`}
            aria-label={`Search ${tab.toLowerCase()}`}
          />
        </label>
      )}
      {tab === "Vendors" && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.vendors.filter((entry) => entry.name.toLowerCase().includes(query.toLowerCase())).map((entry) => {
            const Icon = categoryIcons[entry.category] ?? Egg;
            const vendorItems = data.stockItems.filter((stock) => stock.vendorId === entry.id);
            const due = data.purchases.filter((p) => p.vendorId === entry.id).reduce((sum, p) => sum + p.pending, 0);
            return (
              <article key={entry.id} className="staff-card p-4">
                <div className="flex items-start gap-3">
                  <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#e5eddf] text-[#4b6e4e]"><Icon size={25} /></span>
                  <div className="min-w-0 flex-1">
                    <StatusPill value="blue" label={entry.category} />
                    <h2 className="mt-2 font-editorial text-2xl">{entry.name}</h2>
                    <p className="mt-1 text-xs text-[#7b867e]">{entry.location}</p>
                  </div>
                  <button onClick={() => setVendor(entry)} className="grid h-10 w-10 place-items-center rounded-full bg-[#edf1e9]" aria-label={`Edit ${entry.name}`}><Pencil size={15} /></button>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-xl bg-[#f2f5ef] p-3"><p className="font-editorial text-2xl">{vendorItems.length}</p><p className="text-[.6rem] uppercase text-[#7b867e]">Catalog items</p></div>
                  <div className="rounded-xl bg-[#fff2e5] p-3"><p className="font-editorial text-xl text-[#9b5b2c]">{money(due)}</p><p className="text-[.6rem] uppercase text-[#8b755d]">Pending dues</p></div>
                </div>
                <p className="mt-3 line-clamp-2 text-xs leading-5 text-[#758178]">{entry.notes}</p>
                <div className="mt-4 grid grid-cols-[1fr_1fr_auto] gap-2">
                  <a href={phoneLink(entry.phone)} className="staff-btn staff-btn-soft"><Phone size={15} /> Call</a>
                  <a href={whatsappLink(entry.whatsapp, `Salaam ${entry.name}, Al-Hameedi Caterings would like to check availability and current rates.`)} target="_blank" rel="noreferrer" className="staff-btn staff-btn-primary"><MessageCircle size={15} /> WhatsApp</a>
                  <button onClick={() => actions.destroy("vendors", entry.id, entry.name)} className="staff-btn staff-btn-danger !px-3" aria-label={`Delete ${entry.name}`}><Trash2 size={15} /></button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {tab === "Items" && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.stockItems.filter((stock) => stock.name.toLowerCase().includes(query.toLowerCase())).map((stock) => {
            const drift = stock.previousPrice ? ((stock.unitPrice - stock.previousPrice) / stock.previousPrice) * 100 : 0;
            return (
              <article key={stock.id} className="staff-card p-4">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#edf1e8] text-[#4f6e55]"><ShoppingBasket size={19} /></span>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-editorial text-xl">{stock.name}</h2>
                    <p className="mt-1 text-[.64rem] text-[#7b867e]">{data.vendors.find((entry) => entry.id === stock.vendorId)?.name ?? "No vendor"} · {stock.lastPurchasedAt}</p>
                  </div>
                  <button onClick={() => setItem(stock)} className="grid h-9 w-9 place-items-center rounded-full bg-[#edf1e9]" aria-label={`Edit ${stock.name}`}><Pencil size={14} /></button>
                </div>
                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <p className="font-editorial text-3xl">{money(stock.unitPrice)}<span className="ml-1 font-sans text-xs text-[#7b867e]">/ {stock.unit}</span></p>
                    <p className="mt-1 text-[.62rem] text-[#7b867e]">Last quantity: {stock.lastQuantity} {stock.unit}</p>
                  </div>
                  {drift !== 0 && (
                    <span className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[.62rem] font-bold ${drift > 0 ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}>
                      {drift > 0 ? <ArrowUp size={13} /> : <ArrowDown size={13} />}{Math.abs(drift).toFixed(1)}%
                    </span>
                  )}
                </div>
                <div className="mt-4 flex gap-2">
                  <button onClick={() => setItem(stock)} className="staff-btn staff-btn-soft flex-1" aria-label={`Edit price and unit for ${stock.name}`}>Edit price &amp; unit</button>
                  <button onClick={() => actions.destroy("stockItems", stock.id, stock.name)} className="staff-btn staff-btn-danger !px-3" aria-label={`Delete ${stock.name}`}><Trash2 size={15} /></button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {tab === "Purchases" && (
        <div className="space-y-3">
          {data.purchases.map((entry) => (
            <article key={entry.id} className="staff-card p-4">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#e8eee4] text-[#4c6b57]"><ReceiptText size={19} /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-editorial text-xl">{entry.itemName}</h2>
                  <p className="text-[.64rem] text-[#7b867e]">{entry.vendorName} · {entry.purchaseDate} · {entry.quantity} × {money(entry.unitPrice)}</p>
                </div>
                <div className="text-right">
                  <p className="font-editorial text-2xl">{money(entry.total)}</p>
                  <StatusPill value={entry.pending > 0 ? "amber" : "green"} label={entry.pending > 0 ? `${money(entry.pending)} due` : "Paid"} />
                </div>
              </div>
              <div className="mt-3"><Progress paid={entry.paid} total={entry.total} /></div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button onClick={() => setPurchase(entry)} className="staff-btn staff-btn-soft !min-h-10" aria-label={`Edit purchase of ${entry.itemName}`}><Pencil size={14} /> Edit paid / balance</button>
                <button onClick={() => actions.destroy("purchases", entry.id, `${entry.itemName} purchase`)} className="staff-btn staff-btn-danger !min-h-10 !px-3" aria-label={`Delete purchase of ${entry.itemName}`}><Trash2 size={15} /></button>
                <VoiceButton text={`${entry.itemName}. Total ${money(entry.total)}. Paid ${money(entry.paid)}. Pending ${money(entry.pending)}.`} />
              </div>
            </article>
          ))}
        </div>
      )}
      {vendor && (
        <RecordEditor
          title={vendor === "new" ? "Add supplier" : `Edit ${vendor.name}`}
          initial={vendor === "new" ? { name: "", category: "Vegetables", phone: "91", whatsapp: "91", location: "", notes: "" } : vendor}
          fields={vendorFields}
          onClose={() => setVendor(null)}
          onSave={async (values) => actions.save("vendors", values, vendor === "new" ? undefined : vendor.id)}
        />
      )}
      {item && (
        <RecordEditor
          title={item === "new" ? "Add stock item" : `Edit ${item.name}`}
          initial={item === "new" ? { name: "", vendorId: data.vendors[0]?.id ?? 0, unit: "kg", unitPrice: 0, previousPrice: 0, lastQuantity: 0, lastPurchasedAt: todayISO() } : item}
          fields={itemFields}
          onClose={() => setItem(null)}
          onSave={async (values) => actions.save("stockItems", values, item === "new" ? undefined : item.id)}
        />
      )}
      {purchase && (
        <RecordEditor
          title={purchase === "new" ? "Log purchase batch" : "Edit purchase & paid balance"}
          initial={purchase === "new" ? newPurchase() : purchase}
          fields={purchaseFields}
          onFieldChange={syncPurchaseStock}
          onClose={() => setPurchase(null)}
          onSave={savePurchase}
        />
      )}
    </section>
  );
}

export function EquipmentBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const [editing, setEditing] = useState<StaffData["equipment"][number] | "new" | null>(null);
  const [today] = useState(() => todayISO());
  const returns = data.events.flatMap((event) => event.equipment.map((item) => ({ ...item, clientName: event.clientName }))).filter((item) => !item.returned).sort((a, b) => a.returnDate.localeCompare(b.returnDate));
  const currentVendorId = editing && editing !== "new" ? editing.vendorId : null;
  const rentalVendors = data.vendors.filter((entry) => entry.category === "Tent & Equipment" || (currentVendorId !== null && entry.id === currentVendorId));
  const fields = [
    { key: "name", label: "Equipment / rental item", required: true },
    { key: "category", label: "Category", type: "select" as const, options: ["Cooking Vessel", "Cooking Equipment", "Service", "Service Counter", "Tent House", "Transport"].map((value) => ({ value, label: value })) },
    { key: "rentalRate", label: "Rental rate ₹", type: "number" as const, min: 0, required: true },
    { key: "unit", label: "Rate unit", type: "select" as const, options: ["day", "event", "plate"].map((value) => ({ value, label: `per ${value}` })) },
    { key: "quantityAvailable", label: "Quantity available", type: "number" as const, min: 0 },
    { key: "vendorId", label: "Rental vendor", type: "select" as const, options: [{ value: 0, label: "Unassigned / in-house" }, ...rentalVendors.map((entry) => ({ value: entry.id, label: entry.name }))] },
    { key: "notes", label: "Notes / included parts", type: "textarea" as const, wide: true },
  ];
  return (
    <section>
      <Heading
        eyebrow="Equipment & tent house"
        title="Booked. Used. Returned."
        speech={`${returns.length} equipment returns are pending.`}
        action={<button onClick={() => setEditing("new")} className="staff-btn staff-btn-primary"><Plus size={16} /> Add rental item</button>}
      />
      <div className="grid gap-4 xl:grid-cols-[1.2fr_.8fr]">
        <div className="grid gap-3 sm:grid-cols-2">
          {data.equipment.map((item) => (
            <article key={item.id} className="staff-card p-4">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#e7ede2] text-[#4d6a52]"><CookingPot size={20} /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-editorial text-xl">{item.name}</h2>
                  <p className="text-[.62rem] text-[#7b867e]">{item.category} · {item.quantityAvailable} available</p>
                </div>
                <button onClick={() => setEditing(item)} className="grid h-9 w-9 place-items-center rounded-full bg-[#edf1e9]" aria-label={`Edit ${item.name}`}><Pencil size={14} /></button>
                <button onClick={() => actions.destroy("equipment", item.id, item.name)} className="grid h-9 w-9 place-items-center rounded-full bg-[#fff0ed] text-[#a33b2b]" aria-label={`Delete ${item.name}`}><Trash2 size={14} /></button>
              </div>
              <p className="mt-4 font-editorial text-2xl">{money(item.rentalRate)} <span className="font-sans text-xs text-[#7b867e]">/ {item.unit}</span></p>
              <p className="mt-2 line-clamp-2 text-xs leading-5 text-[#758178]">{item.notes}</p>
              <p className="mt-2 text-[.62rem] text-[#7b867e]">{data.dishes.filter((dish) => dish.rentals.some((link) => link.equipmentId === item.id)).length} dishes linked</p>
            </article>
          ))}
        </div>
        <div>
          <h2 className="mb-3 font-editorial text-2xl">Return countdown</h2>
          <div className="space-y-3">
            {returns.map((item) => {
              const days = daysBetweenISO(today, item.returnDate);
              return (
                <button key={item.id} onClick={() => actions.save("eventEquipment", { returned: true }, item.id)} className="staff-card flex w-full items-center gap-3 p-4 text-left">
                  <StatusPill value={days < 0 ? "red" : days <= 1 ? "amber" : "green"} label={days < 0 ? `${Math.abs(days)}d late` : days === 0 ? "Today" : `${days}d left`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold">{item.quantity} × {item.name}</p>
                    <p className="text-[.62rem] text-[#7b867e]">{item.clientName} · {item.returnDate}</p>
                  </div>
                  <span className="text-[.62rem] font-bold text-green-700">Mark returned</span>
                </button>
              );
            })}
            {!returns.length && <Empty title="All rentals returned" text="No pending returns or late penalties." />}
          </div>
        </div>
      </div>
      {editing && (
        <RecordEditor
          title={editing === "new" ? "Add equipment" : `Edit ${editing.name}`}
          initial={
            editing === "new"
              ? { name: "", category: "Cooking Vessel", rentalRate: 0, unit: "day", quantityAvailable: 1, vendorId: data.vendors.find((entry) => entry.category === "Tent & Equipment")?.id ?? 0, notes: "" }
              : editing
          }
          fields={fields}
          onClose={() => setEditing(null)}
          onSave={async (values) => actions.save("equipment", values, editing === "new" ? undefined : editing.id)}
        />
      )}
    </section>
  );
}
