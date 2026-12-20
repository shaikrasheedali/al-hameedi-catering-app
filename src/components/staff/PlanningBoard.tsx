"use client";

import { CalendarDays, Check, Download, MessageCircle, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import type { StaffActions, StaffData } from "./types";
import { Empty, Heading, StatusPill, VoiceButton } from "./ui";
import { RecordEditor } from "./RecordEditor";
import { todayISO } from "@/lib/dates";
import { money, whatsappLink } from "@/lib/pricing";

const today = () => todayISO();

export function PlanningBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const [editing, setEditing] = useState<StaffData["planningItems"][number] | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [vendorFilter, setVendorFilter] = useState(0);
  const rows = data.planningItems.filter((item) => !vendorFilter || item.vendorId === vendorFilter);
  const total = rows.reduce((sum, item) => sum + item.quantity * item.estimatedUnitCost, 0);
  const autoPrep = async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/staff/auto-prep", { method: "POST" });
      const result = await response.json() as { error?: string; added?: number; eventsScanned?: number; eventsUsed?: number };
      if (!response.ok) throw new Error(result.error || "Auto-prep failed");
      const added = result.added ?? 0;
      const scanned = result.eventsScanned ?? 0;
      const used = result.eventsUsed ?? 0;
      await actions.reload();
      actions.notify(
        added > 0
          ? `Auto-prep rebuilt ${added} planning line${added === 1 ? "" : "s"} from ${used} contributing event${used === 1 ? "" : "s"} (${scanned} confirmed scanned)`
          : `Auto-prep found no linked requirements across ${scanned} confirmed event${scanned === 1 ? "" : "s"}`,
      );
    } catch (cause) { actions.notify(cause instanceof Error ? cause.message : "Auto-prep failed"); }
    finally { setBusy(false); }
  };
  const exportCsv = () => {
    const csv = ["Vendor,Item,Kind,Quantity,Unit,Estimated unit cost,Estimated total,Target date,Status", ...rows.map((item) => [data.vendors.find((v) => v.id === item.vendorId)?.name ?? "Unassigned", item.itemName, item.kind, item.quantity, item.unit, item.estimatedUnitCost, item.quantity * item.estimatedUnitCost, item.targetDate, item.purchased ? "Purchased" : "Pending"].map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = `Al-Hameedi-Stock-Plan-${today()}.csv`; anchor.click(); URL.revokeObjectURL(url);
  };
  const fields = [
    { key: "kind", label: "Planning type", type: "select" as const, options: ["Stock", "Rental"].map((value) => ({ value, label: value })) },
    { key: "itemName", label: "Item name", required: true },
    { key: "vendorId", label: "Vendor", type: "select" as const, options: [{ value: 0, label: "Unassigned" }, ...data.vendors.map((v) => ({ value: v.id, label: v.name }))] },
    { key: "quantity", label: "Target quantity", type: "number" as const, min: 0, step: "0.001", required: true },
    { key: "unit", label: "Unit", type: "select" as const, options: ["kg", "g", "liter", "crate", "bunch", "unit", "day", "event"].map((value) => ({ value, label: value })) },
    { key: "estimatedUnitCost", label: "Estimated unit cost ₹", type: "number" as const, min: 0, step: "0.01", required: true },
    { key: "targetDate", label: "Needed by", type: "date" as const, required: true },
    { key: "notes", label: "Notes", type: "textarea" as const, wide: true },
  ];
  const shareVendor = (vendorId: number) => {
    const vendor = data.vendors.find((v) => v.id === vendorId); if (!vendor) return;
    const items = data.planningItems.filter((item) => item.vendorId === vendorId && !item.purchased);
    const text = [`Salaam ${vendor.name},`, "Al-Hameedi Caterings purchase / rental requirement:", ...items.map((item, index) => `${index + 1}. ${item.itemName}: ${item.quantity} ${item.unit} by ${item.targetDate}`), "", `Estimated value: ${money(items.reduce((sum, item) => sum + item.quantity * item.estimatedUnitCost, 0))}`, "Please confirm availability and final rates."].join("\n");
    const link = document.createElement("a");
    link.href = whatsappLink(vendor.whatsapp, text);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
    actions.notify(`Opening WhatsApp order for ${vendor.name}`);
  };
  return <section><Heading eyebrow="Forward stock planning" title="Buy exactly what events need." speech={`${rows.length} planning lines. Estimated cart value ${money(total)}.`} action={<div className="flex flex-wrap gap-2"><button onClick={exportCsv} className="staff-btn staff-btn-soft"><Download size={16} /> Export</button><button onClick={() => setEditing("new")} className="staff-btn staff-btn-soft"><Plus size={16} /> Add item</button><button disabled={busy} onClick={autoPrep} className="staff-btn staff-btn-primary"><Sparkles size={16} />{busy ? "Scanning…" : "Auto-prep events"}</button></div>} />
    <div className="staff-card mb-5 flex flex-col gap-4 bg-[#e4eddc] p-5 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-[.64rem] font-bold uppercase tracking-wide text-[#65775b]">Estimated planning cart</p><div className="mt-1 flex items-center gap-2"><p className="font-editorial text-4xl text-[#294c3b]">{money(total)}</p><VoiceButton text={`Estimated cart ${money(total)}`} /></div></div><div className="text-xs leading-5 text-[#65745e]"><strong className="block text-[#365540]">How auto-prep works</strong>Scans confirmed upcoming events × plates × live dish links.<br />Manual and purchased lines are never overwritten.</div></div>
    <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto"><button onClick={() => setVendorFilter(0)} aria-pressed={!vendorFilter} className={`min-h-11 shrink-0 rounded-full px-4 text-xs font-bold ${!vendorFilter ? "bg-[#173f35] text-white" : "staff-card"}`}>All vendors</button>{data.vendors.filter((v) => data.planningItems.some((item) => item.vendorId === v.id)).map((vendor) => <div key={vendor.id} className="flex shrink-0"><button onClick={() => setVendorFilter(vendor.id)} aria-pressed={vendorFilter === vendor.id} className={`min-h-11 rounded-l-full px-4 text-xs font-bold ${vendorFilter === vendor.id ? "bg-[#173f35] text-white" : "staff-card !rounded-r-none"}`}>{vendor.name}</button><button onClick={() => shareVendor(vendor.id)} className={`grid min-h-11 w-11 place-items-center rounded-r-full ${vendorFilter === vendor.id ? "bg-[#c9ee65] text-[#173f35]" : "bg-[#e5ede1] text-[#365d4c]"}`} aria-label={`Share ${vendor.name} order by WhatsApp`}><MessageCircle size={16} /></button></div>)}</div>
    <div className="space-y-3">{rows.map((item) => <article key={item.id} className={`staff-card p-4 ${item.purchased ? "opacity-65" : ""}`}><div className="flex items-start gap-3"><button onClick={() => actions.save("planningItems", { purchased: !item.purchased }, item.id)} className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${item.purchased ? "bg-green-600 text-white" : "bg-[#e8eee3] text-[#52705a]"}`} aria-label={item.purchased ? "Mark as not purchased" : "Mark purchased"}><Check size={19} /></button><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className={`font-editorial text-xl ${item.purchased ? "line-through" : ""}`}>{item.itemName}</h2><StatusPill value={item.kind === "Rental" ? "blue" : "green"} label={item.kind} /></div><p className="mt-1 text-[.64rem] text-[#7b867e]">{data.vendors.find((v) => v.id === item.vendorId)?.name ?? "Unassigned"} · Need by {item.targetDate}</p></div><div className="text-right"><p className="font-editorial text-xl">{item.quantity} <span className="font-sans text-xs">{item.unit}</span></p><p className="text-xs font-bold text-[#55705d]">{money(item.quantity * item.estimatedUnitCost)}</p></div></div>{item.notes && <p className="mt-3 rounded-xl bg-[#f3f5ef] p-3 text-xs leading-5 text-[#748078]">{item.notes}</p>}<div className="mt-3 flex items-center gap-2"><p className="flex flex-1 items-center gap-1 text-[.62rem] text-[#7b867e]"><CalendarDays size={13} />{money(item.estimatedUnitCost)} / {item.unit}</p><button onClick={() => setEditing(item)} className="grid h-9 w-9 place-items-center rounded-full bg-[#edf1e9]" aria-label={`Edit planning line ${item.itemName}`}><Pencil size={14} /></button><button onClick={() => actions.destroy("planningItems", item.id, item.itemName)} className="grid h-9 w-9 place-items-center rounded-full text-red-600" aria-label={`Delete planning line ${item.itemName}`}><Trash2 size={14} /></button></div></article>)}</div>{!rows.length && <Empty title="Planning cart is empty" text="Use auto-prep to calculate exact upcoming event needs, or add a manual stock or rental line." action={<button onClick={autoPrep} className="staff-btn staff-btn-primary"><Sparkles size={16} /> Auto-prep now</button>} />}
    {editing && <RecordEditor title={editing === "new" ? "Add planning item" : `Edit ${editing.itemName}`} initial={editing === "new" ? { kind: "Stock", itemName: "", vendorId: data.vendors[0]?.id ?? 0, quantity: 1, unit: "kg", estimatedUnitCost: 0, targetDate: today(), notes: "" } : editing} fields={fields} onClose={() => setEditing(null)} onSave={async (values) => actions.save("planningItems", { ...values, vendorId: Number(values.vendorId) || null }, editing === "new" ? undefined : editing.id)} />}
  </section>;
}
