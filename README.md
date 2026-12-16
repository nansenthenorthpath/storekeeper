# STOREKEEPER

Warehouse stock accounting with document posting, lots and expiry (FEFO), per-warehouse access and an append-only movement ledger. NestJS + PostgreSQL + React. The design is in [ARCHITECTURE.md](ARCHITECTURE.md).

Status: delivery steps 0–1 of the plan (§17), plus the scanner queue and per-line errors from step 4. See "What is not done yet".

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
| Manager | `manager@storekeeper.local` | `Manager123!` | stock and documents of all warehouses (read) |
| Storekeeper | `keeper1.kyiv@storekeeper.local` (also `keeper2`, and `.warsaw`, `.newyork`) | `Keeper123!` | documents and stock of their own warehouse; creates and posts |

Seed: 3 warehouses in different time zones, 200 cells each, 2,000 products (every 5th sold by weight, every 3rd tracked by lot), barcodes `482` + 10 digits starting at `4821000000000`, and an opening receipt per warehouse.

## Tests

```bash
pnpm test       # unit: FEFO, state machine, quantities, scan queue, error text
pnpm test:e2e   # API against real PostgreSQL and Redis in Testcontainers
pnpm lint && pnpm arch && pnpm typecheck
```

The end-to-end suite includes the brief's test 1: 20 parallel shipments of 200 against 2,000 on hand give exactly 10 successes, 10 `INSUFFICIENT_STOCK` and a balance of zero. Removing the row lock in `ledger/repositories/locks.ts` makes it fail. Test 9 (ten rapid scans, none lost or doubled) is a component test in the web app.

## How correctness is ensured

- **One writer.** Stock changes only by inserting into `stock_movements`. A `SECURITY DEFINER` trigger maintains `stock_balances` and `warehouse_product_stock`. The runtime role `app` cannot update or delete movements or write balances at all.
- **The database refuses bad states.** CHECK constraints: no negative stock, reservations within stock, whole pieces for piece goods. Triggers make movements append-only and document headers and lines immutable after posting, and enforce valid status transitions.
- **Concurrency.** Posting locks the document, then the (warehouse, product) rows it touches in sorted order (`SELECT … FOR UPDATE`), so parallel shipments serialise per product and never deadlock.
- **Errors you can act on.** A failed posting lists every failing line with requested and available quantity. The editor highlights those lines.
- **Exact numbers.** Quantities are `numeric(14,3)` and travel as decimal strings. Floats are banned by lint.
- **Boundaries.** Modules import each other only through `index.ts`, following an allowed graph enforced by `eslint-plugin-boundaries`, plus a cycle check in CI (`pnpm arch`).

## Repository layout

```
apps/api      NestJS API: src/modules/{identity,catalog,ledger,documents}, infra, common, prisma/
apps/web      React SPA: src/features/{auth,admin,catalog,stock,documents}, shared, app
docker/       Dockerfiles and nginx config
scripts/      dev runner and architecture check
docs/         contributing guide, visual style system (STYLE.md)
```

## What is not done yet

Steps 2–8 of the plan: write-offs with approval, reversals, cell blocking and count holds, reservations, transfers, inventory counting, reports and CSV, imports, notifications, the background worker, and the 1M-movement seed with benchmarks. The shipment cell picker lists every cell rather than only cells holding the product.

## Contributing

See [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for the branch, commit and review workflow.
