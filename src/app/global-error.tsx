"use client";

import { useEffect } from "react";
import { reportClientEvent } from "@/components/AppErrorReporter";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportClientEvent({
      level: "error",
      message: error.message || "Global application error",
      source: "app.global-error-boundary",
      stack: error.stack,
      context: { digest: error.digest ?? null },
    });
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f3f0e7", color: "#181b15" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "24px" }}>
          <section style={{ maxWidth: 520, textAlign: "center", background: "#fbfaf5", borderRadius: 24, padding: 40, border: "1px solid #181b1514" }}>
            <p style={{ fontSize: 11, letterSpacing: ".18em", textTransform: "uppercase", color: "#68715e" }}>Al-Hameedi Caterings</p>
            <h1 style={{ fontSize: 36, margin: "16px 0 0", lineHeight: 1.1 }}>Something went wrong.</h1>
            <p style={{ fontSize: 14, lineHeight: 1.7, color: "#697063" }}>
              We have recorded the problem. Please try again in a moment.
            </p>
            <button
              type="button"
              onClick={() => reset()}
              style={{ marginTop: 16, minHeight: 44, padding: "0 22px", borderRadius: 999, border: 0, background: "#181b15", color: "#fff", fontWeight: 700, cursor: "pointer" }}
            >
              Try again
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
