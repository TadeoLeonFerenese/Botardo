# risk-guards Specification

## Purpose

Defines pure, deterministic, fail-closed spot risk guards in `src/domain/risk/`: position sizing, hard stop-loss evaluation, and daily loss circuit breaker.

## Requirements

### Requirement: Clamped Spot Position Sizing

`calculateSpotPositionSize` MUST cap requested USD notional by `min(requestedUsd, maxPositionUsd, maxCapitalUsd - currentExposureUsd)`, compute quantity via floor division by `entryPrice`, quantize down to `stepSize`, and reject (`ok: false`) if inputs are invalid, capital is exhausted, quantized quantity is `0`, or final notional is below `minNotionalUsd`.

#### Scenario: Requested order is clamped by MAX_POSITION_USD and quantized to stepSize

- GIVEN `maxCapitalUsd=1000`, `currentExposureUsd=0`, `maxPositionUsd=100`, `requestedUsd=250`, `entryPrice=60000`, `stepSize=0.0001`, `minNotionalUsd=10`
- WHEN `calculateSpotPositionSize` is evaluated
- THEN it SHALL return `ok: true`, `quantity='0.0016'`, and `notionalUsd='96'` (`<= 100`)

#### Scenario: Exhausted capital or sub-minNotional order is rejected

- GIVEN `currentExposureUsd >= maxCapitalUsd`, OR final `notionalUsd < minNotionalUsd`
- WHEN `calculateSpotPositionSize` is evaluated
- THEN it SHALL return `ok: false` with a specific rejection reason (`CAPITAL_EXHAUSTED` or `BELOW_MIN_NOTIONAL`)

### Requirement: Hard Stop-Loss Guard

`evaluateStopLoss` MUST compute a conservative spot-long stop-loss price (`ceil(entryPrice * (1 - stopLossPct / 100))`), trigger when `currentPrice <= stopLossPrice`, and reject invalid inputs (`entryPrice <= 0`, `currentPrice <= 0`, `stopLossPct <= 0` or `>= 100`).

#### Scenario: Price at or below stop-loss threshold triggers exit

- GIVEN `entryPrice='100'`, `stopLossPct='2'`, and `currentPrice='98'` (or `'97.5'`)
- WHEN `evaluateStopLoss` is evaluated
- THEN it SHALL return `ok: true`, `triggered: true`, `stopLossPrice='98'`

#### Scenario: Price above stop-loss threshold stays open

- GIVEN `entryPrice='100'`, `stopLossPct='2'`, and `currentPrice='98.01'`
- WHEN `evaluateStopLoss` is evaluated
- THEN it SHALL return `ok: true`, `triggered: false`

### Requirement: Daily Loss Circuit Breaker

`evaluateCircuitBreaker` MUST transition from `'ACTIVE'` to `'HALTED_DAILY_LOSS'` when `dailyPnlUsd <= -floor(maxCapitalUsd * maxDailyLossPct / 100)`. Once in `'HALTED_DAILY_LOSS'` or `'HALTED_KILL_SWITCH'`, it MUST stay halted regardless of PnL. `reactivateCircuitBreaker` MUST require a non-empty manual confirmation reason to return `'ACTIVE'`.

#### Scenario: Daily loss at or beyond limit halts the bot

- GIVEN `state='ACTIVE'`, `maxCapitalUsd='1000'`, `maxDailyLossPct='2'`, and `dailyPnlUsd='-20'`
- WHEN `evaluateCircuitBreaker` is evaluated
- THEN it SHALL return `nextState: 'HALTED_DAILY_LOSS'`, `halted: true`, `reason: 'DAILY_LOSS_LIMIT_EXCEEDED'`

#### Scenario: Halted bot never auto-reactivates on positive PnL

- GIVEN `state='HALTED_DAILY_LOSS'` and `dailyPnlUsd='50'`
- WHEN `evaluateCircuitBreaker` is evaluated
- THEN it SHALL remain `nextState: 'HALTED_DAILY_LOSS'` and `halted: true`

#### Scenario: Manual reactivation requires explicit non-empty confirmation

- GIVEN `state='HALTED_DAILY_LOSS'`
- WHEN `reactivateCircuitBreaker` is called with blank reason vs `'Reviewed logs and reset daily risk'`
- THEN blank reason SHALL fail (`ok: false`, remains halted) and non-empty reason SHALL return `ok: true`, `nextState: 'ACTIVE'`
