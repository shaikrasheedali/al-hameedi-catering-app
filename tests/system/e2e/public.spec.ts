import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import {
  E2E_MARKER,
  capture,
  cleanupE2eData,
  closeE2ePool,
  expectNoIssues,
  futureDateISO,
  gotoOk,
  queryE2e,
  trackBrowserIssues,
  type IssueCollector,
  waitForHydration,
} from "./helpers";

let issues: IssueCollector;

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

test("home page renders the hero, navigation and featured content cleanly", async ({ page }) => {
  await gotoOk(page, "/");
  await expect(page).toHaveTitle(/Al-Hameedi Caterings/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("A feast worth");
  await expect(page.getByRole("link", { name: /Create your menu/i }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Explore packages/i }).first()).toBeVisible();
  await expect(page.getByText("House signatures.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  await capture(page, "public-home");

  // Scroll deep into the home page to exercise GSAP ScrollTrigger + Lenis.
  // Dev-mode HMR can replace the execution context mid-call on a cold server,
  // so retry the scroll until it lands on a stable document.
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.55));
  }).toPass({ timeout: 15_000 });
  await page.waitForTimeout(800);
  await expect(page.locator("footer")).toContainText("Al-Hameedi Caterings");
});

test("dish gallery filters dishes and links into the custom menu builder", async ({ page }) => {
  await gotoOk(page, "/menu");
  await expect(page).toHaveTitle(/Dish Gallery/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("favourites.");
  const addLinks = page.getByRole("link", { name: /Add to custom menu/i });
  const initialCount = await addLinks.count();
  expect(initialCount).toBeGreaterThanOrEqual(20);
  await capture(page, "public-menu");

  const search = page.getByPlaceholder("Find a craving…");
  await search.fill("Biryani");
  const filteredCount = await addLinks.count();
  expect(filteredCount).toBeGreaterThan(0);
  expect(filteredCount).toBeLessThan(initialCount);
  await expect(addLinks.first()).toBeVisible();

  await search.fill("no-such-dish-xyz");
  await expect(page.getByText("No dishes found.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(search).toHaveValue("");
  expect(await addLinks.count()).toBe(initialCount);

  await addLinks.first().click();
  await expect(page).toHaveURL(/\/create-menu\?dish=\d+/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("your way.");
  await expect(page.getByRole("button", { name: /^Remove (?!\d+ guests)/ })).toHaveCount(1);
});

test("packages page updates live quotes and carries the quote to the enquiry form", async ({ page }) => {
  await gotoOk(page, "/packages");
  await expect(page).toHaveTitle(/Catering Packages/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("A complete dawat.");
  await expect(page.getByRole("link", { name: /Reserve this quote/i }).first()).toBeVisible();
  await capture(page, "public-packages");

  const firstCard = page.locator("article").first();
  const slider = firstCard.locator('input[type="range"]');
  const output = firstCard.locator("output");
  const initialOutput = await output.textContent();
  const min = Number((await slider.getAttribute("min")) ?? "0");
  const max = Number(await slider.getAttribute("max"));
  const step = Number((await slider.getAttribute("step")) ?? "1");
  const target = Math.min(max, min + Math.max(1, Math.floor((max - min) / 2 / step)) * step);
  await slider.evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, target);
  await expect(output).toHaveText(String(target));
  expect(initialOutput).not.toBe(String(target));
  const quoteLink = firstCard.getByRole("link", { name: /Reserve this quote/i });
  await expect(quoteLink).toHaveAttribute("href", new RegExp(`package=\\d+&guests=${target}`));

  await quoteLink.click();
  await expect(page).toHaveURL(new RegExp(`/enquiry\\?package=\\d+&guests=${target}`));
  await expect(page.getByText("Selected package")).toBeVisible();
  await expect(page.getByLabel("Guests *")).toHaveValue(String(target));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("coming to dinner.");
});

test("enquiry form submits, shows confirmation and persists the record", async ({ page, request }) => {
  const catalogResponse = await request.get("/api/catalog");
  expect(catalogResponse.status()).toBe(200);
  const catalog = (await catalogResponse.json()) as { packages: Array<{ id: number; minPlates: number }> };
  expect(catalog.packages.length).toBeGreaterThan(0);
  const pkg = catalog.packages[0];

  await gotoOk(page, `/enquiry?package=${pkg.id}&guests=120`);
  await expect(page.getByText("Selected package")).toBeVisible();
  await capture(page, "public-enquiry");

  const name = "Ayesha Khan";
  const eventDate = futureDateISO(21);
  await page.getByLabel("Your name *").fill(name);
  await page.getByLabel("Mobile number *").fill("98765 43210");
  await page.getByLabel("Event date *").fill(eventDate);
  await page.getByLabel("Guests *").fill("120");
  await page.getByLabel("Occasion").selectOption("Nikah");
  await page.getByLabel("Venue / area").fill("Grand Royal Function Hall");
  await page.getByLabel("Tell us about your table").fill(`${E2E_MARKER} Please include a vegetarian counter.`);

  const createResponse = page.waitForResponse(
    (response) => response.url().includes("/api/enquiries") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: /Send my enquiry/i }).click();
  const response = await createResponse;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { ok: boolean; enquiry: { id: number } };
  expect(payload.ok).toBe(true);

  await expect(page.getByRole("heading", { level: 2, name: /Shukriya/ })).toBeVisible();
  await expect(page.getByText(`Enquiry AH-${payload.enquiry.id}`)).toBeVisible();
  await expect(page.getByRole("link", { name: /Continue on WhatsApp/i })).toBeVisible();
  await capture(page, "public-enquiry-success");

  const rows = await queryE2e<{
    name: string;
    phone: string;
    event_date: string;
    guests: number;
    event_type: string;
    location: string;
    message: string;
    package_id: number;
    status: string;
  }>(
    "SELECT name, phone, to_char(event_date, 'YYYY-MM-DD') AS event_date, guests, event_type, location, message, package_id, status FROM enquiries WHERE id = $1",
    [payload.enquiry.id],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    name,
    guests: 120,
    event_date: eventDate,
    event_type: "Nikah",
    location: "Grand Royal Function Hall",
    package_id: pkg.id,
    status: "New",
  });
  expect(rows[0].message).toContain(E2E_MARKER);
});

test("custom menu builder submits an enquiry, downloads a PDF and stores the selection", async ({ page }) => {
  test.setTimeout(120_000);
  await gotoOk(page, "/create-menu");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("your way.");
  await capture(page, "public-create-menu");

  const firstDish = page.locator('main button[aria-pressed]').filter({ hasText: "/ plate" }).first();
  await expect(firstDish).toBeVisible();
  const dishText = (await firstDish.textContent()) ?? "";
  expect(dishText.length).toBeGreaterThan(3);
  await firstDish.click();
  await expect(firstDish).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /^Remove (?!\d+ guests)/ })).toHaveCount(1);

  const guestInput = page.getByLabel("Guest count");
  await guestInput.fill("150");
  const name = "Zoya Fatima";
  const eventDate = futureDateISO(25);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Phone").fill("9876543210");
  await page.getByLabel("Event date").fill(eventDate);
  await page.getByLabel("Occasion").selectOption("Wedding");
  await page.getByLabel("Venue / area").fill("Community Banquet Hall");
  await page.getByLabel("Dietary & service notes").fill(`${E2E_MARKER} mild spice please`);

  const downloadPromise = page.waitForEvent("download");
  const createResponse = page.waitForResponse(
    (response) => response.url().includes("/api/enquiries") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: /Place enquiry & download PDF/i }).click();
  const response = await createResponse;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as {
    ok: boolean;
    enquiry: { id: number };
    menuItems: Array<{ name: string; quantity: number }>;
    quote: { total: number; perPlate: number };
  };
  expect(payload.ok).toBe(true);
  expect(payload.menuItems).toHaveLength(1);
  expect(payload.quote.total).toBeGreaterThan(0);

  const download = await downloadPromise;
  const suggested = download.suggestedFilename();
  expect(suggested.toLowerCase()).toContain(".pdf");
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  const pdfBytes = await readFile(downloadPath as string);
  expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  expect(pdfBytes.length).toBeGreaterThan(1000);

  await expect(page.getByRole("heading", { level: 1 })).toContainText("ready to share.");
  await expect(page.getByText(`Enquiry AH-${payload.enquiry.id} received`)).toBeVisible();
  await expect(page.getByRole("button", { name: /Download PDF again/i })).toBeVisible();
  await capture(page, "public-create-menu-success");

  const rows = await queryE2e<{
    name: string;
    guests: number;
    menu_items: Array<{ dishId: number; name: string; quantity: number }>;
    quoted_total: string;
    per_plate: string;
    status: string;
  }>(
    "SELECT name, guests, menu_items, quoted_total, per_plate, status FROM enquiries WHERE id = $1",
    [payload.enquiry.id],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].name).toBe(name);
  expect(rows[0].guests).toBe(150);
  expect(rows[0].menu_items).toHaveLength(1);
  expect(rows[0].menu_items[0]).toMatchObject({ quantity: 150 });
  expect(rows[0].menu_items[0].name).toBe(payload.menuItems[0].name);
  expect(Number(rows[0].quoted_total)).toBeCloseTo(payload.quote.total, 2);
  expect(rows[0].status).toBe("New");
});

