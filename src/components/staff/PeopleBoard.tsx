"use client";

import { Bike, ChefHat, Download, Pencil, Plus, Trash2, Truck, UserRound, UsersRound } from "lucide-react";
import { useState } from "react";
import type { StaffActions, StaffData } from "./types";
import { Empty, Heading, VoiceButton } from "./ui";
import { RecordEditor } from "./RecordEditor";
import { todayISO } from "@/lib/dates";
import { downloadPayoutSlip } from "@/lib/pdf";
import { money, phoneLink } from "@/lib/pricing";

const roles = ["Suppliers", "Waiters", "Delivery", "Cooks & Other Staff"];
const roleIcons = { Suppliers: Truck, Waiters: UsersRound, Delivery: Bike, "Cooks & Other Staff": ChefHat };
const today = () => todayISO();

type PayoutRow = StaffData["payouts"][number];

export function PeopleBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const [role, setRole] = useState("Cooks & Other Staff");
  const [editingStaff, setEditingStaff] = useState<StaffData["staffMembers"][number] | "new" | null>(null);
  const [payout, setPayout] = useState<PayoutRow | "new" | null>(null);
  const members = data.staffMembers.filter((member) => member.role === role);
  const rolePayouts = data.payouts.filter((item) => item.role === role);
  const staffFields = [
    { key: "name", label: "Person / payee name", required: true },
    { key: "role", label: "Role", type: "select" as const, options: roles.map((value) => ({ value, label: value })) },
    { key: "phone", label: "Phone", type: "tel" as const },
    { key: "monthlySalary", label: "Monthly salary ₹ (0 for event wage)", type: "number" as const, min: 0 },
    { key: "active", label: "Active team member", type: "checkbox" as const },
  ];
  const payoutFields = [
    { key: "staffMemberId", label: "Team member", type: "select" as const, options: [{ value: 0, label: "Other / one-time payee" }, ...data.staffMembers.map((member) => ({ value: member.id, label: `${member.name} · ${member.role}` }))] },
    { key: "payeeName", label: "Payee name", required: true },
    { key: "role", label: "Role", type: "select" as const, options: roles.map((value) => ({ value, label: value })) },
    { key: "amount", label: "Net amount paid ₹", type: "number" as const, min: 0, required: true },
    { key: "advanceDeducted", label: "Advance deducted ₹", type: "number" as const, min: 0 },
    { key: "paymentMode", label: "Payment mode", type: "select" as const, options: ["Cash", "UPI", "Bank Transfer"].map((value) => ({ value, label: value })) },
    { key: "paidAt", label: "Payment date", type: "date" as const, required: true },
    { key: "eventId", label: "Link event (optional)", type: "select" as const, options: [{ value: 0, label: "Monthly payroll / no event" }, ...data.events.map((event) => ({ value: event.id, label: `${event.clientName} · ${event.eventDate}` }))] },
    { key: "notes", label: "Notes", type: "textarea" as const, wide: true },
  ];
  const firstMember = members[0] ?? data.staffMembers[0];
  const newPayout = (): Record<string, unknown> => ({
    staffMemberId: firstMember?.id ?? 0,
    payeeName: firstMember?.name ?? "",
    role: firstMember?.role ?? role,
    amount: firstMember?.monthlySalary ?? 0,
    advanceDeducted: 0,
    paymentMode: "Cash",
    paidAt: today(),
    eventId: 0,
    notes: "Monthly payroll",
  });
  const syncPayoutMember = (key: string, value: unknown): Record<string, unknown> | void => {
    if (key !== "staffMemberId") return;
    const member = data.staffMembers.find((entry) => entry.id === Number(value));
    if (!member) return;
    return { payeeName: member.name, role: member.role, amount: member.monthlySalary || 0 };
  };
  return (
    <section>
      <Heading
        eyebrow="Workforce payouts & payroll"
        title="Every hand, fairly paid."
        speech={`${data.staffMembers.filter((member) => member.active).length} active team members. Total payouts ${money(data.payouts.reduce((sum, item) => sum + item.amount, 0))}.`}
        action={
          <div className="flex gap-2">
            <button onClick={() => setEditingStaff("new")} className="staff-btn staff-btn-soft"><UserRound size={16} /> Add staff</button>
            <button onClick={() => setPayout("new")} className="staff-btn staff-btn-primary"><Plus size={16} /> Log payout</button>
          </div>
        }
      />
      <div className="no-scrollbar mb-5 flex gap-2 overflow-x-auto">
        {roles.map((item) => {
          const Icon = roleIcons[item as keyof typeof roleIcons];
          return (
            <button
              key={item}
              onClick={() => setRole(item)}
              aria-pressed={role === item}
              className={`flex min-h-14 shrink-0 items-center gap-2 rounded-2xl px-4 text-xs font-bold ${role === item ? "bg-[#173f35] text-white" : "staff-card"}`}
            >
              <Icon size={18} />{item}
              <span className="rounded-full bg-white/15 px-2 py-1">{data.staffMembers.filter((member) => member.role === item).length}</span>
            </button>
          );
        })}
      </div>
      <div className="grid gap-4 lg:grid-cols-[.8fr_1.2fr]">
        <div className="space-y-3">
          <h2 className="font-editorial text-2xl">{role} directory</h2>
          {members.map((member) => {
            const Icon = roleIcons[member.role as keyof typeof roleIcons] ?? UserRound;
            return (
              <div key={member.id} className="staff-card flex items-center gap-3 p-4">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#e5ede1] text-[#456551]"><Icon size={19} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{member.name}</p>
                  <p className="text-[.65rem] text-[#7b867e]">{member.monthlySalary ? `${money(member.monthlySalary)} / month` : "Per-event / invoice payout"}</p>
                </div>
                {member.phone && <a href={phoneLink(member.phone)} className="staff-btn staff-btn-soft !min-h-10 !px-3" aria-label={`Call ${member.name}`}>Call</a>}
                <button onClick={() => setEditingStaff(member)} className="grid h-10 w-10 place-items-center rounded-full bg-[#edf1e9]" aria-label={`Edit ${member.name}`}><Pencil size={15} /></button>
                <button onClick={() => actions.destroy("staffMembers", member.id, member.name)} className="grid h-10 w-10 place-items-center rounded-full bg-[#fff0ed] text-[#a33b2b]" aria-label={`Delete ${member.name}`}><Trash2 size={15} /></button>
              </div>
            );
          })}
          {!members.length && <Empty title={`No ${role.toLowerCase()} yet`} text="Add a team member or payee to this role." />}
        </div>
        <div>
          <div className="mb-3 flex items-end justify-between">
            <h2 className="font-editorial text-2xl">Payout ledger</h2>
            <p className="font-editorial text-xl text-[#355b49]">{money(rolePayouts.reduce((sum, item) => sum + item.amount, 0))}</p>
          </div>
          <div className="space-y-3">
            {rolePayouts.map((item) => (
              <article key={item.id} className="staff-card p-4">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#e6effa] text-[#42698d]"><Download size={17} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">{item.payeeName}</p>
                    <p className="text-[.65rem] text-[#7b867e]">{item.paidAt} · {item.paymentMode}{item.advanceDeducted ? ` · ${money(item.advanceDeducted)} advance deducted` : ""}</p>
                  </div>
                  <p className="font-editorial text-xl">{money(item.amount)}</p>
                </div>
                <p className="mt-2 text-xs text-[#758178]">{item.notes}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button onClick={() => downloadPayoutSlip(item)} className="staff-btn staff-btn-soft !min-h-10"><Download size={14} /> Payout slip PDF</button>
                  <VoiceButton text={`${item.payeeName}, ${item.role}, paid ${money(item.amount)} by ${item.paymentMode} on ${item.paidAt}`} />
                  <button onClick={() => setPayout(item)} className="grid h-9 w-9 place-items-center rounded-full bg-[#edf1e9]" aria-label={`Edit payout to ${item.payeeName}`}><Pencil size={14} /></button>
                  <button onClick={() => actions.destroy("payouts", item.id, `${item.payeeName} payout`)} className="grid h-9 w-9 place-items-center rounded-full bg-[#fff0ed] text-[#a33b2b]" aria-label={`Delete payout to ${item.payeeName}`}><Trash2 size={14} /></button>
                </div>
              </article>
            ))}
            {!rolePayouts.length && <Empty title="No payouts in this role" text="Log a monthly salary or event wage to create a printable slip and payroll expense." />}
          </div>
        </div>
      </div>
      {editingStaff && (
        <RecordEditor
          title={editingStaff === "new" ? "Add team member" : `Edit ${editingStaff.name}`}
          initial={editingStaff === "new" ? { name: "", role, phone: "", monthlySalary: 0, active: true } : editingStaff}
          fields={staffFields}
          onClose={() => setEditingStaff(null)}
          onSave={async (values) => actions.save("staffMembers", values, editingStaff === "new" ? undefined : editingStaff.id)}
        />
      )}
      {payout && (
        <RecordEditor
          title={payout === "new" ? "Log salary / event wage" : `Edit payout to ${payout.payeeName}`}
          initial={payout === "new" ? newPayout() : payout}
          fields={payoutFields}
          onFieldChange={syncPayoutMember}
          onClose={() => setPayout(null)}
          onSave={async (values) =>
            actions.save(
              "payouts",
              { ...values, staffMemberId: Number(values.staffMemberId) || null, eventId: Number(values.eventId) || null },
              payout === "new" ? undefined : payout.id,
            )
          }
        />
      )}
    </section>
  );
}

