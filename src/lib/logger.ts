import { createWriteStream, mkdirSync, type WriteStream } from "node:fs";
import path from "node:path";

/**
 * Centralized structured logger for Al-Hameedi Caterings.
 *
 * Every server-side module (route handlers, services, proxy, instrumentation)
 * logs through this module so that operational events, audit trails and errors
 * end up in one consistent, redacted, machine-readable stream (stdout/stderr and,
 * when LOG_FILE is configured, an append-only JSON-lines file).
 */

export type LogLevel = "debug" | "info" | "warn" | "error" | "fatal" | "silent";
export type ActiveLogLevel = Exclude<LogLevel, "silent">;

export const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  fatal: 50,
  silent: 100,
};

export const SERVICE_NAME = "al-hameedi-caterings";
export const REDACTED = "[REDACTED]";

export type LogFields = Record<string, unknown>;
export type LogRecord = {
  timestamp: string;
  level: ActiveLogLevel;
  service: string;
  environment: string;
  message: string;
} & LogFields;

export type LogSink = (record: LogRecord, line: string) => void;

export type LoggerOptions = {
  level?: LogLevel;
  base?: LogFields;
  sink?: LogSink;
  now?: () => Date;
  service?: string;
  environment?: string;
};

export type Logger = {
  readonly level: LogLevel;
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  fatal(message: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
  isLevelEnabled(level: LogLevel): boolean;
};

const SENSITIVE_KEY_PATTERN = /(password|passwd|secret|token|authorization|cookie|api[-_]?key|otp|credit[-_]?card)/i;
const MAX_STRING_LENGTH = 4000;
const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 100;

export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === "string" && value in LOG_LEVELS;
}

/** Resolve the effective level from explicit options, environment, and runtime defaults. */
export function resolveLogLevel(explicit?: LogLevel, env: Record<string, string | undefined> = process.env): LogLevel {
  if (explicit && isLogLevel(explicit)) return explicit;
  const configured = env.LOG_LEVEL?.toLowerCase();
  if (isLogLevel(configured)) return configured;
  if (env.NODE_ENV === "test" || env.VITEST) return "silent";
  return "info";
}

export function serializeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    const extra = error as Error & { code?: unknown; digest?: unknown; details?: unknown; status?: unknown };
    const serialized: Record<string, unknown> = {
      name: error.name,
      message: error.message,
      stack: error.stack?.split("\n").slice(0, 12).join("\n"),
    };
    if (extra.code !== undefined) serialized.code = extra.code;
    if (extra.digest !== undefined) serialized.digest = extra.digest;
    if (extra.status !== undefined) serialized.status = extra.status;
    if (extra.details !== undefined) serialized.details = extra.details;
    return serialized;
  }
  if (typeof error === "object" && error !== null) return { value: String(error) };
  return { value: error };
}

/** Deep-clone a value into a JSON-safe, redacted, size-bounded structure. */
export function redact(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "string") {
    return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…[truncated]` : value;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
  if (value instanceof Error) return redact(serializeError(value), depth + 1, seen);
  if (Array.isArray(value)) {
    if (depth >= MAX_DEPTH) return "[MaxDepth]";
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => redact(item, depth + 1, seen));
  }
  if (typeof value === "object") {
    if (depth >= MAX_DEPTH) return "[MaxDepth]";
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redact(item, depth + 1, seen);
    }
    return output;
  }
  return String(value);
}

export function formatLogRecord(record: LogRecord): string {
  try {
    return JSON.stringify(record);
  } catch {
    return JSON.stringify({
      timestamp: record.timestamp,
      level: record.level,
      service: record.service,
      environment: record.environment,
      message: record.message,
      serializationError: true,
    });
  }
}

type FileStreamState = { file: string; stream: WriteStream };
const globalForLogger = globalThis as typeof globalThis & { __alHameediLogStream?: FileStreamState };

function getFileStream(file: string): WriteStream | null {
  try {
    const target = path.resolve(/*turbopackIgnore: true*/ process.cwd(), file);
    const existing = globalForLogger.__alHameediLogStream;
    if (existing && existing.file === target) return existing.stream;
    mkdirSync(path.dirname(target), { recursive: true });
    const stream = createWriteStream(target, { flags: "a" });
    stream.on("error", () => {
      if (globalForLogger.__alHameediLogStream?.stream === stream) globalForLogger.__alHameediLogStream = undefined;
    });
    globalForLogger.__alHameediLogStream = { file: target, stream };
    return stream;
  } catch {
    return null;
  }
}

/** Default sink: JSON line to stdout/stderr and optionally to the LOG_FILE stream. */
export function defaultSink(record: LogRecord, line: string): void {
  const output = `${line}\n`;
  if (record.level === "warn" || record.level === "error" || record.level === "fatal") process.stderr.write(output);
  else process.stdout.write(output);
  const file = process.env.LOG_FILE;
  if (file) {
    const stream = getFileStream(file);
    if (stream) stream.write(output);
  }
}

function truncateMessage(message: string): string {
  return message.length > MAX_STRING_LENGTH ? `${message.slice(0, MAX_STRING_LENGTH)}…[truncated]` : message;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? resolveLogLevel();
  const sink = options.sink ?? defaultSink;
  const now = options.now ?? (() => new Date());
  const service = options.service ?? SERVICE_NAME;
  const environment = options.environment ?? process.env.NODE_ENV ?? "development";
  const base = (redact(options.base ?? {}) ?? {}) as LogFields;

  const emit = (entryLevel: ActiveLogLevel, message: string, fields?: LogFields) => {
    if (LOG_LEVELS[entryLevel] < LOG_LEVELS[level]) return;
    const safeFields = (redact(fields ?? {}) ?? {}) as LogFields;
    const record: LogRecord = {
      ...base,
      ...safeFields,
      timestamp: now().toISOString(),
      level: entryLevel,
      service,
      environment,
      message: truncateMessage(message),
    };
    sink(record, formatLogRecord(record));
  };

  return {
    level,
    debug: (message, fields) => emit("debug", message, fields),
    info: (message, fields) => emit("info", message, fields),
    warn: (message, fields) => emit("warn", message, fields),
    error: (message, fields) => emit("error", message, fields),
    fatal: (message, fields) => emit("fatal", message, fields),
    isLevelEnabled: (candidate) => LOG_LEVELS[candidate] >= LOG_LEVELS[level] && candidate !== "silent",
    child: (bindings) =>
      createLogger({
        level,
        sink,
        now,
        service,
        environment,
        base: { ...base, ...((redact(bindings) ?? {}) as LogFields) },
      }),
  };
}

/** Shared application logger. */
export const logger: Logger = createLogger();

/** Record a business audit event through the centralized logger. */
export function audit(log: Logger, action: string, fields: LogFields = {}): void {
  log.info(`audit.${action}`, { audit: true, action, ...fields });
}
