import path from "node:path";
import react from "@vitejs/plugin-react";
import dotenv from "dotenv";
import { defineConfig } from "vitest/config";

dotenv.config({ path: path.resolve(process.cwd(), ".env"), quiet: true });

Object.assign(process.env, { NODE_ENV: process.env.NODE_ENV ?? "test" });
process.env.LOG_LEVEL = "silent";
if (!process.env.AUTH_SECRET) {
  process.env.AUTH_SECRET = "vitest-al-hameedi-auth-secret-0123456789abcdef";
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: {
      "next/headers": path.resolve(process.cwd(), "tests/shims/next-headers.ts"),
    },
  },
  test: {
    environment: "node",
    globals: false,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/{unit,modular,integration,security,performance,system}/**/*.test.{ts,tsx}"],
    fileParallelism: false,
    testTimeout: 45_000,
    hookTimeout: 45_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "coverage",
      include: [
        "src/lib/**/*.ts",
        "src/proxy.ts",
        "src/app/api/**/*.ts",
        "src/components/**/*.tsx",
        "src/db/index.ts",
        "src/instrumentation.ts",
      ],
      exclude: ["src/lib/pdf.ts"],
    },
  },
});