export function ExpensesBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const [editing, setEditing] = useState<StaffData["expenses"][number] | "new" | null>(null);
  const [category, setCategory] = useState("All");
  const categories = ["All", "Utilities/Overhead", "Transport", "Tent & Equipment Rentals", "Raw Materials", "Staff Payroll"];
  const rows = data.expenses.filter((item) => category === "All" || item.category === category);
  const fields = [
    { key: "category", label: "Expense category", type: "select" as const, options: categories.slice(1).map((value) => ({ value, label: value })) },
    { key: "amount", label: "Amount ₹", type: "number" as const, min: 1, required: true },
    { key: "expenseDate", label: "Expense date", type: "date" as const, required: true },
    { key: "paymentMode", label: "Payment mode", type: "select" as const, options: ["Cash", "UPI", "Bank Transfer"].map((value) => ({ value, label: value })) },
    { key: "description", label: "Description", wide: true, required: true },
    { key: "recurring", label: "Repeats every month", type: "checkbox" as const },
  ];
  return (
    <section>
      <Heading
        eyebrow="Monthly expenses manager"
        title="Overheads, never hidden."
        speech={`Recorded expenses total ${money(data.expenses.reduce((sum, item) => sum + item.amount, 0))}.`}
        action={<button onClick={() => setEditing("new")} className="staff-btn staff-btn-primary"><Plus size={16} /> Add expense</button>}
      />
      <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto">
        {categories.map((item) => (
          <button
            key={item}
            onClick={() => setCategory(item)}
            aria-pressed={category === item}
            className={`min-h-11 shrink-0 rounded-full px-4 text-xs font-bold ${category === item ? "bg-[#173f35] text-white" : "staff-card"}`}
          >
            {item}
          </button>
        ))}
      </div>
      <div className="staff-card overflow-hidden">
        <div className="divide-y divide-[#e4e8e1]">
          {rows.map((item) => (
            <div key={item.id} className="flex items-center gap-3 p-4">
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${item.recurring ? "bg-[#e6effa] text-blue-700" : "bg-[#fff0e8] text-[#a75e3e]"}`}><Truck size={17} /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{item.description}</p>
                <p className="text-[.63rem] text-[#7b867e]">{item.expenseDate} · {item.category} · {item.paymentMode}{item.recurring ? " · Monthly recurring" : ""}</p>
              </div>
              <p className="font-editorial text-xl text-red-700">−{money(item.amount)}</p>
              {!item.purchaseId && !item.payoutId && (
                <>
                  <button onClick={() => setEditing(item)} className="grid h-9 w-9 place-items-center rounded-full bg-[#edf1e9]" aria-label={`Edit expense ${item.description}`}><Pencil size={14} /></button>
                  <button onClick={() => actions.destroy("expenses", item.id, item.description)} className="grid h-9 w-9 place-items-center rounded-full text-red-600" aria-label={`Delete expense ${item.description}`}><Trash2 size={15} /></button>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
      {editing && (
        <RecordEditor
          title={editing === "new" ? "Add monthly / one-off expense" : "Edit expense"}
          initial={editing === "new" ? { category: "Utilities/Overhead", description: "", amount: 0, expenseDate: today(), paymentMode: "Cash", recurring: false } : editing}
          fields={fields}
          onClose={() => setEditing(null)}
          onSave={async (values) => actions.save("expenses", values, editing === "new" ? undefined : editing.id)}
        />
      )}
    </section>
  );
}
