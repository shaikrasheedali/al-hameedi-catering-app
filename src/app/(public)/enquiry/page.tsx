import type { Metadata } from "next";
import { Clock3, MapPin, MessageCircle, Phone } from "lucide-react";
import { EnquiryForm } from "@/components/public/EnquiryForm";
import { getCatalog } from "@/lib/catalog";
import { whatsappLink } from "@/lib/pricing";

export const metadata: Metadata = { title: "Plan Your Event", description: "Tell Al-Hameedi Caterings about your celebration and receive a personal catering consultation." };
export const dynamic = "force-dynamic";

export default async function EnquiryPage({ searchParams }: { searchParams: Promise<{ package?: string; guests?: string }> }) {
  const [{ packages }, params] = await Promise.all([getCatalog(), searchParams]);
  const pkg = packages.find((item) => item.id === Number(params.package));
  return <main className="public-container grid min-h-screen items-start gap-12 pb-20 pt-32 md:pt-40 lg:grid-cols-[.8fr_1fr]"><section className="lg:sticky lg:top-32"><p className="eyebrow text-[#68715e]">Let’s plan your gathering</p><h1 className="mt-5 font-editorial text-6xl leading-[.88] md:text-8xl">Tell us who’s<br /><em className="text-[#71894a]">coming to dinner.</em></h1><p className="mt-6 max-w-md text-sm leading-7 text-[#697063]">A few details are enough to begin. The founder reviews every enquiry personally and will help you balance dishes, portions, service and budget.</p><div className="mt-9 space-y-4"><a href="tel:+919876543210" className="flex items-center gap-4 rounded-2xl border border-[#181b1512] bg-white/45 p-4 transition-transform hover:-translate-y-1"><span className="grid h-11 w-11 place-items-center rounded-full bg-[#181b15] text-white"><Phone size={18} /></span><span><strong className="block text-sm">Call the founder</strong><span className="text-xs text-[#6e7568]">+91 98765 43210 · 8 AM–10 PM</span></span></a><a href={whatsappLink("919876543210", "Salaam Al-Hameedi Caterings, I would like to plan an event.")} target="_blank" rel="noreferrer" className="flex items-center gap-4 rounded-2xl border border-[#181b1512] bg-white/45 p-4 transition-transform hover:-translate-y-1"><span className="grid h-11 w-11 place-items-center rounded-full bg-[#c9ee65]"><MessageCircle size={18} /></span><span><strong className="block text-sm">WhatsApp us</strong><span className="text-xs text-[#6e7568]">Share venue location and references</span></span></a><div className="grid grid-cols-2 gap-3 pt-3 text-xs leading-5 text-[#697063]"><p className="flex gap-2"><MapPin size={16} className="shrink-0" />Malakpet<br />Hyderabad 500024</p><p className="flex gap-2"><Clock3 size={16} className="shrink-0" />Tastings by appointment<br />Events 7 days a week</p></div></div></section><EnquiryForm pkg={pkg} initialGuests={params.guests ? Number(params.guests) : undefined} /></main>;
}
