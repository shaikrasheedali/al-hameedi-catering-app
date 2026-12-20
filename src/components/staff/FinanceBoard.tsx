"use client";

import { ArcElement, BarElement, CategoryScale, Chart as ChartJS, Filler, Legend, LinearScale, LineElement, PointElement, Tooltip } from "chart.js";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Banknote, CalendarClock, IndianRupee, Landmark, Smartphone, TriangleAlert, WalletCards } from "lucide-react";
import { Bar, Doughnut, Line } from "react-chartjs-2";
import { useMemo, useState } from "react";
import type { StaffData } from "./types";
import { Heading, MarginGauge, StatusPill, VoiceButton } from "./ui";
import { toDateISO } from "@/lib/dates";
import { money } from "@/lib/pricing";

ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, ArcElement, Tooltip, Legend, Filler);
const categories = ["Raw Materials", "Tent & Equipment Rentals", "Staff Payroll", "Utilities/Overhead", "Transport"];
const colors = ["#548b60", "#cf8c45", "#4b6f96", "#947a9e", "#cc6653"];
type Range = "Daily" | "Weekly" | "Monthly";
const iso = (date: Date) => toDateISO(date);

function buckets(range: Range) {
  const result: { key: string; label: string; start: string; end: string }[] = [];
  const now = new Date(); now.setHours(12, 0, 0, 0);
  const count = range === "Daily" ? 7 : range === "Weekly" ? 8 : 6;
  for (let index = count - 1; index >= 0; index--) {
    const start = new Date(now);
    if (range === "Daily") start.setDate(now.getDate() - index);
    if (range === "Weekly") { const day = (now.getDay() + 6) % 7; start.setDate(now.getDate() - day - index * 7); }
    if (range === "Monthly") start.setMonth(now.getMonth() - index, 1);
    const end = new Date(start);
    if (range === "Daily") end.setDate(start.getDate() + 1);
    if (range === "Weekly") end.setDate(start.getDate() + 7);
    if (range === "Monthly") end.setMonth(start.getMonth() + 1);
    result.push({ key: iso(start), start: iso(start), end: iso(end), label: range === "Daily" ? start.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" }) : range === "Weekly" ? start.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : start.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }) });
  }
  return result;
}

export function FinanceBoard({ data, overview = false }: { data: StaffData; overview?: boolean }) {
  const [range, setRange] = useState<Range>("Daily");
  const computed = useMemo(() => {
    const ranges = buckets(range);
    const income = ranges.map((bucket) => data.payments.filter((p) => p.paidAt >= bucket.start && p.paidAt < bucket.end).reduce((sum, p) => sum + p.amount, 0));
    const outgoing = ranges.map((bucket) => data.expenses.filter((e) => e.expenseDate >= bucket.start && e.expenseDate < bucket.end).reduce((sum, e) => sum + e.amount, 0));
    const net = income.map((value, index) => value - outgoing[index]);
    const start = ranges[0].start;
    const periodExpenses = data.expenses.filter((expense) => expense.expenseDate >= start);
    const periodPayments = data.payments.filter((payment) => payment.paidAt >= start);
    const categoryData = categories.map((category) => periodExpenses.filter((expense) => expense.category === category).reduce((sum, expense) => sum + expense.amount, 0));
    const stacked = categories.map((category, index) => ({ label: category, data: ranges.map((bucket) => data.expenses.filter((e) => e.category === category && e.expenseDate >= bucket.start && e.expenseDate < bucket.end).reduce((sum, e) => sum + e.amount, 0)), backgroundColor: colors[index], borderRadius: 3 }));
    const modes = ["Cash", "UPI", "Bank Transfer"].map((mode) => ({ mode, inflow: periodPayments.filter((p) => p.paymentMode === mode).reduce((sum, p) => sum + p.amount, 0), outflow: periodExpenses.filter((e) => e.paymentMode === mode).reduce((sum, e) => sum + e.amount, 0) }));
    return { ranges, income, outgoing, net, categoryData, stacked, modes, totalIn: income.reduce((a, b) => a + b, 0), totalOut: outgoing.reduce((a, b) => a + b, 0) };
  }, [data, range]);
  const profit = computed.totalIn - computed.totalOut;
  const margin = computed.totalIn ? profit / computed.totalIn * 100 : 0;
  const options = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (context: { dataset: { label?: string }; parsed: { y?: number | null } }) => `${context.dataset.label ? `${context.dataset.label}: ` : ""}${money(context.parsed.y ?? 0)}` } } }, scales: { x: { grid: { display: false }, ticks: { color: "#7a857c", font: { size: 10 } } }, y: { grid: { color: "#e8ece5" }, ticks: { color: "#7a857c", font: { size: 10 }, callback: (value: string | number) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount === 0) return "₹0";
  return Math.abs(amount) >= 1000 ? `₹${Number((amount / 1000).toPrecision(3))}k` : `₹${Number(amount.toPrecision(3))}`;
} } } } };
  return <section>
    <Heading eyebrow="Money command center" title="Know every rupee." speech={`Total money in ${money(computed.totalIn)}. Money out ${money(computed.totalOut)}. Net ${profit >= 0 ? "profit" : "loss"} ${money(Math.abs(profit))}.`} action={<div className="flex rounded-xl bg-[#e5ebe2] p-1" role="group" aria-label="Cash flow period"> {(["Daily", "Weekly", "Monthly"] as Range[]).map((item) => <button key={item} onClick={() => setRange(item)} aria-pressed={range === item} className={`min-h-10 rounded-lg px-3 text-xs font-bold ${range === item ? "bg-white text-[#173f35] shadow-sm" : "text-[#748078]"}`}>{item}</button>)}</div>} />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[{ label: "Money in", value: computed.totalIn, icon: ArrowDownLeft, color: "bg-[#e3f4e8] text-[#237141]" }, { label: "Money out", value: computed.totalOut, icon: ArrowUpRight, color: "bg-[#ffebe7] text-[#af3e2c]" }, { label: profit >= 0 ? "Net profit" : "Net loss", value: Math.abs(profit), icon: IndianRupee, color: "bg-[#e6effa] text-[#326393]" }, { label: "Vendor dues", value: data.purchases.reduce((sum, p) => sum + p.pending, 0), icon: CalendarClock, color: "bg-[#fff2d5] text-[#946215]" }].map((stat) => <div key={stat.label} className="staff-card p-4 md:p-5"><div className="flex items-start justify-between"><span className={`grid h-10 w-10 place-items-center rounded-xl ${stat.color}`}><stat.icon size={19} /></span><VoiceButton text={`${stat.label}: ${money(stat.value)}`} /></div><p className="mt-5 font-editorial text-2xl text-[#173f35] md:text-3xl">{money(stat.value)}</p><p className="mt-1 text-[.66rem] font-bold uppercase tracking-wide text-[#7a857d]">{stat.label}</p></div>)}
    </div>
    <div className="mt-4 grid gap-4 xl:grid-cols-[1.5fr_.8fr]">
      <div className="staff-card p-4 md:p-6"><div className="flex items-center justify-between"><div><h2 className="font-editorial text-2xl">Cash flow</h2><p className="mt-1 text-xs text-[#7b867e]">Received payments vs. paid expenses</p></div><StatusPill value={margin >= 35 ? "green" : margin >= 18 ? "amber" : "red"} label={`${margin.toFixed(0)}% margin`} /></div><div className="mt-5 h-64 md:h-72"><Bar options={options} data={{ labels: computed.ranges.map((b) => b.label), datasets: [{ label: "Money in", data: computed.income, backgroundColor: "#4e9a68", borderRadius: 6 }, { label: "Money out", data: computed.outgoing, backgroundColor: "#df7a67", borderRadius: 6 }] }} /></div></div>
      <div className="staff-card p-4 md:p-6"><h2 className="font-editorial text-2xl">Net position</h2><p className="mt-1 text-xs text-[#7b867e]">Blue below zero means a loss period</p><div className="mt-5 h-52"><Line options={options} data={{ labels: computed.ranges.map((b) => b.label), datasets: [{ label: "Net profit", data: computed.net, borderColor: "#477aa7", backgroundColor: "#477aa722", fill: true, tension: .38, pointRadius: 3, pointBackgroundColor: "#477aa7" }] }} /></div><MarginGauge margin={margin} /></div>
    </div>
    {!overview && <>
      <div className="mt-4 grid gap-4 lg:grid-cols-2"><div className="staff-card p-4 md:p-6"><h2 className="font-editorial text-2xl">Where money went</h2><p className="text-xs text-[#7b867e]">Every paid expense by category</p><div className="mx-auto mt-4 h-64 max-w-sm"><Doughnut options={{ responsive: true, maintainAspectRatio: false, cutout: "64%", plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 10 }, padding: 12 } } } }} data={{ labels: categories, datasets: [{ data: computed.categoryData, backgroundColor: colors, borderWidth: 2, borderColor: "#fff" }] }} /></div></div><div className="staff-card p-4 md:p-6"><h2 className="font-editorial text-2xl">Payment mode ledger</h2><p className="text-xs text-[#7b867e]">Inflow less outflow in this period</p><div className="mt-5 space-y-3">{computed.modes.map((item) => { const Icon = item.mode === "Cash" ? Banknote : item.mode === "UPI" ? Smartphone : Landmark; return <div key={item.mode} className="rounded-2xl bg-[#f2f5ef] p-4"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-white text-[#365e4e]"><Icon size={20} /></span><div className="flex-1"><p className="text-sm font-bold">{item.mode}</p><p className="text-[.65rem] text-[#7b867e]">In {money(item.inflow)} · Out {money(item.outflow)}</p></div><div className="text-right"><p className={`font-editorial text-xl ${item.inflow - item.outflow >= 0 ? "text-green-700" : "text-red-700"}`}>{money(item.inflow - item.outflow)}</p><p className="text-[.58rem] uppercase text-[#7b867e]">Net balance</p></div></div></div>; })}</div></div></div>
      <div className="staff-card mt-4 p-4 md:p-6"><h2 className="font-editorial text-2xl">Categorized spend over time</h2><div className="mt-5 h-72"><Bar options={{ ...options, plugins: { ...options.plugins, legend: { display: true, position: "bottom" as const, labels: { boxWidth: 10, font: { size: 9 } } } }, scales: { x: { ...options.scales.x, stacked: true }, y: { ...options.scales.y, stacked: true } } }} data={{ labels: computed.ranges.map((b) => b.label), datasets: computed.stacked }} /></div></div>
    </>}
    {overview && <button onClick={() => window.dispatchEvent(new CustomEvent("staff-module", { detail: "finance" }))} className="staff-btn staff-btn-soft mt-4 w-full">Open full money center <ArrowRight size={16} /></button>}
  </section>;
}

export function OverviewBoard({ data, openModule }: { data: StaffData; openModule: (module: string) => void }) {
  const today = iso(new Date());
  const todayEvents = data.events.filter((event) => event.eventDate === today);
  const dueToday = data.events.filter((event) => event.eventDate >= today).reduce((sum, event) => sum + event.balance, 0);
  const newEnquiries = data.enquiries.filter((item) => item.status === "New").length;
  const returns = data.events.flatMap((event) => event.equipment.filter((item) => !item.returned && item.returnDate <= today));
  return <div className="space-y-6"><section><div className="mb-5 flex items-end justify-between"><div><p className="text-[.64rem] font-extrabold uppercase tracking-[.12em] text-[#77837a]">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</p><h1 className="mt-1 font-editorial text-4xl text-[#173f35]">Salaam, {data.session.name.split(" ")[0]}.</h1></div><VoiceButton text={`You have ${todayEvents.length} events today, ${newEnquiries} new enquiries, and ${money(dueToday)} upcoming client balance.`} /></div><div className="grid grid-cols-3 gap-3">{[{ label: "Today", value: todayEvents.length, icon: CalendarClock, module: "events", color: "bg-[#fff0e4] text-[#a45d25]" }, { label: "New enquiries", value: newEnquiries, icon: WalletCards, module: "enquiries", color: "bg-[#e6effa] text-[#326393]" }, { label: "Late returns", value: returns.length, icon: TriangleAlert, module: "equipment", color: returns.length ? "bg-[#ffebe7] text-[#af3e2c]" : "bg-[#e3f4e8] text-[#237141]" }].map((item) => <button onClick={() => openModule(item.module)} key={item.label} className="staff-card p-3 text-left transition-transform active:scale-98 md:p-5"><span className={`grid h-10 w-10 place-items-center rounded-xl ${item.color}`}><item.icon size={19} /></span><p className="mt-3 font-editorial text-3xl md:text-4xl">{item.value}</p><p className="mt-1 text-[.6rem] font-bold uppercase tracking-wide text-[#7a857d]">{item.label}</p></button>)}</div></section><FinanceBoard data={data} overview /><section className="staff-card p-5"><div className="flex items-center justify-between"><div><p className="eyebrow text-[#78837a]">Upcoming client balance</p><p className="mt-1 font-editorial text-3xl text-[#173f35]">{money(dueToday)}</p></div><button onClick={() => openModule("billing")} className="staff-btn staff-btn-soft">Collect <ArrowRight size={15} /></button></div></section></div>;
}
