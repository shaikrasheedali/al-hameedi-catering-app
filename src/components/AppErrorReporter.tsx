"use client";

import { useEffect } from "react";

const ENDPOINT = "/api/client-logs";
const DEDUPE_WINDOW_MS = 5_000;
const MAX_MESSAGE_LENGTH = 1000;
const MAX_STACK_LENGTH = 4000;
const MAX_SOURCE_LENGTH = 200;

const recentEvents = new Map<string, number>();

export type ClientEventPayload = {
  level: "error" | "warn" | "info";
  message: string;
  source?: string;
  stack?: string;
  componentStack?: string;
  url?: string;
  context?: Record<string, unknown>;
};

/**
 * Send a browser-side error or warning to the centralized backend log.
 * Reporting is best-effort, deduplicated and must never break the UI.
 */
export function reportClientEvent(payload: ClientEventPayload): void {
  if (typeof window === "undefined") return;
  const message = payload.message.trim().slice(0, MAX_MESSAGE_LENGTH) || "Unknown client error";
  const key = `${payload.level}:${message}`;
  const now = Date.now();
  const last = recentEvents.get(key);
  if (last !== undefined && now - last < DEDUPE_WINDOW_MS) return;
  recentEvents.set(key, now);
  if (recentEvents.size > 50) {
    for (const [entryKey, timestamp] of recentEvents) {
      if (now - timestamp > DEDUPE_WINDOW_MS) recentEvents.delete(entryKey);
    }
  }
  const body = JSON.stringify({
    level: payload.level,
    message,
    source: payload.source?.slice(0, MAX_SOURCE_LENGTH),
    stack: payload.stack?.slice(0, MAX_STACK_LENGTH),
    componentStack: payload.componentStack?.slice(0, MAX_STACK_LENGTH),
    url: (payload.url ?? window.location.href).slice(0, 500),
    context: payload.context,
  });
  try {
    void fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Logging must never interfere with the user interface.
  }
}

/** Global listener that forwards uncaught browser errors and rejections to the server log. */
export function AppErrorReporter() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      reportClientEvent({
        level: "error",
        message: event.message || "Uncaught browser error",
        source: event.filename ? `window.error:${event.filename}:${event.lineno}` : "window.error",
        stack: event.error instanceof Error ? event.error.stack : undefined,
        context: { kind: "window.error" },
      });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason: unknown = event.reason;
      const message =
        reason instanceof Error
          ? reason.message
          : typeof reason === "string"
            ? reason
            : "Unhandled promise rejection";
      reportClientEvent({
        level: "error",
        message,
        source: "unhandledrejection",
        stack: reason instanceof Error ? reason.stack : undefined,
        context: { kind: "unhandledrejection" },
      });
    };
    const onCspViolation = (event: SecurityPolicyViolationEvent) => {
      reportClientEvent({
        level: "warn",
        message: `CSP violation: ${event.violatedDirective} blocked ${event.blockedURI || "inline"}`,
        source: "securitypolicyviolation",
        context: {
          kind: "securitypolicyviolation",
          effectiveDirective: event.effectiveDirective,
          blockedURI: event.blockedURI,
          sourceFile: event.sourceFile,
          lineNumber: event.lineNumber,
          columnNumber: event.columnNumber,
          disposition: event.disposition,
        },
      });
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    document.addEventListener("securitypolicyviolation", onCspViolation);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      document.removeEventListener("securitypolicyviolation", onCspViolation);
    };
  }, []);
  return null;
}
