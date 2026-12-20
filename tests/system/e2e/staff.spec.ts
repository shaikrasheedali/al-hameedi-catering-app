import { expect, test } from "@playwright/test";
import {
  E2E_MARKER,
  capture,
  cleanupE2eData,
  closeE2ePool,
  expectNoIssues,
  futureDateISO,
  gotoOk,
  loginAsStaff,
  queryE2e,
  trackBrowserIssues,
  type IssueCollector,
} from "./helpers";

let issues: IssueCollector;

const STAFF_MODULES = [
  "Today’s Overview",
  "Events & Prep",
  "Enquiries Inbox",
  "Money Command Center",
  "Client Billing & Invoices",
  "Dish Catalog & Costing",
  "Packages Studio",
  "Vendors & Purchases",
  "Equipment & Tent House",
  "Forward Stock Planning",
  "Workforce & Payroll",
  "Monthly Expenses",
] as const;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await cleanupE2eData();
});

test.beforeEach(async ({ page }) => {
  issues = trackBrowserIssues(page);
});

test.afterEach(async () => {
  expectNoIssues(issues);
});

test.afterAll(async () => {
  await cleanupE2eData();
  await closeE2ePool();
});

test("unauthenticated visitors are redirected from the staff portal to login", async ({ page }) => {
  await gotoOk(page, "/staff");
  await expect(page).toHaveURL(/\/staff\/login$/);
  await expect(page.getByRole("heading", { level: 2, name: "Welcome back." })).toBeVisible();
  await expect(page.getByLabel("Username")).toHaveValue("founder");
  await expect(page.getByRole("button", { name: /Open Staff Portal/i })).toBeVisible();
  await capture(page, "staff-login");
});

test("founder signs in, visits every workspace module and signs out", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const store = window as unknown as { __staffCspViolations: Array<Record<string, unknown>> };
    store.__staffCspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      store.__staffCspViolations.push({
        violatedDirective: event.violatedDirective,
        effectiveDirective: event.effectiveDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
        lineNumber: event.lineNumber,
        sample: event.sample,
      });
    });
  });
  await loginAsStaff(page);
  const sidebar = page.getByRole("navigation", { name: "Staff modules" });
  await expect(sidebar).toBeVisible();
  await expect(page.getByText("Secure session")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  const guardCheck = await page.evaluate(() => {
    const guard = document.getElementById("hydration-guard") as HTMLScriptElement | null;
    return {
      present: Boolean(guard),
      nonce: guard ? guard.nonce || guard.getAttribute("nonce") || "" : "",
    };
  });
  expect(guardCheck.present).toBe(true);
  expect(guardCheck.nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  await capture(page, "staff-overview");

  const screenshotTargets: Record<string, string> = {
    "Events & Prep": "staff-events",
    "Money Command Center": "staff-finance",
    "Dish Catalog & Costing": "staff-dishes",
    "Packages Studio": "staff-packages",
  };

  for (const label of STAFF_MODULES) {
    const button = sidebar.getByRole("button", { name: new RegExp(escapeRegExp(label)) }).first();
    await expect(button, `module ${label}`).toBeVisible();
    await button.click();
    await expect(page.locator("header").getByText(label, { exact: true })).toBeVisible();
    await expect(page.locator("main h1").first(), `heading for ${label}`).toBeVisible();
    if (screenshotTargets[label]) await capture(page, screenshotTargets[label]);
  }

  const staffViolations = await page.evaluate(
    () => (window as unknown as { __staffCspViolations?: unknown[] }).__staffCspViolations ?? [],
  );
  expect(staffViolations, "CSP violations across staff workspace modules").toEqual([]);

  // Authenticated staff visiting the login route are bounced back to the portal.
  await gotoOk(page, "/staff/login");
  await expect(page).toHaveURL(/\/staff$/);
  await expect(page.locator("header").getByText("Al-Hameedi · Staff Portal")).toBeVisible();

  await page.getByRole("button", { name: "Safe sign out" }).click();
  await expect(page).toHaveURL(/\/staff\/login$/);
  await expect(page.getByRole("heading", { level: 2, name: "Welcome back." })).toBeVisible();

  // The session cookie is cleared, so the portal redirects again.
  await gotoOk(page, "/staff");
  await expect(page).toHaveURL(/\/staff\/login$/);
  await expect(page.getByRole("button", { name: /Open Staff Portal/i })).toBeVisible();
});

