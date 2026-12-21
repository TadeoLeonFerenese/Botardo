# trading-cycle-orchestration Specification

## Purpose

Defines the autonomous fail-closed trading cycle use case (`src/application/runTradingCycle.ts`) combining market data, flash outlier filtering, stop-loss protection, strategy evaluation, and idempotent order execution.

## Requirements

### Requirement: Flash Outlier Protection Before Stop-Loss and Strategy Execution

`runTradingCycle` MUST remain free of `src/infrastructure/` imports and MUST run the injected `validatePrice(latestPrice, recentCloses)` check before evaluating stop-loss or strategy signals. If rejected as an outlier, it MUST emit a `WARN` alert and return `{ outcome: 'SKIPPED_OUTLIER' }` with ZERO calls to `executeSpotSignal`.

#### Scenario: Flash outlier spike aborts cycle without triggering false stop-loss sell

- GIVEN an open position and a corrupted spike price rejected by `evaluateFlashOutlier`
- WHEN `runTradingCycle` executes
- THEN it SHALL emit a `WARN` alert, return `{ outcome: 'SKIPPED_OUTLIER' }`, and NEVER dispatch an exchange order

### Requirement: Stop-Loss Priority and Deterministic Per-Candle Idempotent Execution

When an open position exists and `evaluateStopLoss` triggers on a validated live price, `runTradingCycle` MUST immediately dispatch a `SELL` order via `executeSpotSignal` (prioritizing capital protection over strategy `HOLD`). When no stop-loss triggers, it MUST run `evaluateSpotStrategy` and dispatch `BUY`/`SELL` via `executeSpotSignal` using a deterministic `intentId` derived from `(action, symbol, interval, lastClosedCandle.closeTimeMs)` so repeated cycles on the same closed candle never double-execute.

#### Scenario: Stop-loss breach dispatches SELL immediately and duplicate candle ticks never double-buy

- GIVEN a valid live price breaching stop-loss while in position vs two consecutive cycles on the same bullish closed candle while flat
- WHEN `runTradingCycle` executes
- THEN the stop-loss tick SHALL return `{ outcome: 'STOP_LOSS_EXECUTED' }` with a `SELL` order, and the second flat cycle on the same candle SHALL short-circuit via `DUPLICATE_INTENT` without placing a second order
