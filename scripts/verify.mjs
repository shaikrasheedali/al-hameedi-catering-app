#!/usr/bin/env node
/**
 * Run the full local verification pipeline sequentially:
 * typecheck -> lint -> unit/integration/security/system tests -> production build.
 *
 * Pass `--e2e` to also run the Playwright end-to-end suite (requires the database
 * to be running, Chromium installed, and no other DB-mutating/Playwright run active).
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const includeE2e = process.argv.slice(2).includes("--e2e");

const steps = [
  { name: "typecheck", args: ["run", "typecheck"] },
  { name: "lint", args: ["run", "lint"] },
  { name: "tests", args: ["run", "test"] },
  { name: "build", args: ["run", "build"] },
];
if (includeE2e) steps.push({ name: "e2e", args: ["run", "test:e2e"] });

function runNpm(args) {
  const execPath = process.env.npm_execpath;
  if (execPath) {
    return spawnSync(process.execPath, [execPath, ...args], { cwd: root, stdio: "inherit" });
  }
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  return spawnSync(npm, args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
}

const results = [];
for (const step of steps) {
  console.log(`\n==> ${step.name}`);
  const result = runNpm(step.args);
  const code = result.error ? 1 : (result.status ?? 1);
  results.push({ name: step.name, code });
  if (code !== 0) {
    if (result.error) console.error(result.error.message);
    console.error(`\nverify: "${step.name}" failed with exit code ${code}.`);
    process.exit(code);
  }
}

console.log("\nverify: all steps passed:");
for (const result of results) console.log(`  - ${result.name}`);
