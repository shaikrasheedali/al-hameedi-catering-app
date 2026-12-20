"use client";

import { BarChart3, CalendarDays, ChefHat, ClipboardList, CookingPot, Download, Inbox, LayoutDashboard, LoaderCircle, LogOut, Menu as MenuIcon, MoreHorizontal, Package, ReceiptText, RefreshCw, ShieldCheck, ShoppingBasket, Truck, UsersRound, UtensilsCrossed, WalletCards, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { StaffActions, StaffData } from "./types";
import { ConfirmDialog, Modal, Toast } from "./ui";
import { FinanceBoard, OverviewBoard } from "./FinanceBoard";
import { EventsBoard } from "./EventsBoard";
import { EnquiriesBoard } from "./EnquiriesBoard";
import { BillingBoard } from "./BillingBoard";
import { ExpensesBoard, PeopleBoard } from "./PeopleBoard";
import { EquipmentBoard, SourcingBoard } from "./SourcingBoard";
import { PlanningBoard } from "./PlanningBoard";
import { DishesBoard, PackagesBoard } from "./DishPackageBoard";

const modules = [
  { id: "overview", label: "Home", full: "Today’s Overview", icon: LayoutDashboard },
  { id: "events", label: "Events", full: "Events & Prep", icon: CalendarDays },
  { id: "enquiries", label: "Enquiries", full: "Enquiries Inbox", icon: Inbox },
  { id: "finance", label: "Money", full: "Money Command Center", icon: BarChart3 },
  { id: "billing", label: "Billing", full: "Client Billing & Invoices", icon: ReceiptText },
  { id: "dishes", label: "Dishes", full: "Dish Catalog & Costing", icon: UtensilsCrossed },
  { id: "packages", label: "Packages", full: "Packages Studio", icon: Package },
  { id: "sourcing", label: "Sourcing", full: "Vendors & Purchases", icon: ShoppingBasket },
  { id: "equipment", label: "Rentals", full: "Equipment & Tent House", icon: CookingPot },
  { id: "planning", label: "Stock Plan", full: "Forward Stock Planning", icon: ClipboardList },
  { id: "payroll", label: "Payroll", full: "Workforce & Payroll", icon: UsersRound },
  { id: "expenses", label: "Overheads", full: "Monthly Expenses", icon: WalletCards },
] as const;

type DeleteRequest = { resource: string; id: number; label: string };

const moduleIds = new Set<string>(modules.map((item) => item.id));

function moduleFromHash(hash: string): string {
  const candidate = hash.replace(/^#/, "");
  return moduleIds.has(candidate) ? candidate : "overview";
}

export function StaffPortal() {
  const router = useRouter();
  const [data, setData] = useState<StaffData | null>(null);
  const [active, setActive] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [more, setMore] = useState(false);
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [deleting, setDeleting] = useState(false);
  const notify = useCallback((message: string) => setToast(message), []);
  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/staff/data", { cache: "no-store" });
      if (response.status === 401) { router.replace("/staff/login"); return; }
      const result = await response.json() as StaffData & { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not load staff data");
      setData(result); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load staff data"); }
    finally { setLoading(false); }
  }, [router]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void reload(); }, 0);
    return () => window.clearTimeout(timer);
  }, [reload]);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 3600); return () => window.clearTimeout(timer); }, [toast]);
  const openModule = useCallback((id: string) => {
    const next = moduleIds.has(id) ? id : "overview";
    setActive(next);
    setMore(false);
    const target = next === "overview"
      ? `${window.location.pathname}${window.location.search}`
      : `#${next}`;
    if (next === "overview" ? window.location.hash !== "" : window.location.hash !== `#${next}`) {
      window.history.pushState(null, "", target);
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);
  useEffect(() => {
    const syncFromLocation = () => setActive(moduleFromHash(window.location.hash));
    syncFromLocation();
    const moduleListener = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === "string") openModule(detail);
    };
    window.addEventListener("hashchange", syncFromLocation);
    window.addEventListener("popstate", syncFromLocation);
    window.addEventListener("staff-module", moduleListener);
    return () => {
      window.removeEventListener("hashchange", syncFromLocation);
      window.removeEventListener("popstate", syncFromLocation);
      window.removeEventListener("staff-module", moduleListener);
    };
  }, [openModule]);
  const save = useCallback(async (resource: string, values: Record<string, unknown>, id?: number, extras?: Record<string, unknown>) => {
    try {
      const response = await fetch("/api/staff/manage", { method: id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resource, id, data: values, ...extras }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not save record");
      await reload(); notify(id ? "Changes saved everywhere" : "New record saved"); return true;
    } catch (cause) { notify(cause instanceof Error ? cause.message : "Could not save record"); return false; }
  }, [reload, notify]);
  const actions = useMemo<StaffActions>(() => ({ save, destroy: (resource, id, label) => setDeleteRequest({ resource, id, label }), reload, notify, openModule }), [save, reload, notify, openModule]);
  const confirmDelete = async () => {
    if (!deleteRequest) return; setDeleting(true);
    try {
      const response = await fetch("/api/staff/manage", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(deleteRequest) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Delete failed");
      setDeleteRequest(null); await reload(); notify("Record deleted safely");
    } catch (cause) { notify(cause instanceof Error ? cause.message : "Delete failed"); }
    finally { setDeleting(false); }
  };
  const logout = async () => { await fetch("/api/auth/logout", { method: "POST" }); router.replace("/staff/login"); router.refresh(); };

  if (loading) return <main className="staff-shell grid min-h-screen place-items-center p-6"><div className="text-center"><span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#173f35] text-[#c9ee65]"><ChefHat size={28} /></span><LoaderCircle className="mx-auto mt-6 animate-spin text-[#557365]" size={25} /><p className="mt-3 font-editorial text-2xl text-[#173f35]">Opening your kitchen…</p><p className="mt-1 text-xs text-[#78847b]">Reconciling events, money and menus</p></div></main>;
  if (!data) return <main className="staff-shell grid min-h-screen place-items-center p-6"><div className="staff-card max-w-md p-8 text-center"><p className="font-editorial text-3xl">Workspace unavailable</p><p className="mt-3 text-sm leading-6 text-[#758178]">{error || "Please sign in again."}</p><button onClick={() => { setLoading(true); void reload(); }} className="staff-btn staff-btn-primary mt-6"><RefreshCw size={16} /> Try again</button></div></main>;

  const current = modules.find((item) => item.id === active) ?? modules[0];
  return <div className="staff-shell">
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-[#173f35] p-4 text-white lg:flex"><div className="flex items-center gap-3 px-2 py-4"><span className="grid h-11 w-11 place-items-center rounded-full border border-white/25 font-editorial text-2xl italic text-[#c9ee65]">A</span><div><p className="font-editorial text-xl">Al-Hameedi</p><p className="text-[.52rem] font-bold uppercase tracking-[.2em] text-white/45">Founder workspace</p></div></div><nav className="no-scrollbar mt-5 flex-1 space-y-1 overflow-y-auto" aria-label="Staff modules">{modules.map((item) => <button key={item.id} onClick={() => openModule(item.id)} className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-xs font-bold transition-colors ${active === item.id ? "bg-[#c9ee65] text-[#173f35]" : "text-white/65 hover:bg-white/8 hover:text-white"}`}><item.icon size={17} /><span>{item.full}</span>{item.id === "enquiries" && data.enquiries.some((e) => e.status === "New") && <span className={`ml-auto grid h-5 min-w-5 place-items-center rounded-full px-1 text-[.58rem] ${active === item.id ? "bg-[#173f35] text-white" : "bg-[#c9ee65] text-[#173f35]"}`}>{data.enquiries.filter((e) => e.status === "New").length}</span>}</button>)}</nav><div className="border-t border-white/10 pt-3"><a href="/api/staff/backup" className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-xs font-bold text-white/65 hover:bg-white/8"><Download size={17} /> One-click backup</a><button onClick={logout} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-xs font-bold text-white/65 hover:bg-white/8"><LogOut size={17} /> Safe sign out</button></div></aside>
    <header className="sticky top-0 z-30 flex h-[4.7rem] items-center justify-between border-b border-[#dfe5dc] bg-[#f4f5efed] px-4 backdrop-blur-xl lg:ml-64 lg:px-8"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#173f35] text-[#c9ee65] lg:hidden"><ChefHat size={19} /></span><div><p className="text-[.58rem] font-extrabold uppercase tracking-[.12em] text-[#7c877e]">Al-Hameedi · Staff Portal</p><p className="mt-0.5 text-sm font-bold text-[#264a3d]">{current.full}</p></div></div><div className="flex items-center gap-2"><span className="hidden items-center gap-1.5 rounded-full bg-[#e3eee6] px-3 py-2 text-[.62rem] font-bold text-green-800 sm:flex"><ShieldCheck size={13} /> Secure session</span><a href="/api/staff/backup" className="staff-btn staff-btn-soft !min-h-11 !px-3" title="Download full database backup"><Download size={17} /><span className="hidden md:inline">Backup</span></a><button onClick={logout} className="staff-btn staff-btn-soft !min-h-11 !px-3 lg:hidden" aria-label="Sign out"><LogOut size={17} /></button></div></header>
    <main className="px-3 pb-28 pt-5 md:px-6 md:pt-7 lg:ml-64 lg:px-8 lg:pb-10"><div className="mx-auto max-w-[100rem]">{active === "overview" && <OverviewBoard data={data} openModule={openModule} />}{active === "finance" && <FinanceBoard data={data} />}{active === "events" && <EventsBoard data={data} actions={actions} />}{active === "enquiries" && <EnquiriesBoard data={data} actions={actions} />}{active === "billing" && <BillingBoard data={data} actions={actions} />}{active === "dishes" && <DishesBoard data={data} actions={actions} />}{active === "packages" && <PackagesBoard data={data} actions={actions} />}{active === "sourcing" && <SourcingBoard data={data} actions={actions} />}{active === "equipment" && <EquipmentBoard data={data} actions={actions} />}{active === "planning" && <PlanningBoard data={data} actions={actions} />}{active === "payroll" && <PeopleBoard data={data} actions={actions} />}{active === "expenses" && <ExpensesBoard data={data} actions={actions} />}</div></main>
    <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#dce3d9] bg-[#fbfcf8f2] px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Mobile staff dock">{modules.filter((item) => ["overview", "events", "finance", "dishes"].includes(item.id)).map((item) => <button key={item.id} onClick={() => openModule(item.id)} className={`flex min-h-[4.4rem] flex-col items-center justify-center gap-1 text-[.58rem] font-bold ${active === item.id ? "text-[#173f35]" : "text-[#859087]"}`}><span className={`grid h-8 w-12 place-items-center rounded-full ${active === item.id ? "bg-[#dce9d6]" : ""}`}><item.icon size={20} /></span>{item.label}</button>)}<button onClick={() => setMore(true)} className={`flex min-h-[4.4rem] flex-col items-center justify-center gap-1 text-[.58rem] font-bold ${!["overview", "events", "finance", "dishes"].includes(active) ? "text-[#173f35]" : "text-[#859087]"}`}><span className={`grid h-8 w-12 place-items-center rounded-full ${!["overview", "events", "finance", "dishes"].includes(active) ? "bg-[#dce9d6]" : ""}`}><MoreHorizontal size={20} /></span>More</button></nav>
    {more && <Modal title="All workspace modules" onClose={() => setMore(false)}><div className="grid grid-cols-2 gap-3">{modules.map((item) => <button key={item.id} onClick={() => openModule(item.id)} className={`flex min-h-24 flex-col items-start justify-between rounded-2xl p-4 text-left text-xs font-bold ${active === item.id ? "bg-[#173f35] text-white" : "bg-[#edf2e9] text-[#345547]"}`}><item.icon size={23} /><span>{item.full}</span>{item.id === "enquiries" && <span>{data.enquiries.filter((e) => e.status === "New").length} new</span>}</button>)}</div><a href="/api/staff/backup" className="staff-btn staff-btn-soft mt-4 w-full"><Download size={16} /> Download one-click JSON backup</a></Modal>}
    {deleteRequest && <ConfirmDialog title={`Delete ${deleteRequest.label}?`} description="This permanently removes the selected record. Linked finance entries are cleaned up where applicable. This cannot be undone, so download a backup first if you may need it later." busy={deleting} onCancel={() => setDeleteRequest(null)} onConfirm={confirmDelete} />}
    {toast && <Toast message={toast} />}
  </div>;
}
