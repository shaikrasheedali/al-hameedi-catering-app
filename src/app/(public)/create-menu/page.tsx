import type { Metadata } from "next";
import { MenuBuilder } from "@/components/public/MenuBuilder";
import { getCatalog } from "@/lib/catalog";

export const metadata: Metadata = { title: "Create Your Menu", description: "Build a custom catering menu, receive an instant quote and download your branded PDF." };
export const dynamic = "force-dynamic";

export default async function CreateMenuPage({ searchParams }: { searchParams: Promise<{ dish?: string }> }) {
  const [{ dishes }, params] = await Promise.all([getCatalog(), searchParams]);
  return <MenuBuilder dishes={dishes} initialDishId={params.dish ? Number(params.dish) : undefined} />;
}
