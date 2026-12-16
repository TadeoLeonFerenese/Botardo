# sqlite-persistence Specification

## Purpose

Defines durable SQLite persistence implementing `BotRepositoryPort` for `botardo`: crash-safe PRAGMAs, atomic persist-before-HTTP order idempotency, startup reconciliation queries, persistent halt state, and audit logging.

## Requirements

### Requirement: Crash-Durable SQLite Initialization

Opening a database MUST create parent directories for `file:` URLs if missing, configure `PRAGMA journal_mode = WAL` (for file-backed DBs), `PRAGMA synchronous = FULL`, `PRAGMA busy_timeout = 5000`, and `PRAGMA foreign_keys = ON`, and idempotently bootstrap `orders`, `bot_state`, and `audit_events` tables plus an index on `orders(status)`.

#### Scenario: File-backed database initializes with WAL and FULL durability

- GIVEN a non-existent nested path `file:<tmp>/nested/bot.db`
- WHEN `openDatabase` is invoked
- THEN parent directories SHALL be created, `PRAGMA journal_mode` SHALL equal `'wal'`, `PRAGMA synchronous` SHALL equal `2` (`FULL`), and calling initialization twice SHALL succeed idempotently

### Requirement: Atomic Persist-Before-HTTP Order Idempotency

`recordOrderIntentIfAbsent` MUST insert a new order returning `{ created: true, order }` on first call, and MUST return `{ created: false, existingOrder }` without mutating or duplicating rows on repeated or concurrent calls with the same `clientOrderId`. All `Decimal` fields MUST round-trip with exact precision (`TEXT` storage, never float).

#### Scenario: First call inserts and duplicate or concurrent calls return existing order

- GIVEN a valid `SpotOrder` intent with `quantity='0.12345678'` and `limitPrice='65432.1'`
- WHEN `recordOrderIntentIfAbsent` is called concurrently twice for the same `clientOrderId`
- THEN exactly one call SHALL return `{ created: true }` and the other `{ created: false, existingOrder }` with exact `Decimal` values preserved

### Requirement: Order Updates and Startup Reconciliation Queue

`updateOrder` MUST persist updated `status`, `filledQuantity`, `exchangeOrderId`, and `updatedAtMs`, and MUST throw if `clientOrderId` does not exist. `listOrdersPendingReconciliation` MUST return ONLY non-terminal orders (`PENDING_SUBMIT`, `UNKNOWN_OUTCOME`, `SUBMITTED`, `PARTIALLY_FILLED`) ordered by `createdAtMs ASC`.

#### Scenario: Reconciliation queue excludes terminal orders and preserves chronological order

- GIVEN orders in `PENDING_SUBMIT`, `UNKNOWN_OUTCOME`, `SUBMITTED`, `PARTIALLY_FILLED`, `FILLED`, `CANCELED`, and `FAILED_BEFORE_EXCHANGE`
- WHEN `listOrdersPendingReconciliation` is called
- THEN it SHALL return only the 4 non-terminal orders sorted ascending by `createdAtMs`

#### Scenario: Updating a non-existent order fails closed

- GIVEN an order whose `clientOrderId` was never recorded
- WHEN `updateOrder` is called
- THEN it MUST reject with an explicit not-found error

### Requirement: Persistent Bot Risk State

`getBotRiskState` MUST return `'ACTIVE'` on a fresh database. `setBotRiskState` MUST persist `'ACTIVE'`, `'HALTED_DAILY_LOSS'`, or `'HALTED_KILL_SWITCH'` to the singleton `bot_state` row so halt states survive process restarts.

#### Scenario: HALTED_DAILY_LOSS survives database close and reopen

- GIVEN a file-backed database where `setBotRiskState('HALTED_DAILY_LOSS', ts)` was called
- WHEN the database handle is closed and reopened on the same file
- THEN `getBotRiskState()` SHALL still return `'HALTED_DAILY_LOSS'`

### Requirement: Durable Audit Event Log

`appendAuditEvent` MUST insert structured audit records (`eventType`, `actor`, `reason`, optional JSON `metadata`, `createdAtMs`) into `audit_events`.

#### Scenario: Audit event with metadata is durably stored

- GIVEN a kill-switch audit event with `{ source: 'http', ip: '127.0.0.1' }`
- WHEN `appendAuditEvent` completes
- THEN the row SHALL exist in `audit_events` with intact fields and serialized metadata
