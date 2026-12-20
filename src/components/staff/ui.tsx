"use client";

import { AlertTriangle, Check, LoaderCircle, Volume2, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { marginStatus } from "@/lib/pricing";

export function VoiceButton({ text, label = "Read aloud" }: { text: string; label?: string }) {
  const [speaking, setSpeaking] = useState(false);
  const speak = () => {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-IN"; utterance.rate = 0.9;
    utterance.onend = () => setSpeaking(false); utterance.onerror = () => setSpeaking(false);
    setSpeaking(true); window.speechSynthesis.speak(utterance);
  };
  return <button type="button" onClick={speak} className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors ${speaking ? "bg-[#173f35] text-white" : "bg-[#edf1e9] text-[#416256] hover:bg-[#dce7db]"}`} aria-label={label} title={label}><Volume2 size={15} /></button>;
}

export function Heading({ eyebrow, title, speech, action }: { eyebrow?: string; title: string; speech?: string; action?: ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><div className="flex items-center gap-2">{eyebrow && <p className="text-[.64rem] font-extrabold uppercase tracking-[.12em] text-[#77837a]">{eyebrow}</p>}</div><div className="mt-1 flex items-center gap-2"><h1 className="font-editorial text-3xl leading-tight text-[#173f35] md:text-4xl">{title}</h1>{speech && <VoiceButton text={speech} />}</div></div>{action}</div>;
}

export function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { closeRef.current(); return; }
      if (event.key !== "Tab" || !panel.current) return;
      const focusable = panel.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]',
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", key);
      previouslyFocused?.focus?.();
    };
  }, []);
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={`modal-panel outline-none ${wide ? "!w-[min(100%,68rem)]" : ""}`}><div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#dfe4dc] bg-[#fbfcf8f2] px-5 py-4 backdrop-blur md:px-7"><h2 id={titleId} className="font-editorial text-2xl text-[#173f35]">{title}</h2><button type="button" onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full bg-[#edf1e9]" aria-label="Close dialog"><X size={19} /></button></div><div className="p-5 md:p-7">{children}</div></section></div>;
}

export function ConfirmDialog({ title, description, busy, onCancel, onConfirm }: { title: string; description: string; busy?: boolean; onCancel: () => void; onConfirm: () => void }) {
  return <Modal title={title} onClose={onCancel}><div className="text-center"><span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-[#fff0ed] text-[#b34c37]"><AlertTriangle size={28} /></span><p className="mx-auto mt-5 max-w-md text-sm leading-6 text-[#6d766e]">{description}</p><div className="mt-7 grid grid-cols-2 gap-3"><button className="staff-btn staff-btn-soft" onClick={onCancel}>Keep it</button><button className="staff-btn staff-btn-danger" disabled={busy} onClick={onConfirm}>{busy ? <LoaderCircle className="animate-spin" size={17} /> : "Yes, delete"}</button></div></div></Modal>;
}

export function Toast({ message }: { message: string }) {
  return <div role="status" aria-live="polite" className="toast-enter fixed bottom-24 left-1/2 z-[100] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-2xl bg-[#173f35] px-5 py-4 text-sm font-semibold text-white shadow-2xl md:bottom-7"><span className="grid h-7 w-7 place-items-center rounded-full bg-[#c9ee65] text-[#173f35]"><Check size={15} /></span>{message}</div>;
}

export function StatusPill({ value, label }: { value: "green" | "amber" | "red" | "blue"; label: string }) {
  return <span className={`status-${value} inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[.62rem] font-extrabold uppercase tracking-wide`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{label}</span>;
}

export function MarginGauge({ margin, compact = false }: { margin: number; compact?: boolean }) {
  const status = marginStatus(margin);
  return <div className={compact ? "" : "rounded-xl bg-[#f3f5ef] p-3"}><div className="flex items-center justify-between gap-2"><span className="text-[.64rem] font-bold uppercase tracking-wide text-[#788278]">Profit margin</span><StatusPill value={status} label={`${margin.toFixed(1)}%`} /></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-[#dfe4dc]"><div className={`h-full rounded-full transition-all ${status === "green" ? "bg-green-600" : status === "amber" ? "bg-amber-500" : "bg-red-500"}`} style={{ width: `${Math.max(4, Math.min(100, margin))}%` }} /></div></div>;
}

export function Progress({ paid, total }: { paid: number; total: number }) {
  const percent = total > 0 ? Math.min(100, paid / total * 100) : 0;
  return <div><div className="h-3 overflow-hidden rounded-full bg-[#f1d9d2]"><div className="h-full rounded-full bg-[#39815e] transition-all duration-500" style={{ width: `${percent}%` }} /></div><div className="mt-1.5 flex justify-between text-[.62rem] font-bold text-[#738078]"><span>{percent.toFixed(0)}% paid</span><span>{(100 - percent).toFixed(0)}% due</span></div></div>;
}

export function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-[#cfd8cd] bg-white/50 px-5 py-12 text-center"><p className="font-editorial text-2xl text-[#365549]">{title}</p><p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-[#7b857d]">{text}</p>{action && <div className="mt-5">{action}</div>}</div>;
}
