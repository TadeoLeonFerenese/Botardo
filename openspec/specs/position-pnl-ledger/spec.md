# position-pnl-ledger Specification

## Purpose

Defines durable SQLite persistence (`src/infrastructure/db/sqlitePositionLedger.ts`) for open Spot positions and UTC daily realized PnL implementing `PositionLedgerPort`.

## Requirements

### Requirement: Durable Open Positions and UTC Daily Realized PnL

`createSqlitePositionLedger` MUST persist open Spot positions (`upsertOpenPosition`, `getOpenPosition`, `listOpenPositions`, `deleteOpenPosition`) and cumulative UTC daily realized PnL (`getDailyRealizedPnlUsd`, `addDailyRealizedPnlUsd`) in SQLite WAL using exact `Decimal` strings so state survives process restarts.

#### Scenario: Open positions and cumulative daily PnL survive database restart

- GIVEN a file-backed SQLite database
- WHEN a BTCUSDT open position is upserted and two daily PnL deltas (`+12.5` and `-2.25`) are recorded, then the DB is closed and reopened
- THEN `getOpenPosition('BTCUSDT')` SHALL return the exact persisted position, `getDailyRealizedPnlUsd(day)` SHALL equal `10.25`, and `deleteOpenPosition('BTCUSDT')` SHALL remove the position cleanly
