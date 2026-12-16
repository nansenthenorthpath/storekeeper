# ADR 007: Monthly checkpoints for reports

Status: accepted

## Context

Reports < 500 ms.

## Decision

Monthly checkpoints and rollups.

## Alternatives rejected

Raw aggregation; materialised views refreshed whole; an OLAP store.

## Downside accepted

Two derived tables and a job; back-dating is off the table.

## Revisit when

Back-dating becomes a requirement.
