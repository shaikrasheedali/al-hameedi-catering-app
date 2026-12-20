"use client";

import Lenis from "lenis";
import { ArrowUpRight, Camera, Menu, Phone, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

const links = [
  ["/", "Home"], ["/menu", "Dish Gallery"], ["/packages", "Packages"], ["/create-menu", "Create Menu"], ["/enquiry", "Enquiry"],
] as const;

function Brand() {
  return <Link href="/" className="group flex items-center gap-3" aria-label="Al-Hameedi Caterings home">
    <span className="grid h-10 w-10 place-items-center rounded-full border border-current font-editorial text-xl italic">A</span>
    <span className="leading-none"><span className="block font-editorial text-[1.28rem] tracking-tight">Al-Hameedi</span><span className="mt-1 block text-[.53rem] font-bold uppercase tracking-[.29em] opacity-70">Caterings · Hyderabad</span></span>
  </Link>;
}

export function PublicShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({ duration: 1.05, smoothWheel: true, touchMultiplier: 1.1 });
    let frame = 0;
    const raf = (time: number) => { lenis.raf(time); frame = requestAnimationFrame(raf); };
    frame = requestAnimationFrame(raf);
    return () => { cancelAnimationFrame(frame); lenis.destroy(); };
  }, []);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    onScroll(); window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const dark = pathname === "/" && !scrolled && !open;
  return <>
    <header className={`fixed inset-x-0 top-0 z-50 transition-all duration-500 ${dark ? "bg-transparent text-white" : "bg-[#f3f0e7e8] text-[#181b15] shadow-[0_1px_0_#181b1514] backdrop-blur-xl"}`}>
      <div className="public-container flex h-[5.4rem] items-center justify-between gap-4">
        <Brand />
        <nav className="hidden items-center gap-7 lg:flex" aria-label="Main navigation">
          {links.map(([href, label]) => <Link key={href} href={href} className={`relative py-2 text-[.7rem] font-bold uppercase tracking-[.11em] transition-opacity hover:opacity-60 ${pathname === href ? "after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-current" : ""}`}>{label}</Link>)}
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/staff/login" className={`hidden min-h-11 items-center gap-2 rounded-full border px-5 text-[.68rem] font-bold uppercase tracking-[.1em] sm:flex ${dark ? "border-white/40 hover:bg-white hover:text-black" : "border-[#181b1533] hover:bg-[#181b15] hover:text-white"}`}>Staff Portal <ArrowUpRight size={14} /></Link>
          <button onClick={() => setOpen(!open)} className="grid h-11 w-11 place-items-center rounded-full border border-current lg:hidden" aria-expanded={open} aria-label={open ? "Close menu" : "Open menu"}>{open ? <X size={20} /> : <Menu size={20} />}</button>
        </div>
      </div>
      <div className={`overflow-hidden bg-[#181b15] text-white transition-all duration-500 lg:hidden ${open ? "max-h-[34rem] opacity-100" : "max-h-0 opacity-0"}`}>
        <nav className="public-container flex flex-col py-5" aria-label="Mobile navigation">
          {links.map(([href, label], index) => <Link key={href} href={href} onClick={() => setOpen(false)} className="flex items-center justify-between border-b border-white/10 py-4 font-editorial text-3xl"><span>{label}</span><span className="font-sans text-xs opacity-40">0{index + 1}</span></Link>)}
          <Link href="/staff/login" onClick={() => setOpen(false)} className="mt-5 flex min-h-13 items-center justify-between rounded-full bg-[#c9ee65] px-5 text-sm font-bold text-[#181b15]">Staff Portal <ArrowUpRight size={18} /></Link>
        </nav>
      </div>
    </header>
    {children}
    <footer className="bg-[#181b15] pb-8 pt-16 text-white md:pt-24">
      <div className="public-container">
        <div className="grid gap-12 border-b border-white/15 pb-14 md:grid-cols-[1.4fr_.7fr_.7fr]">
          <div><Brand /><h2 className="mt-8 max-w-xl font-editorial text-4xl leading-[1.02] md:text-6xl">Your people. Your table.<br /><em className="text-[#c9ee65]">Our honour.</em></h2><a href="tel:+919876543210" className="mt-7 inline-flex items-center gap-2 text-sm text-white/70 hover:text-white"><Phone size={16} /> +91 98765 43210</a></div>
          <div><p className="eyebrow text-white/45">Explore</p><div className="mt-5 flex flex-col gap-3 text-sm">{links.map(([href, label]) => <Link key={href} href={href} className="text-white/75 hover:text-[#c9ee65]">{label}</Link>)}</div></div>
          <div><p className="eyebrow text-white/45">Visit & connect</p><p className="mt-5 text-sm leading-7 text-white/70">Central Kitchen<br />Malakpet, Hyderabad<br />Telangana 500024</p><div className="mt-5 flex gap-2"><a aria-label="Instagram" href="https://instagram.com" className="grid h-11 w-11 place-items-center rounded-full border border-white/20 hover:bg-white hover:text-black"><Camera size={17} /></a><Link href="/staff/login" className="flex h-11 items-center rounded-full border border-white/20 px-4 text-xs font-bold hover:bg-white hover:text-black">Staff Portal</Link></div></div>
        </div>
        <div className="flex flex-col gap-2 pt-6 text-[.65rem] uppercase tracking-[.12em] text-white/40 sm:flex-row sm:items-center sm:justify-between"><p>© {new Date().getFullYear()} Al-Hameedi Caterings</p><p>Halal ingredients · FSSAI-conscious kitchens · Made in Hyderabad</p></div>
      </div>
    </footer>
  </>;
}
