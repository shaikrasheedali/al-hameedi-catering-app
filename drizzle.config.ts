import path from "node:path";
import dotenv from "dotenv";
import { defineConfig } from "drizzle-kit";

dotenv.config({ path: path.resolve(process.cwd(), ".env"), quiet: true });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required for drizzle-kit commands");
}

/**
 * When DATABASE_CA_CERT is set (for example for an Aiven PostgreSQL service),
 * connect with strict TLS verification against that project CA. Otherwise use
 * the plain connection URL.
 */
const databaseCa = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim();
const caCredentials = (() => {
  if (!databaseCa) return null;
  const parsed = new URL(databaseUrl);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 5432),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.replace(/^\//, "")),
    ssl: { ca: databaseCa, rejectUnauthorized: true },
  };
})();

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: caCredentials ?? { url: databaseUrl },
});
