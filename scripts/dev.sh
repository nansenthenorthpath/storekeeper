#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env
set -a; . ./.env; set +a
docker compose up -d --wait db redis mailpit
pnpm --filter @storekeeper/api db:setup
pnpm --filter @storekeeper/api exec prisma generate >/dev/null
trap 'kill 0' EXIT
pnpm --filter @storekeeper/api start:dev &
pnpm --filter @storekeeper/web dev &
wait
