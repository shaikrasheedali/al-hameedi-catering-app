"use client";

import { Banknote, ChevronDown, FileDown, Landmark, MessageCircle, Pencil, Plus, ReceiptIndianRupee, Smartphone, Trash2 } from "lucide-react";
import { useState } from "react";
import type { StaffActions, StaffData } from "./types";
import { Empty, Heading, Progress, StatusPill, VoiceButton } from "./ui";
import { RecordEditor } from "./RecordEditor";
import { todayISO } from "@/lib/dates";
import { downloadInvoicePdf } from "@/lib/pdf";
import { money, whatsappLink } from "@/lib/pricing";

type EventRow = StaffData["events"][number];
type PaymentRow = StaffData["payments"][number];
const today = () => todayISO();
const paymentNotes = ["Booking advance", "Mid-event instalment", "Pre-event instalment", "Final settlement", "Other partial payment"];

export function BillingBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const [selected, setSelected] = useState<EventRow | null>(null);
  const [payment, setPayment] = useState<"new" | PaymentRow | null>(null);
  const billable = data.events.filter((event) => event.status !== "Cancelled");
  const due = billable.reduce((sum, event) => sum + event.balance, 0);
  const paid = billable.reduce((sum, event) => sum + event.paid, 0);
  const notes = payment && payment !== "new" && payment.note && !paymentNotes.includes(payment.note)
    ? [payment.note, ...paymentNotes]
    : paymentNotes;
  const fields = [
    { key: "eventId", label: "Event / client", type: "select" as const, required: true, options: billable.map((event) => ({ value: event.id, label: `${event.clientName} · ${event.eventDate}` })) },
    { key: "amount", label: "Amount received ₹", type: "number" as const, min: 1, required: true },
    { key: "paymentMode", label: "Payment mode", type: "select" as const, options: ["Cash", "UPI", "Bank Transfer"].map((value) => ({ value, label: value })) },
    { key: "paidAt", label: "Received date", type: "date" as const, required: true },
    { key: "note", label: "Payment stage / note", type: "select" as const, wide: true, options: [{ value: "", label: "No note" }, ...notes.map((value) => ({ value, label: value }))] },
  ];
  const newPayment = (): Record<string, unknown> => {
    const event = selected ?? billable[0];
    return {
      eventId: event?.id ?? 0,
      amount: event?.balance ?? 0,
      paymentMode: "UPI",
      paidAt: today(),
      note: event?.payments.length ? "Pre-event instalment" : "Booking advance",
    };
  };
  const syncPaymentEvent = (key: string, value: unknown): Record<string, unknown> | void => {
    if (key !== "eventId") return;
    const event = data.events.find((entry) => entry.id === Number(value));
    if (!event) return;
    return { amount: event.balance };
  };
  return (
    <section>
      <Heading
        eyebrow="Client billing & invoice studio"
        title="Paid. Due. Crystal clear."
        speech={`Total received ${money(paid)}. Total client balance due ${money(due)}.`}
        action={<button disabled={!billable.length} onClick={() => setPayment("new")} className="staff-btn staff-btn-primary"><Plus size={17} /> Log payment</button>}
      />
      <div className="mb-5 grid grid-cols-2 gap-3">
        <div className="staff-card bg-[#e6f2e7] p-5">
          <p className="text-[.64rem] font-bold uppercase tracking-wide text-green-800">Received across events</p>
          <div className="mt-2 flex flex-wrap items-center gap-2"><p className="min-w-0 break-words font-editorial text-3xl text-green-900">{money(paid)}</p><VoiceButton text={`Received ${money(paid)}`} /></div>
        </div>
        <div className="staff-card bg-[#fff0e8] p-5">
          <p className="text-[.64rem] font-bold uppercase tracking-wide text-red-800">Balance to collect</p>
          <div className="mt-2 flex flex-wrap items-center gap-2"><p className="min-w-0 break-words font-editorial text-3xl text-red-900">{money(due)}</p><VoiceButton text={`Balance due ${money(due)}`} /></div>
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {billable.map((event) => (
          <article key={event.id} className="staff-card p-4 md:p-5">
            <div className="flex items-start gap-3">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#e7eee3] text-[#3b624f]"><ReceiptIndianRupee size={22} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-editorial text-2xl">{event.clientName}</h2>
                  <StatusPill value={event.balance <= 0 ? "green" : event.paid > 0 ? "amber" : "red"} label={event.balance <= 0 ? "Settled" : event.paid > 0 ? "Part paid" : "Unpaid"} />
                </div>
                <p className="mt-1 text-xs text-[#7b867e]">{event.eventDate} · {money(event.totalQuote)} quote</p>
              </div>
              <VoiceButton text={`${event.clientName}. Quote ${money(event.totalQuote)}. Paid ${money(event.paid)}. Balance ${money(event.balance)}.`} />
            </div>
            <div className="mt-5">
              <div className="mb-2 flex justify-between text-xs"><span className="font-bold text-green-700">{money(event.paid)} paid</span><span className="font-bold text-red-700">{money(event.balance)} due</span></div>
              <Progress paid={event.paid} total={event.totalQuote} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button onClick={() => { setSelected(event); setPayment("new"); }} className="staff-btn staff-btn-primary !px-3"><Plus size={15} /> Payment</button>
              <button onClick={() => downloadInvoicePdf(event)} className="staff-btn staff-btn-soft !px-3"><FileDown size={15} /> Invoice</button>
              <a href={whatsappLink(event.phone, `Salaam ${event.clientName}, your Al-Hameedi invoice AH-INV-${String(event.id).padStart(5, "0")}: quote ${money(event.totalQuote)}, paid ${money(event.paid)}, balance ${money(event.balance)}. Please reply if you need the PDF again.`)} target="_blank" rel="noreferrer" className="staff-btn staff-btn-soft !px-3"><MessageCircle size={15} /> Share</a>
              <button onClick={() => setSelected(selected?.id === event.id ? null : event)} className="staff-btn staff-btn-soft !px-3">History <ChevronDown className={selected?.id === event.id ? "rotate-180" : ""} size={15} /></button>
            </div>
            {selected?.id === event.id && !payment && (
              <div className="mt-4 border-t border-[#e0e6dd] pt-4">
                <p className="staff-label">Every instalment</p>
                {event.payments.length ? (
                  <div className="space-y-2">
                    {event.payments.map((item) => {
                      const Icon = item.paymentMode === "Cash" ? Banknote : item.paymentMode === "UPI" ? Smartphone : Landmark;
                      return (
                        <div key={item.id} className="flex items-center gap-3 rounded-xl bg-[#f2f5ef] p-3">
                          <Icon size={17} className="text-[#587365]" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold">{item.note || "Payment"}</p>
                            <p className="text-[.62rem] text-[#7c877e]">{item.paidAt} · {item.paymentMode}</p>
                          </div>
                          <p className="font-editorial text-xl text-green-700">+{money(item.amount)}</p>
                          <button onClick={() => setPayment(item)} className="grid h-9 w-9 place-items-center rounded-full bg-white text-[#365d4c]" aria-label={`Edit payment of ${money(item.amount)} from ${event.clientName}`}><Pencil size={14} /></button>
                          <button onClick={() => actions.destroy("payments", item.id, `${money(item.amount)} payment from ${event.clientName}`)} className="grid h-9 w-9 place-items-center rounded-full text-red-600 hover:bg-red-50" aria-label={`Delete payment of ${money(item.amount)} from ${event.clientName}`}><Trash2 size={14} /></button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="rounded-xl bg-[#f6f7f3] p-4 text-center text-xs text-[#7b867e]">No payments logged yet.</p>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
      {!billable.length && <Empty title="No billable events" text="Convert an enquiry into an event to begin tracking payments." />}
      {payment && (
        <RecordEditor
          title={payment === "new" ? "Log partial client payment" : `Edit payment from ${data.events.find((event) => event.id === payment.eventId)?.clientName ?? "event"}`}
          initial={payment === "new" ? newPayment() : payment}
          fields={fields}
          onFieldChange={syncPaymentEvent}
          onClose={() => setPayment(null)}
          onSave={async (values) => actions.save("payments", values, payment === "new" ? undefined : payment.id)}
        />
      )}
    </section>
  );
}
