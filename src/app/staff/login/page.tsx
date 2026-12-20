import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";
import { StaffLoginForm } from "@/components/staff/StaffLoginForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Staff Sign In",
  description: "Sign in to the private Al-Hameedi Caterings staff workspace.",
  robots: { index: false, follow: false },
};
export default async function StaffLoginPage() {
  if (await getStaffSession()) redirect("/staff");
  return <StaffLoginForm />;
}
