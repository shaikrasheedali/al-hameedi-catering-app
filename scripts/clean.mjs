#!/usr/bin/env node
/**
 * Remove generated build, test and coverage artifacts. Uploaded media, `.env`
 * and `node_modules` are never touched. Stop `npm run dev` before running this
 * script because it removes `.next`.
 */
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targets = [
  ".next",
  "coverage",
  "screenshots",
  "test-results",
  "playwright-report",
  "tests/.tmp",
  "tests/reports",
  "tsconfig.tsbuildinfo",
  "next-env.d.ts",
];

let removed = 0;
for (const target of targets) {
  const fullPath = path.join(root, target);
  if (!existsSync(fullPath)) continue;
  rmSync(fullPath, { recursive: true, force: true });
  console.log(`removed ${target}`);
  removed += 1;
}
console.log(removed ? `clean: removed ${removed} generated path(s).` : "clean: nothing to remove.");
