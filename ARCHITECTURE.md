# STOREKEEPER architecture

Source brief: `../task/Завдання 4.md` (warehouse accounting with inventory counting).

## 1. Summary

STOREKEEPER tracks stock across several warehouses, cells and lots, through documents that move it, and must never let balances and history disagree. It is a **modular monolith**: one NestJS codebase with two entry points (API and worker), one React SPA, one PostgreSQL, one Redis. The centre of the design is a **ledger module that is the only writer of stock**: every change is an append-only movement, and balances are updated from that movement in the same database transaction. Every other feature (documents, reservations, transfers, inventory, import) decides *what* should move and asks the ledger to move it. Reports read the same ledger plus monthly checkpoints; emails, imports and schedules run in the worker.

## 2. Requirements and forces

### 2.1 Invariants and where they are enforced

| # | Invariant (brief rule) | Enforced by the application | Enforced by PostgreSQL |
| --- | --- | --- | --- |
| I1 | No negative stock at any level (1) | pre-check under locks, reports all failing lines | `CHECK (qty >= 0)` at the finest grain: cell × product × lot. Non-negative rows imply non-negative cell, lot and warehouse totals |
| I2 | Balances equal the sum of history; posting is all-or-nothing (2) | one transaction per posting | trigger on movement insert updates balances; app role has no `UPDATE` on balances; movements reject `UPDATE`/`DELETE` |
| I3 | Posted documents are immutable (3) | state machine | trigger rejects changes to lines of a non-`DRAFT` document and to header fields outside the transition columns |
| I4 | Only listed status transitions; `ADJUSTMENT` and `DISCREPANCY` are never created by hand | transition table in `documents/domain`; the two types are absent from the create-document DTO | trigger validates `(type, old_status, new_status)` |
| I5 | Pieces are integers, kg has 3 decimals (4) | decimal value object, DTO validation | `numeric(14,3)`; `unit` denormalised via composite FK and `CHECK (unit = 'KG' OR qty = trunc(qty))` |
| I6 | Expired lot can only be written off (6) | allocator excludes it | movement trigger rejects disallowed kinds when the lot is expired in the warehouse's time zone |
| I7 | Reserved stock is unavailable to others (8) | available = qty − reserved | `CHECK (reserved >= 0 AND reserved <= qty)`; `reserved` maintained by trigger from reservation rows |
| I8 | Write-off over 10,000 UAH needs approval (9) | cost computed server-side at submit and at post | transition trigger: such a write-off cannot become `POSTED` without `approved_by` |
| I9 | Blocked cell accepts only moves out of it (10) | pre-check | movement trigger checks cell state and movement kind |
| I10 | Document numbers unique per type, warehouse, year (11) | number assigned on create from a counter table; year is the warehouse's local year; a transfer is numbered by its source warehouse; deleted drafts leave gaps | `UNIQUE (type, warehouse_id, year, number)` |
| I11 | One low-stock alert per fall below minimum (12) | the per-warehouse minimum is owned by `ledger`, so a change of it by ADMIN recomputes the flag under the same lock: raising it above current on-hand fires once, lowering it below on-hand re-arms | `below_min` flag flipped in the posting transaction under a row lock |
| I12 | One counter per cell at a time | conditional claim | single `counter_id` column claimed by `UPDATE … WHERE counter_id IS NULL`; partial unique index: a cell is in at most one active inventory |
| I13 | A cell, a line and its document belong to the same warehouse | scope checks | composite FKs `(cell_id, warehouse_id)` |
| I14 | A cell under an active count hold has no movements in or out | pre-check returns `CELL_ON_COUNT_HOLD` for the affected lines; allocator excludes the cell | movement trigger checks `cell_count_holds` |

### 2.2 Roles

| Capability | STOREKEEPER | MANAGER | ADMIN |
| --- | --- | --- | --- |
| Create, edit, post, reserve documents | assigned warehouses | — | — |
| Delete a draft | author only | author only | — |
| Approve / reject write-off, reverse a posted document | — | yes | — |
| Start, review, complete, cancel inventory | — | yes | — |
| Count cells | assigned warehouses | — | — |
| Place / release a temporary count hold on a cell in an active inventory | — | yes | — |
| Import invoices | assigned warehouses | yes (result is a draft) | — |
| Stock views, product search | assigned warehouses | all | all |
| Reports and CSV export | — | yes | — |
| Reference data, users, assignments, reconciliation | — | — | yes |

### 2.3 Quality targets

| Area | Target | Source |
| --- | --- | --- |
| Stock as of a date; yearly turnover | ≤ 500 ms on seed data (≥ 1M movements) | brief |
| Barcode input | 10 scans/s with no loss or duplication | brief |
| Document editor | responsive at 500+ lines | brief |
| Import | 10,000 rows in background with progress | brief |
| Inventory progress | live for the manager | brief |
| Posting a 50-line document | p95 < 300 ms | assumption |
| Regular reads | p95 < 200 ms | assumption |
| Concurrent users | ~20; designed for 200 | assumption |
| Availability | single host, restart-safe; no HA | assumption (deliverable is `docker compose up`) |
| Consistency | strong for stock; seconds of lag acceptable for emails and UI refresh | derived |

### 2.4 Assumptions where the brief is silent

| Topic | Assumption | Cost of being wrong |
| --- | --- | --- |
| Cost of non-batch products | every receipt line creates a lot; non-batch products get a hidden lot with no expiry that carries the unit cost, consumed FIFO | low for UI, high if weighted-average cost is wanted (changes valuation) |
| "Blocked at 00:00 on the expiry day" | a lot is unusable from the **start** of its expiry date, local to the warehouse where it lies | one comparison operator |
| Ledger time | movements are stamped with server time at posting; the document date is informational; **no back-dating** | high: back-dating would require recomputing checkpoints |
| Low-stock alert basis | rule 12 uses **on-hand** ("залишок"); report 4 uses **available** as written. Re-arms only when on-hand is strictly above the minimum | low |
| Receiving more than was shipped | rejected; the surplus is recorded by a later inventory adjustment | low |
| Inter-warehouse states | `DRAFT → IN_TRANSIT` (ship, storekeeper of A) `→ POSTED` (receive, storekeeper of B); `POSTED → CANCELLED` reverses both legs and the discrepancy act together | low |
| Pending write-off | does not reserve stock (only reserved shipments do); approval re-checks availability and can fail | low |
| Reversing an adjustment | allowed to MANAGER like any posted document | low |

## 3. Capacity estimate

| Data | Seed | After 3 more years / 10× traffic |
| --- | --- | --- |
| `stock_movements` | 1M rows (~2,750/day), ~250 MB with indexes | 4M / ~30M rows, 1–8 GB |
| `stock_balances` (non-zero) | 20k–60k rows | < 500k |
| `lots` | 50k–150k (hidden lots included) | ~1M |
| `documents` / lines | ~100k / ~500k | ~1M / ~5M |
| `balance_checkpoints` | 12 months × non-zero keys ≈ 250k–700k | a few million |
| `turnover_monthly` | 12 × 3 × 2,000 × ~7 categories ≤ 500k | a few million |