test("staff inbox shows a new enquiry and converts it into a confirmed event", async ({ page, request }) => {
  const name = "Farhan Qureshi";
  const message = `${E2E_MARKER} inbox conversion flow`;
  const createResponse = await request.post("/api/enquiries", {
    data: {
      name,
      phone: "+91 98765 43210",
      eventDate: futureDateISO(28),
      guests: 80,
      eventType: "Wedding",
      location: "E2E Function Hall",
      message,
    },
  });
  expect(createResponse.status()).toBe(201);
  const created = (await createResponse.json()) as { enquiry: { id: number } };

  await loginAsStaff(page);
  await page
    .getByRole("navigation", { name: "Staff modules" })
    .getByRole("button", { name: /Enquiries Inbox/ })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Enquiries into action." })).toBeVisible();

  const article = page.locator("article", { hasText: name });
  await expect(article).toBeVisible();
  await expect(article).toContainText(`Enquiry AH-${created.enquiry.id}`);
  await expect(article).toContainText("E2E Function Hall");
  await expect(article).toContainText("New");
  await capture(page, "staff-enquiries");

  const convertResponsePromise = page.waitForResponse(
    (response) => response.url().includes("/api/staff/convert-enquiry") && response.request().method() === "POST",
  );
  await article.getByRole("button", { name: /Convert to Event/i }).click();
  const convertResponse = await convertResponsePromise;
  expect(convertResponse.status()).toBe(201);
  const convertBody = (await convertResponse.json()) as { ok: boolean; eventId: number };
  expect(convertBody.ok).toBe(true);

  await expect(page.getByText("Enquiry converted to a confirmed event")).toBeVisible();
  // Converted enquiries leave the default "New" inbox filter and appear under "Converted".
  await page.getByRole("button", { name: "Converted", exact: true }).click();
  await expect(article).toBeVisible();
  await expect(article.getByRole("button", { name: /View converted event/i })).toBeVisible();
  await expect(article).toContainText("Converted");

  const enquiries = await queryE2e<{ status: string; converted_event_id: number | null }>(
    "SELECT status, converted_event_id FROM enquiries WHERE id = $1",
    [created.enquiry.id],
  );
  expect(enquiries[0]).toEqual({ status: "Converted", converted_event_id: convertBody.eventId });
  const events = await queryE2e<{ id: number; client_name: string; status: string; guests: number }>(
    "SELECT id, client_name, status, guests FROM events WHERE id = $1",
    [convertBody.eventId],
  );
  expect(events[0]).toEqual({ id: convertBody.eventId, client_name: name, status: "Confirmed", guests: 80 });

  await article.getByRole("button", { name: /View converted event/i }).click();
  await expect(page.locator("header").getByText("Events & Prep", { exact: true })).toBeVisible();
  await expect(page.locator("main").getByText(name).first()).toBeVisible();
});

test.describe("mobile staff workspace", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("mobile dock opens extra modules and navigates the workspace", async ({ page }) => {
    test.setTimeout(120_000);
    await loginAsStaff(page);
    await expect(page.getByText("Secure session")).toBeHidden();
    const dock = page.getByRole("navigation", { name: "Mobile staff dock" });
    await expect(dock).toBeVisible();
    await capture(page, "staff-mobile-overview");

    await dock.getByRole("button", { name: "More" }).click();
    const dialog = page.getByRole("dialog", { name: "All workspace modules" });
    await expect(dialog).toBeVisible();
    await capture(page, "staff-mobile-modules");

    await dialog.getByRole("button", { name: /Enquiries Inbox/ }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("header").getByText("Enquiries Inbox", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Enquiries into action." })).toBeVisible();

    await dock.getByRole("button", { name: "Home" }).click();
    await expect(page.locator("header").getByText("Today’s Overview", { exact: true })).toBeVisible();
  });
});
