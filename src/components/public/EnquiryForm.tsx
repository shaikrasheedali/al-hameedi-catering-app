"use client";

import { ArrowRight, Check, MessageCircle } from "lucide-react";
import Image from "next/image";
import { useId, useState } from "react";
import type { CatalogPackage } from "@/lib/catalog";
import { todayISO } from "@/lib/dates";
import { money, packageQuote, whatsappLink } from "@/lib/pricing";

export function EnquiryForm({ pkg, initialGuests }: { pkg?: CatalogPackage; initialGuests?: number }) {
  const idPrefix = useId();
  const fieldId = (key: string) => `${idPrefix}-${key}`;
  const [form, setForm] = useState({ name: "", phone: "", eventDate: todayISO(), guests: initialGuests ?? pkg?.minPlates ?? 100, eventType: "Wedding", location: "", message: "" });
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [reference, setReference] = useState(0);
  const [error, setError] = useState("");
  const update = (key: keyof typeof form, value: string | number) => setForm((current) => ({ ...current, [key]: value }));
  const quote = pkg ? packageQuote(pkg, form.guests) : null;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError(""); setState("saving");
    try {
      const response = await fetch("/api/enquiries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, packageId: pkg?.id, dishIds: [] }) });
      const result = await response.json() as { error?: string; enquiry?: { id: number } };
      if (!response.ok || !result.enquiry) throw new Error(result.error || "Could not send enquiry");
      setReference(result.enquiry.id); setState("done");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Something went wrong"); setState("idle"); }
  };
  if (state === "done") {
    return (
      <div className="rounded-[2rem] bg-[#e1ebcf] p-8 text-center md:p-12">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-[#183c30] text-[#c9ee65]"><Check size={28} /></span>
        <p className="eyebrow mt-6">Enquiry AH-{reference}</p>
        <h2 className="mt-3 font-editorial text-5xl">Shukriya, {form.name.split(" ")[0]}.</h2>
        <p className="mx-auto mt-4 max-w-md text-sm leading-7 text-[#5e6854]">Your event details are safely in the founder’s enquiries inbox. Expect a call to discuss availability, portions and service logistics.</p>
        <a href={whatsappLink("919876543210", `Salaam, I just placed enquiry AH-${reference} for ${form.guests} guests on ${form.eventDate}.`)} target="_blank" rel="noreferrer" className="btn-dark mt-6"><MessageCircle size={17} /> Continue on WhatsApp</a>
        <button onClick={() => setState("idle")} className="mt-5 block w-full text-xs font-bold underline">Send another enquiry</button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="rounded-[2rem] bg-[#fbfaf5] p-6 shadow-[0_20px_70px_#28351c0c] md:p-9">
      {pkg && (
        <div className="mb-7 flex gap-4 rounded-2xl bg-[#e9eedf] p-4">
          <span className="relative block h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[#dfe6d2]">{pkg.imageUrl && <Image src={pkg.imageUrl} alt="" fill sizes="80px" loading="eager" className="object-cover" />}</span>
          <div className="min-w-0 flex-1"><p className="eyebrow text-[#68715e]">Selected package</p><p className="mt-1 font-editorial text-2xl">{pkg.name}</p><p className="text-xs text-[#68715e]">{pkg.dishes.length} dishes · {quote?.discount.toFixed(2)}% subsidy</p></div>
          <div className="text-right"><p className="text-[.6rem] uppercase text-[#68715e]">Quote</p><p className="font-editorial text-2xl">{money(quote?.total ?? 0)}</p></div>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={fieldId("name")} className="field-label block">Your name *</label>
          <input id={fieldId("name")} name="name" autoComplete="name" required minLength={2} className="field" value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="Full name" />
        </div>
        <div>
          <label htmlFor={fieldId("phone")} className="field-label block">Mobile number *</label>
          <input id={fieldId("phone")} name="phone" autoComplete="tel" required minLength={10} inputMode="tel" className="field" value={form.phone} onChange={(e) => update("phone", e.target.value)} placeholder="98765 43210" />
        </div>
        <div>
          <label htmlFor={fieldId("eventDate")} className="field-label block">Event date *</label>
          <input id={fieldId("eventDate")} name="eventDate" required type="date" min={todayISO()} className="field" value={form.eventDate} onChange={(e) => update("eventDate", e.target.value)} />
        </div>
        <div>
          <label htmlFor={fieldId("guests")} className="field-label block">Guests *</label>
          <input id={fieldId("guests")} name="guests" required type="number" min={1} max={10000} className="field" value={form.guests} onChange={(e) => update("guests", Number(e.target.value))} />
        </div>
        <div>
          <label htmlFor={fieldId("eventType")} className="field-label block">Occasion</label>
          <select id={fieldId("eventType")} name="eventType" className="field" value={form.eventType} onChange={(e) => update("eventType", e.target.value)}>
            {["Wedding", "Nikah", "Aqeeqah", "Birthday", "Corporate", "Family Dawat", "General Enquiry"].map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={fieldId("location")} className="field-label block">Venue / area</label>
          <input id={fieldId("location")} name="location" className="field" value={form.location} onChange={(e) => update("location", e.target.value)} placeholder="Function hall or area" />
        </div>
      </div>
      <div className="mt-4">
        <label htmlFor={fieldId("message")} className="field-label block">Tell us about your table</label>
        <textarea id={fieldId("message")} name="message" className="field min-h-32" value={form.message} onChange={(e) => update("message", e.target.value)} placeholder="Preferred dishes, dietary needs, service time, live counters, tentative budget…" />
      </div>
      {quote && <div className="mt-4 flex items-center justify-between rounded-xl border border-[#181b1512] p-4 text-xs"><span>{form.guests} plates × {money(quote.perPlate)}</span><strong className="text-green-800">Saving {money(quote.savings)}</strong></div>}
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <button disabled={state === "saving"} className="btn-dark mt-6 w-full">{state === "saving" ? "Sending securely…" : "Send my enquiry"}<ArrowRight size={17} /></button>
      <p className="mt-4 text-center text-[.65rem] leading-5 text-[#7b8175]">No spam. Your details are used only to respond to this catering request.</p>
    </form>
  );
}
