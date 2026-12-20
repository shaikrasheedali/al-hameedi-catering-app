import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  REDACTED,
  SERVICE_NAME,
  audit,
  createLogger,
  defaultSink,
  formatLogRecord,
  isLogLevel,
  logger,
  redact,
  resolveLogLevel,
  serializeError,
  type LogRecord,
} from "@/lib/logger";

const originalLogFile = process.env.LOG_FILE;

afterEach(() => {
  vi.restoreAllMocks();
  if (originalLogFile === undefined) delete process.env.LOG_FILE;
  else process.env.LOG_FILE = originalLogFile;
  const state = (globalThis as typeof globalThis & {
    __alHameediLogStream?: { stream: { end: () => void } };
  }).__alHameediLogStream;
  if (state) {
    try {
      state.stream.end();
    } catch {
      // ignore cleanup errors
    }
    delete (globalThis as typeof globalThis & { __alHameediLogStream?: unknown }).__alHameediLogStream;
  }
});

describe("logger level resolution", () => {
  it("recognises valid log levels", () => {
    for (const level of ["debug", "info", "warn", "error", "fatal", "silent"]) {
      expect(isLogLevel(level)).toBe(true);
    }
    expect(isLogLevel("verbose")).toBe(false);
    expect(isLogLevel("")).toBe(false);
    expect(isLogLevel(undefined)).toBe(false);
    expect(isLogLevel(42)).toBe(false);
  });

  it("resolves explicit, environment and runtime defaults in priority order", () => {
    expect(resolveLogLevel("debug", {})).toBe("debug");
    expect(resolveLogLevel("bogus" as never, {})).toBe("info");
    expect(resolveLogLevel(undefined, { LOG_LEVEL: "WARN" })).toBe("warn");
    expect(resolveLogLevel(undefined, { LOG_LEVEL: "nope" })).toBe("info");
    expect(resolveLogLevel(undefined, { NODE_ENV: "test" })).toBe("silent");
    expect(resolveLogLevel(undefined, { VITEST: "true" })).toBe("silent");
    expect(resolveLogLevel("info", { NODE_ENV: "test" })).toBe("info");
    expect(resolveLogLevel(undefined, { NODE_ENV: "production", LOG_LEVEL: "error" })).toBe("error");
  });
});

