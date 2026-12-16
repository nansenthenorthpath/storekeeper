# ADR 002: Pessimistic locks per warehouse and product

Status: accepted

## Context

Concurrent posting.

## Decision

Pessimistic lock per `(warehouse, product)` in sorted order.

## Alternatives rejected

Optimistic retry; `SERIALIZABLE`; locking individual balance rows (FEFO does not know its rows before reading).

## Downside accepted

Unrelated cells of one product serialise.

## Revisit when

P95 lock wait > 100 ms.
