import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  MAX_JSON_BYTES,
  clientIp,
  enforceRateLimit,
  jsonNoStore,
  readJson,
  throwRateLimited,
  withApi,
} from "@/lib/api";
import { AppError, badRequest, tooManyRequests } from "@/lib/errors";
import { createLogger, type LogRecord } from "@/lib/logger";
import { clearRateLimits } from "@/lib/rate-limit";
import { buildRequest, jsonRequest } from "../helpers/api";

afterEach(() => {
  clearRateLimits();
});

function capture(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("Expected function to throw");
}

describe("clientIp", () => {
  it("prefers the first x-forwarded-for address, then x-real-ip, then loopback", () => {
    expect(clientIp(buildRequest("/api/x", { headers: { "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" } }))).toBe("203.0.113.7");
    expect(clientIp(buildRequest("/api/x", { headers: { "x-real-ip": " 198.51.100.9 " } }))).toBe("198.51.100.9");
    expect(clientIp(buildRequest("/api/x"))).toBe("127.0.0.1");
    expect(clientIp(buildRequest("/api/x", { headers: { "x-forwarded-for": " ".repeat(4) + "1.2.3.4" } }))).toBe("1.2.3.4");
    expect(clientIp(buildRequest("/api/x", { headers: { "x-forwarded-for": "1".repeat(100) } }))).toHaveLength(64);
  });
});