describe("error serialization and redaction", () => {
  it("serializes Error instances including extra fields", () => {
    const error = Object.assign(new TypeError("Boom"), {
      code: "E_TEST",
      digest: "digest-1",
      status: 500,
      details: { field: "x" },
    });
    const serialized = serializeError(error);
    expect(serialized.name).toBe("TypeError");
    expect(serialized.message).toBe("Boom");
    expect(serialized.code).toBe("E_TEST");
    expect(serialized.digest).toBe("digest-1");
    expect(serialized.status).toBe(500);
    expect(serialized.details).toEqual({ field: "x" });
    expect(String(serialized.stack)).toContain("TypeError: Boom");
  });

  it("serializes non-Error values safely", () => {
    expect(serializeError("plain failure")).toEqual({ value: "plain failure" });
    expect(serializeError(404)).toEqual({ value: 404 });
    expect(serializeError({ reason: "object" })).toEqual({ value: "[object Object]" });
    expect(serializeError(null)).toEqual({ value: null });
  });

  it("redacts sensitive keys recursively", () => {
    const result = redact({
      username: "founder",
      password: "hunter2",
      nested: {
        token: "abc",
        authorization: "Bearer x",
        cookie: "session=1",
        apiKey: "k",
        api_key: "k2",
        secret: "s",
        otp: "123456",
        creditCard: "4111",
        safe: "visible",
      },
    }) as Record<string, unknown>;
    expect(result.username).toBe("founder");
    expect(result.password).toBe(REDACTED);
    const nested = result.nested as Record<string, unknown>;
    for (const key of ["token", "authorization", "cookie", "apiKey", "api_key", "secret", "otp", "creditCard"]) {
      expect(nested[key]).toBe(REDACTED);
    }
    expect(nested.safe).toBe("visible");
  });

  it("handles primitives, dates, errors, circular references, depth and size limits", () => {
    expect(redact(null)).toBeNull();
    expect(redact(undefined)).toBeNull();
    expect(redact(12)).toBe(12);
    expect(redact(Number.NaN)).toBe("NaN");
    expect(redact(Number.POSITIVE_INFINITY)).toBe("Infinity");
    expect(redact(true)).toBe(true);
    expect(redact(BigInt(10))).toBe("10");
    expect(redact(() => undefined)).toBeUndefined();
    expect(redact(Symbol("x"))).toBeUndefined();
    expect(redact(new Date("2026-12-18T00:00:00.000Z"))).toBe("2026-12-18T00:00:00.000Z");
    expect(redact(new Date("invalid"))).toBe("Invalid Date");
    expect(redact(new Error("fail"))).toMatchObject({ name: "Error", message: "fail" });
    expect(redact("x".repeat(5000))).toHaveLength(4012);
    expect(String(redact("x".repeat(5000))).endsWith("…[truncated]")).toBe(true);

    const circular: Record<string, unknown> = { name: "loop" };
    circular.self = circular;
    expect(redact(circular)).toEqual({ name: "loop", self: "[Circular]" });

    const deep = { a: { b: { c: { d: { e: { f: { g: "too deep" } } } } } } };
    const redactedDeep = redact(deep) as Record<string, unknown>;
    const level6 = (((((redactedDeep.a as Record<string, unknown>).b as Record<string, unknown>).c as Record<string, unknown>).d as Record<string, unknown>).e as Record<string, unknown>).f;
    expect(level6).toBe("[MaxDepth]");

    const bigArray = Array.from({ length: 150 }, (_, index) => index);
    expect((redact(bigArray) as unknown[]).length).toBe(100);
    expect(redact({ a: 1 }, 7)).toBe("[MaxDepth]");
    expect(redact([1], 7)).toBe("[MaxDepth]");
  });
});

describe("log formatting", () => {
  const baseRecord: LogRecord = {
    timestamp: "2026-12-18T00:00:00.000Z",
    level: "info",
    service: SERVICE_NAME,
    environment: "test",
    message: "hello",
  };

  it("formats records as single-line JSON", () => {
    const line = formatLogRecord({ ...baseRecord, extra: { nested: true } });
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toMatchObject({ message: "hello", level: "info", extra: { nested: true } });
  });

  it("falls back gracefully when a record cannot be serialized", () => {
    const cyclic = { ...baseRecord } as LogRecord & { self?: unknown };
    cyclic.self = cyclic;
    const fallback = JSON.parse(formatLogRecord(cyclic));
    expect(fallback).toMatchObject({
      message: "hello",
      level: "info",
      serializationError: true,
    });
  });
});

