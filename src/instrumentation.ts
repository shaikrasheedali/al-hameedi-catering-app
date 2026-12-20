import type { Instrumentation } from "next";

/**
 * Next.js instrumentation hook: logs server startup and uncaught request
 * errors through the centralized structured logger. Node-only APIs live in
 * `@/lib/instrumentation-node` so this file stays Edge-runtime safe.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { registerNode } = await import("@/lib/instrumentation-node");
  await registerNode();
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logRequestError } = await import("@/lib/instrumentation-node");
  await logRequestError(error, { path: request.path, method: request.method }, context);
};
