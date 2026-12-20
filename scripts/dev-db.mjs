#!/usr/bin/env node
/**
 * Local PostgreSQL helper for development and tests.
 *
 * Usage:
 *   node scripts/dev-db.mjs up      Start (or create) the local Postgres container
 *   node scripts/dev-db.mjs down    Stop the container without deleting its data
 *   node scripts/dev-db.mjs status  Show container and readiness status
 *   node scripts/dev-db.mjs push    Sync src/db/schema.ts to the database (drizzle-kit push)
 *   node scripts/dev-db.mjs setup   Run `up` followed by `push`
 *
 * DATABASE_URL is read from the environment first, then from `.env`.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(root, ".env"), quiet: true });

const CONTAINER = process.env.DB_CONTAINER?.trim() || "al-hameedi-pg";
const IMAGE = process.env.DB_IMAGE?.trim() || "postgres:16-alpine";
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function fail(message) {
  console.error(`db: ${message}`);
  process.exit(1);
}

function readDatabaseUrl() {
  const value = process.env.DATABASE_URL?.trim();
  if (!value) {
    fail("DATABASE_URL is not set. Copy .env.example to .env and configure it first.");
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    fail("DATABASE_URL is not a valid PostgreSQL connection URL.");
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    fail("DATABASE_URL must use the postgres:// or postgresql:// protocol.");
  }

  return {
    host: url.hostname,
    port: url.port || "5432",
    user: decodeURIComponent(url.username || "postgres"),
    password: decodeURIComponent(url.password || "postgres"),
    database: decodeURIComponent(url.pathname.replace(/^\//, "") || "app_db"),
  };
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    ...options,
  });
}

function capture(command, args) {
  return spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function isLocalHost(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

function assertDocker() {
  const result = capture("docker", ["info"]);
  if (result.error || result.status !== 0) {
    fail("Docker is not available or the Docker daemon is not running.");
  }
}

function containerExists() {
  return capture("docker", ["inspect", CONTAINER]).status === 0;
}

function containerRunning() {
  const result = capture("docker", ["inspect", "-f", "{{.State.Running}}", CONTAINER]);
  return result.status === 0 && result.stdout.trim() === "true";
}

function waitUntilReady(db) {
  const attempts = 45;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const ready = capture("docker", ["exec", CONTAINER, "pg_isready", "-U", db.user, "-d", db.database]);
    if (ready.status === 0) {
      console.log(`db: PostgreSQL is ready (${db.user}@${db.host}:${db.port}/${db.database}).`);
      return;
    }
    sleep(1000);
  }
  fail(`PostgreSQL in container "${CONTAINER}" did not become ready within ${attempts} seconds. Check "docker logs ${CONTAINER}".`);
}

function up() {
  const db = readDatabaseUrl();
  if (!isLocalHost(db.host)) {
    console.log(`db: DATABASE_URL points to non-local host "${db.host}"; skipping local Docker container startup.`);
    return;
  }

  assertDocker();

  if (containerExists()) {
    if (containerRunning()) {
      console.log(`db: container "${CONTAINER}" is already running.`);
    } else {
      console.log(`db: starting existing container "${CONTAINER}"...`);
      const start = run("docker", ["start", CONTAINER]);
      if (start.status !== 0) fail(`could not start container "${CONTAINER}".`);
    }
  } else {
    console.log(`db: creating container "${CONTAINER}" (${IMAGE}) on port ${db.port}...`);
    const created = run(
      "docker",
      [
        "run",
        "-d",
        "--name",
        CONTAINER,
        "--restart",
        "unless-stopped",
        "-e",
        `POSTGRES_USER=${db.user}`,
        "-e",
        `POSTGRES_PASSWORD=${db.password}`,
        "-e",
        `POSTGRES_DB=${db.database}`,
        "-p",
        `${db.port}:5432`,
        "-v",
        `${CONTAINER}-data:/var/lib/postgresql/data`,
        IMAGE,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    if (created.status !== 0) {
      fail(`could not create container "${CONTAINER}". Is port ${db.port} already in use?`);
    }
  }

  waitUntilReady(db);
}

function down() {
  assertDocker();
  if (!containerExists()) {
    console.log(`db: container "${CONTAINER}" does not exist.`);
    return;
  }
  if (!containerRunning()) {
    console.log(`db: container "${CONTAINER}" is already stopped.`);
    return;
  }
  const stopped = run("docker", ["stop", CONTAINER]);
  if (stopped.status !== 0) fail(`could not stop container "${CONTAINER}".`);
}

function status() {
  const db = readDatabaseUrl();
  assertDocker();
  if (!containerExists()) {
    console.log(`db: container "${CONTAINER}" does not exist. Run "npm run db:up".`);
    process.exitCode = 1;
    return;
  }
  if (!containerRunning()) {
    console.log(`db: container "${CONTAINER}" exists but is stopped. Run "npm run db:up".`);
    process.exitCode = 1;
    return;
  }
  const ready = capture("docker", ["exec", CONTAINER, "pg_isready", "-U", db.user, "-d", db.database]);
  console.log(`db: container "${CONTAINER}" is running; PostgreSQL ${ready.status === 0 ? "is ready" : "is not ready"} (${db.user}@${db.host}:${db.port}/${db.database}).`);
  if (ready.status !== 0) process.exitCode = 1;
}

function push() {
  const db = readDatabaseUrl();
  const require = createRequire(import.meta.url);
  const packagePath = require.resolve("drizzle-kit/package.json");
  const packageJson = require(packagePath);
  const bin = typeof packageJson.bin === "string" ? packageJson.bin : packageJson.bin?.["drizzle-kit"];
  if (!bin) fail("could not locate the drizzle-kit CLI. Run \"npm install\" first.");

  const binPath = path.resolve(path.dirname(packagePath), bin);
  console.log(`db: pushing schema to ${db.user}@${db.host}:${db.port}/${db.database}...`);
  const result = run(process.execPath, [binPath, "push", "--force"], {
    env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL },
  });
  if (result.error) fail(`could not run drizzle-kit: ${result.error.message}`);
  if (result.status !== 0) fail("schema push failed.");
}

function setup() {
  up();
  push();
}

const commands = {
  up,
  down,
  status,
  push,
  setup,
};

const command = process.argv[2];
if (!command || !Object.hasOwn(commands, command)) {
  console.error("Usage: node scripts/dev-db.mjs <up|down|status|push|setup>");
  process.exit(1);
}
commands[command]();
