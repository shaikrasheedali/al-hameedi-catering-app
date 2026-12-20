import { afterEach, vi } from "vitest";

// Test environment configuration (kept after vitest.config dotenv load).
process.env.LOG_LEVEL = "silent";
if (!process.env.AUTH_SECRET) {
  process.env.AUTH_SECRET = "vitest-al-hameedi-auth-secret-0123456789abcdef";
}

if (typeof window !== "undefined") {
  await import("@testing-library/jest-dom/vitest");
  const { cleanup } = await import("@testing-library/react");
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
}
