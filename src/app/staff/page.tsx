import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";
import { StaffPortal } from "@/components/staff/StaffPortal";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Staff Portal",
  description: "Private Al-Hameedi Caterings workspace for events, menus, billing, sourcing and payroll.",
  robots: { index: false, follow: false },
};
export default async function StaffPage() {
  if (!(await getStaffSession())) redirect("/staff/login");
  return <StaffPortal />;
}
