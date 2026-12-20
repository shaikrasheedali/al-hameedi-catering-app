import type { Instrumentation } from "next";
import { logger, serializeError } from "@/lib/logger";

/**
 * Node.js-only implementation for the Next.js instrumentation hooks. Kept in
 * a separate module so the Edge runtime compilation of `src/instrumentation.ts`
 * never sees Node-only APIs such as `process.version`.
 */
export async function registerNode(): Promise<void> {
  const log = logger.child({ component: "startup" });
  log.info("server.starting", {
    nodeVersion: process.version,
    environment: process.env.NODE_ENV ?? "development",
    logLevel: logger.level,
    logFile: process.env.LOG_FILE ?? null,
  });
}

export async function logRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: Parameters<Instrumentation.onRequestError>[2],
): Promise<void> {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String((error as { digest?: unknown }).digest)
      : undefined;
  logger.child({ component: "next" }).error("request.error", {
    error: serializeError(error),
    digest,
    path: request.path,
    method: request.method,
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
    revalidateReason: context.revalidateReason,
  });
}
