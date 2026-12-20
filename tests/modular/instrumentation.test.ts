import { afterEach, describe, expect, it, vi } from "vitest";

const originalRuntime = process.env.NEXT_RUNTIME;
const originalLogLevel = process.env.LOG_LEVEL;

function parseWrites(spies: ReturnType<typeof vi.spyOn>[]): Record<string, unknown>[] {
  return spies
    .flatMap((spy) => spy.mock.calls.map((call: unknown[]) => String(call[0] ?? "")))
    .filter((line) => line.trim().startsWith("{"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  if (originalRuntime === undefined) delete process.env.NEXT_RUNTIME;
  else process.env.NEXT_RUNTIME = originalRuntime;
  process.env.LOG_LEVEL = originalLogLevel ?? "silent";
});

describe("Next.js instrumentation hooks", () => {
  it("register() is a no-op outside the Node.js runtime", async () => {
    delete process.env.NEXT_RUNTIME;
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { register } = await import("@/instrumentation");
    await register();
    expect(parseWrites([stdout, stderr])).toHaveLength(0);
  });

  it("register() logs structured startup details on the Node.js runtime", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    process.env.LOG_LEVEL = "info";
    vi.resetModules();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { register } = await import("@/instrumentation");
    await register();
    const records = parseWrites([stdout, stderr]);
    const startup = records.find((record) => record.message === "server.starting");
    expect(startup).toBeDefined();
    expect(startup).toMatchObject({
      level: "info",
      service: "al-hameedi-caterings",
      component: "startup",
      nodeVersion: process.version,
      environment: "test",
      logFile: process.env.LOG_FILE ?? null,
    });
  });

  it("onRequestError logs uncaught request errors with request and route context", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    process.env.LOG_LEVEL = "info";
    vi.resetModules();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { onRequestError } = await import("@/instrumentation");
    const error = Object.assign(new Error("render exploded"), { digest: "DIGEST-42" });
    await onRequestError(
      error,
      { path: "/menu", method: "GET", headers: {} } as never,
      {
        routerKind: "App Router",
        routePath: "/menu",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      } as never,
    );
    const records = parseWrites([stdout, stderr]);
    const logged = records.find((record) => record.message === "request.error");
    expect(logged).toBeDefined();
    expect(logged).toMatchObject({
      level: "error",
      component: "next",
      digest: "DIGEST-42",
      path: "/menu",
      method: "GET",
      routerKind: "App Router",
      routePath: "/menu",
      routeType: "render",
      renderSource: "react-server-components",
    });
    expect(logged?.error).toMatchObject({ name: "Error", message: "render exploded" });
    expect(stderr).toHaveBeenCalled();
  });

  it("onRequestError ignores events outside the Node.js runtime and non-object errors", async () => {
    delete process.env.NEXT_RUNTIME;
    process.env.LOG_LEVEL = "info";
    vi.resetModules();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { onRequestError } = await import("@/instrumentation");
    await onRequestError(
      new Error("ignored"),
      { path: "/", method: "GET", headers: {} } as never,
      { routerKind: "App Router", routePath: "/", routeType: "render" } as never,
    );
    expect(parseWrites([stdout, stderr])).toHaveLength(0);

    process.env.NEXT_RUNTIME = "nodejs";
    await onRequestError(
      "string failure" as never,
      { path: "/x", method: "POST", headers: {} } as never,
      { routerKind: "App Router", routePath: "/x", routeType: "action" } as never,
    );
    const records = parseWrites([stdout, stderr]);
    const logged = records.find((record) => record.message === "request.error");
    expect(logged?.digest).toBeNull();
    expect(logged?.error).toEqual({ value: "string failure" });
  });
});
