"use client";

import { ArrowRight, CalendarDays, Check, MapPin, MessageCircle, Phone, Trash2, UsersRound } from "lucide-react";
import { useState } from "react";
import type { StaffActions, StaffData } from "./types";
import { Empty, Heading, StatusPill, VoiceButton } from "./ui";
import { money, phoneLink, whatsappLink } from "@/lib/pricing";

export function EnquiriesBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const [filter, setFilter] = useState<"New" | "Converted" | "All">("New");
  const [busy, setBusy] = useState<number | null>(null);
  const rows = data.enquiries.filter((item) => filter === "All" || item.status === filter);
  const convert = async (id: number) => {
    setBusy(id);
    try {
      const response = await fetch("/api/staff/convert-enquiry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enquiryId: id }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Conversion failed");
      await actions.reload(); actions.notify("Enquiry converted to a confirmed event");
    } catch (cause) { actions.notify(cause instanceof Error ? cause.message : "Conversion failed"); }
    finally { setBusy(null); }
  };
  return <section><Heading eyebrow="Zero-clutter inbox" title="Enquiries into action." speech={`${data.enquiries.filter((item) => item.status === "New").length} new enquiries waiting for action.`} action={<div className="flex rounded-xl bg-[#e5ebe2] p-1" role="group" aria-label="Filter enquiries"> {(["New", "Converted", "All"] as const).map((item) => <button key={item} onClick={() => setFilter(item)} aria-pressed={filter === item} className={`min-h-10 rounded-lg px-3 text-xs font-bold ${filter === item ? "bg-white shadow-sm" : "text-[#748078]"}`}>{item}</button>)}</div>} />
    <div className="grid gap-4 xl:grid-cols-2">{rows.map((enquiry) => <article key={enquiry.id} className="staff-card p-4 md:p-5"><div className="flex items-start gap-3"><span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl font-editorial text-2xl ${enquiry.status === "New" ? "bg-[#e5eed9] text-[#426337]" : "bg-[#e3f4e8] text-green-700"}`}>{enquiry.name.charAt(0)}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="font-editorial text-2xl">{enquiry.name}</h2><StatusPill value={enquiry.status === "New" ? "amber" : "green"} label={enquiry.status} /></div><p className="mt-1 text-xs text-[#7a857d]">Enquiry AH-{enquiry.id} · {enquiry.eventType}</p></div><VoiceButton text={`${enquiry.name}. ${enquiry.guests} guests on ${enquiry.eventDate} at ${enquiry.location || "venue not set"}. Quote ${money(enquiry.quotedTotal)}.`} /></div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center"><div className="rounded-xl bg-[#f2f5ef] p-3"><CalendarDays className="mx-auto mb-1 text-[#63776b]" size={16} /><p className="text-xs font-bold">{enquiry.eventDate}</p></div><div className="rounded-xl bg-[#f2f5ef] p-3"><UsersRound className="mx-auto mb-1 text-[#63776b]" size={16} /><p className="text-xs font-bold">{enquiry.guests} plates</p></div><div className="rounded-xl bg-[#f2f5ef] p-3"><p className="mb-1 text-[.55rem] font-bold uppercase text-[#7b867d]">Quote</p><p className="font-editorial text-lg">{money(enquiry.quotedTotal)}</p></div></div>
      <p className="mt-3 flex items-center gap-2 text-xs text-[#6f7b72]"><MapPin size={14} />{enquiry.location || "Venue to be confirmed"}</p>
      {enquiry.packageName && <p className="mt-3 rounded-xl bg-[#e9efdf] p-3 text-xs font-bold text-[#49613f]">Package: {enquiry.packageName} · {money(enquiry.perPlate)} / guest</p>}
      {enquiry.menuItems.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{enquiry.menuItems.map((item) => <span key={item.dishId} className="rounded-full bg-[#f1f3ed] px-2.5 py-1 text-[.6rem] text-[#68746b]">{item.name}</span>)}</div>}
      {enquiry.message && <p className="mt-3 line-clamp-3 rounded-xl border-l-2 border-[#d8b96d] bg-[#fff8e8] p-3 text-xs leading-5 text-[#756843]">{enquiry.message}</p>}
      <div className="mt-4 grid grid-cols-[1fr_auto_auto_auto] gap-2">{enquiry.status === "New" ? <button disabled={busy === enquiry.id} onClick={() => convert(enquiry.id)} className="staff-btn staff-btn-primary"><Check size={16} />{busy === enquiry.id ? "Converting…" : "Convert to Event"}<ArrowRight size={15} /></button> : <button onClick={() => actions.openModule("events")} className="staff-btn staff-btn-soft"><Check size={16} /> View converted event</button>}<a href={phoneLink(enquiry.phone)} className="staff-btn staff-btn-soft !px-3" aria-label={`Call ${enquiry.name}`}><Phone size={17} /></a><a href={whatsappLink(enquiry.phone, `Salaam ${enquiry.name}, thank you for your Al-Hameedi Caterings enquiry AH-${enquiry.id} for ${enquiry.guests} guests on ${enquiry.eventDate}.`)} target="_blank" rel="noreferrer" className="staff-btn staff-btn-soft !px-3" aria-label={`WhatsApp ${enquiry.name}`}><MessageCircle size={17} /></a><button onClick={() => actions.destroy("enquiries", enquiry.id, `Enquiry from ${enquiry.name}`)} className="staff-btn staff-btn-danger !px-3" aria-label={`Delete enquiry from ${enquiry.name}`}><Trash2 size={17} /></button></div>
    </article>)}</div>{!rows.length && <Empty title={`No ${filter.toLowerCase()} enquiries`} text={filter === "New" ? "The inbox is clear. New custom menus and website enquiries will appear here." : "Choose another filter to see enquiry history."} />}
  </section>;
}
