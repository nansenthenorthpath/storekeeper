# ADR 008: Transactional outbox for side effects

Status: accepted

## Context

Reliable side effects.

## Decision

Transactional outbox.

## Alternatives rejected

Publish after commit from memory.

## Downside accepted

Up to ~1 s delay on events.

## Revisit when

No trigger identified.