describe("jsonNoStore", () => {
  it("serialises JSON with no-store caching and extra headers", () => {
    const response = jsonNoStore({ ok: true }, 201, { "x-custom": "yes", "Cache-Control": "no-cache" });
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
    expect(response.headers.get("x-custom")).toBe("yes");
    const defaulted = jsonNoStore({ error: "x" }, 400);
    expect(defaulted.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("withApi", () => {
  it("runs handlers with request context, echoes request ids and logs completion", async () => {
    const route = withApi("GET /test", async (request, context) => {
      expect(context.ip).toBe("203.0.113.5");
      expect(context.requestId).toBe("req-123");
      expect(context.log).toBeDefined();
      expect(typeof context.startedAt).toBe("number");
      return jsonNoStore({ method: request.method, ip: context.ip });
    });
    const response = await route(
      buildRequest("/test", { headers: { "x-request-id": "req-123", "x-forwarded-for": "203.0.113.5" } }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe("req-123");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ method: "GET", ip: "203.0.113.5" });
  });

  it("generates a request id when absent and preserves handler cache headers", async () => {
    const route = withApi("GET /cache", async () => jsonNoStore({ ok: true }, 200, { "Cache-Control": "public, max-age=60" }));
    const response = await route(buildRequest("/cache"));
    expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60");
  });

  it("translates AppError responses including Retry-After for 429 and details", async () => {
    const limited = withApi("GET /limited", async () => {
      throw tooManyRequests("Slow down", 30);
    });
    const limitedResponse = await limited(buildRequest("/limited", { headers: { "x-request-id": "r1" } }));
    expect(limitedResponse.status).toBe(429);
    expect(limitedResponse.headers.get("Retry-After")).toBe("30");
    expect(limitedResponse.headers.get("Cache-Control")).toBe("no-store");
    expect(await limitedResponse.json()).toEqual({
      error: "Slow down",
      code: "RATE_LIMITED",
      details: { retryAfterSeconds: 30 },
    });

    const invalid = withApi("POST /invalid", async () => {
      throw badRequest("Fix it", { issues: [{ path: "x", message: "bad" }] });
    });
    const invalidResponse = await invalid(buildRequest("/invalid", { method: "POST" }));
    expect(invalidResponse.status).toBe(400);
    expect(await invalidResponse.json()).toEqual({
      error: "Fix it",
      code: "BAD_REQUEST",
      details: { issues: [{ path: "x", message: "bad" }] },
    });
  });

  it("maps PostgreSQL error codes including nested causes", async () => {
    const cases: [string, number, string][] = [
      ["23505", 409, "CONFLICT"],
      ["23503", 400, "BAD_REQUEST"],
      ["23502", 400, "BAD_REQUEST"],
      ["23514", 400, "BAD_REQUEST"],
      ["22P02", 400, "BAD_REQUEST"],
      ["22003", 400, "BAD_REQUEST"],
      ["22001", 400, "BAD_REQUEST"],
      ["40001", 409, "CONFLICT"],
    ];
    for (const [pgCode, status, code] of cases) {
      const route = withApi("POST /pg", async () => {
        const wrapped = new Error("outer");
        (wrapped as Error & { cause?: unknown }).cause = { code: pgCode, constraint: "uniq_name", detail: "detail text" };
        throw wrapped;
      });
      const response = await route(buildRequest("/pg", { method: "POST" }));
      expect(response.status).toBe(status);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const body = (await response.json()) as { error: string; code: string };
      expect(body.code).toBe(code);
      expect(JSON.stringify(body)).not.toContain("detail text");
      expect(JSON.stringify(body)).not.toContain("outer");
    }
  });

  it("returns a sanitized 500 fallback for unknown errors and unmapped pg codes", async () => {
    const route = withApi(
      "GET /boom",
      async () => {
        throw new Error("secret internal database details");
      },
      { fallbackMessage: "Custom failure message" },
    );
    const response = await route(buildRequest("/boom"));
    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({ error: "Custom failure message", code: "INTERNAL_ERROR" });
    expect(JSON.stringify(body)).not.toContain("secret");

    const unmapped = withApi("GET /pg2", async () => {
      throw { code: "99999" };
    });
    const unmappedResponse = await unmapped(buildRequest("/pg2"));
    expect(unmappedResponse.status).toBe(500);
    expect(await unmappedResponse.json()).toEqual({
      error: "Something went wrong. Please try again.",
      code: "INTERNAL_ERROR",
    });

    const circular = new Error("loop");
    (circular as Error & { cause?: unknown }).cause = circular;
    const looped = withApi("GET /loop", async () => {
      throw circular;
    });
    expect((await looped(buildRequest("/loop"))).status).toBe(500);
  });

  it("still responds when response headers cannot be mutated", async () => {
    const immutable = new Response("ok", { status: 200 });
    Object.defineProperty(immutable, "headers", {
      value: new Proxy(new Headers(), {
        get(target, prop) {
          if (prop === "set") return () => { throw new Error("immutable"); };
          if (prop === "has") return () => false;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
    });
    const route = withApi("GET /immutable", async () => immutable);
    const response = await route(buildRequest("/immutable"));
    expect(response.status).toBe(200);
  });
});

describe("readJson", () => {
  const schema = z.object({ name: z.string().min(1), count: z.coerce.number().int().optional() });

  it("parses and validates valid JSON payloads", async () => {
    const request = jsonRequest("/api/test", { name: "ok", count: "3" });
    await expect(readJson(request, schema)).resolves.toEqual({ name: "ok", count: 3 });
  });

  it("rejects invalid JSON, empty bodies and schema violations with 400", async () => {
    const malformed = buildRequest("/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    await expect(readJson(malformed, schema)).rejects.toMatchObject({
      status: 400,
      code: "BAD_REQUEST",
      message: "Invalid JSON body",
    });
    const empty = buildRequest("/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "   ",
    });
    await expect(readJson(empty, schema)).rejects.toMatchObject({
      status: 400,
      message: "Request body is required",
    });
    const invalid = await readJson(jsonRequest("/api/test", { name: "" }), schema, { message: "Custom invalid" }).catch(
      (error: unknown) => error,
    );
    expect(invalid).toBeInstanceOf(AppError);
    if (!(invalid instanceof AppError)) throw new Error("Expected an AppError");
    expect(invalid.status).toBe(400);
    expect(invalid.message).toBe("Custom invalid");
    expect((invalid.details as { issues: { path: string }[] }).issues[0].path).toBe("name");
  });

  it("rejects oversized payloads by declared content-length and by actual bytes", async () => {
    const declared = buildRequest("/api/test", {
      method: "POST",
      headers: { "content-length": String(MAX_JSON_BYTES + 1), "content-type": "application/json" },
      body: "{}",
    });
    await expect(readJson(declared, schema)).rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: "Request body is too large",
    });

    const big = JSON.stringify({ name: "x".repeat(200) });
    await expect(readJson(jsonRequest("/api/test", JSON.parse(big)), schema)).resolves.toBeDefined();

    const oversizedBody = JSON.stringify({ name: "x".repeat(200) });
    const actual = buildRequest("/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: oversizedBody,
    });
    await expect(readJson(actual, schema, { maxBytes: 50 })).rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  it("rejects non-JSON content types while accepting missing or +json media types", async () => {
    const plain = buildRequest("/api/test", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ name: "ok" }),
    });
    await expect(readJson(plain, schema)).rejects.toMatchObject({
      status: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: "Content-Type must be application/json",
    });
    const form = buildRequest("/api/test", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "name=ok",
    });
    await expect(readJson(form, schema)).rejects.toMatchObject({ status: 415, code: "UNSUPPORTED_MEDIA_TYPE" });
    const vendorJson = buildRequest("/api/test", {
      method: "POST",
      headers: { "content-type": "application/vnd.api+json; charset=utf-8" },
      body: JSON.stringify({ name: "ok" }),
    });
    await expect(readJson(vendorJson, schema)).resolves.toEqual({ name: "ok" });
  });

  it("handles unreadable request bodies with 400", async () => {
    const request = {
      headers: new Headers({ "content-length": "2" }),
      text: () => Promise.reject(new Error("stream failed")),
    } as unknown as NextRequest;
    await expect(readJson(request, schema)).rejects.toMatchObject({
      status: 400,
      message: "Could not read request body",
    });
  });
});

describe("rate limit helpers", () => {
  function collectingLogger() {
    const records: LogRecord[] = [];
    const log = createLogger({ level: "debug", sink: (record) => records.push(record) });
    return { log, records };
  }

  it("enforceRateLimit consumes quota and throws 429 with retry details when exceeded", () => {
    const { log, records } = collectingLogger();
    const rule = { limit: 2, windowMs: 60_000 };
    expect(enforceRateLimit("enquiries:1.2.3.4", rule, log)).toMatchObject({ allowed: true, remaining: 1 });
    expect(enforceRateLimit("enquiries:1.2.3.4", rule, log)).toMatchObject({ allowed: true, remaining: 0 });
    const error = capture(() => enforceRateLimit("enquiries:1.2.3.4", { limit: 0, windowMs: 60_000 }, log, { actor: "x" })) as AppError;
    expect(error).toBeInstanceOf(AppError);
    expect(error.status).toBe(429);
    expect(error.code).toBe("RATE_LIMITED");
    expect((error.details as { retryAfterSeconds: number }).retryAfterSeconds).toBeGreaterThan(0);
    expect(records.some((record) => record.message === "rate_limit.exceeded" && record.bucket === "enquiries")).toBe(true);
  });

  it("throwRateLimited logs with the provided context and never consumes quota", () => {
    const { log, records } = collectingLogger();
    const error = capture(() => throwRateLimited(45, log, { bucket: "login-failures", username: "x" })) as AppError;
    expect(error.status).toBe(429);
    expect(error.message).toContain("45 seconds");
    expect(records[0]).toMatchObject({
      level: "warn",
      message: "rate_limit.exceeded",
      retryAfterSeconds: 45,
      bucket: "login-failures",
      username: "x",
    });
  });
});
