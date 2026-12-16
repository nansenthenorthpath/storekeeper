# Contributing

## Setup

- Node 22 or newer (see `.nvmrc`) and pnpm 12.
- Docker with Compose for PostgreSQL, Redis and Mailpit.
- `pnpm install`, then `pnpm dev` for local development (starts the containers, applies migrations, seeds demo data and runs the API and web app with reload).

## Branches and commits

- Each change starts from an issue and a branch off an up-to-date `main`: `<type>/<issue>-<short-slug>`, for example `feat/4-shipment-posting`.
- Commits follow Conventional Commits with the module as scope, imperative mood, 72 characters or fewer, no trailing period: `feat(ledger): allocate shipments by earliest expiry`.
- Scopes: `ledger`, `documents`, `catalog`, `identity`, `db`, `api`, `web`, `docker`, `ci`, `repo`. Use `docs`, `test`, `build`, `chore` as types without a scope when the change is cross-cutting.
- One reason per commit: the schema, the domain rule, its tests and its screen land as separate commits on the same branch, in the order they were written (failing test before the code that makes it pass).
- The body says why, one paragraph per line, when the title alone does not.
- Merge with a merge commit titled `Merge #<issue>: <summary>`; do not squash a branch into one commit. Do not amend or force-push after pushing.

## Code

- TypeScript is `strict`; no `any` outside tests.
- Quantities and money are decimal strings end to end; `parseFloat` is banned by lint.
- Stock changes only through `ledger` (`LedgerService.apply`); the database role used at runtime cannot update balances or movements directly.
- Modules and features import each other only through `index.ts`; the allowed module graph lives in `eslint.config.mjs` and mirrors section 6 of `ARCHITECTURE.md`.
- Schema changes go through Prisma migrations, with invariants (checks, triggers, grants) in hand-written SQL migrations.
- Web API types are generated from OpenAPI (`pnpm gen:api-types`); never retype them.
- Comments explain why, not what.

## Checks

Run `pnpm typecheck && pnpm lint && pnpm arch && pnpm test && pnpm test:e2e` before opening a pull request. Concurrency and invariant tests run against a real PostgreSQL started by Testcontainers.

## Pull requests

Describe what changed and why in two to four sentences, list how you tested it, add screenshots for interface changes and note known gaps.
