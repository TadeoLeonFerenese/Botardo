# order-idempotency Specification

## Purpose

Defines deterministic, Binance-Spot-compatible `clientOrderId` generation and validation in `src/domain/orders/` so retries and process restarts never create duplicate orders.

## Requirements

### Requirement: Deterministic `clientOrderId` Generation

`generateClientOrderId` MUST produce a deterministic 30-character identifier matching `^bot_[tl]_[0-9a-f]{24}$` (prefix `bot_t_` for `TESTNET`, `bot_l_` for `LIVE`) from `(mode, strategyId, symbol, side, intentId)`, with zero external or runtime I/O dependencies.

#### Scenario: Identical inputs always yield the exact same clientOrderId

- GIVEN `{ mode: 'TESTNET', strategyId: 'shadow-v1', symbol: 'BTCUSDT', side: 'BUY', intentId: 'sig-42' }`
- WHEN `generateClientOrderId` is invoked twice
- THEN both calls SHALL return `ok: true` with the exact same 30-character string starting with `'bot_t_'`

#### Scenario: Changing mode, side, symbol, strategyId, or intentId produces a distinct ID

- GIVEN two inputs differing only in `mode` (`TESTNET` vs `LIVE`) or `intentId` (`sig-42` vs `sig-43`)
- WHEN `generateClientOrderId` is invoked for each
- THEN the resulting `clientOrderId` values SHALL be different and `LIVE` SHALL start with `'bot_l_'`

#### Scenario: Blank identifier fields are rejected

- GIVEN empty or whitespace-only `strategyId`, `symbol`, or `intentId`
- WHEN `generateClientOrderId` is invoked
- THEN it SHALL return `ok: false`, `reason: 'INVALID_INPUT'`

### Requirement: Binance Spot `clientOrderId` Validation

`isValidClientOrderId` MUST validate that a string has length 1..36 and matches Binance Spot's allowed character set `^[.A-Za-z0-9:/_-]{1,36}$`.

#### Scenario: Valid IDs pass and over-length or illegal-character IDs fail

- GIVEN a generated 30-char ID vs a 37-char string vs a string containing spaces
- WHEN `isValidClientOrderId` is called
- THEN it SHALL return `true` for the 30-char ID and `false` for both invalid inputs
