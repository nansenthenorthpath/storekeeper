# ADR 003: Every unit belongs to a lot

Status: accepted

## Context

Cost valuation for all products.

## Decision

Every unit belongs to a lot; hidden lots for non-batch products.

## Alternatives rejected

Weighted-average cost per product; nullable `lot_id`.

## Downside accepted

More lot rows; inventory needs a rule to split a product-level count difference across hidden lots (§9.5).

## Revisit when

Accounting requires average cost.