Load: 20 active users scanning and posting is under 10 writes/s and under 50 reads/s at peak.

Conclusions:

- One PostgreSQL instance is far more than enough. No partitioning, no replica, no search engine (2,000 products: `pg_trgm` for name, B-tree for SKU and barcode).
- The hard problem is **correctness under concurrent writes**, not throughput. Locking per `(warehouse, product)` is affordable at this rate and removes a whole class of races.
- The only performance risk is the two historical reports: aggregating 1M rows per request is too close to the 500 ms budget, so they get monthly precomputation from day one.
- Redis is used for BullMQ and Socket.IO fan-out only. No read cache.

## 4. Architectural style

**Modular monolith with a separate worker process**, same image, different entry point.

| Alternative | Why it lost | Revisit when |
| --- | --- | --- |
| Microservices (stock / documents / reports) | posting must change document, movements and balances atomically; splitting turns a local transaction into a saga, directly against rule 2 | reports need their own release cycle or runtime |
| Event sourcing with async projections | balances would be eventually consistent, but rule 1 needs a synchronous check | not for this domain |
| Single process, no worker | a 10k-row XLSX parse would stall API requests; BullMQ is mandated anyway | never |
| Balances computed on read (no balance table) | every availability check would aggregate history, and there would be no row to lock or to put a `CHECK` on | never |

### Stack choices on top of the mandated stack

| Choice | Why | Alternative |
| --- | --- | --- |
| Prisma 6 + hand-written SQL in migrations and in the ledger repository | already used in the previous two tasks; typed CRUD for the 80%; triggers, checks and `FOR UPDATE` are raw SQL anyway | Kysely: better for SQL-heavy code, but a new tool for little gain |
| pnpm workspaces, Vite | same as previous tasks | — |
| Socket.IO + Redis adapter | inventory progress and notifications; rooms map to warehouses; adapter makes a second API instance a config change | SSE: enough functionally, but auth headers and room management are hand-made |
| OpenAPI → `orval` | generates types and TanStack Query hooks from Swagger, satisfying "no hand-duplicated API types" | `openapi-typescript`: types only, hooks by hand |
| `decimal.js`; decimals as strings in JSON | rule 4; no JS float ever touches a quantity or amount | integer thousandths: fast, but easy to mix units |

## 5. Context and containers

```mermaid
flowchart LR
  subgraph Browser
    WEB[React SPA<br/>desktop + phone]
  end
  subgraph Compose
    NGINX[web: nginx<br/>static + proxy]
    API[api: NestJS<br/>REST + Socket.IO]
    WORKER[worker: NestJS<br/>BullMQ + outbox relay + schedules]
    PG[(PostgreSQL 16)]
    REDIS[(Redis 7)]
    MAIL[Mailpit]
  end
  WEB -->|HTTPS / WS| NGINX --> API
  API --> PG
  API -->|pub/sub| REDIS
  WORKER --> PG
  WORKER -->|queues, pub/sub| REDIS
  WORKER -->|SMTP| MAIL
```

| Container | Responsibility | Scaling unit |
| --- | --- | --- |
| `web` | serves the SPA, proxies `/api` and `/socket.io` | static |
| `api` | all synchronous work, including posting | stateless instances |
| `worker` | imports, reservation expiry, expiry emails, checkpoints, outbox relay | instances; every job is safe to run twice |
| `postgres` | source of truth for everything, including outbox and uploaded import files | vertical |
| `redis` | queues and socket fan-out; losing it loses no business data | vertical |

A one-shot `migrate` compose service runs migrations before `api` and `worker` start; the seed is `docker compose run --rm api pnpm db:setup`.

## 6. Modules and boundaries

### 6.1 Backend modules

| Module | Owns | Public interface | Depends on | Events out |
| --- | --- | --- | --- | --- |
| `identity` | users, warehouse assignments | `AuthService`; implementations of `AccessScopeResolver` and of the `warehouse:` / `user:` room authorisers | — | — |
| `catalog` | warehouses, cells, products, barcodes, suppliers | product resolve/search, cell and warehouse reads | — | — |
| `ledger` | `lots`, `stock_movements`, `stock_balances`, `warehouse_product_stock` (including the per-warehouse minimum), `reservations`, `cell_count_holds` | `apply(tx, movements)`, `reserve`, `release`, `allocate` (FEFO), `findReleasableReservations`, `lockCellForCount`, `holdCell`, `releaseCellHold`, `hasMovementsSince`, `bookQuantities`, `findExpiringLots`, balance queries, minimum-stock endpoints | `catalog` | `stock.changed`, `stock.below_min` |
| `documents` | documents, lines, allocations, number counters | draft CRUD, transitions, `createAndPost(tx, …)` for system documents | `catalog`, `ledger` | `document.pending_approval`, `transfer.shipped`, `document.posted` |
| `inventory` | inventories, scoped cells, count attempts, count lines | start, claim, submit, recount, review, complete, cancel; implementations of `CountingCells` and of the `inventory:` room authoriser | `catalog`, `ledger`, `documents` | `inventory.progress` |
| `imports` | import jobs, staged rows, row errors, file blobs | upload, mapping, status, report, finalise into draft | `catalog`, `documents` | `import.progress` |
| `reporting` | `balance_checkpoints`, `turnover_monthly` | four reports, CSV export, checkpoint builder | `catalog`; **read-only** SQL over ledger tables | — |
| `reconciliation` | nothing | `run()` | read-only SQL over ledger tables and reporting checkpoints | — |
| `notifications` | in-app notifications, sent-email log | list, unread count, mark read | `identity`, `catalog`, `ledger` (`findExpiringLots` for the digest) | — (subscribes to events) |

The per-warehouse minimum stock level lives in `ledger`, not on the product row in `catalog`: changing it must recompute `below_min` under the stock lock, and `catalog` calling `ledger` would close a cycle.

### 6.2 Dependency direction

Solid arrows are compile-time imports. Dotted arrows are read-only SQL.

```mermaid
flowchart TD
  inventory --> documents
  imports --> documents
  documents --> ledger
  inventory --> ledger
  ledger --> catalog
  documents --> catalog
  inventory --> catalog
  imports --> catalog
  reporting --> catalog
  notifications --> catalog
  notifications --> identity
  notifications --> ledger
  reporting -. read-only SQL .-> ledger
  reconciliation -. read-only SQL .-> ledger
  reconciliation -. read-only SQL .-> reporting
```

No cycles. Rules:

