"use client";

import { CategoryScale, Chart as ChartJS, Filler, LinearScale, LineElement, PointElement, Tooltip } from "chart.js";
import { ArrowUpRight, Pencil, Plus, Save, Search, Trash2, UtensilsCrossed, X, ImageIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { Line } from "react-chartjs-2";
import type { CatalogDish, CatalogPackage } from "@/lib/catalog";
import { money, packageQuote, packageSliderRange, preciseMoney, pricingCurve } from "@/lib/pricing";
import type { StaffActions, StaffData } from "./types";
import { Empty, Heading, MarginGauge, Modal, StatusPill, VoiceButton } from "./ui";
import { RichTextEditor } from "./RichTextEditor";
import { MediaUpload } from "./MediaUpload";

ChartJS.register(CategoryScale, LinearScale, LineElement, PointElement, Tooltip, Filler);
const categories = ["Starters", "Main Course", "Biryani & Rice", "Breads", "Desserts", "Beverages"];
const blankDish = { name: "", category: "Starters", description: "<p></p>", price: 0, imageUrl: "", videoUrl: "", vegetarian: true, spiceLevel: 1, featured: false, published: true };
type IngredientDraft = { stockItemId: number; quantityPerPlate: number };
type RentalDraft = { equipmentId: number; quantityPer100Plates: number };

function DishEditor({ dish, data, actions, onClose }: { dish: CatalogDish | null; data: StaffData; actions: StaffActions; onClose: () => void }) {
  const idPrefix = useId();
  const [form, setForm] = useState<Record<string, unknown>>(dish ? { name: dish.name, slug: dish.slug, category: dish.category, description: dish.description, price: dish.price, imageUrl: dish.imageUrl, videoUrl: dish.videoUrl, vegetarian: dish.vegetarian, spiceLevel: dish.spiceLevel, featured: dish.featured, published: dish.published } : blankDish);
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(dish?.ingredients.map((item) => ({ stockItemId: item.stockItemId, quantityPerPlate: item.quantityPerPlate })) ?? [{ stockItemId: data.stockItems[0]?.id ?? 0, quantityPerPlate: 0.1 }]);
  const [rentals, setRentals] = useState<RentalDraft[]>(dish?.rentals.map((item) => ({ equipmentId: item.equipmentId, quantityPer100Plates: item.quantityPer100Plates })) ?? []);
  const [busy, setBusy] = useState(false);
  const update = (key: string, value: unknown) => setForm((current) => ({ ...current, [key]: value }));
  const cost = useMemo(() => {
    const food = ingredients.reduce((sum, item) => sum + (data.stockItems.find((stock) => stock.id === Number(item.stockItemId))?.unitPrice ?? 0) * Number(item.quantityPerPlate), 0);
    const equipment = rentals.reduce((sum, item) => sum + (data.equipment.find((entry) => entry.id === Number(item.equipmentId))?.rentalRate ?? 0) * Number(item.quantityPer100Plates) / 100, 0);
    return { food, equipment, total: food + equipment };
  }, [ingredients, rentals, data.stockItems, data.equipment]);
  const margin = Number(form.price) > 0 ? (Number(form.price) - cost.total) / Number(form.price) * 100 : 0;
  const save = async () => {
    if (!String(form.name).trim() || Number(form.price) <= 0) return actions.notify("Add a dish name and selling price above zero");
    setBusy(true); const saved = await actions.save("dishes", form, dish?.id, { ingredients, equipmentLinks: rentals }); setBusy(false); if (saved) onClose();
  };
  const fieldId = (key: string) => `${idPrefix}-${key}`;
  const toggles: Array<[string, string]> = [["vegetarian", "Vegetarian"], ["featured", "House signature"], ["published", "Published live"]];

  return (
    <Modal title={dish ? `Edit ${dish.name}` : "Create a new dish"} onClose={onClose} wide>
      <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <div>
            <label htmlFor={fieldId("name")} className="staff-label block">Dish name *</label>
            <input id={fieldId("name")} name="name" className="staff-input" value={String(form.name)} onChange={(e) => update("name", e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={fieldId("category")} className="staff-label block">Category</label>
              <select id={fieldId("category")} name="category" className="staff-input" value={String(form.category)} onChange={(e) => update("category", e.target.value)}>
                {categories.map((item) => <option key={item}>{item}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={fieldId("price")} className="staff-label block">Selling price / plate ₹</label>
              <input id={fieldId("price")} name="price" type="number" min="0" step="1" className="staff-input" value={Number(form.price)} onChange={(e) => update("price", Number(e.target.value))} />
            </div>
          </div>
          <div>
            <span id={fieldId("description-label")} className="staff-label block">Public description · WYSIWYG</span>
            <RichTextEditor id={fieldId("description")} name="description" label="Dish public description" value={String(form.description)} onChange={(html) => update("description", html)} />
          </div>
          <MediaUpload id={fieldId("imageUrl")} kind="image" label="Dish photo · automatic WebP" value={String(form.imageUrl)} onChange={(url) => update("imageUrl", url)} />
          <MediaUpload id={fieldId("videoUrl")} kind="video" label="Motion clip · automatic WebM" value={String(form.videoUrl)} onChange={(url) => update("videoUrl", url)} />
          <div className="grid grid-cols-2 gap-2">
            {toggles.map(([key, label]) => (
              <label key={key} htmlFor={fieldId(key)} className="flex min-h-12 items-center gap-2 rounded-xl bg-[#edf2e9] px-3 text-xs font-bold">
                <input id={fieldId(key)} name={key} type="checkbox" className="h-5 w-5 accent-[#173f35]" checked={Boolean(form[key])} onChange={(e) => update(key, e.target.checked)} />
                {label}
              </label>
            ))}
            <div>
              <label htmlFor={fieldId("spiceLevel")} className="staff-label block">Spice level 0–3</label>
              <input id={fieldId("spiceLevel")} name="spiceLevel" type="number" min="0" max="3" className="staff-input" value={Number(form.spiceLevel)} onChange={(e) => update("spiceLevel", Number(e.target.value))} />
            </div>
          </div>
        </div>
        <div className="min-w-0">
          <div className="rounded-2xl bg-[#e8efe2] p-4">
            <p className="staff-label">Live true cost per plate</p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div><p className="text-[.6rem] text-[#70806d]">Ingredients</p><p className="font-editorial text-xl">{preciseMoney(cost.food)}</p></div>
              <div><p className="text-[.6rem] text-[#70806d]">Equipment share</p><p className="font-editorial text-xl">{preciseMoney(cost.equipment)}</p></div>
              <div><p className="text-[.6rem] text-[#70806d]">True cost</p><p className="font-editorial text-xl">{preciseMoney(cost.total)}</p></div>
            </div>
            <div className="mt-3"><MarginGauge margin={margin} compact /></div>
          </div>
          <div className="mt-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold">Ingredient cost mapper</p>
                <p className="text-[.62rem] text-[#7b867e]">Exact stock quantity used per plate</p>
              </div>
              <button type="button" onClick={() => setIngredients([...ingredients, { stockItemId: data.stockItems[0]?.id ?? 0, quantityPerPlate: 0.01 }])} className="staff-btn staff-btn-soft !min-h-10 !px-3"><Plus size={14} /> Add</button>
            </div>
            <div className="space-y-2">
              {ingredients.map((item, index) => {
                const stock = data.stockItems.find((entry) => entry.id === Number(item.stockItemId));
                return (
                  <div key={index} className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] gap-2 rounded-xl border border-[#dfe5dc] p-2">
                    <select aria-label={`Ingredient ${index + 1}`} name={`ingredient-${index + 1}`} className="staff-input !min-h-11 min-w-0 text-xs" value={item.stockItemId} onChange={(e) => setIngredients(ingredients.map((row, i) => i === index ? { ...row, stockItemId: Number(e.target.value) } : row))}>
                      {data.stockItems.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {money(entry.unitPrice)}/{entry.unit}</option>)}
                    </select>
                    <label className="relative block">
                      <input aria-label={`Quantity per plate for ingredient ${index + 1}`} name={`ingredient-quantity-${index + 1}`} type="number" min="0" step="0.0001" className="staff-input !min-h-11 pr-9 text-xs" value={item.quantityPerPlate} onChange={(e) => setIngredients(ingredients.map((row, i) => i === index ? { ...row, quantityPerPlate: Number(e.target.value) } : row))} />
                      <span className="absolute right-2 top-3.5 text-[.58rem] text-[#7b867e]">{stock?.unit}</span>
                    </label>
                    <button type="button" onClick={() => setIngredients(ingredients.filter((_, i) => i !== index))} className="grid h-11 w-9 place-items-center text-red-600" aria-label={`Remove ingredient ${index + 1}`}><X size={15} /></button>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold">Equipment &amp; tent linker</p>
                <p className="text-[.62rem] text-[#7b867e]">Rental units needed per 100 plates</p>
              </div>
              <button type="button" onClick={() => setRentals([...rentals, { equipmentId: data.equipment[0]?.id ?? 0, quantityPer100Plates: 1 }])} className="staff-btn staff-btn-soft !min-h-10 !px-3"><Plus size={14} /> Add</button>
            </div>
            <div className="space-y-2">
              {rentals.map((item, index) => (
                <div key={index} className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] gap-2 rounded-xl border border-[#dfe5dc] p-2">
                  <select aria-label={`Equipment ${index + 1}`} name={`equipment-${index + 1}`} className="staff-input !min-h-11 min-w-0 text-xs" value={item.equipmentId} onChange={(e) => setRentals(rentals.map((row, i) => i === index ? { ...row, equipmentId: Number(e.target.value) } : row))}>
                    {data.equipment.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {money(entry.rentalRate)}</option>)}
                  </select>
                  <input aria-label={`Units per 100 plates for equipment ${index + 1}`} name={`equipment-quantity-${index + 1}`} type="number" min="0" step="0.1" className="staff-input !min-h-11 text-xs" value={item.quantityPer100Plates} onChange={(e) => setRentals(rentals.map((row, i) => i === index ? { ...row, quantityPer100Plates: Number(e.target.value) } : row))} />
                  <button type="button" onClick={() => setRentals(rentals.filter((_, i) => i !== index))} className="grid h-11 w-9 place-items-center text-red-600" aria-label={`Remove equipment ${index + 1}`}><X size={15} /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="sticky bottom-0 -mx-5 mt-7 flex gap-3 border-t border-[#e0e5de] bg-[#fbfcf8] p-5 md:-mx-7 md:px-7">
        <button type="button" onClick={onClose} className="staff-btn staff-btn-soft flex-1">Cancel</button>
        <button type="button" disabled={busy} onClick={save} className="staff-btn staff-btn-primary flex-[2]"><Save size={16} />{busy ? "Saving & recosting…" : "Save dish & live costing"}</button>
      </div>
    </Modal>
  );
}

export function DishesBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const searchId = useId();
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<CatalogDish | "new" | null>(null);
  const rows = data.dishes.filter((dish) => (category === "All" || dish.category === category) && dish.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <section>
      <Heading
        eyebrow="Visual dish CRUD & true costing"
        title="Your kitchen catalog."
        speech={`${data.dishes.length} dishes. ${data.dishes.filter((dish) => dish.published).length} are published to the website.`}
        action={<button onClick={() => setEditing("new")} className="staff-btn staff-btn-primary"><Plus size={16} /> Add dish</button>}
      />
      <div className="flex flex-col gap-3 md:flex-row">
        <div className="no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto">
          {["All", ...categories].map((item) => (
            <button key={item} onClick={() => setCategory(item)} aria-pressed={category === item} className={`min-h-11 shrink-0 rounded-full px-4 text-xs font-bold ${category === item ? "bg-[#173f35] text-white" : "staff-card"}`}>{item}</button>
          ))}
        </div>
        <div className="relative md:w-56">
          <label htmlFor={searchId} className="sr-only">Find dish</label>
          <Search className="pointer-events-none absolute left-3 top-3.5 text-[#78847b]" size={16} />
          <input id={searchId} name="query" value={query} onChange={(e) => setQuery(e.target.value)} className="staff-input pl-9" placeholder="Find dish…" />
        </div>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((dish) => (
          <article key={dish.id} className="staff-card overflow-hidden">
            <div className="relative aspect-[16/9] bg-[#e4e9df]">
              {dish.imageUrl ? <Image src={dish.imageUrl} alt={dish.name} fill sizes="(min-width: 1280px) 30vw, (min-width: 640px) 50vw, 100vw" loading="eager" className="object-cover" /> : <div className="grid h-full place-items-center text-[#789073]"><ImageIcon size={32} /></div>}
              <div className="absolute left-3 top-3 flex gap-2">
                <StatusPill value={dish.published ? "green" : "red"} label={dish.published ? "Live" : "Hidden"} />
                {dish.featured && <StatusPill value="amber" label="Signature" />}
              </div>
            </div>
            <div className="p-4">
              <p className="text-[.62rem] font-bold uppercase tracking-wide text-[#7b867e]">{dish.category}</p>
              <h2 className="mt-1 font-editorial text-2xl">{dish.name}</h2>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-[#f2f5ef] p-2"><p className="text-[.55rem] text-[#7b867e]">Food cost</p><p className="text-xs font-bold">{preciseMoney(dish.ingredientCost)}</p></div>
                <div className="rounded-lg bg-[#f2f5ef] p-2"><p className="text-[.55rem] text-[#7b867e]">Equip. share</p><p className="text-xs font-bold">{preciseMoney(dish.equipmentShare)}</p></div>
                <div className="rounded-lg bg-[#eaf0e3] p-2"><p className="text-[.55rem] text-[#7b867e]">Sell price</p><p className="text-xs font-bold">{money(dish.price)}</p></div>
              </div>
              <div className="mt-3"><MarginGauge margin={dish.margin} compact /></div>
              <div className="mt-4 grid grid-cols-[1fr_auto_auto] gap-2">
                <button onClick={() => setEditing(dish)} className="staff-btn staff-btn-primary"><Pencil size={15} /> Edit &amp; cost</button>
                <Link href="/menu" target="_blank" className="staff-btn staff-btn-soft !px-3" aria-label={`Preview public menu for ${dish.name}`}><ArrowUpRight size={16} /></Link>
                <button onClick={() => actions.destroy("dishes", dish.id, dish.name)} className="staff-btn staff-btn-danger !px-3" aria-label={`Delete dish ${dish.name}`}><Trash2 size={15} /></button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {!rows.length && <Empty title="No dishes in this view" text="Change category or add a fully costed dish." />}
      {editing && <DishEditor key={editing === "new" ? "new" : editing.id} dish={editing === "new" ? null : editing} data={data} actions={actions} onClose={() => setEditing(null)} />}
    </section>
  );
}

function PackageEditor({ pkg, data, actions, onClose }: { pkg: CatalogPackage | null; data: StaffData; actions: StaffActions; onClose: () => void }) {
  const idPrefix = useId();
  const [form, setForm] = useState<Record<string, unknown>>(pkg ? { name: pkg.name, slug: pkg.slug, description: pkg.description, basePrice: pkg.basePrice, minPlates: pkg.minPlates, maxPlates: pkg.maxPlates, minDiscount: pkg.minDiscount, maxDiscount: pkg.maxDiscount, imageUrl: pkg.imageUrl, featured: pkg.featured, published: pkg.published } : { name: "", description: "<p></p>", basePrice: 495, minPlates: 50, maxPlates: 500, minDiscount: 2, maxDiscount: 18, imageUrl: "", featured: false, published: true });
  const [dishIds, setDishIds] = useState<number[]>(pkg?.dishIds ?? []);
  const [previewPlates, setPreviewPlates] = useState(Number(form.minPlates));
  const [busy, setBusy] = useState(false);
  const update = (key: string, value: unknown) => setForm((current) => ({ ...current, [key]: value }));
  const pricing = { basePrice: Number(form.basePrice), minPlates: Number(form.minPlates), maxPlates: Math.max(Number(form.minPlates) + 1, Number(form.maxPlates)), minDiscount: Number(form.minDiscount), maxDiscount: Number(form.maxDiscount) };
  const previewRange = packageSliderRange(pricing);
  const previewPlatesSafe = Math.min(
    previewRange.max,
    previewRange.min +
      Math.round((Math.min(Math.max(previewPlates, previewRange.min), previewRange.max) - previewRange.min) / previewRange.step) *
        previewRange.step,
  );
  const quote = packageQuote(pricing, previewPlatesSafe);
  const curve = pricingCurve(pricing, 28);
  const save = async () => {
    if (!String(form.name).trim() || !dishIds.length) return actions.notify("Name the package and select at least one dish");
    if (Number(form.maxPlates) <= Number(form.minPlates)) return actions.notify("Maximum plates must be greater than minimum plates");
    if (Number(form.basePrice) <= 0 || Number(form.minDiscount) < 0 || Number(form.maxDiscount) > 95 || Number(form.minDiscount) > Number(form.maxDiscount)) return actions.notify("Use a positive base price and an ascending discount range from 0% to 95%");
    setBusy(true); const saved = await actions.save("packages", form, pkg?.id, { dishIds }); setBusy(false); if (saved) onClose();
  };
  const fieldId = (key: string) => `${idPrefix}-${key}`;
  const pricingFields = [
    { key: "basePrice", label: "Base price / plate ₹" },
    { key: "minPlates", label: "N minimum plates" },
    { key: "maxPlates", label: "N maximum plates" },
    { key: "minDiscount", label: "D minimum %" },
    { key: "maxDiscount", label: "D maximum %" },
  ];

  return (
    <Modal title={pkg ? `Edit ${pkg.name}` : "Build catering package"} onClose={onClose} wide>
      <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <div>
            <label htmlFor={fieldId("name")} className="staff-label block">Package name *</label>
            <input id={fieldId("name")} name="name" className="staff-input" value={String(form.name)} onChange={(e) => update("name", e.target.value)} />
          </div>
          <div>
            <span className="staff-label block">Public description · WYSIWYG</span>
            <RichTextEditor id={fieldId("description")} name="description" label="Package public description" value={String(form.description)} onChange={(html) => update("description", html)} />
          </div>
          <MediaUpload id={fieldId("imageUrl")} kind="image" label="Package cover · automatic WebP" value={String(form.imageUrl)} onChange={(url) => update("imageUrl", url)} />
          <fieldset>
            <legend className="staff-label">Bundle dishes ({dishIds.length} selected)</legend>
            <div className="max-h-72 space-y-2 overflow-auto rounded-xl border border-[#dfe5dc] p-2">
              {data.dishes.map((dish) => {
                const checked = dishIds.includes(dish.id);
                return (
                  <label key={dish.id} htmlFor={`${idPrefix}-dish-${dish.id}`} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-xs font-semibold ${checked ? "bg-[#e4eedb] text-[#36563b]" : "hover:bg-[#f2f5ef]"}`}>
                    <input id={`${idPrefix}-dish-${dish.id}`} name="dishIds" type="checkbox" className="h-4 w-4 accent-[#173f35]" checked={checked} onChange={() => setDishIds(checked ? dishIds.filter((id) => id !== dish.id) : [...dishIds, dish.id])} />
                    <span className="flex-1">{dish.name}</span>
                    <span className="text-[.6rem] text-[#7b867e]">{dish.category}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="flex gap-4">
            {[["featured", "Feature package"], ["published", "Publish live"]].map(([key, label]) => (
              <label key={key} htmlFor={fieldId(key)} className="flex items-center gap-2 text-xs font-bold">
                <input id={fieldId(key)} name={key} type="checkbox" className="h-5 w-5 accent-[#173f35]" checked={Boolean(form[key])} onChange={(e) => update(key, e.target.checked)} />
                {label}
              </label>
            ))}
          </div>
        </div>
        <div className="min-w-0">
          <div className="grid grid-cols-2 gap-3">
            {pricingFields.map((field) => (
              <div key={field.key} className={field.key === "basePrice" ? "col-span-2" : ""}>
                <label htmlFor={fieldId(field.key)} className="staff-label block">{field.label}</label>
                <input id={fieldId(field.key)} name={field.key} type="number" min="0" step={field.key.includes("Discount") ? "0.1" : "1"} className="staff-input" value={Number(form[field.key])} onChange={(e) => update(field.key, Number(e.target.value))} />
              </div>
            ))}
          </div>
          <div className="mt-4 rounded-2xl bg-[#eaf0e3] p-4">
            <p className="text-xs font-bold">Deterministic rolling window</p>
            <code className="mt-2 block text-[.65rem] leading-5 text-[#5f7059]">t = clamp((N−Nmin)/(Nmax−Nmin),0,1)<br />D(N) = Dmin + t × (Dmax−Dmin)<br />P(N) = Pbase × (1−D(N)/100)</code>
          </div>
          <div className="mt-4 h-52">
            <Line
              options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (context: { parsed: { y: number | null } }) => `${preciseMoney(context.parsed.y ?? 0)} per plate` } } }, scales: { x: { ticks: { maxTicksLimit: 5, font: { size: 9 } }, grid: { display: false } }, y: { ticks: { font: { size: 9 } } } } }}
              data={{ labels: curve.map((point) => point.plates), datasets: [{ data: curve.map((point) => point.perPlate), borderColor: "#47734d", backgroundColor: "#c9ee6544", fill: true, tension: .35, pointRadius: 0 }] }}
            />
          </div>
          <div className="mt-4 rounded-2xl border border-[#dce4d7] p-4">
            <div className="flex items-end justify-between">
              <label htmlFor={fieldId("previewPlates")} className="staff-label !mb-0">Preview plates</label>
              <output htmlFor={fieldId("previewPlates")} className="font-editorial text-3xl">{previewPlatesSafe}</output>
            </div>
            <input id={fieldId("previewPlates")} name="previewPlates" type="range" className="mt-3 w-full" min={previewRange.min} max={previewRange.max} step={previewRange.step} value={previewPlatesSafe} onChange={(e) => setPreviewPlates(Number(e.target.value))} />
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div><p className="text-[.55rem] text-[#7b867e]">Discount</p><p className="font-editorial text-xl">{quote.discount.toFixed(2)}%</p></div>
              <div><p className="text-[.55rem] text-[#7b867e]">Per plate</p><p className="font-editorial text-xl">{preciseMoney(quote.perPlate)}</p></div>
              <div><p className="text-[.55rem] text-[#7b867e]">Savings</p><p className="font-editorial text-xl text-green-700">{money(quote.savings)}</p></div>
            </div>
            <p className="mt-3 text-center font-editorial text-2xl">Total quote {money(quote.total)}</p>
          </div>
        </div>
      </div>
      <div className="mt-7 flex gap-3">
        <button type="button" onClick={onClose} className="staff-btn staff-btn-soft flex-1">Cancel</button>
        <button type="button" disabled={busy} onClick={save} className="staff-btn staff-btn-primary flex-[2]"><Save size={16} />{busy ? "Publishing…" : "Save & publish package"}</button>
      </div>
    </Modal>
  );
}

export function PackagesBoard({ data, actions }: { data: StaffData; actions: StaffActions }) {
  const [editing, setEditing] = useState<CatalogPackage | "new" | null>(null);
  return (
    <section>
      <Heading
        eyebrow="Package builder studio"
        title="Generosity at volume."
        speech={`${data.packages.length} catering packages, ${data.packages.filter((pkg) => pkg.published).length} published.`}
        action={<button onClick={() => setEditing("new")} className="staff-btn staff-btn-primary"><Plus size={16} /> Build package</button>}
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.packages.map((pkg) => {
          const quote = packageQuote(pkg, pkg.maxPlates);
          return (
            <article key={pkg.id} className="staff-card overflow-hidden">
              <div className="relative aspect-[16/9]">
                {pkg.imageUrl ? <Image src={pkg.imageUrl} alt={pkg.name} fill sizes="(min-width: 1280px) 30vw, (min-width: 768px) 50vw, 100vw" loading="eager" className="object-cover" /> : <div className="grid h-full place-items-center bg-[#e6ecdf]"><UtensilsCrossed size={32} /></div>}
                <div className="absolute left-3 top-3"><StatusPill value={pkg.published ? "green" : "red"} label={pkg.published ? "Live" : "Hidden"} /></div>
              </div>
              <div className="p-4">
                <h2 className="font-editorial text-3xl">{pkg.name}</h2>
                <p className="mt-1 text-xs text-[#7b867e]">{pkg.dishes.length} dishes · Base {money(pkg.basePrice)} / plate</p>
                <div className="mt-4 rounded-xl bg-[#eaf0e3] p-3">
                  <div className="flex justify-between text-xs"><span>{pkg.minPlates} plates</span><span>{pkg.maxPlates} plates</span></div>
                  <div className="mt-2 h-2 rounded-full bg-gradient-to-r from-[#d2b768] to-[#5d915a]" />
                  <div className="mt-2 flex justify-between text-xs font-bold"><span>{pkg.minDiscount}% off</span><span>{pkg.maxDiscount}% off</span></div>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <div><p className="text-[.6rem] text-[#7b867e]">At maximum window</p><p className="font-editorial text-xl">{preciseMoney(quote.perPlate)} / plate</p></div>
                  <VoiceButton text={`${pkg.name}. Base ${money(pkg.basePrice)} per plate. At ${pkg.maxPlates} plates, ${preciseMoney(quote.perPlate)} per plate.`} />
                </div>
                <div className="mt-4 grid grid-cols-[1fr_auto_auto] gap-2">
                  <button onClick={() => setEditing(pkg)} className="staff-btn staff-btn-primary"><Pencil size={15} /> Edit &amp; preview</button>
                  <Link href="/packages" target="_blank" className="staff-btn staff-btn-soft !px-3" aria-label={`Preview public packages page for ${pkg.name}`}><ArrowUpRight size={16} /></Link>
                  <button onClick={() => actions.destroy("packages", pkg.id, pkg.name)} className="staff-btn staff-btn-danger !px-3" aria-label={`Delete package ${pkg.name}`}><Trash2 size={15} /></button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {editing && <PackageEditor key={editing === "new" ? "new" : editing.id} pkg={editing === "new" ? null : editing} data={data} actions={actions} onClose={() => setEditing(null)} />}
    </section>
  );
}