test("public header navigation moves between all marketing pages", async ({ page }) => {
  await gotoOk(page, "/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await nav.getByRole("link", { name: "Dish Gallery" }).click();
  await expect(page).toHaveURL(/\/menu$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("favourites.");

  await nav.getByRole("link", { name: "Packages" }).click();
  await expect(page).toHaveURL(/\/packages$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("complete dawat.");

  await nav.getByRole("link", { name: "Create Menu" }).click();
  await expect(page).toHaveURL(/\/create-menu$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("your way.");

  await nav.getByRole("link", { name: "Enquiry" }).click();
  await expect(page).toHaveURL(/\/enquiry$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("coming to dinner.");

  await nav.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("A feast worth");
});

test("API contract and security headers hold over real HTTP", async ({ request }) => {
  const home = await request.get("/");
  expect(home.status()).toBe(200);
  const headers = home.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=()");
  expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
  expect(headers["x-dns-prefetch-control"]).toBe("off");
  expect(headers["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains; preload");
  expect(headers["x-powered-by"]).toBeUndefined();

  const homeCsp = headers["content-security-policy"] ?? "";
  const homeNonce = /'nonce-([^']+)'/.exec(homeCsp)?.[1];
  expect(homeCsp).toContain("default-src 'self'");
  expect(homeCsp).toContain(`script-src 'self' 'nonce-${homeNonce}' 'strict-dynamic'`);
  expect(homeCsp).toContain("object-src 'none'");
  expect(homeCsp).toContain("frame-ancestors 'none'");
  expect(homeCsp).toContain("base-uri 'self'");
  expect(homeCsp).toContain("form-action 'self'");
  expect(homeCsp).not.toContain("upgrade-insecure-requests");
  if (process.env.NODE_ENV === "production") {
    expect(homeCsp).not.toContain("'unsafe-eval'");
    expect(homeCsp).not.toContain(" ws:");
  } else {
    expect(homeCsp).toContain("'unsafe-eval'");
    expect(homeCsp).toContain("connect-src 'self' ws: wss:");
  }
  expect(homeNonce).toBeTruthy();

  // Every server-rendered script carries the request nonce.
  const homeHtml = await home.text();
  const scriptOpenTags = homeHtml.match(/<script\b[^>]*>/g) ?? [];
  expect(scriptOpenTags.length).toBeGreaterThan(10);
  for (const tag of scriptOpenTags) {
    expect(tag, tag.slice(0, 120)).toContain(`nonce="${homeNonce}"`);
  }
  expect(homeHtml).toContain('id="hydration-guard"');

  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(health.headers()["x-frame-options"]).toBe("DENY");
  expect(health.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(health.headers()["cache-control"]).toBe("no-store");
  expect(health.headers()["x-request-id"]).toBeTruthy();
  expect(health.headers()["content-security-policy"]).toContain("default-src 'self'");
  expect(await health.json()).toEqual({
    status: "ok",
    service: "Al-Hameedi Caterings",
    database: "connected",
  });

  const catalog = await request.get("/api/catalog");
  expect(catalog.status()).toBe(200);
  expect(catalog.headers()["cache-control"]).toBe("no-store");
  expect(catalog.headers()["content-security-policy"]).toContain("script-src 'self' 'nonce-");
  const catalogBody = (await catalog.json()) as { dishes: unknown[]; packages: unknown[] };
  expect(catalogBody.dishes.length).toBeGreaterThanOrEqual(20);
  expect(catalogBody.packages.length).toBeGreaterThanOrEqual(1);

  const login = await request.get("/staff/login");
  expect(login.status()).toBe(200);
  const loginCsp = login.headers()["content-security-policy"] ?? "";
  const loginNonce = /'nonce-([^']+)'/.exec(loginCsp)?.[1];
  expect(loginNonce).toBeTruthy();
  expect(loginNonce).not.toBe(homeNonce);
  const loginHtml = await login.text();
  for (const tag of loginHtml.match(/<script\b[^>]*>/g) ?? []) {
    expect(tag, tag.slice(0, 120)).toContain(`nonce="${loginNonce}"`);
  }

  const missing = await request.get("/this-page-does-not-exist");
  expect(missing.status()).toBe(404);
  expect(missing.headers()["content-security-policy"]).toContain("default-src 'self'");
  expect(missing.headers()["x-content-type-options"]).toBe("nosniff");

  const staffData = await request.get("/api/staff/data");
  expect(staffData.status()).toBe(401);
  expect(staffData.headers()["cache-control"]).toBe("no-store");
  expect(staffData.headers()["content-security-policy"]).toContain("default-src 'self'");
  expect(await staffData.json()).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });

  const invalidEnquiry = await request.post("/api/enquiries", {
    headers: { "content-type": "text/plain" },
    data: JSON.stringify({ name: "x" }),
  });
  expect(invalidEnquiry.status()).toBe(415);
  expect(invalidEnquiry.headers()["content-security-policy"]).toContain("default-src 'self'");
  expect(await invalidEnquiry.json()).toEqual({
    error: "Content-Type must be application/json",
    code: "UNSUPPORTED_MEDIA_TYPE",
  });

  issues.ignoreHttpStatuses([401, 404, 415]);
  expectNoIssues(issues);
});

test("browser enforces the nonce CSP across public pages without violations", async ({ page }) => {
  await page.addInitScript(() => {
    const store = window as unknown as { __cspViolations: Array<Record<string, unknown>> };
    store.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      store.__cspViolations.push({
        violatedDirective: event.violatedDirective,
        effectiveDirective: event.effectiveDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
        lineNumber: event.lineNumber,
        sample: event.sample,
      });
    });
  });

  for (const pathname of ["/", "/menu", "/packages", "/create-menu", "/enquiry"]) {
    const response = await page.goto(pathname, { waitUntil: "load", timeout: 90_000 });
    expect(response?.status(), `GET ${pathname}`).toBe(200);
    const csp = response?.headers()["content-security-policy"] ?? "";
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce, `CSP nonce on ${pathname}`).toBeTruthy();
    await expect(page.locator("h1")).toBeVisible();
    await waitForHydration(page, "header");

    const result = await page.evaluate(() => {
      const store = window as unknown as { __cspViolations: Array<Record<string, unknown>> };
      const guard = document.getElementById("hydration-guard") as HTMLScriptElement | null;
      const scriptNonces = Array.from(document.scripts)
        .map((script) => script.nonce || script.getAttribute("nonce") || "")
        .filter(Boolean);
      return {
        violations: store.__cspViolations,
        guardNonce: guard ? guard.nonce || guard.getAttribute("nonce") || null : null,
        guardPresent: Boolean(guard),
        scriptCount: document.scripts.length,
        serverScripts: document.querySelectorAll("script[src], script:not([src])").length,
        hydrated: (() => {
          const header = document.querySelector("header");
          return Boolean(
            header &&
              Object.keys(header).some(
                (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactProps$"),
              ),
          );
        })(),
        uniqueNonces: Array.from(new Set(scriptNonces)),
      };
    });

    expect(result.violations, `CSP violations on ${pathname}`).toEqual([]);
    expect(result.guardPresent, `hydration guard on ${pathname}`).toBe(true);
    expect(result.guardNonce, `hydration guard nonce on ${pathname}`).toBe(nonce);
    expect(result.scriptCount).toBeGreaterThan(5);
    expect(result.uniqueNonces).toContain(nonce);
    expect(result.hydrated).toBe(true);
  }
});

