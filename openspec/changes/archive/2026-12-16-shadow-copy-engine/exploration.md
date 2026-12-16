# Exploration: shadow-copy-engine

## Current Codebase State

- `src/domain/risk/decimal.ts` provides branded `Decimal` (`bigint`, 8-decimal precision, `SCALE = 100_000_000n`) with exact `parseDecimal`, `formatDecimal`, `add`, `sub`, `mulFloor`, `mulCeil`, `divFloor`, `floorToStep`, `minDecimal`, and `ZERO_DECIMAL`.
- `src/domain/orders/orderStateMachine.ts` defines `SpotOrder`, `OrderSide` (`BUY | SELL`), `OrderType` (`MARKET | LIMIT`), and `OrderStatus`.
- `src/domain/ports/exchangePort.ts` defines the 5-method spot-only `ExchangePort` (`placeSpotOrder`, `getOrderByClientOrderId`, `cancelOrder`, `getSymbolRules`, `getAccountBalance`) and `ExchangeOrderSnapshot`.
- `src/application/executeSpotSignal.ts` and `src/application/reconcilePendingOrders.ts` depend strictly on `ExchangePort`, meaning a paper-trading / shadow-copy adapter implementing `ExchangePort` plugs directly into the execution engine with zero conditional branching in application use cases.

## Architectural Decisions

1. **Pure Domain Simulation Core (`src/domain/copy/shadowCopyEngine.ts`)**:
   - Zero I/O, zero randomness, zero external dependencies; 100% V8 coverage mandatory (`src/domain/**/*.ts`).
   - All balances, execution prices, fees, slippage, cost basis, realized PnL, and mark-to-market equity use branded `Decimal` (`bigint`) arithmetic.
   - **Conservative rounding (fail-closed against overstating profit)**:
     - BUY slippage rounds UP (`mulCeil`), SELL slippage rounds DOWN (`mulFloor`).
     - BUY notional and all fees round UP (`mulCeil`); SELL gross proceeds round DOWN (`mulFloor`).
   - **Spot-only enforcement**: SELL fails closed with `INSUFFICIENT_BASE_BALANCE` if requested quantity exceeds open position (no shorting, no leverage). BUY fails closed with `INSUFFICIENT_QUOTE_BALANCE` if `grossNotionalUsd + feeUsd > quoteBalanceUsd`.
   - **Limit order check**: `LIMIT` BUY rejects (`LIMIT_PRICE_NOT_MET`) when `limitPrice < executionPrice`; `LIMIT` SELL rejects when `limitPrice > executionPrice`.
   - **Mark-to-market equity**: `calculateShadowEquity(state, markPrices)` fails closed (`MISSING_MARK_PRICE`) if any open position lacks a strictly positive mark price.

2. **Hexagonal Adapter (`src/infrastructure/exchanges/shadowExchangeAdapter.ts`)**:
   - Implements `ExchangePort` backed by `shadowCopyEngine` + injected `getReferencePrice(symbol)` and `SpotSymbolRules` map.
   - Deterministic `exchangeOrderId` (`shadow-<clientOrderId>`) and idempotent `placeSpotOrder` / `getOrderByClientOrderId` lookup so retries never double-fill in paper mode.
   - Exposes `getPortfolioState()` for telemetry/reporting and upcoming `http-control-api`.
   - Keeps `executeSpotSignal` completely unaware of live vs. shadow execution mode (pure Dependency Inversion).

## Risks & Tradeoffs

- **Weighted average cost basis vs. FIFO lots**: Weighted average cost basis is deterministic, O(1) memory, and standard for spot bots; individual lot tax accounting is out of scope for v1.
- **Immediate fill model**: `ShadowExchangeAdapter` simulates immediate full fills when market/limit conditions are met (or throws a definite non-ambiguous rejection on insufficient balance / unmet limit). Partial-fill orderbook replay is out of scope for v1.
- **In-memory state**: `ShadowExchangeAdapter` holds virtual portfolio state in memory; durable snapshot persistence can be added later if long-running paper sessions require restart continuity.
