# STOREKEEPER

Warehouse stock accounting with document posting, lots and expiry (FEFO), per-warehouse access and an append-only movement ledger. NestJS + PostgreSQL + React. The design is in [ARCHITECTURE.md](ARCHITECTURE.md).

Status: delivery steps 0–7 of the plan (§17). See "What is not done yet".

## Run it

### Everything in Docker

```bash
cp .env.example .env
docker compose up --build
```

Open http://localhost:8080. Mail goes to Mailpit at http://localhost:8025. The `migrate` service creates the runtime database role, applies migrations and seeds demo data, then exits.

### Local development with reload

Requires Node 22+, pnpm 12 and Docker.

```bash
pnpm install
cp .env.example .env
pnpm dev
```

The web app runs at http://localhost:5173 and the API at http://localhost:3000 (Swagger at http://localhost:3000/api/docs). Postgres is published on port 5433, so it does not clash with a local install.

## Demo sign-in

With `DEMO_MODE=true` (the default in `.env.example` and Compose) the login page lists every seeded account, grouped by role; one click signs in. Demo login only works for accounts on `DEMO_EMAIL_DOMAIN` and the endpoints return 404 when demo mode is off. Turn it off for anything other than a demo.

| Role | Account | Password | Sees |
| --- | --- | --- | --- |
| Admin | `admin@storekeeper.local` | `Admin123!` | warehouses, cells, products, suppliers, users |
| Manager | `manager@storekeeper.local` | `Manager123!` | stock and documents of all warehouses; approves or rejects large write-offs, reverses posted documents |
| Storekeeper | `keeper1.kyiv@storekeeper.local` (also `keeper2`, and `.warsaw`, `.newyork`) | `Keeper123!` | documents and stock of their own warehouse; creates and posts |

Seed: 3 warehouses in different time zones, 200 cells each, 2,000 products (every 5th sold by weight, every 3rd tracked by lot), barcodes `482` + 10 digits starting at `4821000000000`, and an opening receipt per warehouse.

## Tests

```bash
pnpm test       # unit: FEFO, state machine, quantities, scan queue, error text
pnpm test:e2e   # API against real PostgreSQL and Redis in Testcontainers
pnpm lint && pnpm arch && pnpm typecheck
```

Mandatory tests from the brief that exist so far: 1 (parallel shipments), 2 (reservation blocks and is released automatically, e2e), 3 (FEFO, unit), 4 (refused reversal, e2e), 5 (transfer received short, e2e), 7 (expiry by time zone incl. DST, unit) and 9 (rapid scans). The end-to-end suite includes the brief's test 1: 20 parallel shipments of 200 against 2,000 on hand give exactly 10 successes, 10 `INSUFFICIENT_STOCK` and a balance of zero. Removing the row lock in `ledger/repositories/locks.ts` makes it fail. Test 9 (ten rapid scans, none lost or doubled) is a component test in the web app.

## How correctness is ensured

- **One writer.** Stock changes only by inserting into `stock_movements`. A `SECURITY DEFINER` trigger maintains `stock_balances` and `warehouse_product_stock`. The runtime role `app` cannot update or delete movements or write balances at all.
- **The database refuses bad states.** CHECK constraints: no negative stock, reservations within stock, whole pieces for piece goods. Triggers make movements append-only and document headers and lines immutable after posting, and enforce valid status transitions.
- **Concurrency.** Posting locks the document, then the (warehouse, product) rows it touches in sorted order (`SELECT … FOR UPDATE`), so parallel shipments serialise per product and never deadlock.
- **Expiry and blocking.** Whether a lot is expired is evaluated at the moment of use in the warehouse's time zone, by the same rule in TypeScript and in SQL (a test asserts they agree). Triggers refuse movements of an expired lot (except write-off and reversal) and movements touching a blocked cell (except moving goods out).
- **Write-offs and reversals.** A write-off over 10,000 UAH at the cost of the lots actually picked cannot be posted without a manager; the database checks this too. A reversal inserts opposite movements and is refused, line by line, if any cell would go negative.
- **Reservations.** Reserved quantities are maintained by a database trigger from reservation rows. A reserved shipment posts exactly the lots it holds. A separate worker process releases reservations after 24 hours (BullMQ, every minute); posting an expired one is refused even before the worker has run.
- **Transfers.** Shipping moves goods into the destination's transit cell, receiving moves what arrived into its cells and posts a discrepancy act for the rest, all in one transaction.
- **Errors you can act on.** A failed posting lists every failing line with requested and available quantity. The editor highlights those lines.
- **Exact numbers.** Quantities are `numeric(14,3)` and travel as decimal strings. Floats are banned by lint.
- **Boundaries.** Modules import each other only through `index.ts`, following an allowed graph enforced by `eslint-plugin-boundaries`, plus a cycle check in CI (`pnpm arch`).

## Repository layout

```
apps/api      NestJS API: src/modules/{identity,catalog,ledger,documents}, infra, common, prisma/
apps/web      React SPA: src/features/{auth,admin,catalog,stock,documents}, shared, app
docker/       Dockerfiles and nginx config
scripts/      dev runner and architecture check
docs/         contributing guide, visual style system (STYLE.md), per-page checklist (PAGE-BASELINE.md)
```

## Background jobs

The `worker` service parses invoice imports, relays low-stock events from the outbox, builds report checkpoints and sends the daily expiry digest. Emails from a local run are caught by Mailpit at http://localhost:8025. The digest job runs hourly; set `DIGEST_EVERY_MS` to run it more often while trying it out. For a real mail server set `SMTP_URL` and `MAIL_FROM` on the worker.

## Reports performance

A closed month never changes (there is no back-dating), so the worker precomputes a balance checkpoint and turnover totals per warehouse and month. A report reads the nearest checkpoint and only the movements after it, through a covering index on `(warehouse_id, occurred_at)`.

Measured over HTTP, 100 runs each, 1,002,450 movements across a year, PostgreSQL 16 in Docker on an Apple Silicon Mac:

| Report | p50 | p95 | Budget |
| --- | --- | --- | --- |
| Stock as of a random moment in the past year | 41 ms | 77 ms | 500 ms |
| Turnover, trailing 365 days, all warehouses | 252 ms | 270 ms | 500 ms |

To reproduce, point `DATABASE_URL` and `MIGRATION_DATABASE_URL` at an empty database, then:

```bash
pnpm --filter @storekeeper/api db:setup
```

```bash
pnpm --filter @storekeeper/api db:seed:history
```

Start the API against it with `DEMO_MODE=true` and `PORT=3100`, then:

```bash
pnpm --filter @storekeeper/api bench:reports
```

## What is not done yet

Step 8 of the plan (polish), and production hardening. From the style guide, the highlight animations for an accepted scan and for a stock change are still to do.

## Contributing

See [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for the branch, commit and review workflow.