1. Only `ledger` writes movements, balances, lots and reservations, and only `ledger` code takes stock and cell locks for stock operations.
2. `ledger` knows nothing about documents beyond an opaque `document_id`, a movement `kind` and a `category`. Status logic, including every scheduled status transition, lives in `documents`.
3. `notifications` is reached only through events; no module calls it.
4. A module is imported only through its `index.ts`.
5. `infra/` and `common/` never import from `modules/`.
6. The only exceptions to table ownership are `SELECT`s: `reporting` over ledger tables, and `reconciliation` over ledger tables and reporting checkpoints. Reconciliation deliberately does not reuse ledger or reporting code: a checker that shares code with the thing it checks can share its bug.

### 6.3 Inverted dependencies

Where a lower layer needs an answer from a higher one, the interface lives in `common/`, the owner implements it and `app/` binds the two. None of these adds an import edge to the diagram above.

| Interface (in `common/`) | Used by | Implemented by | Why |
| --- | --- | --- | --- |
| `CountingCells` | `ledger`, `documents` | `inventory` | masking of cell quantities during a blind count (§9.5) |
| `AccessScopeResolver` | guards in `common/` | `identity` | every module's controllers use the same guards without importing `identity`; other code receives a plain `AccessScope` value |
| `RoomAuthorizer`, one per room prefix | `infra/realtime` | `identity`, `inventory` | joining a room depends on assignments and inventory state |
| `RealtimeSessions` | `identity` | `infra/realtime` | dropping sockets when assignments change |
| `EventHandler` registry + event contracts in `common/events/` | `infra/outbox` | subscribing modules, e.g. `notifications` | the relay dispatches by event type and never imports a handler; publishers and subscribers share only the contract |

## 7. Code layout

```
STOREKEEPER/
  apps/
    api/
      prisma/
        schema.prisma
        migrations/                  includes hand-written triggers, checks, partial indexes
        seed/
      src/
        app/                         api.module, worker.module, swagger, health
        modules/
          identity/
          catalog/
          ledger/
            domain/
              fefo.ts                pure lot selection
              expiry.ts              pure: isExpired(expiresOn, instant, timeZone)
              quantity.ts
            services/
              ledger.service.ts
              reservation.service.ts
            repositories/
              locks.ts               the only place that knows the lock order
              movements.repo.ts
              balances.repo.ts
            events/
            ledger.module.ts
            index.ts
          documents/
            controllers/
            services/
              posting.service.ts
              reversal.service.ts
              transfer.service.ts
            domain/
              state-machine.ts
              write-off-policy.ts
            jobs/
              expire-reservations.job.ts
            repositories/
            dto/
            events/
            index.ts
          inventory/
          imports/
            jobs/
            parsers/                 csv.ts, xlsx.ts
          reporting/
            jobs/
            sql/
          reconciliation/
          notifications/
            jobs/                    expiring-lots-digest.job.ts
        infra/
          database/                  Prisma client, transaction runner
          queue/
          outbox/
          mail/
          realtime/
          clock/                     injectable Clock
        common/                      error format + filter, guards, AccessScope, decorators, decimal
          contracts/                 CountingCells, AccessScopeResolver, RoomAuthorizer, RealtimeSessions
          events/                    event contracts, EventHandler interface
          time/                      pure local-date helpers by IANA time zone
        config/                      env schema; boot fails on a missing variable
        main.ts
        worker.ts
      test/e2e/                      real PostgreSQL
    web/
      src/
        app/                         router, AppShell; mounts providers from shared/
        features/
          auth/
          catalog/                   product search, warehouse and cell selects
          notifications/             bell, unread count, notification list
          dashboard/
          stock/
          documents/
            pages/                   including receiving/ for inter-warehouse transfers
            components/              DocumentForm, LineTable, LotPicker
            hooks/                   use-draft-autosave.ts
            model/                   line reducer, Zod schemas
            api/
            index.ts
          inventory/
            pages/                   manager/, counter/
          imports/
          reports/
          admin/
        shared/
          ui/
          api-client/                orval output + fetch instance
          lib/                       uk-UA formatting, decimal helpers
            scanner/                 use-scanner-queue.ts: used by documents and inventory
            realtime/                socket client, SocketProvider, use-live-invalidation.ts (features pass in their event → query key mapping)
        main.tsx
  docs/
    adr/
  scripts/
    arch-check.mjs
  docker-compose.yml
  .env.example
  pnpm-workspace.yaml
  README.md
```

Frontend dependency rules: `app` imports features and `shared`; a feature imports `shared` and other features through their `index.ts` only, one way; `shared` imports only `shared`. Features never import `app`. `catalog` imports no other feature.

Where typical changes land:

| Task | File |
| --- | --- |
| Change how FEFO breaks ties | `apps/api/src/modules/ledger/domain/fefo.ts` |
| Change the 10,000 UAH rule | `apps/api/src/modules/documents/domain/write-off-policy.ts` + the transition trigger in a new migration |
| Fix a lost barcode scan | `apps/web/src/shared/lib/scanner/use-scanner-queue.ts` |
| Add a column to turnover | `apps/api/src/modules/reporting/sql/` |

## 8. Data model

### 8.1 Entities

```mermaid
erDiagram
  warehouses ||--o{ cells : contains
  products ||--o{ barcodes : has
  products ||--o{ lots : has
  suppliers |o--o{ lots : supplies
  warehouses ||--o{ documents : "source / target"
  documents ||--o{ document_lines : has
  document_lines ||--o{ line_allocations : "resolved to"
  documents ||--o{ stock_movements : produces
  cells ||--o{ stock_movements : at
  lots ||--o{ stock_movements : of
  cells ||--o{ stock_balances : holds
  lots ||--o{ stock_balances : of
  stock_balances ||--o{ reservations : "reserved from"
  documents ||--o{ reservations : owns
  warehouses ||--o{ inventories : has
  inventories ||--o{ inventory_cells : scopes
  inventory_cells ||--o{ count_attempts : "counted by"
  count_attempts ||--o{ count_lines : records
```

### 8.2 Core tables

