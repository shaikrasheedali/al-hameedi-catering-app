"use client";

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { ChecklistItem, MenuSelection } from "@/db/schema";
import { money, preciseMoney } from "@/lib/pricing";

function brandedDocument(title: string, subtitle: string) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.setFillColor(24, 27, 21); doc.rect(0, 0, 210, 43, "F");
  doc.setTextColor(201, 238, 101); doc.setFont("times", "italic"); doc.setFontSize(27); doc.text("Al-Hameedi", 16, 20);
  doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.text("C A T E R I N G S   ·   H Y D E R A B A D", 17, 28);
  doc.setFontSize(8); doc.text("+91 98765 43210  ·  Malakpet, Hyderabad", 17, 35);
  doc.setTextColor(24, 27, 21); doc.setFont("times", "normal"); doc.setFontSize(21); doc.text(title, 16, 58);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(100, 105, 95); doc.text(subtitle, 16, 65);
  return doc;
}

function footer(doc: jsPDF) {
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page); doc.setDrawColor(220, 222, 213); doc.line(16, 282, 194, 282);
    doc.setFontSize(7.5); doc.setTextColor(110, 115, 105);
    doc.text("Thank you for choosing Al-Hameedi Caterings. Final service and transport charges are confirmed after venue review.", 16, 288);
    doc.text(`${page} / ${pages}`, 190, 288, { align: "right" });
  }
}