describe("createLogger", () => {
  it("writes redacted, structured records at or above the configured level", () => {
    const lines: string[] = [];
    const records: LogRecord[] = [];
    const log = createLogger({
      level: "info",
      service: "svc-test",
      environment: "staging",
      now: () => new Date("2026-12-18T10:00:00.000Z"),
      base: { component: "unit", apiKey: "hidden" },
      sink: (record, line) => {
        records.push(record);
        lines.push(line);
      },
    });

    log.debug("ignored", { detail: "not emitted" });
    log.info("first", { count: 2, password: "secret" });
    log.warn("second", { token: "abc" });
    log.error("third", { error: new Error("kaput") });
    log.fatal("fourth");

    expect(records.map((record) => record.level)).toEqual(["info", "warn", "error", "fatal"]);
    expect(records[0]).toMatchObject({
      timestamp: "2026-12-18T10:00:00.000Z",
      level: "info",
      service: "svc-test",
      environment: "staging",
      message: "first",
      component: "unit",
      apiKey: REDACTED,
      count: 2,
      password: REDACTED,
    });
    expect(records[1].token).toBe(REDACTED);
    expect(records[2].error).toMatchObject({ name: "Error", message: "kaput" });
    expect(records[3].message).toBe("fourth");
    expect(lines).toHaveLength(4);
    expect(JSON.parse(lines[0]).message).toBe("first");
  });

  it("truncates oversized messages and reports enabled levels", () => {
    const records: LogRecord[] = [];
    const log = createLogger({ level: "warn", sink: (record) => records.push(record) });
    expect(log.level).toBe("warn");
    expect(log.isLevelEnabled("debug")).toBe(false);
    expect(log.isLevelEnabled("warn")).toBe(true);
    expect(log.isLevelEnabled("fatal")).toBe(true);
    expect(log.isLevelEnabled("silent")).toBe(false);
    log.warn("x".repeat(5000));
    expect(String(records[0].message).length).toBe(4012);
    expect(String(records[0].message).endsWith("…[truncated]")).toBe(true);
  });

  it("merges base bindings through child loggers and lets fields win", () => {
    const records: LogRecord[] = [];
    const parent = createLogger({
      level: "debug",
      base: { scope: "parent", password: "hidden" },
      sink: (record) => records.push(record),
    });
    const child = parent.child({ component: "child", scope: "child-override" });
    child.debug("child message", { extra: 1, scope: "field-override" });
    expect(records[0]).toMatchObject({
      scope: "field-override",
      component: "child",
      extra: 1,
      password: REDACTED,
      level: "debug",
    });
  });

  it("supports a silent logger and audit helper", () => {
    const sink = vi.fn();
    const silent = createLogger({ level: "silent", sink });
    silent.fatal("nothing");
    expect(sink).not.toHaveBeenCalled();
    expect(silent.isLevelEnabled("fatal")).toBe(false);

    const records: LogRecord[] = [];
    const log = createLogger({ level: "info", sink: (record) => records.push(record) });
    audit(log, "enquiry.created", { enquiryId: 7 });
    expect(records[0]).toMatchObject({
      level: "info",
      message: "audit.enquiry.created",
      audit: true,
      action: "enquiry.created",
      enquiryId: 7,
    });
  });

  it("uses the default level resolver and exposes the shared logger", () => {
    const records: LogRecord[] = [];
    const log = createLogger({ level: "debug", sink: (record) => records.push(record) });
    expect(log.isLevelEnabled("debug")).toBe(true);
    expect(logger.level).toBe("silent");
  });
});

describe("defaultSink", () => {
  it("writes info to stdout, warnings to stderr and appends to LOG_FILE", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "al-hameedi-logs-"));
    const file = path.join(dir, "nested", "app.log");
    process.env.LOG_FILE = file;
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const record: LogRecord = {
      timestamp: "2026-12-18T00:00:00.000Z",
      level: "info",
      service: SERVICE_NAME,
      environment: "test",
      message: "file-info",
    };
    defaultSink(record, JSON.stringify(record));
    defaultSink({ ...record, level: "warn", message: "file-warn" }, JSON.stringify({ ...record, level: "warn", message: "file-warn" }));

    expect(stdout).toHaveBeenCalledWith(`${JSON.stringify(record)}\n`);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("file-warn"));
    await new Promise((resolve) => setTimeout(resolve, 150));
    const contents = readFileSync(file, "utf8");
    expect(contents).toContain("file-info");
    expect(contents).toContain("file-warn");
    rmSync(dir, { recursive: true, force: true });
  });

  it("ignores unwritable log files without throwing", () => {
    process.env.LOG_FILE = "\0invalid";
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const record: LogRecord = {
      timestamp: "2026-12-18T00:00:00.000Z",
      level: "info",
      service: SERVICE_NAME,
      environment: "test",
      message: "still works",
    };
    expect(() => defaultSink(record, JSON.stringify(record))).not.toThrow();
    expect(stdout).toHaveBeenCalled();
  });
});