| Table | Key columns | Notes |
| --- | --- | --- |
| `stock_movements` | `id bigint`, `document_id`, `kind`, `category`, `warehouse_id`, `cell_id`, `product_id`, `lot_id`, `qty numeric(14,3)` signed, `amount numeric(20,5)` signed, `occurred_at timestamptz` | append-only. `category` is the turnover category, set at posting time; a reversal copies it from the movement it reverses. `amount = qty * unit_cost` stored exactly (3 + 2 decimals), rounded only for display, so sums never drift. `occurred_at` is set by the trigger with `clock_timestamp()`, after locks are held |
| `stock_balances` | PK `(cell_id, product_id, lot_id)`, `warehouse_id`, `qty`, `reserved` | written only by triggers |
| `warehouse_product_stock` | PK `(warehouse_id, product_id)`, `on_hand`, `min_qty`, `below_min` | **the lock row** for all stock changes of that product in that warehouse, and the home of the low-stock flag. Created by `INSERT … ON CONFLICT DO NOTHING` immediately before locking, so two parallel first receipts have a row to wait on. `on_hand` excludes in-transit stock |
| `lots` | `id`, `product_id`, `number`, `expires_on date NULL`, `unit_cost numeric(14,2)`, `supplier_id`, `is_implicit` | cost and expiry are immutable once referenced by a movement |
| `documents` | `id`, `type`, `status`, `warehouse_id`, `target_warehouse_id`, `year`, `number`, `author_id`, `approved_by`, `reason`, `parent_id`, `version` | `parent_id` links a discrepancy act to its transfer. `version` is the optimistic lock for draft autosave |
| `document_lines` | `document_id`, `product_id`, `lot_id NULL`, `cell_id NULL`, `qty`, `price` | what the user asked for; lot may be empty |
| `line_allocations` | `line_id`, `cell_id`, `lot_id`, `qty`, `auto boolean` | what the system resolved it to; this is what "shows which lots were picked" reads |
| `reservations` | `document_id`, `cell_id`, `product_id`, `lot_id`, `qty`, `expires_at` | trigger keeps `stock_balances.reserved` equal to their sum |
| `cell_count_holds` | PK `cell_id`, `inventory_id`, `placed_by`, `expires_at` | temporary freeze of one cell for counting; `inventory_id` is opaque to `ledger`; `expires_at` is compared with the database clock. Separate from `cells.is_blocked`, which stays ADMIN-owned |
| `count_lines` | `attempt_id`, `product_id`, `lot_id NULL`, `counted`, `book_at_submit` | `lot_id` is set for batch products and null for non-batch ones, which are counted per product (see 9.5) |
| `outbox` | `id`, `type`, `payload`, `published_at NULL` | written in the business transaction |

### 8.3 In-transit stock

Each warehouse has one system cell of kind `TRANSIT`. Goods on their way to warehouse B are ordinary balances in B's transit cell, so conservation and reconciliation need no special case.

| Step | Movements |
| --- | --- |
| Ship 10 from A to B | −10 in A's source cell, +10 in B's transit cell |
| Receive 8 of 10 in B (receive lines are per product and lot, so the shortage belongs to specific lots) | −8 transit, +8 in B's target cell; an auto-created, auto-posted `DISCREPANCY` document with `parent_id` = transfer: −2 transit |
| Result | history explains all 10 units: 8 received, 2 on a named discrepancy act |

Movement categories, which the turnover report groups by: the source leg of a shipment is `TRANSFER_OUT`, both transit legs are `INTERNAL`, the leg into B's storage cell is `TRANSFER_IN`, and the shortage on the discrepancy act is `WRITE_OFF`. The expiry rule applies to storage cells only, so goods may expire on the way and still be received. A posted transfer and its act are reversed together in one transaction; the act cannot be reversed alone.

### 8.4 Indexes for the hot paths

| Query | Index |
| --- | --- |
| FEFO candidates, stock screen by product | `stock_balances (warehouse_id, product_id) WHERE qty > 0` |
| Stock as-of tail, turnover edges | `stock_movements (warehouse_id, occurred_at) INCLUDE (product_id, lot_id, qty, amount, kind, category, cell_id)` |
| "Did anything move in this cell while I counted?" | `stock_movements (cell_id, occurred_at)` |
| Document list | `documents (warehouse_id, created_at DESC, id DESC)`, keyset pagination |
| Barcode lookup | `UNIQUE barcodes (code)` |
| Product name search | GIN `pg_trgm` on `products.name` |
| Reservation sweep | `reservations (expires_at)` |
| Outbox relay | `outbox (id) WHERE published_at IS NULL` |

### 8.5 Migrations

Prisma migrations, forward-only. Triggers, checks and partial indexes are hand-written SQL inside the same migration history. Two database roles: `owner` runs migrations and the seed, `app` runs the application and has no write privilege on `stock_balances` and no `UPDATE`/`DELETE` on `stock_movements`; the balance triggers are `SECURITY DEFINER`.

## 9. Key flows

### 9.1 Posting a document (rules 1, 2, 5, 10)

All stock-changing operations take locks in one order. `documents` locks its own row first; steps 2 and 3 are taken inside `ledger`:

1. the document row, `FOR UPDATE`
2. affected `warehouse_product_stock` rows, sorted by `(warehouse_id, product_id)`, `FOR UPDATE` — this is what serialises postings
3. affected `cells`, `FOR SHARE` — shared, so postings never wait on each other here; it only makes an admin's block wait for postings in flight

```mermaid
sequenceDiagram
  participant U as Storekeeper
  participant D as documents
  participant L as ledger
  participant DB as PostgreSQL
  participant W as worker
  U->>D: POST /documents/:id/post
  D->>DB: BEGIN, lock document, verify status + scope
  D->>L: apply(tx, lines)
  L->>DB: lock cells, then (warehouse, product) rows
  L->>L: expire check, cell check, FEFO allocation
  L->>L: check EVERY line against available, collect all shortfalls
  alt any line fails
    L-->>D: PostingError { lines: [{ lineId, code, requested, available }] }
    D->>DB: ROLLBACK
    D-->>U: 409 { code, message, details.lines }
  else all lines fit
    L->>DB: INSERT movements (trigger updates balances, on_hand, below_min)
    D->>DB: status = POSTED, INSERT outbox
    D->>DB: COMMIT
    D-->>U: 200 with allocations
    W->>DB: relay outbox
    W-->>U: Socket.IO stock.changed
  end
```

Why this shape:

- Twenty concurrent shipments of the last 10 units queue on the same `(warehouse, product)` row. Each sees the committed result of the previous one; exactly ten pass.
- FEFO selection happens *after* the lock, so two documents cannot pick the same lot from the same stale read.
- The application check exists to report all bad lines at once. The `CHECK` constraints are the backstop if the application check is ever wrong.
- A retry of the same request finds the status already `POSTED` and gets a clean `INVALID_TRANSITION`; it cannot post twice.
- `READ COMMITTED` with explicit locks. `SERIALIZABLE` was rejected: it would work, but conflicts surface as random retryable failures instead of orderly waiting.

**FEFO order:** `expires_on ASC NULLS LAST`, then lot creation time, then cell code. Expired lots, blocked cells, cells under a count hold and transit cells are excluded.

### 9.2 Reservation and its expiry (rule 8)

- `DRAFT → RESERVED` runs the same locking and allocation as posting, but inserts `reservations` (`expires_at = now + 24h`) in place of movements.
- `RESERVED → POSTED` deletes **its own** reservations and inserts the movements in one transaction, so it is never blocked by itself. It refuses if `expires_at <= now`, even if the sweep has not run yet.
- A repeatable worker job owned by `documents` runs every minute. It asks `ledger.findReleasableReservations` for the ids of documents whose reservations have expired or contain a now-expired lot, locks those documents with `SKIP LOCKED`, and performs the normal `RESERVED → DRAFT` transition as the system actor, which calls `ledger.release` in the same transaction. Running it twice is harmless.
- Clock ownership: reservation `expires_at`, the sweep and the posting-time check all use the injected app `Clock`, so the e2e test moves time and does not sleep. Nothing about reservations is compared with database time. The lot-expiry trigger evaluates against the movement's `occurred_at`, which is database time.

