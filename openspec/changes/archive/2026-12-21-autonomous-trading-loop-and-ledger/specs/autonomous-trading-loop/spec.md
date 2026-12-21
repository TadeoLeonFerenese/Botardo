# autonomous-trading-loop Specification

## Purpose

Defines the non-overlapping 24/7 trading loop orchestrator (`src/application/tradingLoop.ts`) and fail-closed startup configuration.

## Requirements

### Requirement: End-to-End Ledger Synchronization and Non-Overlapping Execution

`createAutonomousTradingLoop` MUST run `reconcilePendingOrders`, hydrate open positions and daily realized PnL from `PositionLedgerPort`, execute `runTradingCycle` per symbol, persist new open positions on filled `BUY`, record realized PnL and clear open positions on filled `SELL` / stop-loss, skip overlapping ticks while a tick is already in flight, and isolate transient tick errors without crashing.

#### Scenario: Autonomous loop opens position on bullish BUY, persists it, then closes on stop-loss and records realized PnL

- GIVEN `createAutonomousTradingLoop` wired to `ShadowExchangeAdapter` and real `:memory:` SQLite repositories
- WHEN `runOnce()` runs on bullish closed candles followed by a second `runOnce()` on a stop-loss breach
- THEN the first tick SHALL persist the BTCUSDT open position in `PositionLedgerPort`, and the second tick SHALL close the position, delete it from `open_positions`, and persist the realized PnL delta in `daily_pnl`

#### Scenario: Concurrent runOnce call skips cleanly without overlapping execution

- GIVEN an in-flight `runOnce()` call
- WHEN a second `runOnce()` call is invoked before the first resolves
- THEN the second call SHALL immediately return `{ skipped: true, reason: 'ALREADY_RUNNING' }`
