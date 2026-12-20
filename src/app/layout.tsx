import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { headers } from "next/headers";
import { AppErrorReporter } from "@/components/AppErrorReporter";
import { HYDRATION_GUARD_SCRIPT } from "@/lib/hydration-guard";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Al-Hameedi Caterings | Hyderabadi Dawats, Perfectly Served", template: "%s | Al-Hameedi Caterings" },
  description: "Signature Hyderabadi catering for weddings, dawats and corporate gatherings. Explore dishes, build a custom menu and receive an instant quote.",
  keywords: ["Hyderabadi catering", "biryani catering", "wedding caterers Hyderabad", "Al-Hameedi Caterings"],
  openGraph: { title: "Al-Hameedi Caterings", description: "A feast worth gathering for.", type: "website" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#181b15" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading request headers opts every document into dynamic rendering, which
  // nonce-based CSP requires so Next.js can stamp the request nonce on scripts.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en">
      <body className="antialiased">
        {nonce ? (
          <script id="hydration-guard" nonce={nonce} dangerouslySetInnerHTML={{ __html: HYDRATION_GUARD_SCRIPT }} />
        ) : null}
        <AppErrorReporter />
        {children}
      </body>
    </html>
  );
}
