import { NextResponse, type NextRequest } from "next/server";
import type { ZodType } from "zod";
import { AppError, badRequest, tooManyRequests } from "@/lib/errors";
import { logger as rootLogger, serializeError, type Logger } from "@/lib/logger";
import { rateLimit, type RateLimitRule } from "@/lib/rate-limit";

export const MAX_JSON_BYTES = 1024 * 1024;

export type ApiRequestContext = {
  log: Logger;
  requestId: string;
  ip: string;
  startedAt: number;
};

type ApiHandler = (request: NextRequest, context: ApiRequestContext) => Promise<Response> | Response;

export type ApiOptions = {
  /** Operator-safe message returned for unexpected 500 errors. */
  fallbackMessage?: string;
};

function createRequestId(): string {
  const value = globalThis.crypto?.randomUUID?.();
  return value ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Best-effort client address extraction for logging and rate limiting. */
export function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first.slice(0, 64);
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "127.0.0.1";
}

/** JSON response that must never be cached (errors, session-scoped and mutation results). */
export function jsonNoStore(data: unknown, status = 200, headers?: HeadersInit): NextResponse {
  const response = NextResponse.json(data, { status });
  response.headers.set("Cache-Control", "no-store");
  if (headers) {
    for (const [key, value] of new Headers(headers).entries()) response.headers.set(key, value);
  }
  return response;
}

type PgLikeError = { code?: unknown; constraint?: unknown; detail?: unknown; message?: unknown };

function findPgError(error: unknown): { code: string; constraint?: string; detail?: string } | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const candidate = current as PgLikeError & { cause?: unknown };
    if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) {
      return {
        code: candidate.code,
        constraint: typeof candidate.constraint === "string" ? candidate.constraint : undefined,
        detail: typeof candidate.detail === "string" ? candidate.detail.slice(0, 300) : undefined,
      };
    }
    current = candidate.cause;
  }
  return null;
}

const PG_ERROR_MAP: Record<string, { status: number; code: string; message: string }> = {
  "23505": { status: 409, code: "CONFLICT", message: "A record with that value already exists" },
  "23503": { status: 400, code: "BAD_REQUEST", message: "A referenced record does not exist or is still in use" },
  "23502": { status: 400, code: "BAD_REQUEST", message: "A required field is missing" },
  "23514": { status: 400, code: "BAD_REQUEST", message: "A value is outside the allowed range" },
  "22P02": { status: 400, code: "BAD_REQUEST", message: "Invalid input format" },
  "22003": { status: 400, code: "BAD_REQUEST", message: "A numeric value is out of range" },
  "22001": { status: 400, code: "BAD_REQUEST", message: "A value is too long" },
  "40001": { status: 409, code: "CONFLICT", message: "The request conflicted with another update. Please retry" },
};

function errorResponse(error: unknown, log: Logger, fallbackMessage: string): Response {
  if (error instanceof AppError) {
    log.warn("http.request.rejected", {
      status: error.status,
      code: error.code,
      reason: error.message,
      details: error.details,
    });
    const headers: Record<string, string> = { "Cache-Control": "no-store" };
    const retryAfter = error.details?.retryAfterSeconds;
    if (error.status === 429 && typeof retryAfter === "number") headers["Retry-After"] = String(retryAfter);
    return NextResponse.json(
      { error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) },
      { status: error.status, headers },
    );
  }
  const pg = findPgError(error);
  if (pg) {
    const mapped = PG_ERROR_MAP[pg.code];
    if (mapped) {
      log.warn("http.request.constraint_violation", { pgCode: pg.code, constraint: pg.constraint, detail: pg.detail });
      return NextResponse.json(
        { error: mapped.message, code: mapped.code },
        { status: mapped.status, headers: { "Cache-Control": "no-store" } },
      );
    }
  }
  log.error("http.request.error", { error: serializeError(error) });
  return NextResponse.json(
    { error: fallbackMessage, code: "INTERNAL_ERROR" },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Wrap a route handler with request-scoped structured logging, request ids,
 * centralized error translation and guaranteed sanitized error responses.
 * Raw exception messages and stack traces never reach clients.
 */
export function withApi(route: string, handler: ApiHandler, options: ApiOptions = {}): (request: NextRequest) => Promise<Response> {
  const fallbackMessage = options.fallbackMessage ?? "Something went wrong. Please try again.";
  return async (request: NextRequest) => {
    const requestId = request.headers.get("x-request-id")?.trim().slice(0, 64) || createRequestId();
    const ip = clientIp(request);
    const startedAt = Date.now();
    const log = rootLogger.child({ requestId, route, method: request.method, ip });
    let response: Response;
    try {
      response = await handler(request, { log, requestId, ip, startedAt });
    } catch (error) {
      response = errorResponse(error, log, fallbackMessage);
    }
    const durationMs = Date.now() - startedAt;
    try {
      response.headers.set("x-request-id", requestId);
      if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "no-store");
    } catch {
      // Some immutable response headers cannot be mutated; logging still succeeds.
    }
    log.info("http.request.completed", { status: response.status, durationMs });
    return response;
  };
}

export type ReadJsonOptions = {
  maxBytes?: number;
  message?: string;
};

/** Parse and size-limit a JSON request body, then validate it with Zod. */
export async function readJson<T>(request: NextRequest, schema: ZodType<T>, options: ReadJsonOptions = {}): Promise<T> {
  const maxBytes = options.maxBytes ?? MAX_JSON_BYTES;
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new AppError("Request body is too large", 413, "PAYLOAD_TOO_LARGE");
  }
  // Reject non-JSON media types (for example cross-site form posts using
  // text/plain or application/x-www-form-urlencoded) as CSRF hardening.
  const contentType = request.headers.get("content-type")?.trim().toLowerCase() ?? "";
  if (contentType) {
    const mime = contentType.split(";")[0]?.trim() ?? "";
    if (mime !== "application/json" && !mime.endsWith("+json")) {
      throw new AppError("Content-Type must be application/json", 415, "UNSUPPORTED_MEDIA_TYPE");
    }
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw badRequest("Could not read request body");
  }
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > maxBytes) throw new AppError("Request body is too large", 413, "PAYLOAD_TOO_LARGE");
  if (!text.trim()) throw badRequest("Request body is required");
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw badRequest("Invalid JSON body");
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw badRequest(options.message ?? "Invalid request data", {
      issues: parsed.error.issues.slice(0, 20).map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

/** Consume quota for a rate-limit bucket, throwing a 429 AppError when exceeded. */
export function enforceRateLimit(key: string, rule: RateLimitRule, log: Logger, context: Record<string, unknown> = {}) {
  const result = rateLimit(key, rule);
  if (!result.allowed) {
    log.warn("rate_limit.exceeded", {
      bucket: key.split(":")[0],
      retryAfterSeconds: result.retryAfterSeconds,
      ...context,
    });
    throw tooManyRequests(`Too many requests. Please try again in ${result.retryAfterSeconds} seconds.`, result.retryAfterSeconds);
  }
  return result;
}

/** Throw a 429 AppError without consuming quota (used for pre-checked lockouts). */
export function throwRateLimited(retryAfterSeconds: number, log: Logger, context: Record<string, unknown> = {}): never {
  log.warn("rate_limit.exceeded", { retryAfterSeconds, ...context });
  throw tooManyRequests(`Too many requests. Please try again in ${retryAfterSeconds} seconds.`, retryAfterSeconds);
}
