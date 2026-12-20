"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportClientEvent } from "@/components/AppErrorReporter";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportClientEvent({
      level: "error",
      message: error.message || "Application error",
      source: "app.error-boundary",
      stack: error.stack,
      context: { digest: error.digest ?? null },
    });
  }, [error]);

  return (
    <main className="grid min-h-screen place-items-center bg-[#f3f0e7] px-5 py-16 text-[#181b15]">
      <section className="w-full max-w-lg rounded-[2rem] border border-[#181b1514] bg-[#fbfaf5] p-8 text-center shadow-[0_20px_70px_#28351c0c] md:p-12">
        <p className="eyebrow text-[#68715e]">Al-Hameedi Caterings</p>
        <h1 className="mt-4 font-editorial text-4xl leading-tight md:text-5xl">Something went wrong at the table.</h1>
        <p className="mx-auto mt-4 max-w-sm text-sm leading-7 text-[#697063]">
          We have recorded the problem and our team will look into it. Please try again, or return to the home page.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => reset()} className="btn-dark">
            Try again
          </button>
          <Link href="/" className="btn-outline">
            Back to home
          </Link>
        </div>
      </section>
    </main>
  );
}
