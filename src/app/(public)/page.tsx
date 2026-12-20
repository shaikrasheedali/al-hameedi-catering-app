import { HomeExperience } from "@/components/public/HomeExperience";
import { getCatalog } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const catalog = await getCatalog();
  return <HomeExperience dishes={catalog.dishes} packages={catalog.packages} />;
}