test("browser-extension attributes injected around hydration are scrubbed cleanly", async ({ page }) => {
  await page.addInitScript(() => {
    const stamp = () => {
      if (!document.body) return;
      document.body.setAttribute("__processed_82abcc39-aad2-4a1b-a8d7-22426ba4ea37__", "true");
      document.body.setAttribute("bis_register", "W3sibWFzdGVyIjp0cnVlLCJleHRlbnNpb25JZCI6ImVwcGlvY2VtaG1ubGJoanBsY2drb2ZjaWll");
      for (const element of Array.from(document.querySelectorAll("*"))) {
        element.setAttribute("bis_skin_checked", "1");
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", stamp);
      window.addEventListener("load", stamp);
    } else {
      stamp();
    }
  });

  await gotoOk(page, "/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("A feast worth");
  await expect
    .poll(async () =>
      page.evaluate(() => ({
        bisSkin: document.querySelectorAll("[bis_skin_checked]").length,
        bisRegister: document.querySelectorAll("[bis_register]").length,
        processed: Array.from(document.body.attributes).filter((attribute) =>
          attribute.name.startsWith("__processed_"),
        ).length,
      })),
    )
    .toEqual({ bisSkin: 0, bisRegister: 0, processed: 0 });
  // Hydration completed on the real React tree with the extension noise gone.
  await expect(page.getByRole("link", { name: /Create your menu/i }).first()).toBeVisible();
});

test.describe("mobile public experience", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("mobile menu navigates and pages avoid horizontal overflow", async ({ page }) => {
    await gotoOk(page, "/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("A feast worth");
    // Use a name-independent locator: the accessible name flips between
    // "Open menu" and "Close menu" once the state changes.
    const toggle = page.locator("header button[aria-expanded]");
    await expect(toggle).toHaveAttribute("aria-label", "Open menu");
    await expect(toggle).toBeVisible();
    // Retry the click until React has hydrated and actually toggled the menu;
    // a click fired before hydration is otherwise silently ignored.
    await expect(async () => {
      if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 1_500 });
    }).toPass({ timeout: 20_000 });
    await expect(toggle).toHaveAccessibleName("Close menu");
    const mobileNav = page.getByRole("navigation", { name: "Mobile navigation" });
    await expect(mobileNav).toBeVisible();
    await capture(page, "public-mobile-home-menu");

    await mobileNav.getByRole("link", { name: /Packages/ }).click();
    await expect(page).toHaveURL(/\/packages$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("complete dawat.");
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    await capture(page, "public-mobile-packages");

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(async () => {
      if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 1_500 });
    }).toPass({ timeout: 20_000 });
    const mobileNavAgain = page.getByRole("navigation", { name: "Mobile navigation" });
    await mobileNavAgain.getByRole("link", { name: /Enquiry/ }).click();
    await expect(page).toHaveURL(/\/enquiry$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("coming to dinner.");
    const enquiryOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(enquiryOverflow.scrollWidth).toBeLessThanOrEqual(enquiryOverflow.innerWidth + 1);
  });
});
