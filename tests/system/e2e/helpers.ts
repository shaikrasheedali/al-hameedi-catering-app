import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, type Page, type Request, type Response } from "@playwright/test";
import dotenv from "dotenv";
import { Pool } from "pg";

dotenv.config({ path: path.resolve(process.cwd(), ".env"), quiet: true });

export const E2E_MARKER = "__T__ e2e";
export const E2E_PASSWORD = "hameedi2026";
export const E2E_USERNAME = "founder";

export const APP_ORIGIN = new URL(
  process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3000}`,
).origin;

const SCREENSHOT_DIR = path.resolve(process.cwd(), "screenshots", "e2e");

export type CollectedIssue = {
  kind: "console" | "pageerror" | "requestfailed" | "http";
  message: string;
  url?: string;
};

export type IssueCollector = {
  issues: CollectedIssue[];
  ignoreHttpStatuses: (statuses: number[]) => void;
  ignoreConsole: (pattern: RegExp) => void;
  clear: () => void;
};

/**
 * Attach listeners that record browser console errors/warnings, uncaught page
 * errors, failed same-origin requests and unexpected same-origin HTTP error
 * responses. External hosts are ignored for network errors, but console
 * output from any origin is recorded so frontend problems never slip through.
 */
export function trackBrowserIssues(page: Page): IssueCollector {
  const issues: CollectedIssue[] = [];
  const ignoredStatuses = new Set<number>();
  const ignoredConsole: RegExp[] = [];

  page.on("console", (message) => {
    const type = message.type();
    if (type !== "error" && type !== "warning") return;
    const text = message.text();
    if (ignoredConsole.some((pattern) => pattern.test(text))) return;
    const location = message.location();
    // Third-party image hosts can drop connections independently of the app.
    // Browser-level network failure noise for an external resource URL is not a
    // frontend defect; same-origin failures are still recorded below.
    if (location.url && !location.url.startsWith(APP_ORIGIN) && /^Failed to load resource: net::ERR_/.test(text)) return;
    issues.push({
      kind: "console",
      message: `[console.${type}] ${text}`,
      url: location.url ? `${location.url}:${location.lineNumber}:${location.columnNumber}` : undefined,
    });
  });

  page.on("pageerror", (error) => {
    issues.push({ kind: "pageerror", message: `[pageerror] ${error.message}`, url: page.url() });
  });

  page.on("requestfailed", (request: Request) => {
    const url = request.url();
    if (!url.startsWith(APP_ORIGIN)) return;
    if (url.includes("_rsc=")) return;
    const failure = request.failure()?.errorText ?? "";
    if (failure.includes("ERR_ABORTED")) return;
    issues.push({
      kind: "requestfailed",
      message: `[requestfailed] ${request.method()} ${url} ${failure}`,
      url,
    });
  });

  page.on("response", (response: Response) => {
    const url = response.url();
    if (!url.startsWith(APP_ORIGIN)) return;
    if (response.status() < 400) return;
    if (ignoredStatuses.has(response.status())) return;
    issues.push({
      kind: "http",
      message: `[http ${response.status()}] ${response.request().method()} ${url}`,
      url,
    });
  });

  return {
    issues,
    ignoreHttpStatuses(statuses: number[]) {
      for (const status of statuses) ignoredStatuses.add(status);
    },
    ignoreConsole(pattern: RegExp) {
      ignoredConsole.push(pattern);
    },
    clear() {
      issues.length = 0;
    },
  };
}

export function expectNoIssues(collector: IssueCollector): void {
  expect(collector.issues, `Browser issues:\n${collector.issues.map((issue) => `${issue.kind}: ${issue.message}${issue.url ? ` @ ${issue.url}` : ""}`).join("\n")}`).toEqual([]);
}

export function screenshotPath(name: string): string {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  return path.join(SCREENSHOT_DIR, `${name}.png`);
}

/** Capture a viewport screenshot into screenshots/e2e after a short paint settle. */
export async function capture(page: Page, name: string): Promise<string> {
  const target = screenshotPath(name);
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      // Wait for fonts and eager (in-viewport/content) images so screenshots show
      // fully painted media. Remote catalog photos are best-effort and bounded.
      await page.evaluate(async () => {
        if (document.fonts) await document.fonts.ready;
        const eagerImages = Array.from(document.images).filter((image) => image.loading !== "lazy");
        await Promise.race([
          Promise.all(
            eagerImages.map(
              async (image) => {
                if (!image.complete) {
                  await new Promise<void>((resolve) => {
                    const done = () => resolve();
                    image.addEventListener("load", done, { once: true });
                    image.addEventListener("error", done, { once: true });
                    window.setTimeout(done, 12_000);
                  });
                }
                // `complete` only means the request settled; decode() ensures the
                // bitmap is ready to paint before the screenshot is captured.
                if (image.naturalWidth > 0 && typeof image.decode === "function") {
                  await image.decode().catch(() => undefined);
                }
              },
            ),
          ),
          new Promise<void>((resolve) => window.setTimeout(resolve, 15_000)),
        ]);
      });
      await page.waitForTimeout(600);
      // `caret: "initial"` avoids Playwright adding inline `caret-color` styles to
      // inputs, which would otherwise trigger React hydration-mismatch warnings when
      // a screenshot is taken before the page finishes hydrating in dev mode.
      await page.screenshot({ path: target, animations: "disabled", caret: "initial" });
      return target;
    } catch (error) {
      lastError = error;
      const message = String(error);
      // Chromium can transiently refuse captureScreenshot while the compositor is
      // busy, and dev-mode HMR can replace the execution context mid-capture;
      // wait for the reload to settle and retry a few times.
      const transient = message.includes("Unable to capture screenshot") || message.includes("Execution context was destroyed");
      if (!transient) throw error;
      await page.waitForLoadState("domcontentloaded").catch(() => undefined);
      await page.waitForTimeout(400 * attempt);
    }
  }
  throw lastError;
}

/** Navigate and require a successful document response. */
export async function gotoOk(page: Page, pathname: string): Promise<void> {
  const response = await page.goto(pathname, { waitUntil: "domcontentloaded" });
  expect(response?.status(), `GET ${pathname}`).toBe(200);
}

/**
 * Wait until React has attached its fiber/props to a server-rendered element.
 * Clicking a form button before hydration falls back to a native GET submit,
 * which can race with slow dev-mode compilation.
 */
export async function waitForHydration(page: Page, selector: string): Promise<void> {
  await expect
    .poll(
      async () => {
        try {
          return await page.evaluate((target) => {
            const element = document.querySelector(target);
            if (!element) return false;
            return Object.keys(element).some(
              (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactProps$"),
            );
          }, selector);
        } catch {
          // Dev-mode HMR can briefly replace the execution context mid-poll.
          return false;
        }
      },
      { message: `waiting for React hydration of ${selector}`, timeout: 90_000, intervals: [250, 500, 1_000] },
    )
    .toBe(true);
}

/** Sign into the staff portal using the seeded founder credentials. */
export async function loginAsStaff(page: Page): Promise<void> {
  await gotoOk(page, "/staff/login");
  await waitForHydration(page, "form");
  await page.locator('input[autocomplete="username"]').fill(E2E_USERNAME);
  await page.locator('input[autocomplete="current-password"]').fill(E2E_PASSWORD);
  const dataResponse = page.waitForResponse(
    (response) => response.url().includes("/api/staff/data") && response.status() === 200,
    { timeout: 90_000 },
  );
  await page.getByRole("button", { name: /Open Staff Portal/i }).click();
  await dataResponse;
  await expect(page).toHaveURL(/\/staff$/, { timeout: 30_000 });
  await expect(page.locator("header").getByText("Al-Hameedi · Staff Portal")).toBeVisible();
}

export function futureDateISO(daysAhead: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return date.toISOString().slice(0, 10);
}

let pool: Pool | null = null;

export function e2ePool(): Pool {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for E2E database assertions");
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, idleTimeoutMillis: 5_000 });
  }
  return pool;
}

export async function queryE2e<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await e2ePool().query(text, params as never[]);
  return result.rows as T[];
}

export async function closeE2ePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

/** Remove every row created by the E2E marker in foreign-key-safe order. */
export async function cleanupE2eData(): Promise<void> {
  const marker = "__T__ e2e%";
  const client = await e2ePool().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE enquiries SET converted_event_id = NULL, status = 'New'
        WHERE converted_event_id IN (SELECT id FROM events WHERE client_name LIKE $1 OR notes LIKE $1)`,
      [marker],
    );
    await client.query(
      `DELETE FROM event_equipment WHERE event_id IN (SELECT id FROM events WHERE client_name LIKE $1 OR notes LIKE $1)`,
      [marker],
    );
    await client.query(
      `DELETE FROM payments WHERE event_id IN (SELECT id FROM events WHERE client_name LIKE $1 OR notes LIKE $1)`,
      [marker],
    );
    await client.query(`DELETE FROM events WHERE client_name LIKE $1 OR notes LIKE $1`, [marker]);
    await client.query(`DELETE FROM enquiries WHERE name LIKE $1 OR message LIKE $1`, [marker]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
