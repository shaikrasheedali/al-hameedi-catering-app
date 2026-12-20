"use client";

import { ArrowRight, Check, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { CatalogPackage } from "@/lib/catalog";
import { money, packageQuote, packageSliderRange, preciseMoney } from "@/lib/pricing";

export function PackageQuoteCard({ pkg, dark = false, priority = false }: { pkg: CatalogPackage; dark?: boolean; priority?: boolean }) {
  const [plates, setPlates] = useState(pkg.minPlates);
  const quote = useMemo(() => packageQuote(pkg, plates), [pkg, plates]);
  const href = `/enquiry?package=${pkg.id}&guests=${plates}`;
  // Keep min/max/step aligned with minPlates so the initial value is a valid step.
  const { min, max, step } = packageSliderRange(pkg);
  return <article className={`overflow-hidden rounded-[1.8rem] ${dark ? "bg-[#252a20] text-white" : "border border-[#181b1514] bg-[#fbfaf5]"}`}>
    <div className="relative aspect-[16/9] overflow-hidden">
      {pkg.imageUrl && <Image src={pkg.imageUrl} alt={`${pkg.name} catering package`} fill sizes="(min-width: 1024px) 50vw, 100vw" loading={priority ? "eager" : "lazy"} className="object-cover transition-transform duration-700 hover:scale-105" />}
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
      {pkg.featured && <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-[#c9ee65] px-3 py-2 text-[.62rem] font-extrabold uppercase tracking-wider text-black"><Sparkles size={12} /> Most loved</span>}
      <div className="absolute bottom-5 left-5 right-5"><p className="eyebrow text-white/70">{pkg.dishes.length} dishes · live volume savings</p><h3 className="mt-1 font-editorial text-4xl text-white md:text-5xl">{pkg.name}</h3></div>
    </div>
    <div className="p-5 md:p-7">
      <div className={`rich-text text-sm leading-6 ${dark ? "text-white/65" : "text-[#676d61]"}`} dangerouslySetInnerHTML={{ __html: pkg.description }} />
      <div className="mt-5 flex flex-wrap gap-2">{pkg.dishes.map((dish) => <span key={dish.id} className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[.65rem] ${dark ? "bg-white/8 text-white/75" : "bg-[#eceee4] text-[#505a49]"}`}><Check size={11} />{dish.name}</span>)}</div>
      <div className={`mt-7 rounded-2xl p-5 ${dark ? "bg-black/20" : "bg-[#eef1e5]"}`}>
        <div className="flex items-end justify-between gap-3"><label htmlFor={`plates-${pkg.id}`} className="eyebrow">Slide your guest count</label><output htmlFor={`plates-${pkg.id}`} className="font-editorial text-4xl">{plates}</output></div>
        <input id={`plates-${pkg.id}`} name={`plates-${pkg.id}`} type="range" min={min} max={max} step={step} value={plates} onChange={(event) => setPlates(Number(event.target.value))} className="mt-5 h-2 w-full cursor-pointer" aria-valuetext={`${plates} plates, ${quote.discount.toFixed(1)} percent discount`} />
        <div className={`mt-2 flex justify-between text-[.62rem] ${dark ? "text-white/45" : "text-[#737a6b]"}`}><span>{pkg.minPlates} plates · {pkg.minDiscount}%</span><span>{pkg.maxPlates} plates · {pkg.maxDiscount}%</span></div>
        <div className="mt-5 grid grid-cols-3 gap-2 border-t border-current/10 pt-4">
          <div><p className={`text-[.6rem] uppercase tracking-wider ${dark ? "text-white/45" : "text-[#737a6b]"}`}>Per plate</p><p className="mt-1 font-editorial text-2xl">{preciseMoney(quote.perPlate)}</p></div>
          <div><p className={`text-[.6rem] uppercase tracking-wider ${dark ? "text-white/45" : "text-[#737a6b]"}`}>You save</p><p className="mt-1 font-editorial text-2xl text-[#72973e]">{money(quote.savings)}</p></div>
          <div className="text-right"><p className={`text-[.6rem] uppercase tracking-wider ${dark ? "text-white/45" : "text-[#737a6b]"}`}>Total quote</p><p className="mt-1 font-editorial text-2xl">{money(quote.total)}</p></div>
        </div>
        <p className={`mt-3 text-xs ${dark ? "text-white/55" : "text-[#697160]"}`}>{quote.discount.toFixed(2)}% volume subsidy applied{!quote.inWindow ? " · window rate clamped" : " · inside savings window"}</p>
      </div>
      <Link href={href} className={`${dark ? "btn-primary" : "btn-dark"} mt-5 w-full`}>Reserve this quote <ArrowRight size={16} /></Link>
    </div>
  </article>;
}
