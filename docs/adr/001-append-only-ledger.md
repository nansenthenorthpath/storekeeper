# ADR 001: Append-only ledger with trigger-maintained balances

Status: accepted

## Context

Balances must equal history.

## Decision

Append-only ledger + balance table maintained by DB trigger.

## Alternatives rejected

Balances updated by service code; balances computed on read.

## Downside accepted

Logic in PL/pgSQL, harder to step through.

## Revisit when

Never for the invariant; trigger vs service if the trigger grows business logic.
