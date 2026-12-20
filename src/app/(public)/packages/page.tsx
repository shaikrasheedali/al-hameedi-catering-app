import type { Metadata } from "next";
import { PackageQuoteCard } from "@/components/public/PackageQuoteCard";
import { getCatalog } from "@/lib/catalog";

export const metadata: Metadata = { title: "Catering Packages", description: "Curated Hyderabadi dawat packages with transparent rolling-volume savings." };
export const dynamic = "force-dynamic";

export default async function PackagesPage() {
  const { packages } = await getCatalog();
  return <main className="pt-[5.4rem]"><section className="public-container py-14 md:py-20"><div className="grid gap-8 md:grid-cols-[1fr_.65fr] md:items-end"><div><p className="eyebrow text-[#68715e]">Curated for the way Hyderabad gathers</p><h1 className="mt-5 font-editorial text-6xl leading-[.88] md:text-8xl">One package.<br /><em className="text-[#71894a]">A complete dawat.</em></h1></div><p className="max-w-md text-sm leading-7 text-[#697063]">Start with a menu our kitchen knows by heart. Slide the guest count for an instant, deterministic quote—your per-plate rate falls smoothly as your gathering grows.</p></div><div className="mt-10 grid gap-4 rounded-3xl bg-[#e5e8da] p-5 text-xs leading-5 text-[#5f6758] sm:grid-cols-3"><p><strong className="block text-sm text-[#273022]">No slab surprises</strong>Savings increase smoothly, not in confusing jumps.</p><p><strong className="block text-sm text-[#273022]">Your quote travels with you</strong>The exact guest count and package are saved to your enquiry.</p><p><strong className="block text-sm text-[#273022]">Still completely flexible</strong>Add dietary requests or extra dishes in the enquiry notes.</p></div></section><section className="public-container grid items-start gap-7 pb-20 md:grid-cols-2 md:pb-28 xl:grid-cols-3">{packages.map((pkg) => <PackageQuoteCard key={pkg.id} pkg={pkg} priority />)}</section></main>;
}
