// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const routerMock = {
  replace: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
};
let pathnameMock = "/menu";
const lenisInstances: { raf: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];

vi.mock("next/image", () => ({
  default: function MockImage(props: {
    src: string;
    alt: string;
    className?: string;
    loading?: "eager" | "lazy";
    fill?: boolean;
    sizes?: string;
    fetchPriority?: "auto" | "high" | "low";
  }) {
    const { src, alt, className, loading, fetchPriority } = props;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} className={className} loading={loading} fetchPriority={fetchPriority} />;
  },
}));

vi.mock("next/link", () => ({
  default: function MockLink({
    href,
    children,
    className,
    onClick,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    className?: string;
    onClick?: () => void;
    [key: string]: unknown;
  }) {
    return (
      <a href={href} className={className} onClick={onClick} {...rest}>
        {children}
      </a>
    );
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  usePathname: () => pathnameMock,
}));

vi.mock("lenis", () => ({
  default: class MockLenis {
    raf = vi.fn();
    destroy = vi.fn();
    constructor() {
      lenisInstances.push(this);
    }
  },
}));

const pdfMocks = vi.hoisted(() => ({
  downloadMenuPdf: vi.fn(),
  downloadInvoicePdf: vi.fn(),
  downloadPayoutSlip: vi.fn(),
}));
vi.mock("@/lib/pdf", () => pdfMocks);

import { AppErrorReporter, reportClientEvent } from "@/components/AppErrorReporter";
import { DishCard } from "@/components/public/DishCard";
import { EnquiryForm } from "@/components/public/EnquiryForm";
import { MenuBuilder } from "@/components/public/MenuBuilder";
import { PublicShell } from "@/components/public/PublicShell";
import { StaffLoginForm } from "@/components/staff/StaffLoginForm";
import type { CatalogDish, CatalogPackage } from "@/lib/catalog";
import { addDaysISO, todayISO } from "@/lib/dates";

function makeDish(overrides: Partial<CatalogDish> = {}): CatalogDish {
  return {
    id: 1,
    name: "Hyderabadi Dum Biryani",
    slug: "hyderabadi-dum-biryani",
    category: "Biryani & Rice",
    description: "<p>Long grain basmati & tender chicken</p>",
    price: 450,
    imageUrl: "https://images.pexels.com/photos/1/biryani.jpeg",
    videoUrl: "",
    vegetarian: false,
    spiceLevel: 2,
    featured: true,
    published: true,
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ingredients: [],
    rentals: [],
    ingredientCost: 0,
    equipmentShare: 0,
    trueCost: 0,
    margin: 0,
    ...overrides,
  };
}

function makePackage(overrides: Partial<CatalogPackage> = {}): CatalogPackage {
  const dish = makeDish();
  return {
    id: 4,
    name: "Royal Dawat",
    slug: "royal-dawat",
    description: "<p>Signature feast</p>",
    basePrice: 600,
    minPlates: 100,
    maxPlates: 500,
    minDiscount: 0,
    maxDiscount: 20,
    imageUrl: "https://images.pexels.com/photos/2/dawat.jpeg",
    featured: true,
    published: true,
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    dishes: [dish],
    dishIds: [dish.id],
    trueCost: 0,
    ...overrides,
  };
}

let fetchMock: ReturnType<typeof vi.fn>;
const originalFetch = globalThis.fetch;

beforeEach(() => {
  pathnameMock = "/menu";
  routerMock.replace.mockReset();
  routerMock.refresh.mockReset();
  routerMock.push.mockReset();
  lenisInstances.length = 0;
  pdfMocks.downloadMenuPdf.mockReset();
  fetchMock = vi.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 0 });
  globalThis.requestAnimationFrame = vi.fn(() => 1) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = vi.fn();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function jsonResponse(body: unknown, ok = true, status = ok ? 200 : 400) {
  return { ok, status, json: async () => body } as unknown as Response;
}

describe("DishCard", () => {
  it("renders a non-vegetarian featured dish with an optimised image and action", () => {
    const dish = makeDish();
    render(<DishCard dish={dish} priority action={<button type="button">Add to menu</button>} />);
    expect(screen.getByRole("heading", { name: dish.name })).toBeInTheDocument();
    expect(screen.getByText("Non-veg")).toBeInTheDocument();
    expect(screen.getByText("House signature")).toBeInTheDocument();
    expect(screen.getByText(/₹450/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to menu" })).toBeInTheDocument();
    const image = screen.getByAltText(dish.name);
    expect(image).toHaveAttribute("src", dish.imageUrl);
    expect(image).toHaveAttribute("loading", "eager");
    expect(image.className).toContain("dish-image");
  });

  it("renders a vegetarian dish video and fallback placeholder", () => {
    const { rerender } = render(
      <DishCard dish={makeDish({ vegetarian: true, featured: false, videoUrl: "/uploads/clip.webm" })} />,
    );
    expect(screen.getByText("Vegetarian")).toBeInTheDocument();
    expect(screen.queryByText("House signature")).not.toBeInTheDocument();
    const video = screen.getByLabelText(/motion clip/i);
    expect(video.tagName).toBe("VIDEO");

    rerender(<DishCard dish={makeDish({ imageUrl: "", videoUrl: "", description: "<p>Fresh</p>" })} />);
    expect(screen.getByText("Al-Hameedi")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

describe("EnquiryForm", () => {
  it("renders package quote details and submits a validated enquiry", async () => {
    const user = userEvent.setup();
    const pkg = makePackage();
    fetchMock.mockResolvedValueOnce(jsonResponse({ enquiry: { id: 42 } }, true, 201));
    render(<EnquiryForm pkg={pkg} />);

    expect(screen.getByText("Selected package")).toBeInTheDocument();
    expect(screen.getByText(pkg.name)).toBeInTheDocument();
    expect(screen.getByText(/1 dishes/)).toBeInTheDocument();
    expect(screen.getByText("₹60,000")).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("Full name"), "Ayesha Khan");
    await user.type(screen.getByPlaceholderText("98765 43210"), "9876543210");
    const guests = screen.getByRole("spinbutton");
    await user.clear(guests);
    await user.type(guests, "200");
    await user.type(screen.getByPlaceholderText("Function hall or area"), "Taj Krishna");
    await user.type(screen.getByPlaceholderText(/Preferred dishes/i), "Less spicy");
    await user.click(screen.getByRole("button", { name: /Send my enquiry/i }));

    await waitFor(() => expect(screen.getByText("Enquiry AH-42")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/enquiries",
      expect.objectContaining({ method: "POST", headers: { "Content-Type": "application/json" } }),
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      name: "Ayesha Khan",
      phone: "9876543210",
      guests: 200,
      location: "Taj Krishna",
      message: "Less spicy",
      eventType: "Wedding",
      packageId: 4,
      dishIds: [],
    });
    expect(body.eventDate).toBe(todayISO());
    expect(screen.getByText(/Shukriya, Ayesha/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Continue on WhatsApp/i }).getAttribute("href")).toContain("wa.me/919876543210");

    await user.click(screen.getByRole("button", { name: /Send another enquiry/i }));
    expect(screen.getByRole("button", { name: /Send my enquiry/i })).toBeInTheDocument();
  });

  it("shows server and network errors and keeps the form usable", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: "Too many requests" }, false, 429))
      .mockRejectedValueOnce(new Error("Network down"));
    render(<EnquiryForm initialGuests={150} />);
    expect(screen.getByRole("spinbutton")).toHaveValue(150);
    expect(screen.queryByText("Selected package")).not.toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("Full name"), "Salman");
    await user.type(screen.getByPlaceholderText("98765 43210"), "9876543210");
    await user.click(screen.getByRole("button", { name: /Send my enquiry/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests");

    await user.click(screen.getByRole("button", { name: /Send my enquiry/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Network down");
    expect(screen.getByRole("button", { name: /Send my enquiry/i })).toBeEnabled();
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).not.toHaveProperty("packageId");
  });
});

describe("MenuBuilder", () => {
  const dishes = [
    makeDish({ id: 1, name: "Hyderabadi Dum Biryani", category: "Biryani & Rice", price: 450 }),
    makeDish({
      id: 2,
      name: "Galouti Kebab",
      category: "Starters",
      price: 300,
      imageUrl: "",
      description: "<p>Soft kebab</p>",
    }),
  ];

  it("builds a menu, updates guest counts and places an enquiry with PDF download", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          enquiry: { id: 77 },
          menuItems: [{ dishId: 1, name: "Hyderabadi Dum Biryani", quantity: 110, unitPrice: 450 }],
          quote: { total: 49_500, perPlate: 450, guests: 110 },
        },
        true,
        201,
      ),
    );
    render(<MenuBuilder dishes={dishes} />);

    expect(screen.getByText("Your menu is empty.", { exact: false })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Starters" }));
    await user.click(screen.getByRole("button", { name: /^Galouti Kebab/ }));
    expect(screen.getByRole("button", { name: /^Galouti Kebab/ })).toHaveAttribute("aria-pressed", "true");
    // Remove the starter again from the summary panel.
    await user.click(screen.getByRole("button", { name: "Remove Galouti Kebab" }));
    expect(screen.getByText("Your menu is empty.", { exact: false })).toBeInTheDocument();

    // Submitting an empty menu surfaces client-side validation.
    await user.click(screen.getByRole("button", { name: /Place enquiry/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose at least one dish for your menu.");

    await user.click(screen.getByRole("button", { name: "Biryani & Rice" }));
    await user.click(screen.getByRole("button", { name: /^Hyderabadi Dum Biryani/ }));
    expect(screen.getByText(/1 categories/)).toBeInTheDocument();
    expect(screen.getByText("₹45,000")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add 10 guests" }));
    expect(screen.getByLabelText("Guest count")).toHaveValue(110);
    expect(screen.getByText("₹49,500")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove 10 guests" }));
    expect(screen.getByLabelText("Guest count")).toHaveValue(100);

    await user.click(screen.getByRole("button", { name: /Place enquiry/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Add your name and a valid 10-digit phone number.");

    await user.type(screen.getByPlaceholderText("Full name"), "Imran Ali");
    await user.type(screen.getByPlaceholderText("98765 43210"), "98765 43210");
    await user.click(screen.getByRole("button", { name: /Place enquiry/ }));

    await waitFor(() => expect(screen.getByText("Enquiry AH-77 received")).toBeInTheDocument());
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as Record<string, unknown>;
    expect(body).toMatchObject({ name: "Imran Ali", guests: 100, dishIds: [1], eventType: "Wedding" });
    expect(pdfMocks.downloadMenuPdf).toHaveBeenCalledTimes(1);
    expect(pdfMocks.downloadMenuPdf).toHaveBeenCalledWith(
      expect.objectContaining({ reference: 77, guests: 100, total: 49_500, perPlate: 450 }),
    );

    await user.click(screen.getByRole("button", { name: /Download PDF again/i }));
    expect(pdfMocks.downloadMenuPdf).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("link", { name: /Share on WhatsApp/i }).getAttribute("href")).toContain("wa.me/919876543210");

    await user.click(screen.getByRole("button", { name: /Build another menu/i }));
    expect(screen.getByText("Your menu is empty.", { exact: false })).toBeInTheDocument();
  });

  it("validates date, supports initial dish selection and reports API failures", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Server busy" }, false, 500));
    const { container } = render(<MenuBuilder dishes={dishes} initialDishId={2} />);
    // Initial dish selects the matching category and dish.
    expect(screen.getByRole("button", { name: "Starters" })).toHaveClass("bg-[#181b15]");
    expect(screen.getByRole("button", { name: /^Galouti Kebab/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/1 categories/)).toBeInTheDocument();

    const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement;
    expect(dateInput.min).toBe(todayISO());
    fireEvent.change(dateInput, { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: /Place enquiry/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Add your name and a valid 10-digit phone number.");
    await user.type(screen.getByPlaceholderText("Full name"), "Test User");
    await user.type(screen.getByPlaceholderText("98765 43210"), "9876543210");
    await user.click(screen.getByRole("button", { name: /Place enquiry/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose your event date.");

    fireEvent.change(dateInput, { target: { value: addDaysISO(todayISO(), 4) } });
    const count = screen.getByLabelText("Guest count");
    fireEvent.change(count, { target: { value: "0" } });
    expect(count).toHaveValue(1);
    fireEvent.change(count, { target: { value: "120" } });
    await user.click(screen.getByRole("button", { name: /Place enquiry/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Server busy");
    expect(pdfMocks.downloadMenuPdf).not.toHaveBeenCalled();
  });

  it("handles missing success fields from the API defensively", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(jsonResponse({ enquiry: { id: 1 } }, true, 201));
    render(<MenuBuilder dishes={dishes} initialDishId={1} />);
    await user.type(screen.getByPlaceholderText("Full name"), "Test User");
    await user.type(screen.getByPlaceholderText("98765 43210"), "9876543210");
    await user.click(screen.getByRole("button", { name: /Place enquiry/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not place enquiry");

    fetchMock.mockRejectedValueOnce("unexpected");
    await user.click(screen.getByRole("button", { name: /Place enquiry/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
  });
});

describe("PublicShell", () => {
  it("toggles the mobile navigation and closes it when a link is followed", async () => {
    const user = userEvent.setup();
    render(
      <PublicShell>
        <main>Page content</main>
      </PublicShell>,
    );
    expect(screen.getByText("Page content")).toBeInTheDocument();
    expect(lenisInstances).toHaveLength(1);

    const toggle = screen.getByRole("button", { name: "Open menu" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Close menu" })).toHaveAttribute("aria-expanded", "true");

    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    await user.click(within(mobileNav).getByRole("link", { name: /Dish Gallery/ }));
    expect(screen.getByRole("button", { name: "Open menu" })).toHaveAttribute("aria-expanded", "false");

    act(() => {
      window.scrollY = 100;
      window.dispatchEvent(new Event("scroll"));
    });
    const header = document.querySelector("header");
    expect(header?.className).toContain("bg-[#f3f0e7e8]");
  });

  it("respects prefers-reduced-motion and home page transparent header", () => {
    pathnameMock = "/";
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    render(
      <PublicShell>
        <div>Home</div>
      </PublicShell>,
    );
    expect(lenisInstances).toHaveLength(0);
    expect(document.querySelector("header")?.className).toContain("bg-transparent");
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Staff Portal/i }).length).toBeGreaterThan(0);
  });
});

describe("StaffLoginForm", () => {
  it("submits credentials, toggles password visibility and navigates on success", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(jsonResponse({ user: { name: "Founder" } }));
    render(<StaffLoginForm />);
    const username = screen.getByRole("textbox", { name: "Username" });
    const password = screen.getByLabelText("Password");
    expect(username).toHaveValue("founder");
    expect(password).toHaveValue("");
    expect(password).toHaveAttribute("type", "password");
    await user.clear(username);
    await user.type(username, "founder");
    await user.type(password, "hameedi2026");

    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: /Open Staff Portal/i }));
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/staff"));
    expect(routerMock.refresh).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/login",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ username: "founder", password: "hameedi2026" }) }),
    );
  });

  it("shows API errors and re-enables the form", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Username or password is incorrect" }, false, 401));
    render(<StaffLoginForm />);
    const usernameInput = screen.getByRole("textbox", { name: "Username" });
    await user.clear(usernameInput);
    await user.type(usernameInput, "intruder");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: /Open Staff Portal/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Username or password is incorrect");
    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Open Staff Portal/i })).toBeEnabled();

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getByRole("button", { name: /Open Staff Portal/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");

    fetchMock.mockRejectedValueOnce("boom");
    await user.click(screen.getByRole("button", { name: /Open Staff Portal/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in failed");
  });
});

describe("AppErrorReporter", () => {
  it("forwards uncaught errors and unhandled rejections to the log endpoint with dedupe", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }, true, 202));
    const { unmount } = render(<AppErrorReporter />);

    const errorEvent = new ErrorEvent("error", {
      message: "Boom in browser",
      filename: "https://example.test/app.js",
      lineno: 12,
      error: new Error("Boom in browser"),
    });
    act(() => {
      window.dispatchEvent(errorEvent);
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/client-logs");
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true);
    const payload = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(payload).toMatchObject({
      level: "error",
      message: "Boom in browser",
      source: "window.error:https://example.test/app.js:12",
    });
    expect(payload.context).toEqual({ kind: "window.error" });

    // Duplicate within the dedupe window is ignored.
    act(() => {
      window.dispatchEvent(errorEvent);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Unhandled rejection with an Error reason.
    const rejection = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(rejection, "reason", { value: new Error("Async explosion") });
    act(() => {
      window.dispatchEvent(rejection);
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body))).toMatchObject({
      message: "Async explosion",
      source: "unhandledrejection",
      context: { kind: "unhandledrejection" },
    });

    // Unhandled rejection with a string reason.
    const rejectionString = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(rejectionString, "reason", { value: "String rejection" });
    act(() => {
      window.dispatchEvent(rejectionString);
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));

    // Unhandled rejection with an unknown reason.
    const rejectionUnknown = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(rejectionUnknown, "reason", { value: 404 });
    act(() => {
      window.dispatchEvent(rejectionUnknown);
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(JSON.parse(String((fetchMock.mock.calls[3] as [string, RequestInit])[1].body))).toMatchObject({
      message: "Unhandled promise rejection",
    });

    // CSP violations are forwarded as warnings with their enforcement context.
    const cspViolation = new Event("securitypolicyviolation");
    Object.assign(cspViolation, {
      violatedDirective: "script-src-elem",
      effectiveDirective: "script-src-elem",
      blockedURI: "https://evil.example/inject.js",
      sourceFile: "http://localhost:3000/",
      lineNumber: 18,
      columnNumber: 9,
      disposition: "enforce",
    });
    act(() => {
      document.dispatchEvent(cspViolation);
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
    const cspPayload = JSON.parse(
      String((fetchMock.mock.calls[4] as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;
    expect(cspPayload).toMatchObject({
      level: "warn",
      message: "CSP violation: script-src-elem blocked https://evil.example/inject.js",
      source: "securitypolicyviolation",
      context: {
        kind: "securitypolicyviolation",
        effectiveDirective: "script-src-elem",
        blockedURI: "https://evil.example/inject.js",
        sourceFile: "http://localhost:3000/",
        lineNumber: 18,
        columnNumber: 9,
        disposition: "enforce",
      },
    });

    // Inline CSP blocks fall back to a readable label.
    const inlineViolation = new Event("securitypolicyviolation");
    Object.assign(inlineViolation, {
      violatedDirective: "script-src-attr",
      effectiveDirective: "script-src-attr",
      blockedURI: "",
      sourceFile: "",
      lineNumber: 0,
      columnNumber: 0,
      disposition: "enforce",
    });
    act(() => {
      document.dispatchEvent(inlineViolation);
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(6));
    expect(
      JSON.parse(String((fetchMock.mock.calls[5] as [string, RequestInit])[1].body)),
    ).toMatchObject({
      level: "warn",
      message: "CSP violation: script-src-attr blocked inline",
    });

    unmount();
  });

  it("reports client events defensively", () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    reportClientEvent({ level: "warn", message: "  Something odd  ", source: "unit-test", context: { a: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = (fetchMock.mock.calls[0] as [string, RequestInit])[1];
    expect(JSON.parse(String(init.body))).toMatchObject({
      level: "warn",
      message: "Something odd",
      source: "unit-test",
      context: { a: 1 },
    });

    // Empty message falls back to a default.
    reportClientEvent({ level: "info", message: "   " });
    const second = (fetchMock.mock.calls[1] as [string, RequestInit])[1];
    expect(JSON.parse(String(second.body))).toMatchObject({ message: "Unknown client error" });

    // A throwing fetch implementation never propagates.
    globalThis.fetch = (() => {
      throw new Error("sync failure");
    }) as unknown as typeof fetch;
    expect(() => reportClientEvent({ level: "error", message: "Sync failure case" })).not.toThrow();
  });
});
