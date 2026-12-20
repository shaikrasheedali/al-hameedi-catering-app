"use client";

import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import type { CatalogDish } from "@/lib/catalog";
import { DishCard } from "./DishCard";

const categories = ["All", "Starters", "Main Course", "Biryani & Rice", "Breads", "Desserts", "Beverages"];

export function DishGallery({ dishes }: { dishes: CatalogDish[] }) {
  const searchId = useId();
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const filtered = useMemo(() => dishes.filter((dish) => (category === "All" || dish.category === category) && (!vegOnly || dish.vegetarian) && dish.name.toLowerCase().includes(query.toLowerCase().trim())), [dishes, category, query, vegOnly]);
  return <>
    <div className="sticky top-[5.4rem] z-30 border-y border-[#181b1512] bg-[#f3f0e7ed] py-4 backdrop-blur-xl">
      <div className="public-container flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="no-scrollbar flex min-w-0 gap-2 overflow-x-auto pb-1" role="group" aria-label="Dish categories">{categories.map((item) => <button key={item} type="button" onClick={() => setCategory(item)} aria-pressed={category === item} className={`min-h-11 shrink-0 rounded-full px-4 text-xs font-bold transition-colors ${category === item ? "bg-[#181b15] text-white" : "border border-[#181b1522] hover:bg-white"}`}>{item}</button>)}</div>
        <div className="flex gap-2"><div className="relative flex-1 lg:w-60"><label htmlFor={searchId} className="sr-only">Search dishes</label><Search className="pointer-events-none absolute left-3 top-3.5 text-[#777d70]" size={16} /><input id={searchId} name="query" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a craving…" className="field min-h-11 pl-9 text-sm" /></div><button type="button" onClick={() => setVegOnly(!vegOnly)} aria-pressed={vegOnly} className={`min-h-11 shrink-0 rounded-full border px-4 text-xs font-bold ${vegOnly ? "border-green-700 bg-green-700 text-white" : "border-[#181b1522]"}`}><span className="mr-2 inline-block h-2 w-2 rounded-full bg-green-600" />Veg</button></div>
      </div>
    </div>
    <div className="public-container py-10 md:py-16"><div className="mb-8 flex items-center justify-between text-xs text-[#70766a]"><p>Showing <strong className="text-[#181b15]">{filtered.length}</strong> carefully prepared dishes</p><p>Prices are per plate portion</p></div>{filtered.length ? <div className="grid gap-x-5 gap-y-12 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{filtered.map((dish) => <DishCard key={dish.id} dish={dish} priority action={<Link href={`/create-menu?dish=${dish.id}`} className="btn-dark min-h-11 px-4"><Plus size={15} /> Add to custom menu</Link>} />)}</div> : <div className="rounded-3xl border border-dashed border-[#181b1533] py-24 text-center"><p className="font-editorial text-4xl">No dishes found.</p><p className="mt-3 text-sm text-[#70766a]">Try another category or clear your search.</p><button onClick={() => { setCategory("All"); setQuery(""); setVegOnly(false); }} className="btn-dark mt-6">Clear filters</button></div>}</div>
  </>;
}
