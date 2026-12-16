# order-lifecycle Specification

## Purpose

Defines the fail-closed spot order creation rules and state transition machine in `src/domain/orders/`, including crash/timeout reconciliation via `UNKNOWN_OUTCOME` and strict terminal-state immutability.

## Requirements

### Requirement: Spot-Only Order Intent Creation

`createSpotOrderIntent` MUST accept only spot sides (`BUY` | `SELL`) and types (`MARKET` | `LIMIT`), require valid `clientOrderId`, non-empty `symbol`, positive `quantity`, positive `limitPrice` for `LIMIT`, and forbid `limitPrice` for `MARKET`. Valid intents MUST initialize in status `'PENDING_SUBMIT'` with `filledQuantity = 0`.

#### Scenario: Valid MARKET and LIMIT spot intents initialize in PENDING_SUBMIT

- GIVEN a valid `MARKET` BUY intent (no `limitPrice`) and a valid `LIMIT` SELL intent (`limitPrice='65000'`)
- WHEN `createSpotOrderIntent` is called
- THEN both SHALL return `ok: true` with `status: 'PENDING_SUBMIT'` and `filledQuantity: 0`

#### Scenario: Invalid quantity, missing LIMIT price, or MARKET with limitPrice fails closed

- GIVEN `quantity <= 0`, OR `LIMIT` without `limitPrice`, OR `MARKET` with `limitPrice` set
- WHEN `createSpotOrderIntent` is called
- THEN it SHALL return `ok: false` with a specific rejection reason

### Requirement: Fail-Closed Order State Transitions and Reconciliation

`transitionOrderState` MUST allow only legal transitions: `PENDING_SUBMIT` → `SUBMITTED | UNKNOWN_OUTCOME | REJECTED | FAILED_BEFORE_EXCHANGE`; `UNKNOWN_OUTCOME` → `SUBMITTED | PARTIALLY_FILLED | FILLED | CANCELED | REJECTED | EXPIRED | FAILED_BEFORE_EXCHANGE`; `SUBMITTED` → `PARTIALLY_FILLED | FILLED | CANCELED | REJECTED | EXPIRED`; `PARTIALLY_FILLED` → `PARTIALLY_FILLED` (strictly increasing `filledQuantity < quantity`) `| FILLED | CANCELED | EXPIRED`.

#### Scenario: Timeout transitions to UNKNOWN_OUTCOME and reconciles to exchange truth

- GIVEN an order in `'PENDING_SUBMIT'`
- WHEN transitioned to `'UNKNOWN_OUTCOME'` and then reconciled to `'FILLED'` (or `'FAILED_BEFORE_EXCHANGE'`)
- THEN both transitions SHALL succeed and `'FILLED'` SHALL set `filledQuantity === order.quantity`

#### Scenario: Terminal states reject all further transitions

- GIVEN an order in `'FILLED'`, `'CANCELED'`, `'REJECTED'`, `'EXPIRED'`, or `'FAILED_BEFORE_EXCHANGE'`
- WHEN any transition is attempted
- THEN `transitionOrderState` MUST return `ok: false`, `reason: 'TERMINAL_STATE'`

#### Scenario: Invalid fill quantities or illegal non-terminal transitions are rejected

- GIVEN a `'SUBMITTED'` order transitioning to `'PARTIALLY_FILLED'` with `filledQuantity <= 0` or `>= order.quantity`, OR `'SUBMITTED'` transitioning back to `'PENDING_SUBMIT'`
- WHEN `transitionOrderState` is called
- THEN it MUST return `ok: false` (`'INVALID_QUANTITY'` or `'INVALID_TRANSITION'`)
