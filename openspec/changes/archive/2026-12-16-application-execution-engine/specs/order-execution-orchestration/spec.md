# order-execution-orchestration Specification

## Purpose

Defines the fail-closed, persist-before-HTTP spot signal execution use case (`executeSpotSignal`) in `src/application/`.

## Requirements

### Requirement: Pre-Trade Circuit Breaker and Sizing Guard

Before persisting or dispatching any order, `executeSpotSignal` MUST evaluate the bot's persisted `BotRiskState` and daily PnL via `evaluateCircuitBreaker`. If halted or newly exceeding `MAX_DAILY_LOSS_PCT`, it MUST block execution without calling `ExchangePort` (persisting `HALTED_DAILY_LOSS`, an audit event, and a `CRITICAL` alert on newly triggered halts). When active, it MUST validate sizing via `calculateSpotPositionSize` and abort without persistence if rejected.

#### Scenario: Daily loss breach halts bot and blocks exchange dispatch

- GIVEN `currentState='ACTIVE'` and `dailyPnlUsd <= -dailyLossLimitUsd`
- WHEN `executeSpotSignal` is invoked
- THEN it SHALL persist `HALTED_DAILY_LOSS`, append an audit event, emit a `CRITICAL` alert, return `{ executed: false, reason: 'DAILY_LOSS_HALTED' }`, and NEVER call `placeSpotOrder`

### Requirement: Strict Persist-Before-HTTP and Duplicate Short-Circuit

`executeSpotSignal` MUST generate a deterministic `clientOrderId`, create a `PENDING_SUBMIT` order intent, and persist it via `recordOrderIntentIfAbsent` BEFORE calling `placeSpotOrder`. If `recordOrderIntentIfAbsent` returns `{ created: false, existingOrder }`, it MUST return `{ executed: false, reason: 'DUPLICATE_INTENT', order: existingOrder }` without calling `placeSpotOrder`.

#### Scenario: Intent is persisted before HTTP and duplicate signals never re-dispatch

- GIVEN a valid signal submitted twice
- WHEN `executeSpotSignal` runs for the first and second time
- THEN the first call SHALL invoke `recordOrderIntentIfAbsent` strictly before `placeSpotOrder`, and the second call SHALL return `DUPLICATE_INTENT` with zero calls to `placeSpotOrder`

### Requirement: Fail-Closed Outcome Classification

On `placeSpotOrder` success, the order MUST transition through valid state-machine steps to the exchange status and persist via `updateOrder`. On a definite exchange rejection (`ambiguousOutcome === false`), it MUST transition to `REJECTED` and append an audit event. On any ambiguous or unknown error (timeout/5xx/unexpected), it MUST transition to `UNKNOWN_OUTCOME`, persist, append an audit event, and emit a `CRITICAL` alert.

#### Scenario: Timeout or unknown error marks order UNKNOWN_OUTCOME and alerts CRITICAL

- GIVEN `placeSpotOrder` throws an error with `ambiguousOutcome: true` (or an unexpected `Error`)
- WHEN `executeSpotSignal` handles the failure
- THEN the persisted order status SHALL be `'UNKNOWN_OUTCOME'`, an audit event SHALL be recorded, a `CRITICAL` alert SHALL be sent, and the result SHALL be `{ executed: false, reason: 'OUTCOME_UNKNOWN' }`
