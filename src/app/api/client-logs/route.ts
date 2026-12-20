import { enforceRateLimit, jsonNoStore, readJson, withApi } from "@/lib/api";
import { rateLimitRules } from "@/lib/rate-limit";
import { clientLogSchema } from "@/lib/validation";

const MAX_CLIENT_LOG_BYTES = 16 * 1024;

/**
 * Collect browser-side errors and warnings emitted by the client error
 * reporter so that frontend incidents are visible in the centralized logs.
 */
export const POST = withApi(
  "POST /api/client-logs",
  async (request, { log, ip }) => {
    enforceRateLimit(`client-logs:${ip}`, rateLimitRules.clientLogs(), log);
    const entry = await readJson(request, clientLogSchema, {
      maxBytes: MAX_CLIENT_LOG_BYTES,
      message: "Invalid log entry",
    });
    const fields = {
      client: true,
      clientLevel: entry.level,
      clientMessage: entry.message,
      source: entry.source,
      url: entry.url,
      stack: entry.stack,
      componentStack: entry.componentStack,
      context: entry.context,
    };
    if (entry.level === "error") log.error("client.event", fields);
    else if (entry.level === "warn") log.warn("client.event", fields);
    else log.info("client.event", fields);
    return jsonNoStore({ ok: true }, 202);
  },
  { fallbackMessage: "Could not record client log" },
);
