# shadow-exchange-adapter Specification

## Purpose

Defines the `ExchangePort`-compliant paper-trading adapter (`src/infrastructure/exchanges/shadowExchangeAdapter.ts`) that plugs `shadowCopyEngine` directly into `executeSpotSignal` and `reconcilePendingOrders`.

## Requirements

### Requirement: Idempotent ExchangePort Execution Backed by Shadow Portfolio

`createShadowExchangeAdapter` MUST implement all 5 methods of `ExchangePort` (`placeSpotOrder`, `getOrderByClientOrderId`, `cancelOrder`, `getSymbolRules`, `getAccountBalance`) plus `getPortfolioState()`. `placeSpotOrder` MUST look up the reference price via `getReferencePrice(symbol)`, run `simulateSpotFill`, store the resulting `ExchangeOrderSnapshot` (`status: 'FILLED'`, `exchangeOrderId: 'shadow-<clientOrderId>'`), and return the cached snapshot if the same `clientOrderId` is submitted again (no double-fill).

#### Scenario: placeSpotOrder fills once, updates balances, and is idempotent on retry

- GIVEN a `ShadowExchangeAdapter` with `1000` USDT and `BTCUSDT` reference price `100`
- WHEN `placeSpotOrder` is called twice with the same `clientOrderId` for `BUY 1 BTCUSDT`
- THEN the first call SHALL return `status: 'FILLED'`, update `getAccountBalance('USDT')` and `getAccountBalance('BTC')`, and the second call SHALL return the identical snapshot without executing a second fill

### Requirement: Definite Non-Ambiguous Rejection Classification

When `simulateSpotFill` rejects an order (e.g., `INSUFFICIENT_QUOTE_BALANCE`, `INSUFFICIENT_BASE_BALANCE`, `LIMIT_PRICE_NOT_MET`) or `symbol` is unknown, `ShadowExchangeAdapter` MUST throw `ShadowExchangeError` with `ambiguousOutcome = false` so `executeSpotSignal` classifies the order as `REJECTED` rather than `UNKNOWN_OUTCOME`.

#### Scenario: executeSpotSignal against ShadowExchangeAdapter persists FILLED on valid signal and REJECTED on insufficient balance

- GIVEN `executeSpotSignal` wired to `ShadowExchangeAdapter` and an in-memory SQLite `BotRepositoryPort`
- WHEN a valid `BUY` signal is executed followed by an oversized `BUY` exceeding remaining virtual balance
- THEN the first order SHALL persist as `'FILLED'` and the second order SHALL persist as `'REJECTED'` (never `'UNKNOWN_OUTCOME'`)
