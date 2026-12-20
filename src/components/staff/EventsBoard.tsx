"use client";

import { CalendarDays, Check, CheckCircle2, ChevronDown, Circle, Clock3, FileDown, MapPin, MessageCircle, Pencil, Phone, Plus, RotateCcw, Trash2, UsersRound, UtensilsCrossed } from "lucide-react";
import { useState } from "react";
import type { StaffActions, StaffData } from "./types";
import { Empty, Heading, MarginGauge, Progress, StatusPill, VoiceButton } from "./ui";
import { RecordEditor } from "./RecordEditor";
import { todayISO } from "@/lib/dates";
import { downloadInvoicePdf } from "@/lib/pdf";
import { money, phoneLink, whatsappLink } from "@/lib/pricing";

type EventRow = StaffData["events"][number];
const today = () => todayISO();
const eventFields = [
  { key: "clientName", label: "Client name", required: true }, { key: "phone", label: "Phone", type: "tel" as const, required: true },
  { key: "eventDate", label: "Event date", type: "date" as const, required: true }, { key: "deliveryTime", label: "Delivery / service time", type: "time" as const, required: true },
  { key: "guests", label: "Guest plates", type: "number" as const, min: 1, required: true }, { key: "totalQuote", label: "Total quote ₹", type: "number" as const, min: 0, required: true },
  { key: "eventType", label: "Occasion", type: "select" as const, options: ["Wedding", "Nikah", "Aqeeqah", "Birthday", "Corporate", "Family Dawat", "Tasting"].map((value) => ({ value, label: value })) },
  { key: "status", label: "Event status", type: "select" as const, options: ["Confirmed", "Tentative", "Completed", "Cancelled"].map((value) => ({ value, label: value })) },
  { key: "location", label: "Venue & location", wide: true, required: true }, { key: "notes", label: "Service notes", type: "textarea" as const, wide: true },
];