### 9.3 Reversal (rule 3)

Reversal builds the exact opposite movements of the original, stamped with the current time, takes the same locks, and checks every resulting `(cell, product, lot)` against available stock. If any would go negative, the response lists those lines and nothing changes. History before the reversal is untouched, so reports for past dates do not change.

### 9.4 Lot expiry (rule 6)

Whether a lot is expired is a **predicate evaluated at the moment of use**, not a flag set by a cron job:

```
expired = expires_on <= (instant AT TIME ZONE warehouse.time_zone)::date
```

The same lot can be expired in one warehouse and valid in another for a few hours, so a global flag would be wrong, and a late cron job would leave a window. The TypeScript twin in `ledger/domain/expiry.ts` is a pure function on top of the helpers in `common/time` (shared with document numbering, report months and the digest schedule). It and carries the DST unit tests; one integration test asserts it agrees with the SQL.

Allowed for an expired lot: write-off, inventory adjustment, reversal, and receiving what is already in transit (otherwise the goods would be stuck). Everything else is rejected. A reservation that contains a lot which has since expired is released by the same sweep as 9.2.

The warning email is an hourly job owned by `notifications`: for each warehouse whose local time is past 08:00, collect through `ledger.findExpiringLots` the lots with stock that expire within 7 days and were not yet announced, and send one email, guarded by `UNIQUE (kind, warehouse_id, local_date)` in the sent-email log.

### 9.5 Inventory while the warehouse keeps working

The key idea: **compare each count with the book balance at the moment that count is submitted, and apply the difference, not the counted number.**

```mermaid
sequenceDiagram
  participant M as Manager
  participant C as Counter
  participant I as inventory
  participant L as ledger
  participant DB as PostgreSQL
  M->>I: start (warehouse | zones | cells)
  Note over DB: book = 10
  Note over DB: shipment posts -3, book = 7
  C->>I: claim cell
  I->>L: lockCellForCount(tx, cell)
  L->>DB: lock cell FOR UPDATE (waits for in-flight postings)
  I->>DB: UPDATE ... SET counter_id, claimed_at = clock_timestamp() WHERE counter_id IS NULL
  C->>I: submit: 7
  I->>L: lockCellForCount(tx, cell)
  L->>DB: lock cell FOR UPDATE (waits for in-flight postings)
  I->>L: hasMovementsSince(tx, cell, counted + booked products, claimed_at)
  alt yes
    I-->>C: RECOUNT_REQUIRED (no quantities disclosed)
  else no
    I->>L: bookQuantities(tx, cell)
    I->>DB: store counted = 7, book_at_submit = 7, diff = 0
  end
  Note over DB: later shipment posts -2, book = 5, diff stays 0
  M->>I: complete
  I->>DB: create + post ADJUSTMENT with the stored diffs (none here)
```

`inventory` never queries ledger tables or locks cells itself: the count lock, the movement check and the book quantities are public `ledger` methods that run in the caller's transaction.

The overlap check is sound only because both ends hold the cell lock: postings hold the cell `FOR SHARE` until commit, while claim and submit take it `FOR UPDATE`. Without the lock on claim, a posting stamped just before `claimed_at` could commit just after it and go unnoticed. Every timestamp compared with `occurred_at` comes from the database clock.

**What is counted, and how a difference becomes movements:**

| | Batch product | Non-batch product |
| --- | --- | --- |
| Counter does | scans the product, then picks or enters the lot number (known lot numbers are listed without quantities) | scans the product; hidden lots are never shown |
| Compared at | cell × product × lot | cell × product (sum over hidden lots) |
| Shortage | negative movement on that lot | consumes hidden lots in that cell oldest first, with the same allocator as FIFO |
| Surplus | positive movement on that lot | positive movement on the newest hidden lot in the cell; if there is none, the manager enters a unit cost at review and a new hidden lot is created |
| Value in UAH | diff × the lot's unit cost | sum over the resulting lot movements, each at its own lot's cost; the review screen previews this split |

| Case | Behaviour |
| --- | --- |
| Movement before the cell is counted | already included in `book_at_submit` |
| Movement after the cell is counted | irrelevant: the stored diff is applied on top of the current balance |
| Movement *during* the count, of a product that was counted or is on the books in that cell | the submit is rejected and the cell is recounted (movements of unrelated products do not interfere), because nobody can know whether the counter saw the goods before or after. For a cell too busy to ever pass, the manager places a count hold on it (below) |
| Applying a negative diff would go below zero or below reserved | completion is refused with the list of cells and, if relevant, the reserving documents; the manager orders a recount or releases the reservation |
| Recount | a new `count_attempts` row by a different user; both attempts are kept and shown; the manager picks one, default the latest |
| Counter closes the tab | the claim has a lease (30 min, renewed by activity); the manager can also release it |
| Surplus with an unknown lot number (batch product) | the manager assigns or creates the lot, with expiry and unit cost, at review |
| Cancel | inventory status changes, no ledger call is made at all |
| Completion | requires every scoped cell counted or explicitly excluded; one transaction creates and posts the `ADJUSTMENT` and closes the inventory |

**Count hold for busy cells.** The manager can freeze one cell so it can be counted, without calling an ADMIN. An ordinary cell block is not enough: rule 10 still allows moving goods out of a blocked cell, and it would stay blocked after the count.

- **Place:** an `inventory` endpoint, MANAGER only, only for a cell in an active inventory. It calls `ledger.holdCell`, which takes the cell `FOR UPDATE` (waiting for in-flight postings) and inserts the hold with a 30-minute expiry. In the same transaction any unfinished attempt is discarded and `claimed_at` is reset, so earlier movements do not fail the new count.
- **While held:** every movement in or out of the cell is rejected with `CELL_ON_COUNT_HOLD`, including moves out, reversals and posting of a reservation that uses the cell. FEFO and new reservations pick other cells. The rest of the warehouse keeps working.
- **Release:** automatic in the transaction that accepts the count, on inventory completion or cancellation, or when `expires_at` passes (checked at use, no job needed). The manager can also release it by hand.
- **ADMIN blocks are untouched:** the hold never reads or changes `cells.is_blocked`, so a manager cannot lift a block an ADMIN set.

**Blind counting is a server-side rule.** Counter endpoints have their own DTOs without book quantities. In addition, while a cell is in an active inventory, balance endpoints, line hints and movement history omit cell-level quantities for that cell for the STOREKEEPER role; otherwise the number is one click away on the stock screen. `ledger` and `documents` learn which cells are masked through the `CountingCells` interface (§6.3); neither imports `inventory`.

