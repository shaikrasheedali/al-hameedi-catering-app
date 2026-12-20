"use client";

import { ArrowRight, CalendarDays, Check, ChevronLeft, Download, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useId, useState } from "react";
import type { CatalogDish } from "@/lib/catalog";
import type { MenuSelection } from "@/db/schema";
import { todayISO } from "@/lib/dates";
import { downloadMenuPdf } from "@/lib/pdf";
import { money, preciseMoney, whatsappLink } from "@/lib/pricing";

const categories = ["Starters", "Main Course", "Biryani & Rice", "Breads", "Desserts", "Beverages"];

type Success = { id: number; items: MenuSelection[]; total: number; perPlate: number };

export function MenuBuilder({ dishes, initialDishId }: { dishes: CatalogDish[]; initialDishId?: number }) {
  const idPrefix = useId();
  const fieldId = (key: string) => `${idPrefix}-${key}`;
  const [selected, setSelected] = useState<number[]>(initialDishId && dishes.some((d) => d.id === initialDishId) ? [initialDishId] : []);
  const [category, setCategory] = useState(() => dishes.find((d) => d.id === initialDishId)?.category ?? "Biryani & Rice");
  const [guests, setGuests] = useState(100);
  const [form, setForm] = useState({ name: "", phone: "", eventDate: todayISO(), eventType: "Wedding", location: "", message: "" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<Success | null>(null);
  const visible = dishes.filter((dish) => dish.category === category);
  const chosen = dishes.filter((dish) => selected.includes(dish.id));
  const perPlate = chosen.reduce((sum, dish) => sum + dish.price, 0);
  const total = perPlate * guests;
  const categoriesChosen = new Set(chosen.map((dish) => dish.category)).size;
  const toggle = (id: number) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async () => {
    setError("");
    if (!selected.length) return setError("Choose at least one dish for your menu.");
    if (form.name.trim().length < 2 || form.phone.replace(/\D/g, "").length < 10) return setError("Add your name and a valid 10-digit phone number.");
    if (!form.eventDate) return setError("Choose your event date.");
    setSubmitting(true);
    try {
      const response = await fetch("/api/enquiries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, guests, dishIds: selected }) });
      const result = await response.json() as { error?: string; enquiry?: { id: number }; menuItems?: MenuSelection[]; quote?: { total: number; perPlate: number } };
      if (!response.ok || !result.enquiry || !result.menuItems || !result.quote) throw new Error(result.error || "Could not place enquiry");
      const completed = { id: result.enquiry.id, items: result.menuItems, total: result.quote.total, perPlate: result.quote.perPlate };
      setSuccess(completed);
      downloadMenuPdf({ reference: completed.id, ...form, guests, items: completed.items, total: completed.total, perPlate: completed.perPlate });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Something went wrong"); }
    finally { setSubmitting(false); }
  };

  if (success) {
    return (
      <main className="public-container min-h-screen pb-20 pt-32 md:pt-40">
        <section className="mx-auto max-w-3xl rounded-[2rem] bg-[#dfe9cb] p-7 text-center md:p-14">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-[#181b15] text-[#c9ee65]"><Check size={30} /></span>
          <p className="eyebrow mt-7 text-[#5d6d49]">Enquiry AH-{success.id} received</p>
          <h1 className="mt-4 font-editorial text-5xl leading-none md:text-7xl">Your menu is<br /><em>ready to share.</em></h1>
          <p className="mx-auto mt-5 max-w-lg text-sm leading-7 text-[#5b6552]">Your PDF download has started. Our founder will call {form.phone} to confirm availability, service requirements and the final booking. Your date is not reserved until the advance is recorded.</p>
          <div className="mx-auto mt-7 grid max-w-lg grid-cols-3 gap-2 rounded-2xl bg-white/55 p-5">
            <div><p className="text-xs text-[#6e7667]">Guests</p><p className="font-editorial text-3xl">{guests}</p></div>
            <div><p className="text-xs text-[#6e7667]">Dishes</p><p className="font-editorial text-3xl">{success.items.length}</p></div>
            <div><p className="text-xs text-[#6e7667]">Food quote</p><p className="font-editorial text-3xl">{money(success.total)}</p></div>
          </div>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <button onClick={() => downloadMenuPdf({ reference: success.id, ...form, guests, items: success.items, total: success.total, perPlate: success.perPlate })} className="btn-dark"><Download size={16} /> Download PDF again</button>
            <a className="btn-primary" href={whatsappLink("919876543210", `Salaam Al-Hameedi Caterings, I placed custom menu enquiry AH-${success.id} for ${guests} guests on ${form.eventDate}. Food quote: ${money(success.total)}.`)} target="_blank" rel="noreferrer">Share on WhatsApp <ArrowRight size={16} /></a>
          </div>
          <button className="mt-6 text-xs font-bold underline" onClick={() => { setSuccess(null); setSelected([]); }}>Build another menu</button>
        </section>
      </main>
    );
  }

  return (
    <main className="overflow-x-clip pt-[5.4rem]">
      <section className="public-container py-12 md:py-16">
        <Link href="/menu" className="mb-8 inline-flex items-center gap-2 text-xs font-bold text-[#6d7467]"><ChevronLeft size={15} /> Back to full gallery</Link>
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,.55fr)] md:items-end">
          <div className="min-w-0">
            <p className="eyebrow text-[#68715e]">Interactive custom menu builder</p>
            <h1 className="mt-5 font-editorial text-6xl leading-[.88] md:text-8xl">Your dawat,<br /><em className="text-[#71894a]">your way.</em></h1>
          </div>
          <p className="min-w-0 text-sm leading-7 text-[#697063]">Tap dishes to compose your table, set your guests and date, then place the enquiry. Your branded menu PDF downloads immediately.</p>
        </div>
      </section>
      <div className="public-container grid items-start gap-8 pb-24 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <section className="min-w-0">
          <div className="no-scrollbar flex max-w-full gap-2 overflow-x-auto border-b border-[#181b151c] pb-4">
            {categories.map((item) => (
              <button key={item} type="button" onClick={() => setCategory(item)} aria-pressed={category === item} className={`min-h-11 shrink-0 rounded-full px-4 text-xs font-bold ${category === item ? "bg-[#181b15] text-white" : "bg-white/60"}`}>{item}</button>
            ))}
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {visible.map((dish) => {
              const active = selected.includes(dish.id);
              return (
                <button key={dish.id} type="button" onClick={() => toggle(dish.id)} aria-pressed={active} className={`group relative flex min-w-0 gap-4 overflow-hidden rounded-2xl border p-3 text-left transition-all ${active ? "border-[#5e7c39] bg-[#e8efd9] shadow-[0_8px_30px_#55753712]" : "border-[#181b1512] bg-[#fbfaf5] hover:-translate-y-1"}`}>
                  <span className="relative block h-28 w-24 shrink-0 overflow-hidden rounded-xl bg-[#dedbd0] sm:h-32 sm:w-28">{dish.imageUrl && <Image src={dish.imageUrl} alt="" fill sizes="112px" loading="eager" className="object-cover" />}</span>
                  <span className="min-w-0 flex-1 py-1">
                    <span className="font-editorial text-xl leading-[1.05]">{dish.name}</span>
                    <span className="mt-2 line-clamp-2 block text-xs leading-5 text-[#71776b]">{dish.description.replace(/<[^>]+>/g, "")}</span>
                    <span className="mt-3 block text-xs font-bold">{money(dish.price)} / plate</span>
                  </span>
                  <span className={`absolute bottom-3 right-3 grid h-9 w-9 place-items-center rounded-full ${active ? "bg-[#5e7c39] text-white" : "bg-[#181b15] text-white"}`}>{active ? <Check size={16} /> : <Plus size={16} />}</span>
                </button>
              );
            })}
          </div>
        </section>
        <aside className="staff-card sticky top-28 min-w-0 overflow-hidden !rounded-[1.6rem]">
          <div className="bg-[#181b15] p-5 text-white">
            <div className="flex items-center justify-between"><p className="eyebrow text-[#c9ee65]">Your menu</p><ShoppingBag size={19} /></div>
            <div className="mt-5 flex items-end justify-between">
              <div><p className="font-editorial text-5xl">{selected.length}</p><p className="text-xs text-white/55">dishes · {categoriesChosen} categories</p></div>
              <p className="font-editorial text-3xl">{money(total)}</p>
            </div>
          </div>
          <div className="max-h-56 overflow-auto p-4">
            {chosen.length ? chosen.map((dish) => (
              <div key={dish.id} className="flex items-center gap-3 border-b border-[#181b1510] py-2.5 last:border-0">
                <span className="relative block h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[#dedbd0]">{dish.imageUrl && <Image src={dish.imageUrl} alt="" fill sizes="40px" loading="eager" className="object-cover" />}</span>
                <div className="min-w-0 flex-1"><p className="truncate text-xs font-bold">{dish.name}</p><p className="text-[.65rem] text-[#7a8074]">{guests} × {preciseMoney(dish.price)}</p></div>
                <button type="button" onClick={() => toggle(dish.id)} aria-label={`Remove ${dish.name}`} className="grid h-9 w-9 place-items-center rounded-full text-[#a14d3d] hover:bg-red-50"><Trash2 size={14} /></button>
              </div>
            )) : <p className="py-8 text-center text-xs leading-5 text-[#767c70]">Your menu is empty.<br />Tap a dish to begin.</p>}
          </div>
          <div className="border-t border-[#181b1512] p-5">
            <label htmlFor={fieldId("guests")} className="field-label block">Guest count</label>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setGuests(Math.max(10, guests - 10))} className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#e8ebdf]" aria-label="Remove 10 guests"><Minus size={18} /></button>
              <input id={fieldId("guests")} name="guests" type="number" min={10} max={10000} step={10} value={guests} onChange={(e) => setGuests(Math.max(1, Number(e.target.value)))} className="field h-12 min-w-0 text-center font-editorial text-2xl" />
              <button type="button" onClick={() => setGuests(Math.min(10000, guests + 10))} className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#e8ebdf]" aria-label="Add 10 guests"><Plus size={18} /></button>
            </div>
            <p className="mt-2 text-right text-xs text-[#6e7568]">{preciseMoney(perPlate)} food / guest</p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={fieldId("name")} className="field-label block">Your name</label>
                <input id={fieldId("name")} name="name" autoComplete="name" className="field text-sm" value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="Full name" />
              </div>
              <div>
                <label htmlFor={fieldId("phone")} className="field-label block">Phone</label>
                <input id={fieldId("phone")} name="phone" autoComplete="tel" className="field text-sm" value={form.phone} onChange={(e) => update("phone", e.target.value)} placeholder="98765 43210" inputMode="tel" />
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={fieldId("eventDate")} className="field-label block">Event date</label>
                <input id={fieldId("eventDate")} name="eventDate" type="date" min={todayISO()} className="field text-sm" value={form.eventDate} onChange={(e) => update("eventDate", e.target.value)} />
              </div>
              <div>
                <label htmlFor={fieldId("eventType")} className="field-label block">Occasion</label>
                <select id={fieldId("eventType")} name="eventType" className="field text-sm" value={form.eventType} onChange={(e) => update("eventType", e.target.value)}>
                  {["Wedding", "Nikah", "Aqeeqah", "Birthday", "Corporate", "Family Dawat"].map((item) => <option key={item}>{item}</option>)}
                </select>
              </div>
            </div>
            <div className="mt-3">
              <label htmlFor={fieldId("location")} className="field-label block">Venue / area</label>
              <input id={fieldId("location")} name="location" className="field text-sm" value={form.location} onChange={(e) => update("location", e.target.value)} placeholder="Area or function hall" />
            </div>
            <div className="mt-3">
              <label htmlFor={fieldId("message")} className="field-label block">Dietary &amp; service notes</label>
              <textarea id={fieldId("message")} name="message" className="field min-h-20 text-sm" value={form.message} onChange={(e) => update("message", e.target.value)} placeholder="Less spicy, vegetarian counter, service time…" />
            </div>
            {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-xs leading-5 text-red-700">{error}</p>}
            <button type="button" onClick={submit} disabled={submitting} className="btn-dark mt-5 w-full disabled:opacity-60">{submitting ? "Saving your menu…" : "Place enquiry & download PDF"}{!submitting && <Download size={16} />}</button>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[.62rem] leading-4 text-[#7b8175]"><CalendarDays size={12} /> Enquiry only. Booking confirmed after founder call &amp; advance.</p>
          </div>
        </aside>
      </div>
    </main>
  );
}
