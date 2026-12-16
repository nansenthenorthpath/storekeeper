# Architecture decision records

One file per decision. The summary table is in [ARCHITECTURE.md](../../ARCHITECTURE.md), section 15. To change a decision, add a new record that supersedes the old one.

- [001. Append-only ledger with trigger-maintained balances](001-append-only-ledger.md)
- [002. Pessimistic locks per warehouse and product](002-pessimistic-posting-locks.md)
- [003. Every unit belongs to a lot](003-every-unit-belongs-to-a-lot.md)
- [004. Goods in transit live in a transit cell](004-transit-cell.md)
- [005. Expiry is evaluated at the moment of use](005-expiry-evaluated-at-use.md)
- [006. Counting without stopping work](006-counting-without-stopping-work.md)
- [007. Monthly checkpoints for reports](007-monthly-report-checkpoints.md)
- [008. Transactional outbox for side effects](008-transactional-outbox.md)
