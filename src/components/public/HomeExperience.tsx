"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, Clock3, MapPin, Star, UtensilsCrossed } from "lucide-react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { CatalogDish, CatalogPackage } from "@/lib/catalog";
import { DishCard } from "./DishCard";
import { PackageQuoteCard } from "./PackageQuoteCard";

const events = ["Weddings", "Nikah & Aqeeqah", "Corporate Dawats", "Intimate Gatherings"];
const testimonials = [
  { quote: "The dum biryani reached every table hot, and the team handled 420 guests without ever making us feel rushed.", name: "Saba & Hamza", detail: "Wedding · Falaknuma" },
  { quote: "Their custom menu made planning simple. We could see the full quote before calling, and the final bill matched it.", name: "Nikhil Rao", detail: "Corporate lunch · HITEC City" },
  { quote: "The Qubani Ka Meetha tasted like a family recipe, not a mass-produced banquet dessert. Guests still mention it.", name: "Dr. Nida Khan", detail: "Aqeeqah · Banjara Hills" },
];

export function HomeExperience({ dishes, packages }: { dishes: CatalogDish[]; packages: CatalogPackage[] }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.registerPlugin(ScrollTrigger);
    const context = gsap.context(() => {
      gsap.from(".hero-reveal", { yPercent: 115, duration: 1.2, stagger: 0.12, ease: "power4.out", delay: 0.15 });
      gsap.from(".hero-fade", { opacity: 0, y: 22, duration: 0.9, stagger: 0.09, ease: "power3.out", delay: 0.75 });
      gsap.to(".hero-media", { scale: 1.18, yPercent: 8, ease: "none", scrollTrigger: { trigger: ".hero-section", start: "top top", end: "bottom top", scrub: 1 } });
      gsap.to(".hero-content", { yPercent: 22, opacity: 0.25, ease: "none", scrollTrigger: { trigger: ".hero-section", start: "35% top", end: "bottom top", scrub: 1 } });
      gsap.utils.toArray<HTMLElement>("[data-reveal]").forEach((element) => {
        gsap.from(element, { y: 80, opacity: 0, duration: 1, ease: "power3.out", scrollTrigger: { trigger: element, start: "top 86%", once: true } });
      });
      const timeline = gsap.timeline({ scrollTrigger: { trigger: ".craft-scene", start: "top top", end: "bottom bottom", scrub: 1.1 } });
      timeline.fromTo(".scene-main", { scale: 0.72, clipPath: "inset(18% 18% 18% 18% round 30px)" }, { scale: 1, clipPath: "inset(0% 0% 0% 0% round 0px)", ease: "none" }, 0)
        .fromTo(".scene-left", { xPercent: -155, yPercent: -12, rotate: -13, opacity: 1 }, { xPercent: -12, yPercent: 0, rotate: 0, opacity: 0, ease: "power2.inOut" }, 0)
        .fromTo(".scene-right", { xPercent: 120, yPercent: 15, rotate: 12, opacity: 1 }, { xPercent: 12, yPercent: 0, rotate: 0, opacity: 0, ease: "power2.inOut" }, 0)
        .fromTo(".scene-copy-one", { opacity: 1, y: 0 }, { opacity: 0, y: -35 }, 0.25)
        .fromTo(".scene-copy-two", { opacity: 0, y: 35 }, { opacity: 1, y: 0 }, 0.55);
    }, root);
    const refresh = window.setTimeout(() => ScrollTrigger.refresh(), 250);
    return () => { window.clearTimeout(refresh); context.revert(); };
  }, []);

  const featured = dishes.filter((dish) => dish.featured).slice(0, 6);
  const signature = packages.find((pkg) => pkg.slug === "biryani-dawath") ?? packages[0];
  return <div ref={root} className="overflow-clip bg-[#f3f0e7]">
    <section className="hero-section relative flex min-h-[100svh] items-end overflow-hidden bg-[#1d2119] text-white">
      <div className="hero-media absolute -inset-[8%]"><Image src="https://images.pexels.com/photos/17294714/pexels-photo-17294714.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=2000&h=1400" alt="Al-Hameedi wedding feast with flowers and Hyderabadi dishes" fill sizes="100vw" loading="eager" fetchPriority="high" className="object-cover" /></div>
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(10,14,8,.38)_0%,rgba(10,14,8,.05)_30%,rgba(10,14,8,.82)_100%)]" />
      <div className="hero-grain" />
      <div className="hero-fade absolute right-[8%] top-[19%] hidden h-32 w-32 items-center justify-center rounded-full border border-white/35 text-center text-[.57rem] font-bold uppercase leading-4 tracking-[.15em] md:flex float-slow"><span>Hyderabadi<br />since 1998<br />· Halal ·</span></div>
      <div className="hero-content public-container relative z-10 pb-8 pt-32 md:pb-10">
        <div className="hero-fade mb-5 flex items-center gap-3"><span className="h-2 w-2 rounded-full bg-[#c9ee65] pulse-soft" /><p className="eyebrow text-white/80">Now booking celebrations across Hyderabad</p></div>
        <h1 className="hero-title font-editorial">
          <span className="mask-line"><span className="hero-reveal">A feast worth</span></span>
          <span className="mask-line"><span className="hero-reveal pl-[8vw] italic text-[#d9f99d]">gathering for.</span></span>
        </h1>
        <div className="mt-7 flex flex-col gap-6 border-t border-white/25 pt-5 md:flex-row md:items-end md:justify-between">
          <p className="hero-fade max-w-md text-sm leading-6 text-white/75 md:text-base">Slow dum. Generous tables. Impeccable service. We bring the soul of a Hyderabadi dawat to weddings, milestones and company celebrations.</p>
          <div className="hero-fade flex flex-wrap gap-3"><Link href="/create-menu" className="btn-primary">Create your menu <ArrowUpRight size={17} /></Link><Link href="/packages" className="btn-outline">Explore packages <ArrowRight size={16} /></Link></div>
        </div>
      </div>
      <a href="#story" aria-label="Scroll to our story" className="hero-fade absolute bottom-8 right-5 hidden h-12 w-12 place-items-center rounded-full border border-white/30 xl:grid"><ArrowDown size={17} /></a>
    </section>

    <div className="overflow-hidden border-b border-[#181b1514] bg-[#c9ee65] py-3 text-[#181b15]">
      <div className="marquee-track">{[0, 1].map((repeat) => <div key={repeat} className="flex shrink-0 items-center">{["Chicken Dum Biryani", "Live Counters", "Mutton Shami", "Full Tent Setup", "Traditional Desserts", "50—1,000 Guests"].map((item) => <span key={`${repeat}-${item}`} className="flex items-center gap-8 pr-8 text-[.67rem] font-extrabold uppercase tracking-[.14em]">{item}<Star size={11} fill="currentColor" /></span>)}</div>)}</div>
    </div>

    <section id="story" className="public-container py-20 md:py-32">
      <div data-reveal className="grid gap-10 md:grid-cols-[.35fr_1fr]">
        <div><p className="eyebrow text-[#68715e]">Our table, your story</p><p className="mt-5 max-w-[14rem] text-xs leading-5 text-[#757b70]">Founded on recipes passed through three generations and a simple belief: no guest should leave hungry.</p></div>
        <h2 className="max-w-5xl font-editorial text-[clamp(2.6rem,5.4vw,5.6rem)] leading-[.98] tracking-[-.035em]">Not just food for an event.<br />A memory served <em className="text-[#69833f]">one plate at a time.</em></h2>
      </div>
      <div data-reveal className="mt-16 grid grid-cols-2 border-y border-[#181b151f] md:grid-cols-4">
        {[["27+", "Years of dawats"], ["1,800+", "Events served"], ["50–1,000", "Guests, comfortably"], ["4.9 / 5", "Host satisfaction"]].map(([number, label], index) => <div key={label} className={`py-7 ${index % 2 ? "pl-6" : ""} ${index > 1 ? "border-t border-[#181b151f] md:border-t-0" : ""} ${index ? "md:border-l md:border-[#181b151f] md:pl-8" : ""}`}><p className="font-editorial text-4xl md:text-5xl">{number}</p><p className="mt-2 text-[.66rem] font-bold uppercase tracking-[.1em] text-[#6e7469]">{label}</p></div>)}
      </div>
    </section>

    <section className="craft-scene relative h-[230vh] bg-[#181b15] text-white">
      <div className="sticky top-0 h-screen overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,#3b4530_0%,#181b15_62%)]" />
        <div className="absolute inset-x-5 top-8 z-20 flex items-center justify-between md:inset-x-12"><p className="eyebrow text-white/60">The Al-Hameedi method</p><p className="eyebrow text-white/35">Scroll to assemble the dawat</p></div>
        <div className="scene-main absolute left-1/2 top-1/2 h-[50vh] w-[70vw] -translate-x-1/2 -translate-y-1/2 overflow-hidden md:h-[67vh] md:w-[52vw]"><Image src="https://images.pexels.com/photos/34484975/pexels-photo-34484975.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=1400&h=1100" alt="Signature Hyderabadi biryani platter" fill sizes="(min-width: 768px) 52vw, 70vw" loading="eager" className="object-cover" /></div>
        <div className="scene-left absolute left-1/2 top-1/2 z-10 h-[28vh] w-[34vw] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl md:h-[42vh] md:w-[24vw]"><Image src="https://images.pexels.com/photos/7593267/pexels-photo-7593267.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=800&h=900" alt="Freshly cooked biryani" fill sizes="(min-width: 768px) 24vw, 34vw" loading="eager" className="object-cover" /></div>
        <div className="scene-right absolute left-1/2 top-1/2 z-10 h-[25vh] w-[30vw] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl md:h-[38vh] md:w-[22vw]"><Image src="https://images.pexels.com/photos/37976940/pexels-photo-37976940.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=800&h=900" alt="Carefully plated starters" fill sizes="(min-width: 768px) 22vw, 30vw" loading="eager" className="object-cover" /></div>
        <div className="pointer-events-none absolute inset-x-0 bottom-10 z-20 px-5 text-center md:bottom-12">
          <div className="scene-copy-one"><p className="eyebrow mb-3 text-[#c9ee65]">01 · Source / Spice / Seal</p><h2 className="font-editorial text-4xl md:text-6xl">Three craft. One feast.</h2></div>
          <div className="scene-copy-two absolute inset-x-5 top-0 opacity-0"><p className="eyebrow mb-3 text-[#c9ee65]">02 · Ready for your people</p><h2 className="font-editorial text-4xl md:text-6xl">Served as one.</h2></div>
        </div>
      </div>
    </section>

    <section className="public-container py-20 md:py-32">
      <div data-reveal className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between"><div><p className="eyebrow text-[#68715e]">From our kitchen</p><h2 className="mt-4 font-editorial text-5xl md:text-7xl">House signatures.</h2></div><Link href="/menu" className="btn-outline self-start md:self-auto">View all {dishes.length} dishes <ArrowUpRight size={16} /></Link></div>
      <div data-reveal className="mt-12 grid gap-x-5 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">{featured.map((dish) => <DishCard key={dish.id} dish={dish} priority />)}</div>
    </section>

    {signature && <section className="bg-[#22271e] py-20 text-white md:py-28"><div className="public-container grid items-start gap-12 lg:grid-cols-[.75fr_1.1fr]"><div data-reveal className="lg:sticky lg:top-32"><p className="eyebrow text-[#c9ee65]">More guests. More generosity.</p><h2 className="mt-5 font-editorial text-5xl leading-[.95] md:text-7xl">A bigger dawat should cost <em>less per plate.</em></h2><p className="mt-6 max-w-md text-sm leading-7 text-white/65">Our rolling-volume subsidy rewards your gathering smoothly—no confusing slabs or surprise jumps. Move the guest slider to see your exact rate, savings and total.</p><div className="mt-8 space-y-3">{["Transparent quote before you enquire", "Halal meats and inspected produce", "Service team and rental coordination"].map((text) => <p key={text} className="flex items-center gap-3 text-sm text-white/80"><span className="grid h-6 w-6 place-items-center rounded-full bg-[#c9ee65] text-black"><Check size={13} /></span>{text}</p>)}</div></div><div data-reveal><PackageQuoteCard pkg={signature} dark priority /></div></div></section>}

    <section className="public-container py-20 md:py-32">
      <div data-reveal><p className="eyebrow text-[#68715e]">From first call to final plate</p><h2 className="mt-4 max-w-3xl font-editorial text-5xl leading-none md:text-7xl">You celebrate.<br /><em>We handle the rest.</em></h2></div>
      <div className="mt-14 grid gap-px overflow-hidden rounded-3xl bg-[#181b151a] md:grid-cols-4">{[
        ["01", "Imagine", "Browse real dishes or begin with a curated package. Every portion and price is visible."],
        ["02", "Make it yours", "Set your date and guest count. Add, remove and download your custom menu instantly."],
        ["03", "Taste & confirm", "Our founder calls to understand service, dietary needs and venue logistics before booking."],
        ["04", "Gather", "We prep, transport, serve and return the rentals while you stay present with your guests."],
      ].map(([number, title, text]) => <article data-reveal key={number} className="bg-[#fbfaf5] p-7 md:min-h-72"><p className="font-editorial text-2xl text-[#8b927f]">{number}</p><h3 className="mt-10 font-editorial text-3xl">{title}</h3><p className="mt-3 text-sm leading-6 text-[#6a7065]">{text}</p></article>)}</div>
    </section>

    <section className="bg-[#e4e6d8] py-20 md:py-28"><div className="public-container"><div data-reveal className="flex items-end justify-between"><div><p className="eyebrow text-[#68715e]">Notes from our hosts</p><h2 className="mt-4 font-editorial text-5xl md:text-7xl">Passed around<br />with the biryani.</h2></div><UtensilsCrossed className="hidden text-[#8b957c] md:block" size={52} strokeWidth={1} /></div><div className="mt-12 grid gap-5 md:grid-cols-3">{testimonials.map((item, index) => <figure data-reveal key={item.name} className={`rounded-3xl bg-[#f8f7f0] p-7 ${index === 1 ? "md:-translate-y-6" : ""}`}><div className="flex gap-1 text-[#81954f]">{[1,2,3,4,5].map((n) => <Star key={n} size={13} fill="currentColor" />)}</div><blockquote className="mt-7 font-editorial text-2xl leading-[1.25]">“{item.quote}”</blockquote><figcaption className="mt-8 border-t border-[#181b1514] pt-4"><p className="text-sm font-bold">{item.name}</p><p className="mt-1 text-xs text-[#73796c]">{item.detail}</p></figcaption></figure>)}</div></div></section>

    <section className="public-container grid gap-12 py-20 md:grid-cols-[.8fr_1fr] md:py-28"><div data-reveal><p className="eyebrow text-[#68715e]">Good to know</p><h2 className="mt-4 font-editorial text-5xl md:text-6xl">Before we<br />set the table.</h2><div className="mt-8 flex items-start gap-3 text-sm leading-6 text-[#687061]"><MapPin className="mt-1 shrink-0" size={18} /><p>Serving Hyderabad, Secunderabad and nearby farmhouses. Travel beyond 35 km is quoted transparently.</p></div><div className="mt-4 flex items-start gap-3 text-sm leading-6 text-[#687061]"><Clock3 className="mt-1 shrink-0" size={18} /><p>For 300+ guests, we recommend confirming 7–10 days ahead. Urgent dates? Call us—we will always try.</p></div></div><div data-reveal className="divide-y divide-[#181b151c] border-y border-[#181b151c]">{[
      ["Can you accommodate vegetarian and less-spicy menus?", "Yes. Vegetarian preparation is separated on request, and we can create mild portions for children or elders. Add these details to your enquiry so the founder can plan dedicated counters and utensils."],
      ["Are service staff, transport and tent rentals included?", "Package quotes cover the listed food. Service, transport and tent-house needs are confirmed after venue review and itemised separately—never hidden in a surprise final bill."],
      ["How does the volume subsidy work?", "Each package has a minimum and maximum plate window. Your discount scales smoothly within that window and clamps outside it, so the rate you see on the slider is the rate saved with your enquiry."],
      ["Can I taste the menu before a large wedding?", "Absolutely. After your initial consultation we can arrange a curated tasting for large bookings. Tasting charges, if any, are confirmed beforehand and adjusted against qualifying bookings."],
    ].map(([question, answer]) => <details key={question} className="group py-5"><summary className="flex cursor-pointer list-none items-center justify-between gap-5 font-editorial text-xl md:text-2xl">{question}<ChevronDown className="shrink-0 transition-transform group-open:rotate-180" size={20} /></summary><p className="max-w-2xl pt-4 text-sm leading-7 text-[#697063]">{answer}</p></details>)}</div></section>

    <section className="public-container pb-20 md:pb-28"><div data-reveal className="relative overflow-hidden rounded-[2rem] bg-[#c9ee65] px-6 py-14 text-center md:px-12 md:py-20"><div className="absolute -left-12 -top-20 h-56 w-56 rounded-full border border-black/10" /><div className="absolute -bottom-32 -right-10 h-72 w-72 rounded-full border border-black/10" /><p className="eyebrow relative">Your date. Your people. Your menu.</p><h2 className="relative mx-auto mt-5 max-w-4xl font-editorial text-5xl leading-[.92] md:text-8xl">Let’s make it a dawat to remember.</h2><div className="relative mt-8 flex flex-wrap justify-center gap-3"><Link href="/create-menu" className="btn-dark">Build my custom menu <ArrowUpRight size={17} /></Link><a href="tel:+919876543210" className="btn-outline">Call +91 98765 43210</a></div><div className="relative mt-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-[.65rem] font-bold uppercase tracking-wider opacity-60">{events.map((event) => <span key={event}>{event}</span>)}</div></div></section>
  </div>;
}
