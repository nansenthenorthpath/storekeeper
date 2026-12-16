# ADR 005: Expiry is evaluated at the moment of use

Status: accepted

## Context

Expiry by local midnight.

## Decision

Predicate at time of use.

## Alternatives rejected

Nightly job sets `is_blocked`.

## Downside accepted

A time-zone expression in hot queries.

## Revisit when

No trigger identified.
