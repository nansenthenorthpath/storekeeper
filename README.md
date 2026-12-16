# STOREKEEPER

Warehouse stock accounting with document posting, lots and expiry (FEFO), per-warehouse access and an append-only movement ledger. NestJS + PostgreSQL + React. The design is in [ARCHITECTURE.md](ARCHITECTURE.md).

Status: all delivery steps of the plan (§17) are done. See "What is not done yet" for the known limits.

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

All nine mandatory tests from the brief exist: 1 parallel shipments, 2 reservation blocks and expires, 3 FEFO, 4 refused reversal, 5 transfer received short, 6 inventory with movements during the count, 7 expiry by time zone including DST, 8 stock as of a past moment, 9 ten rapid scans. Test 1 runs 20 parallel shipments of 200 against 2,000 on hand and gets exactly 10 successes, 10 `INSUFFICIENT_STOCK` and a balance of zero; removing the row lock in `ledger/repositories/locks.ts` makes it fail.

Browser tests run against the real Docker stack on desktop and phone viewports: `pnpm --filter @storekeeper/web test:ui`.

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

## Database schema

The main tables. Columns, constraints and triggers are in `apps/api/prisma/schema.prisma` and `apps/api/prisma/migrations/`.

```mermaid
erDiagram
  warehouses ||--o{ cells : has
  warehouses ||--o{ documents : owns
  warehouses ||--o{ warehouse_assignments : ""
  users ||--o{ warehouse_assignments : ""
  users ||--o{ documents : writes
  users ||--o{ notifications : receives
  products ||--o{ barcodes : has
  products ||--o{ lots : has
  documents ||--o{ document_lines : contains
  document_lines ||--o{ line_allocations : "picked as"
  documents ||--o{ stock_movements : produces
  cells ||--o{ stock_movements : ""
  lots ||--o{ stock_movements : ""
  cells ||--o{ stock_balances : ""
  lots ||--o{ stock_balances : ""
  warehouses ||--o{ warehouse_product_stock : ""
  products ||--o{ warehouse_product_stock : ""
  warehouses ||--o{ inventories : ""
  inventories ||--o{ inventory_cells : covers
  inventory_cells ||--o{ count_attempts : ""
  count_attempts ||--o{ count_lines : ""
  warehouses ||--o{ checkpoint_marks : ""
  checkpoint_marks ||--o{ balance_checkpoints : ""
  checkpoint_marks ||--o{ turnover_monthly : ""
  warehouses ||--o{ import_jobs : ""
  import_jobs ||--o{ import_rows : ""
  import_jobs |o--o| documents : "becomes"
```

`stock_movements` is the history and the source of truth. `stock_balances` and `warehouse_product_stock` are maintained from it by triggers. `outbox` holds events written in the same transaction as the change that caused them.

## Inventory without stopping the warehouse

A manager starts an inventory for a warehouse, some zones or individual cells. A storekeeper claims one cell at a time and counts it blind. Work in the rest of the warehouse, and in that cell, continues.

- The count is compared with the book balance at the moment it is submitted, under a lock on the cell. If goods moved in or out of the cell while it was being counted, the count is rejected and the cell is counted again.
- The difference is stored, not the counted number. On completion it is applied on top of whatever the balance is by then, so shipments made after the cell was counted are not undone.
- A manager can ask another storekeeper for a recount, pick which count to trust, or briefly hold a busy cell so it can be counted in peace.
- Completing posts one adjustment document in the same transaction that closes the inventory.

The alternatives and their costs are in [ADR 006](docs/adr/006-counting-without-stopping-work.md).

## Stock on a date, and why it is built this way

Movements are stamped with server time when a document is posted and there is no back-dating. That gives two properties: stock at any past moment is exactly the sum of movements up to that moment, and a month that has ended can never change. So each closed month is summed once into a checkpoint, and a report reads one checkpoint plus less than a month of movements, however long the history gets. If a checkpoint is missing the query falls back to raw movements: slower, never wrong. See [ADR 007](docs/adr/007-monthly-report-checkpoints.md).

## Repository layout

```
apps/api      NestJS API and worker: src/modules/{identity,catalog,ledger,documents,inventory,reporting,reconciliation,notifications,imports}, infra, common, prisma/
apps/web      React SPA: src/features/{auth,admin,catalog,stock,documents,inventory,reports,imports,home,settings}, shared, app
docker/       Dockerfiles and nginx config
scripts/      dev runner and architecture check
docs/         decision records (adr/), contributing guide, visual style system (STYLE.md), per-page checklist (PAGE-BASELINE.md)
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

- **Production hardening.** No HTTPS termination, backups, monitoring or alerting, and the Compose file uses development secrets and demo sign-in.
- **The interface is English only.** The brief asked for Ukrainian; this was changed by decision during the build.
- **Blind counting is partial.** A storekeeper does not see the quantity in a cell under count, but can still see the product's total for the warehouse.
- **The million-movement history is a separate command** (`db:seed:history`, about 30 s) so that the normal first start stays fast.
- **Very large drafts.** A 10,000-row import becomes one draft correctly, but the editor has only been tuned and tested up to 500 lines.
- **Autosave edge cases.** If the response to a save is lost, the editor can show a conflict that is not real, and a lost response to the very first save can leave a duplicate draft.
- **Write-off limit is per document.** Several write-offs under 10,000 UAH bypass approval; a cumulative limit needs a product decision.
- **From the style guide,** the highlight when a stock quantity changes on refetch is not implemented.

## Contributing

See [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for the branch, commit and review workflow.