### 9.6 Invoice import

1. Upload stores the file and an `import_jobs` row, then enqueues the job by id.
2. The worker parses in batches of 500 into `import_rows`, matching by SKU, then barcode. Each row ends as `matched`, `unmatched` or `invalid` with a reason. Progress goes to the job row and over the socket.
3. The user maps unmatched rows to existing products or new ones (creating a product from an import is a narrow exception to "ADMIN owns the catalog", exposed as its own permission).
4. Finalise creates one `DRAFT` receipt. `UNIQUE (import_id)` on documents makes a double click or a retried request return the same draft.

A crashed job restarts from the last committed batch: rows are upserted by `(import_id, row_number)`.

## 10. Async work and real time

| Job | Trigger | Idempotency | Retries |
| --- | --- | --- | --- |
| `import.parse` | upload | upsert by `(import_id, row_number)` | 3, exponential |
| `reservations.expire` | every minute | conditional status transition | next tick |
| `lots.expiry-digest` | hourly | `UNIQUE (kind, warehouse_id, local_date)` | 5; delivery is at-least-once (a crash between SMTP and commit can resend) |
| `reports.checkpoint` | hourly, acts when a warehouse's month has closed by ≥ 1 h | upsert by checkpoint key | next tick |
| `outbox.relay` | poll every 500 ms, `FOR UPDATE SKIP LOCKED` | consumers dedupe by outbox id | until published |

The relay dispatches through the `EventHandler` registry (§6.3): modules register handlers for event types in `app/`, and `infra/outbox` imports none of them.

**As built in step 7:** low-stock events are written to the outbox by a database trigger in the posting transaction and relayed by the worker. Instead of the Socket.IO Redis adapter, the worker publishes room names to one Redis channel and every API instance subscribes and emits to its own sockets; payloads carry ids only, so this is all the fan-out needs. Inventory progress events are still emitted straight after commit by the API instance that handled the request, because losing one costs nothing (the client refetches on reconnect). A receipt line needs a cell, so finalising an import takes the receiving cell, editable per line in the draft.

**Outbox** exists because a low-stock alert must not be lost if the process dies right after commit, and must not be sent if the posting rolls back. Publishing to Redis directly after commit was rejected for the first reason.

**Real time.** After relay, events go through Socket.IO with the Redis adapter. Rooms: `warehouse:<id>`, `inventory:<id>`, `user:<id>`. Room joins are authorised by the `RoomAuthorizer` registered for the room prefix, and `identity` drops sockets through `RealtimeSessions` when assignments change; `infra/realtime` imports neither `identity` nor `inventory`. Payloads carry ids only, no quantities; clients invalidate the matching TanStack Query keys and refetch through the normal, scoped REST endpoints. On reconnect the client invalidates everything visible.

## 11. Security

