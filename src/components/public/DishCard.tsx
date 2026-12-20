import { ArrowUpRight, Leaf } from "lucide-react";
import Image from "next/image";
import type { CatalogDish } from "@/lib/catalog";
import { money } from "@/lib/pricing";

export function DishCard({ dish, priority = false, action }: { dish: CatalogDish; priority?: boolean; action?: React.ReactNode }) {
  return <article className="dish-card group flex h-full flex-col">
    <div className="relative aspect-[4/4.7] overflow-hidden rounded-[1.4rem] bg-[#dedbd0]">
      {dish.videoUrl ? <video src={dish.videoUrl} poster={dish.imageUrl || undefined} controls muted playsInline preload="none" className="h-full w-full object-cover" aria-label={`${dish.name} motion clip`} /> : dish.imageUrl ? <Image src={dish.imageUrl} alt={dish.name} fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" loading={priority ? "eager" : "lazy"} className="dish-image object-cover" /> : <div className="grid h-full place-items-center font-editorial text-4xl">Al-Hameedi</div>}
      <div className="absolute left-3 top-3 flex gap-2">
        <span className={`flex items-center gap-1.5 rounded-full bg-[#f8f6efdf] px-3 py-2 text-[.62rem] font-bold uppercase tracking-[.08em] backdrop-blur ${dish.vegetarian ? "text-green-800" : "text-red-800"}`}><span className={`h-1.5 w-1.5 rounded-full ${dish.vegetarian ? "bg-green-700" : "bg-red-700"}`} />{dish.vegetarian ? "Vegetarian" : "Non-veg"}</span>
      </div>
      {dish.featured && <span className="absolute bottom-3 left-3 rounded-full bg-[#c9ee65] px-3 py-2 text-[.6rem] font-extrabold uppercase tracking-[.1em]">House signature</span>}
    </div>
    <div className="flex flex-1 items-start justify-between gap-4 px-1 pb-2 pt-5">
      <div><p className="eyebrow text-[#72776b]">{dish.category}</p><h3 className="mt-2 font-editorial text-[1.65rem] leading-tight">{dish.name}</h3><div className="rich-text mt-2 line-clamp-2 max-w-sm text-sm leading-6 text-[#696d63]" dangerouslySetInnerHTML={{ __html: dish.description }} /><p className="mt-3 text-sm font-bold">{money(dish.price)} <span className="font-normal text-[#777b70]">/ plate portion</span></p>{action && <div className="mt-4">{action}</div>}</div>
      <span className="dish-arrow grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#181b1522]">{dish.vegetarian ? <Leaf size={16} /> : <ArrowUpRight size={16} />}</span>
    </div>
  </article>;
}
