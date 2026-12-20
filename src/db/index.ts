import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { logger, serializeError } from "@/lib/logger";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

/**
 * Connection options for `pg`. Managed PostgreSQL providers such as Aiven sign
 * their server certificate with a project-specific CA: when DATABASE_CA_CERT
 * holds that PEM certificate, verify TLS against it. The `sslmode` query
 * parameter is removed in that case because pg's connection string parser
 * would otherwise overwrite the explicit `ssl` option.
 */
function connectionConfig(url: string) {
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim();
  if (!ca) return { connectionString: url };
  const parsed = new URL(url);
  parsed.searchParams.delete("sslmode");
  return { connectionString: parsed.toString(), ssl: { ca, rejectUnauthorized: true } };
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/**
 * Serverless platforms (for example Vercel) run many isolated function
 * instances, each keeping its own pool alive while the instance is warm. Keep
 * those pools tiny so the total stays inside the database provider's
 * connection limit (Aiven's free plan allows 20 connections, three of which are
 * reserved for superusers). Set DB_IDLE_SESSION_TIMEOUT_MS to have PostgreSQL
 * close idle sessions left behind by frozen instances.
 */
const isServerless = Boolean(process.env.VERCEL);

const dbLog = logger.child({ component: "db" });

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

const serverIdleSessionTimeoutMs = positiveInt(process.env.DB_IDLE_SESSION_TIMEOUT_MS, 0);

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    ...connectionConfig(databaseUrl),
    ...(serverIdleSessionTimeoutMs > 0
      ? { options: `-c idle_session_timeout=${serverIdleSessionTimeoutMs}` }
      : {}),
    max: positiveInt(process.env.DB_POOL_MAX, isServerless ? 1 : 10),
    idleTimeoutMillis: positiveInt(process.env.DB_POOL_IDLE_TIMEOUT_MS, isServerless ? 5_000 : 30_000),
    connectionTimeoutMillis: positiveInt(process.env.DB_POOL_CONNECTION_TIMEOUT_MS, 10_000),
  });

if (!globalForDb.__arenaNextJsPostgresqlPool) {
  pool.on("error", (error) => {
    dbLog.error("db.pool.error", { error: serializeError(error) });
  });
}

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool);
