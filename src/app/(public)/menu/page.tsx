import type { Metadata } from "next";
import { DishGallery } from "@/components/public/DishGallery";
import { getCatalog } from "@/lib/catalog";

export const metadata: Metadata = { title: "Dish Gallery", description: "Explore Hyderabadi starters, dum biryani, mains, breads, desserts and beverages." };
export const dynamic = "force-dynamic";

export default async function MenuPage() {
  const { dishes } = await getCatalog();
  return <main className="pt-[5.4rem]"><section className="public-container pb-10 pt-14 md:pb-16 md:pt-20"><p className="eyebrow text-[#68715e]">The complete kitchen journal</p><div className="mt-5 flex flex-col gap-6 md:flex-row md:items-end md:justify-between"><h1 className="font-editorial text-6xl leading-[.9] md:text-8xl">Find your<br /><em className="text-[#71894a]">favourites.</em></h1><p className="max-w-md text-sm leading-7 text-[#697063]">From the first crisp kebab to the last spoon of Qubani Ka Meetha. Every dish is prepared for gathering-sized joy, with honest per-plate pricing.</p></div></section><DishGallery dishes={dishes} /></main>;
}
