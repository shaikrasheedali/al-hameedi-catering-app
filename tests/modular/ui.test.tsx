// @vitest-environment jsdom
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: function MockLink({
    href,
    children,
    className,
  }: {
    href: string;
    children: ReactNode;
    className?: string;
  }) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  },
}));

const reporterMock = vi.hoisted(() => ({ reportClientEvent: vi.fn() }));
vi.mock("@/components/AppErrorReporter", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/AppErrorReporter")>();
  return { ...actual, reportClientEvent: reporterMock.reportClientEvent };
});

import AppErrorBoundary from "@/app/error";
import GlobalError from "@/app/global-error";
import {
  ConfirmDialog,
  Empty,
  Heading,
  MarginGauge,
  Modal,
  Progress,
  StatusPill,
  Toast,
  VoiceButton,
} from "@/components/staff/ui";

afterEach(() => {
  vi.restoreAllMocks();
  reporterMock.reportClientEvent.mockReset();
});

describe("staff ui primitives", () => {
  it("renders heading, status pills, margin gauges, progress and empty states", () => {
    render(
      <div>
        <Heading eyebrow="Overview" title="Today's kitchen" speech="Welcome back" />
        <StatusPill value="green" label="Healthy" />
        <StatusPill value="amber" label="Watch" />
        <MarginGauge margin={32.456} />
        <MarginGauge margin={12} compact />
        <Progress paid={2500} total={10000} />
        <Progress paid={100} total={0} />
        <Empty title="Nothing here" text="Add a record to begin" action={<button type="button">Create</button>} />
        <Toast message="Saved successfully" />
      </div>,
    );
    expect(screen.getByRole("heading", { name: "Today's kitchen" })).toBeInTheDocument();
    expect(screen.getByText("Overview")).toBeInTheDocument();
    expect(screen.getByText("Healthy")).toBeInTheDocument();
    expect(screen.getByText("Watch")).toBeInTheDocument();
    expect(screen.getByText("32.5%")).toBeInTheDocument();
    expect(screen.getByText("12.0%")).toBeInTheDocument();
    expect(screen.getAllByText("25% paid").length).toBeGreaterThan(0);
    expect(screen.getAllByText("75% due").length).toBeGreaterThan(0);
    expect(screen.getAllByText("0% paid").length).toBeGreaterThan(0);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeInTheDocument();
    expect(screen.getByText("Saved successfully")).toBeInTheDocument();
  });

  it("handles voice synthesis when supported and when unavailable", async () => {
    const user = userEvent.setup();
    const cancel = vi.fn();
    const speak = vi.fn();
    class FakeUtterance {
      text: string;
      lang = "";
      rate = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: { cancel, speak } });
    Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, value: FakeUtterance });

    render(<VoiceButton text="Read this" label="Read summary" />);
    await user.click(screen.getByRole("button", { name: "Read summary" }));
    expect(cancel).toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(1);
    const utterance = speak.mock.calls[0][0] as FakeUtterance;
    expect(utterance).toMatchObject({ text: "Read this", lang: "en-IN", rate: 0.9 });
    utterance.onend?.();

    // Missing speechSynthesis is a silent no-op.
    delete (window as unknown as { speechSynthesis?: unknown }).speechSynthesis;
    expect("speechSynthesis" in window).toBe(false);
    await user.click(screen.getByRole("button", { name: "Read summary" }));
  });

  it("renders modals with escape, backdrop and confirm interactions", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { unmount } = render(
      <Modal title="Edit dish" onClose={onClose} wide>
        <p>Dialog body</p>
      </Modal>,
    );
    expect(screen.getByRole("dialog", { name: "Edit dish" })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onClose).toHaveBeenCalledTimes(2);
    const backdrop = document.querySelector(".modal-backdrop") as HTMLElement;
    fireEvent.mouseDown(backdrop, { target: backdrop });
    expect(onClose).toHaveBeenCalledTimes(3);
    fireEvent.mouseDown(document.querySelector(".modal-panel") as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(3);
    unmount();
    expect(document.body.style.overflow).toBe("");

    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmDialog title="Delete dish" description="This cannot be undone." onCancel={onCancel} onConfirm={onConfirm} />);
    expect(screen.getByText("This cannot be undone.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    expect(onCancel).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(onConfirm).toHaveBeenCalled();
  });
});

describe("application error boundaries", () => {
  it("renders the app error page, reports the error and allows retrying", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const user = userEvent.setup();
    const reset = vi.fn();
    const error = Object.assign(new Error("Section crashed"), { digest: "DIG-9" });
    render(<AppErrorBoundary error={error} reset={reset} />);
    expect(screen.getByText("Something went wrong at the table.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
    expect(reporterMock.reportClientEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        level: "error",
        message: "Section crashed",
        source: "app.error-boundary",
        context: { digest: "DIG-9" },
      }),
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it("renders and reports the global error page with a defensive message", async () => {
    const user = userEvent.setup();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const reset = vi.fn();
    render(<GlobalError error={new Error("")} reset={reset} />);
    expect(screen.getByText("Something went wrong.")).toBeInTheDocument();
    expect(reporterMock.reportClientEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        level: "error",
        message: "Global application error",
        source: "app.global-error-boundary",
        context: { digest: null },
      }),
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });
});