function EventCard({ event, actions, live, onEdit }: { event: EventRow; actions: StaffActions; live: boolean; onEdit: (event: EventRow) => void }) {
  const [expanded, setExpanded] = useState(live);
  const [busy, setBusy] = useState("");
  const days = Math.ceil((new Date(`${event.eventDate}T12:00:00`).getTime() - new Date(`${today()}T12:00:00`).getTime()) / 86400000);
  const done = event.prepChecklist.filter((item) => item.done).length;
  const toggleCheck = async (checkId: string) => {
    setBusy(checkId);
    await actions.save("events", { prepChecklist: event.prepChecklist.map((item) => item.id === checkId ? { ...item, done: !item.done } : item) }, event.id);
    setBusy("");
  };
  return <article className={`staff-card overflow-hidden ${live ? event.balance > 0 ? "border-l-4 !border-l-red-400" : "border-l-4 !border-l-green-500" : ""}`}>
    <div className="p-4 md:p-5"><div className="flex items-start gap-3"><div className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${live ? "bg-[#173f35] text-[#c9ee65]" : "bg-[#e8eee4] text-[#365d4d]"}`}><UtensilsCrossed size={22} /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-editorial text-2xl leading-tight">{event.clientName}</h3><StatusPill value={event.status === "Confirmed" ? "green" : event.status === "Tentative" ? "amber" : event.status === "Cancelled" ? "red" : "blue"} label={event.status} />{!live && days >= 0 && <StatusPill value={days <= 3 ? "amber" : "blue"} label={days === 0 ? "Today" : `${days} days left`} />}</div><p className="mt-1 text-xs text-[#768178]">{event.eventType} · AH-EVT-{String(event.id).padStart(4, "0")}</p></div><VoiceButton text={`${event.clientName}. ${event.guests} guests at ${event.deliveryTime}. ${event.location}. Balance due ${money(event.balance)}.`} /></div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-xs md:grid-cols-4"><p className="flex items-center gap-2 rounded-xl bg-[#f2f5ef] p-3"><Clock3 size={15} className="text-[#5d7669]" /><span><strong className="block">{event.deliveryTime}</strong><span className="text-[.6rem] text-[#7c877e]">{event.eventDate}</span></span></p><p className="flex items-center gap-2 rounded-xl bg-[#f2f5ef] p-3"><UsersRound size={15} className="text-[#5d7669]" /><span><strong className="block">{event.guests} plates</strong><span className="text-[.6rem] text-[#7c877e]">{event.menuItems.length} dishes</span></span></p><p className="col-span-2 flex items-center gap-2 rounded-xl bg-[#f2f5ef] p-3"><MapPin size={15} className="shrink-0 text-[#5d7669]" /><span className="truncate">{event.location}</span></p></div>
      <div className="mt-4 grid grid-cols-2 gap-4"><div><div className="mb-2 flex justify-between text-xs"><span className="font-bold text-green-700">Paid {money(event.paid)}</span><span className="font-bold text-red-700">Due {money(event.balance)}</span></div><Progress paid={event.paid} total={event.totalQuote} /></div><MarginGauge margin={event.margin} compact /></div>
      <div className="mt-4 flex flex-wrap gap-2"><a href={phoneLink(event.phone)} className="staff-btn staff-btn-soft !min-h-11 !px-3" aria-label={`Call ${event.clientName}`}><Phone size={16} /> Call</a><a href={whatsappLink(event.phone, `Salaam ${event.clientName}, regarding your Al-Hameedi event on ${event.eventDate}: total ${money(event.totalQuote)}, received ${money(event.paid)}, balance ${money(event.balance)}.`)} target="_blank" rel="noreferrer" className="staff-btn staff-btn-soft !min-h-11 !px-3"><MessageCircle size={16} /> WhatsApp</a><button onClick={() => downloadInvoicePdf(event)} className="staff-btn staff-btn-soft !min-h-11 !px-3"><FileDown size={16} /> Invoice</button><button onClick={() => setExpanded(!expanded)} className="staff-btn staff-btn-soft !min-h-11 !px-3">{expanded ? "Hide prep" : "Open prep"}<ChevronDown className={`transition-transform ${expanded ? "rotate-180" : ""}`} size={16} /></button><button onClick={() => onEdit(event)} className="staff-btn staff-btn-soft !min-h-11 !px-3" aria-label={`Edit ${event.clientName}`}><Pencil size={16} /> Edit</button><button onClick={() => actions.destroy("events", event.id, event.clientName)} className="staff-btn staff-btn-danger !min-h-11 !px-3" aria-label={`Delete ${event.clientName}`}><Trash2 size={16} /> Delete</button></div>
    </div>
    {expanded && <div className="border-t border-[#e1e6df] bg-[#f7f9f4] p-4 md:p-5"><div className="grid gap-5 md:grid-cols-2"><div><div className="flex items-center justify-between"><p className="text-xs font-extrabold uppercase tracking-wide text-[#64746a]">Prep checklist</p><span className="text-xs font-bold">{done}/{event.prepChecklist.length} done</span></div><div className="mt-3 space-y-2">{event.prepChecklist.map((item) => <button disabled={busy === item.id} onClick={() => toggleCheck(item.id)} key={item.id} className={`flex min-h-12 w-full items-center gap-3 rounded-xl border p-3 text-left text-xs font-semibold ${item.done ? "border-green-200 bg-green-50 text-green-800" : "border-[#dfe5dc] bg-white"}`}>{item.done ? <CheckCircle2 size={18} /> : <Circle size={18} />}{item.label}<span className="ml-auto">{item.done ? "Done" : "Tap when done"}</span></button>)}{!event.prepChecklist.length && <p className="text-xs text-[#7a857d]">No prep tasks added.</p>}</div></div><div><p className="text-xs font-extrabold uppercase tracking-wide text-[#64746a]">Equipment & return tracker</p><div className="mt-3 space-y-2">{event.equipment.map((item) => { const late = !item.returned && item.returnDate < today(); return <button key={item.id} onClick={() => actions.save("eventEquipment", { returned: !item.returned }, item.id)} className={`flex min-h-12 w-full items-center gap-2 rounded-xl border p-3 text-left text-xs ${item.returned ? "border-green-200 bg-green-50" : late ? "border-red-200 bg-red-50" : "border-[#dfe5dc] bg-white"}`}><RotateCcw size={16} /><span className="flex-1 font-semibold">{item.quantity} × {item.name}</span><StatusPill value={item.returned ? "green" : late ? "red" : "amber"} label={item.returned ? "Returned" : `Return ${item.returnDate}`} /></button>; })}{!event.equipment.length && <p className="text-xs text-[#7a857d]">No rental items linked.</p>}</div></div></div>{event.notes && <p className="mt-4 rounded-xl bg-[#fff5d9] p-3 text-xs leading-5 text-[#786332]"><strong>Founder note:</strong> {event.notes}</p>}<div className="mt-4 flex flex-wrap gap-2">{event.menuItems.map((item) => <span key={`${item.dishId}-${item.name}`} className="rounded-full bg-white px-3 py-1.5 text-[.62rem] text-[#637068]">{item.name}</span>)}</div></div>}
  </article>;
}

export function EventsBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const [editing, setEditing] = useState<EventRow | "new" | null>(null);
  const live = data.events.filter((event) => event.eventDate === today() && event.status !== "Cancelled");
  const upcoming = data.events.filter((event) => event.eventDate > today() && event.status !== "Completed" && event.status !== "Cancelled");
  const past = data.events.filter((event) => event.eventDate < today() || event.status === "Completed");
  const [showPast, setShowPast] = useState(false);
  const initial = editing === "new" ? { clientName: "", phone: "", eventDate: today(), deliveryTime: "19:00", location: "", guests: 100, eventType: "Family Dawat", status: "Confirmed", totalQuote: 0, notes: "" } : editing ? editing : null;
  const editingId = editing && editing !== "new" ? editing.id : undefined;
  return <section><Heading eyebrow="Event command boards" title="Every dawat, on time." speech={`${live.length} events today and ${upcoming.length} upcoming events.`} action={<button onClick={() => setEditing("new")} className="staff-btn staff-btn-primary"><Plus size={17} /> New event</button>} />
    <div className="mb-4 flex items-center gap-3"><span className="relative flex h-3 w-3"><span className="absolute h-full w-full animate-ping rounded-full bg-red-400 opacity-50" /><span className="h-3 w-3 rounded-full bg-red-500" /></span><div><h2 className="font-editorial text-2xl">Today’s Events</h2><p className="text-xs text-[#7a857d]">Live dispatch, service and collection</p></div></div>
    <div className="grid gap-4 xl:grid-cols-2">{live.map((event) => <EventCard key={event.id} event={event} actions={actions} live onEdit={setEditing} />)}</div>{!live.length && <Empty title="No events today" text="Today’s board is clear. Upcoming events remain separate below." />}
    <div className="mb-4 mt-10 flex items-center gap-3"><CalendarDays className="text-[#4d755f]" /><div><h2 className="font-editorial text-2xl">Upcoming Events</h2><p className="text-xs text-[#7a857d]">Chronological planning and countdowns</p></div></div><div className="grid gap-4 xl:grid-cols-2">{upcoming.map((event) => <EventCard key={event.id} event={event} actions={actions} live={false} onEdit={setEditing} />)}</div>{!upcoming.length && <Empty title="No upcoming events" text="Convert a new enquiry or create an event to begin planning." />}
    <button onClick={() => setShowPast(!showPast)} className="staff-btn staff-btn-soft mt-6 w-full">{showPast ? "Hide" : "Show"} completed & past events ({past.length})<ChevronDown className={showPast ? "rotate-180" : ""} size={16} /></button>{showPast && <div className="mt-4 grid gap-4 xl:grid-cols-2">{past.map((event) => <EventCard key={event.id} event={event} actions={actions} live={false} onEdit={setEditing} />)}</div>}
    {initial && <RecordEditor title={editing === "new" ? "Create event" : `Edit ${initial.clientName}`} initial={initial} fields={eventFields} onClose={() => setEditing(null)} onSave={async (values) => actions.save("events", values, editingId)} />}
  </section>;
}