export function downloadMenuPdf(input: { reference: number | string; name: string; eventDate: string; guests: number; eventType: string; items: MenuSelection[]; packageName?: string; total: number; perPlate: number }) {
  const doc = brandedDocument("Your Custom Menu", `Reference AH-${input.reference}  ·  Prepared ${new Date().toLocaleDateString("en-IN")}`);
  doc.setFontSize(10); doc.setTextColor(30, 38, 28);
  doc.text(`Host: ${input.name}`, 16, 76); doc.text(`Event: ${input.eventType}`, 16, 83);
  doc.text(`Date: ${new Date(`${input.eventDate}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}`, 110, 76); doc.text(`Guests: ${input.guests}`, 110, 83);
  if (input.packageName) { doc.setFont("helvetica", "bold"); doc.text(`Package: ${input.packageName}`, 16, 91); doc.setFont("helvetica", "normal"); }
  autoTable(doc, {
    startY: input.packageName ? 98 : 92,
    head: [["Dish", "Category / portion", "Quantity", "Rate / plate", "Amount"]],
    body: input.items.map((item) => [item.name, "Catering portion", `${item.quantity}`, preciseMoney(item.unitPrice), money(item.quantity * item.unitPrice)]),
    foot: [["", "", "", "Estimated total", money(input.total)]],
    theme: "plain", styles: { font: "helvetica", fontSize: 9, cellPadding: 3.2, textColor: [40, 45, 37] },
    headStyles: { fillColor: [232, 237, 220], textColor: [40, 55, 35], fontStyle: "bold" },
    footStyles: { fontStyle: "bold", fillColor: [201, 238, 101], textColor: [24, 27, 21] },
    columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } },
  });
  const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180;
  doc.setFontSize(9); doc.setTextColor(90, 95, 85); doc.text(`Indicative food quote: ${money(input.total)} (${preciseMoney(input.perPlate)} per guest). This is an enquiry, not a confirmed booking.`, 16, finalY + 12, { maxWidth: 176 });
  footer(doc); doc.save(`Al-Hameedi-Menu-AH-${input.reference}.pdf`);
}

export type InvoiceEvent = {
  id: number; clientName: string; phone: string; eventDate: string; deliveryTime: string; location: string;
  guests: number; eventType: string; totalQuote: number; paid: number; balance: number; menuItems: MenuSelection[];
  payments: { id: number; amount: number; paymentMode: string; note: string; paidAt: string }[];
};

export function downloadInvoicePdf(event: InvoiceEvent) {
  const doc = brandedDocument("Tax / Event Invoice", `Invoice AH-INV-${String(event.id).padStart(5, "0")}  ·  Issued ${new Date().toLocaleDateString("en-IN")}`);
  doc.setFontSize(10); doc.setTextColor(30, 38, 28);
  doc.text(`Billed to: ${event.clientName}`, 16, 76); doc.text(`Phone: ${event.phone}`, 16, 83);
  doc.text(`${event.eventType} · ${event.guests} guests`, 110, 76); doc.text(`${event.eventDate} at ${event.deliveryTime}`, 110, 83);
  doc.setFontSize(8); doc.setTextColor(95, 100, 90); doc.text(event.location, 16, 90, { maxWidth: 175 });
  const invoiceRows: (string | number)[][] = event.menuItems.length ? event.menuItems.map((item) => [item.name, item.quantity, preciseMoney(item.unitPrice), money(item.quantity * item.unitPrice)]) : [["Catering services as agreed", event.guests, "—", money(event.totalQuote)]];
  const itemizedTotal = event.menuItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const packageAdjustment = event.totalQuote - itemizedTotal;
  if (event.menuItems.length && Math.abs(packageAdjustment) > 1) invoiceRows.push(["Volume subsidy / package adjustment", "—", "—", money(packageAdjustment)]);
  autoTable(doc, { startY: 97, head: [["Menu item", "Guests / quantity", "Rate", "Line amount"]], body: invoiceRows, theme: "striped", styles: { fontSize: 8.5, cellPadding: 2.8 }, headStyles: { fillColor: [24, 63, 53] }, columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } } });
  let y = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;
  doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.text(`Total event quote: ${money(event.totalQuote)}`, 194, y + 10, { align: "right" }); doc.setFont("helvetica", "normal");
  autoTable(doc, { startY: y + 17, head: [["Payment date", "Note", "Mode", "Received"]], body: event.payments.map((payment) => [payment.paidAt, payment.note || "Payment", payment.paymentMode, money(payment.amount)]), theme: "plain", styles: { fontSize: 8.5, cellPadding: 2.8 }, headStyles: { fillColor: [232, 237, 220], textColor: [40, 55, 35] }, columnStyles: { 3: { halign: "right" } } });
  y = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 30;
  doc.setFillColor(event.balance > 0 ? 255 : 227, event.balance > 0 ? 240 : 244, event.balance > 0 ? 213 : 232); doc.roundedRect(113, y + 9, 81, 22, 2, 2, "F");
  doc.setFontSize(8); doc.text(`Total received: ${money(event.paid)}`, 119, y + 17); doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.text(`BALANCE DUE: ${money(event.balance)}`, 119, y + 25);
  footer(doc); doc.save(`Al-Hameedi-Invoice-${event.id}.pdf`);
}

export function downloadPayoutSlip(payout: { id: number; payeeName: string; role: string; amount: number; advanceDeducted: number; paymentMode: string; paidAt: string; notes: string }) {
  const doc = brandedDocument("Workforce Payout Slip", `Slip AH-PAY-${String(payout.id).padStart(5, "0")}`);
  doc.setFontSize(11); doc.setTextColor(30, 38, 28);
  [["Payee", payout.payeeName], ["Role", payout.role], ["Payment date", payout.paidAt], ["Payment mode", payout.paymentMode], ["Gross payout", money(payout.amount + payout.advanceDeducted)], ["Advance deducted", money(payout.advanceDeducted)], ["Net amount paid", money(payout.amount)], ["Notes", payout.notes || "—"]].forEach(([label, value], index) => { const y = 82 + index * 15; doc.setTextColor(105, 110, 100); doc.setFontSize(8); doc.text(label.toUpperCase(), 18, y); doc.setTextColor(30, 38, 28); doc.setFontSize(11); doc.text(String(value), 75, y); doc.setDrawColor(230, 232, 224); doc.line(18, y + 5, 192, y + 5); });
  doc.setFontSize(8); doc.setTextColor(100, 105, 95); doc.text("Receiver signature: __________________________", 18, 218); doc.text("Authorised by: __________________________", 115, 218);
  footer(doc); doc.save(`Al-Hameedi-Payout-${payout.id}.pdf`);
}

export function checklistText(items: ChecklistItem[]) { return items.map((item) => `${item.done ? "Done" : "Pending"}: ${item.label}`).join("\n"); }
