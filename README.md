# Al-Hameedi Caterings

Public marketing site, quote/enquiry tools and staff operations portal for **Al-Hameedi Caterings** (Hyderabadi catering, Hyderabad).

## Features

- **Public site**: home page, searchable/filterable dish gallery, live package quote calculator, custom menu builder with PDF download, enquiry form, packages and contact pages.
- **Staff workspace** (`/staff`): enquiries inbox, events & prep checklists, client billing/payments with PDF invoices, dish catalog with image/video uploads, packages studio, vendors & purchases, equipment & tent house, forward stock planning with auto-prep, workforce & payroll, monthly expenses, and JSON backup export.
- **Platform**: Next.js App Router (React 19), PostgreSQL via Drizzle ORM, per-request nonce Content Security Policy, JWT staff sessions, rate limiting, structured logging and a Vitest/Playwright test suite.

## Requirements

- Node.js **22.12+** (see `engines` in `package.json`)
- npm
- PostgreSQL 16 (local development uses Docker container `al-hameedi-pg`)
- Docker Desktop/Engine for the local database helper scripts

## Quick start

```bash
cp .env.example .env
# Generate and set AUTH_SECRET in .env (see the comment in .env.example)
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"

npm install
npm run db:setup     # starts local Postgres in Docker and pushes the Drizzle schema
npm run dev          # http://localhost:3000
```

The database is seeded automatically on first use (health check, public catalog or staff login) when the `dishes` table is empty.

- Public pages: `/`, `/menu`, `/packages`, `/create-menu`, `/enquiry`
- Staff login: `/staff/login` — seeded development account `founder` / `hameedi2026` (development seed only; change before any production use)

Uploaded media is processed on the server: images are converted to WebP with `sharp`, and videos are transcoded to WebM with `ffmpeg-static` (override with `FFMPEG_BIN`). Files are stored under `public/assets/uploads` by default and served through `/uploads/<file>`.

## Environment variables

Copy `.env.example` to `.env` and never commit `.env`. The main variables:

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (`postgresql://user:pass@host:5432/db`) |
| `AUTH_SECRET` | Production | Long random secret used to sign staff session JWTs (HS256) |
| `UPLOAD_DIR` | No | Upload directory (default `public/assets/uploads`; use `/private/uploads` or `public/assets/uploads` on Node.js Hosting) |
| `FFMPEG_BIN` | No | Explicit ffmpeg executable path (defaults to `ffmpeg-static`) |
| `LOG_LEVEL` | No | `debug`, `info`, `warn`, `error`, `fatal` or `silent` |
| `LOG_FILE` | No | Optional JSON-lines log file path; keep it outside the project tree (e.g. `/private/app.log`) |
| `DB_POOL_*` | No | `DB_POOL_MAX`, `DB_POOL_IDLE_TIMEOUT_MS`, `DB_POOL_CONNECTION_TIMEOUT_MS` |
| `RATE_LIMIT_*` | No | In-memory rate-limit tuning (see `.env.example`) |

`.env`, `.env.*` (except `.env.example`), uploads, logs and build/test artifacts are gitignored.

## npm scripts

Production/runtime scripts:

| Script | Description |
| --- | --- |
| `npm run dev` | Start the Next.js dev server on `http://localhost:3000` |
| `npm run build` | Production build (`next build`) |
| `npm run start` | Start the production server (`next start`, respects `PORT`) |

Development scripts live in `scripts/` and are wired through `package.json`:

| Script | Underlying file | Description |
| --- | --- | --- |
| `npm run db:setup` | `scripts/dev-db.mjs setup` | Start/create local Postgres container and push schema |
| `npm run db:up` | `scripts/dev-db.mjs up` | Start/create `al-hameedi-pg` Docker container and wait for readiness |
| `npm run db:down` | `scripts/dev-db.mjs down` | Stop the container without deleting its data |
| `npm run db:status` | `scripts/dev-db.mjs status` | Report container and database readiness |
| `npm run db:push` | `scripts/dev-db.mjs push` | Apply `src/db/schema.ts` with `drizzle-kit push --force` |
| `npm run verify` | `scripts/verify.mjs` | Sequential `typecheck` → `lint` → tests → `build` (add `-- --e2e` to include Playwright) |
| `npm run clean` | `scripts/clean.mjs` | Remove generated build/test/coverage artifacts (stop `npm run dev` first) |
| `npm run lint` | ESLint | Lint with zero warnings allowed |
| `npm run typecheck` | TypeScript | `tsc --noEmit` |
| `npm test` | Vitest | Unit, modular, integration, security, performance and system tests |
| `npm run test:unit` / `test:modular` / `test:integration` / `test:security` / `test:performance` / `test:system` | Vitest | Run one test group |
| `npm run test:coverage` | Vitest | Coverage report in `coverage/` |
| `npm run test:e2e` | Playwright | End-to-end browser tests (Chromium, sequential) |

`devDependencies` contain only development, build-time and test tooling (TypeScript, ESLint, Vitest, Playwright, Testing Library, Tailwind/PostCSS, `drizzle-kit`, `dotenv`, type packages). Runtime packages are under `dependencies`.

## Database workflow

- Schema source of truth: `src/db/schema.ts`
- Config: `drizzle.config.ts` (reads `DATABASE_URL` from the environment or `.env`)
- Sync schema: edit `src/db/schema.ts`, then run `npm run db:push`. The helper uses `drizzle-kit push --force` for non-interactive local setup; review changes before running it against a database holding real data.
- Seeding: `src/db/seed.ts` runs once per server process via `ensureSeeded()` when the catalog is empty.
- Tests run against the same PostgreSQL database (`DATABASE_URL`) and clean up rows marked with `__T__` / `zz-test-` in foreign-key-safe order.

## Testing

```bash
npm run db:setup                 # ensure schema exists
npm run verify                   # typecheck, lint, all Vitest suites, production build
npx playwright install chromium  # one-time browser download
npm run verify -- --e2e          # includes the E2E suite
```

Playwright is configured with `workers: 1` and must not run concurrently with another Playwright run or any database-mutating process. E2E screenshots are written to `screenshots/e2e/` (gitignored).

## Deployment

The app deploys as a standard Node.js Next.js application:

1. Set `DATABASE_URL` (PostgreSQL) and a strong `AUTH_SECRET` in the hosting provider's environment/secrets.
2. Set `UPLOAD_DIR` to a durable location (`public/assets/uploads` on Node.js Hosting, or `/private/uploads` to keep media private and served through `/uploads/[file]`).
3. Run `npm run build`, then start with `npm run start`; the app listens on `process.env.PORT`.
4. Ensure the database schema has been applied (`npm run db:push` locally or `npx drizzle-kit push` against production before first start).

Production responses enforce a strict CSP without `'unsafe-eval'`, `X-Content-Type-Options`, `X-Frame-Options`, HSTS, Referrer-Policy and Permissions-Policy. Do not weaken these headers to work around development-only tooling.