- **Authentication:** email + password (argon2id), short-lived JWT. The token carries the user id only.
- **Authorisation:** role guard from `common/` on the route, then an `AccessScope` resolved through `AccessScopeResolver` and loaded from the database **on every request** (assignments change; a JWT claim would go stale). Repositories of scoped data take `AccessScope` as a required argument, so an unscoped query does not compile. Ids in request bodies (cell, lot, document) are checked against the scope too. An e2e matrix calls every scoped route as a storekeeper of another warehouse.
- **PostgreSQL RLS** was considered and rejected for now: with Prisma it requires setting a session variable on a pinned connection for every query. Revisit if a second application reads this database.
- **Input:** global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted`; one exception filter producing `{ code, message, details? }`, including for database constraint errors.
- **Files and exports:** size, row-count and decompressed-size limits on XLSX; CSV export escapes cells starting with `=`, `+`, `-`, `@` (formula injection), except numeric columns.
- **Secrets:** env only, validated at boot. Rate limit on login.

## 12. Performance and scaling plan

### 12.1 How the two heavy reports meet 500 ms

Because there is no back-dating, a closed month never changes, so it can be precomputed once.

- **Stock as of T** = `balance_checkpoints` at the last local month start before T (non-zero `(warehouse, product, lot)` rows with qty and amount) + sum of movements from that month start to T. Worst case is about one month of movements (~85k rows on the seed).
- **Turnover for [from, to]** = opening balance as of `from` + full months from `turnover_monthly` (`warehouse, month, product, category` → qty, amount) + raw movements for the two partial edge months.
- Turnover categories: receipts, shipments, write-offs, transfers in, transfers out, adjustments. The category is read from `stock_movements.category`, so reporting never joins `documents`; a reversal carries the category of the movement it reverses. Cell-to-cell moves net to zero and are excluded; transit cells are excluded and reported in their own column. The identity `opening + categories = closing` is asserted in tests.
- If a checkpoint is missing, the query falls back to raw movements: slower, never wrong.

### 12.2 Scaling moves

| Bottleneck | First move | Next move | Trigger |
| --- | --- | --- | --- |
| Lock waits on a popular product | keep posting transactions short (no I/O inside) | narrow the lock to `(warehouse, product, zone)` | p95 lock wait > 100 ms |
| Report latency | check plans, adjust covering indexes | daily checkpoints for the current month; then a read replica | report p95 > 400 ms |
| API CPU | second `api` instance | split reporting into its own deployment | CPU > 70% at peak |
| Import queue | raise worker concurrency | separate queue and worker for imports | job wait > 1 min |
| Movement table size | BRIN on `occurred_at` for scans | partition by year | > 50M rows or vacuum lag |
| Product search | trigram index | dedicated search engine | p95 > 150 ms at real catalog size |

### 12.3 Benchmarks (results go into the README)

| Benchmark | Data | Method | Budget |
| --- | --- | --- | --- |
| Stock as of a random instant in the past year | full seed, 1M+ movements | 100 runs over HTTP, p95 | 500 ms |
| Turnover, trailing 365 days, all warehouses | full seed | 100 runs over HTTP, p95 | 500 ms |
| Post a 50-line shipment | full seed | 500 runs, 10 in parallel, p95 | 300 ms |
| Reconciliation | full seed | 5 runs | < 10 s, zero differences |

### 12.4 Seed

The generator simulates the year chronologically in memory so balances never go negative, then loads movements with `COPY` as the `owner` role with the balance trigger disabled. It finishes by rebuilding balances, `warehouse_product_stock` and both checkpoint tables, re-enabling triggers, and running reconciliation; a non-empty result fails the seed.

## 13. Observability and operations

- Structured JSON logs with a request id that is propagated into jobs.
- `/health/live` and `/health/ready` (database + Redis); compose healthchecks gate startup order.
- Metrics worth logging from the start: posting duration, lock wait time, outbox lag, job duration and failures.
- Graceful shutdown drains HTTP requests and lets BullMQ jobs finish or release.
- Backup is `pg_dump`; Redis needs none. Reconciliation is the post-restore check.

## 14. Enforcement

| What | How |
| --- | --- |
| Module and feature boundaries, `index.ts`-only imports, `infra`/`common` purity | `eslint-plugin-boundaries` with the elements and rules below |
| No cycles | `dependency-cruiser` with `no-circular`, plus `scripts/arch-check.mjs --strict`, a copy of the `arch-boundaries` skill's checker committed to the repo so CI can run it |
| Only `ledger` writes stock | database privileges, plus a lint rule against Prisma access to ledger models outside the module (the `reporting` and `reconciliation` read-only SQL excepted) |
| No float arithmetic on quantities | branded `Quantity` / `Money` types over `Decimal`; lint ban on `parseFloat` in both apps |
| API contract is current | CI regenerates the orval client and fails on a diff |
| Schema matches migrations | CI applies all migrations to an empty PostgreSQL and checks for drift |
| CI order | typecheck → lint + boundaries → `node scripts/arch-check.mjs apps/api/src apps/web/src --strict` → unit → e2e on real PostgreSQL → build |

Lint elements (default: disallow):

| Element | Path | May import | Entry point |
| --- | --- | --- | --- |
| `api-app` | `apps/api/src/app`, `main.ts`, `worker.ts` | anything in `apps/api` | — |
| `module` | `apps/api/src/modules/*` | modules listed in its "Depends on" (§6.1), `infra`, `common`, `config` | `index.ts` only |
| `infra` | `apps/api/src/infra/*` | `infra`, `common`, `config` | any |
| `common` | `apps/api/src/common`, `apps/api/src/config` | `common`, `config` | any |
| `web-app` | `apps/web/src/app`, `main.tsx` | `feature`, `shared` | — |
| `feature` | `apps/web/src/features/*` | `feature` (one way), `shared` | `index.ts` only |
| `shared` | `apps/web/src/shared` | `shared` | any |

Each decision in section 15 starts as a file in `docs/adr/`.

## 15. Decision records

| ADR | Context | Decision | Rejected | Downside accepted | Revisit when |
| --- | --- | --- | --- | --- | --- |
| 001 | balances must equal history | append-only ledger + balance table maintained by DB trigger | balances updated by service code; balances computed on read | logic in PL/pgSQL, harder to step through | never for the invariant; trigger vs service if the trigger grows business logic |
| 002 | concurrent posting | pessimistic lock per `(warehouse, product)` in sorted order | optimistic retry; `SERIALIZABLE`; locking individual balance rows (FEFO does not know its rows before reading) | unrelated cells of one product serialise | p95 lock wait > 100 ms |
| 003 | cost valuation for all products | every unit belongs to a lot; hidden lots for non-batch products | weighted-average cost per product; nullable `lot_id` | more lot rows; inventory needs a rule to split a product-level count difference across hidden lots (§9.5) | accounting requires average cost |
| 004 | goods between warehouses | transit cell in the same ledger | a status flag on the transfer; a separate in-transit table | a system cell to hide in the UI | — |
| 005 | expiry by local midnight | predicate at time of use | nightly job sets `is_blocked` | a time-zone expression in hot queries | — |
| 006 | counting without stopping work | diff against book at submit; reject a count that overlapped a movement | snapshot at inventory start and replay movements; freezing the warehouse | occasional recounts in busy cells | recount rate becomes a complaint |
| 007 | reports < 500 ms | monthly checkpoints and rollups | raw aggregation; materialised views refreshed whole; an OLAP store | two derived tables and a job; back-dating is off the table | back-dating becomes a requirement |
| 008 | reliable side effects | transactional outbox | publish after commit from memory | up to ~1 s delay on events | — |

## 16. Risks and open questions

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Goods are picked physically before the document is posted | a count taken in between shows a false shortage; no software sees unrecorded movement | reserve before picking; review differences before completion; recount |
| A large write-off split into several under 10,000 UAH | approval is bypassed, the rule as written allows it | show same-day write-off totals per author to the manager; a cumulative limit needs a product decision |
| Server clock jumps backwards | a movement could be stamped before a built checkpoint | NTP; checkpoints are built ≥ 1 h after month end; reconciliation also compares checkpoints to raw history |
| Very large adjustment (whole warehouse) | one transaction holds many product locks and delays posting for seconds | measure on the seed; if needed, post one adjustment per zone |
| Masking cell quantities during inventory | a storekeeper loses a useful hint for normal work in those cells | scope inventories by zone; confirm with the reviewer that strict blindness is preferred |

Open questions for the product owner, none of which blocks the start: average vs lot cost for non-batch products (ADR 003), on-hand vs available for the low-stock alert, and whether back-dated documents will ever be needed (ADR 007).

## 17. Delivery plan

Thin vertical slices; each ends with its mandatory tests green. The riskiest part comes first.

| Step | Scope | Done when |
| --- | --- | --- |
| 0 | workspace, compose, env validation, auth, roles, CI, boundary lint | `docker compose up` shows a login page |
| 1 | catalog + admin screens; ledger schema with triggers; receipt and shipment posting | **test 1** (20 parallel shipments) passes; pool size ≥ 20 in the test |
| 2 | FEFO, expiry, cell blocking, cell moves, write-off with approval, reversal, numbering (count holds move to step 5, where inventories exist) | tests 3, 4, 7 |
| 3 | reservations; transfers with discrepancy acts | tests 2, 5 |
| 4 | style system from `docs/STYLE.md` (tokens, primitives, status helper, guards), then document UI: scanner queue, autosave, per-line errors, stock screen | test 9; 500-line document checked by hand; style guards and axe checks green |
| 5 | inventory, manager and phone screens, live progress | test 6 |
| 6 | full seed, checkpoints, four reports + CSV, reconciliation | test 8; benchmarks recorded |
| 7 | imports, notifications, expiry digest, dashboard | 10k-row file imported; one email per warehouse in Mailpit |
| 8 | README, ADRs, polish of loading / empty / error states | clean clone runs with the documented commands |

Cross-cutting page features (offline banner, shortcuts, settings and so on) are assigned to these steps row by row in [`docs/PAGE-BASELINE.md`](docs/PAGE-BASELINE.md).

Start a small version of the seed generator in step 1; leaving 1M rows to step 6 is how report performance becomes a last-day surprise.

### 17.1 Git workflow

The history should read like the project was built: one issue and one branch per slice, small commits in the order the work happened, a merge commit per slice. Details are in `docs/CONTRIBUTING.md`.

| Rule | Value |
| --- | --- |
| Branch | `<type>/<issue>-<slug>` off `main`, e.g. `feat/3-ledger-schema` |
| Commit title | Conventional Commits, module as scope, imperative, ≤ 72 chars |
| Commit content | one reason per commit; failing test committed before the code that makes it pass where TDD was used |
| Merge | `git merge --no-ff`, titled `Merge #<issue>: <summary>`; no squash, no force-push after push |
| Timestamps | real authoring time; never rewritten or backdated |
| Gate | CI green (typecheck, lint, arch, unit, e2e, build) before merge |

Steps 0 and 1 map to these branches:

| Issue | Branch | Content |
| --- | --- | --- |
| #1 | `chore/1-foundation` | workspace, env validation, error format, compose, docker, CI, boundary lint |
| #2 | `feat/2-ledger-schema` | Prisma schema, invariant migration (checks, triggers, grants), DB invariant tests |
| #3 | `feat/3-identity-catalog` | auth, roles, warehouse scope, catalog API, seed |
| #4 | `feat/4-posting` | FEFO, ledger service, documents and posting, test 1 and posting e2e |
| #5 | `feat/5-web-foundation` | web shell, typed client, login, admin, stock screen |
| #6 | `feat/6-document-editor` | document list and editor, scan queue (test 9), per-line errors |
| #7 | `feat/7-demo-mode` | one-click demo sign-in per role |
| #8 | `docs/8-readme` | README, contributing guide, templates |
| #9 | `feat/9-expiry-blocking-writeoff-reversal` | step 2: expiry, blocked cells, cell moves, write-off approval, reversal, page baseline |
| #10 | `feat/10-reservations-transfers` | step 3: reservations with automatic release, transfers, discrepancy acts, worker |
| #11 | `feat/11-style-system` | step 4, first half: style system and Liquid Glass pass, themes, branding, phone layout, English-only interface, list filters and row limits, browser UI tests |
| #12 | `feat/12-document-ui` | step 4, second half: draft autosave with stale-version handling, cell picker with stock per cell, undo for a removed line, virtualised 500-line editor |
| #13 | `feat/13-inventory` | step 5: inventories, blind counting, recounts, count holds, adjustment posting, live progress |
| #14 | `feat/14-reports` | step 6: four reports with CSV export, monthly checkpoints, reconciliation, 1M-movement seed and benchmark |
| #15 | `feat/15-jobs` | step 7: outbox and low-stock notifications, expiry digest emails, invoice import (CSV, XLSX), home dashboard |
| #16 | `feat/16-polish` | step 8: ADRs, README, stock on a date, past imports, unread badge, cell picker for inventories, settings, keyboard shortcuts |

## 18. Frontend notes for the hard requirements

Visual design (tokens, components, states, accessibility, UI tests) is specified in [`docs/STYLE.md`](docs/STYLE.md); every screen follows it. This section covers behaviour only.

| Requirement | Design |
| --- | --- |
| 10 scans/s, none lost or duplicated | one capture-phase keydown listener (in `shared/lib/scanner`; the consuming feature supplies what a scan does) treats a burst of characters with inter-key gaps under ~30 ms (configurable) ending in `Enter` as a scan, keeps it out of whatever input is focused (including a quantity field, restoring the value if leading characters landed there), and pushes the code into a FIFO queue. Slower typing is left alone. The queue resolves barcodes and applies them **strictly in order** to a reducer (`add line` or `increment`). No debounce on scans, no per-scan form submit. An unknown code raises a non-modal toast and never takes focus |
| 500+ lines without lag | TanStack Virtual; each row subscribes only to its own fields; totals are derived with memoisation |
| Draft autosave | debounced `PATCH` with `version`; one request in flight, the latest state is sent next; `409` on a stale version offers reload |
| Stock changed while posting | the `409` details map to line ids; failing rows are highlighted with the new available quantity; form state is untouched |
| Units and locale | quantity input takes its step and precision from the product unit, accepts `,` and `.`, holds a string; display through `Intl` with `en-GB` (the interface is English only) |
| Filters in URL | router search params are the only state for stock and document filters and are part of the query key |

## 19. Traceability

| Brief item | Mechanism | Verified by |
| --- | --- | --- |
| Rule 1, no negative stock | §9.1, I1 | test 1 |
| Rule 2, balances = history | ADR 001, I2 | test 1, reconciliation after seed |
| Rule 3, immutable + reversal | §9.3, I3 | test 4 |
| Rule 4, exact quantities | I5, `decimal.js` | unit: 0.1 + 0.2 kg; DB check test |
| Rule 5, FEFO | §9.1 | test 3 |
| Rule 6, expiry + email | §9.4 | test 7; integration test of the digest |
| Rule 7, two-step transfer | §8.3 | test 5 |
| Rule 8, reservations | §9.2, I7 | test 2 |
| Rule 9, approval threshold | I8 | e2e: 10,000.00 posts, 10,000.01 requires approval |
| Rule 10, blocked cell | I9 | e2e: in rejected, move out allowed |
| Rule 11, numbering | I10 | e2e: parallel creation, no duplicates; unit: year boundary in the warehouse's time zone |
| Rule 12, low-stock hysteresis | I11 | e2e: fall, fall again, rise, fall → two alerts; minimum raised above on-hand → one alert |
| Inventory without stopping | §9.5 | test 6; e2e: movement of a counted product during a count forces recount, movement of another product does not; non-batch shortage across two hidden lots is valued per lot |
| Parallel counters, blind count, recount | §9.5, I12 | e2e: double claim; counter responses contain no book quantity |
| Counting a busy cell | §9.5 count hold, I14 | e2e: held cell rejects moves in and out, other cells keep posting; hold is gone after submit, cancel and expiry; STOREKEEPER cannot place a hold |
| Live inventory progress | §10 | e2e on socket events |
| Invoice import | §9.6 | integration: 10k rows with invalid ones, double finalise |
| Reports 1–2 under 500 ms | §12.1 | test 8, benchmarks |
| Reports 3–4, CSV export | `reporting` over balances and lots | e2e per report |
| Reconciliation endpoint | `reconciliation` module | e2e: corrupt a balance as `owner`, it is reported |
| Warehouse scoping on every request | §11 | e2e access matrix |
| Unified error format, Swagger | §11, orval in CI | e2e on error shape |
| Scanner, 500 lines, locale, autosave | §18 | test 9, component tests, manual check |
| loading / empty / error on every screen | shared query-state component in `shared/ui` | manual checklist in step 8 |
| One-command run, no start on bad config | §5, `config/` | CI: compose smoke test |

## 20. Bonuses: not in scope, not blocked

| Bonus | What the design already provides |
| --- | --- |
| Offline counting | count attempts are self-contained; a client-generated attempt id would make sync idempotent. The overlap check in §9.5 would need the client's count time, which is the real design work |
| Barcode label PDFs | a read-only endpoint over `catalog` |
| Live stock on screen | `stock.changed` is already published per warehouse |
| ABC analysis | one more query over `turnover_monthly` |
| Putaway suggestion | a query over `stock_balances` and `cells`, exposed by `ledger` |
