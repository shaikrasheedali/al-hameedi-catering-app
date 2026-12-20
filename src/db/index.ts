import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { logger, serializeError } from "@/lib/logger";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

const dbLog = logger.child({ component: "db" });

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl,
    max: positiveInt(process.env.DB_POOL_MAX, 10),
    idleTimeoutMillis: positiveInt(process.env.DB_POOL_IDLE_TIMEOUT_MS, 30_000),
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
