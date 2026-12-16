# Design: Shadow Copy & Paper Trading Engine (`shadow-copy-engine`)

## Architecture Overview

```
src/domain/copy/shadowCopyEngine.ts          (Pure domain, 0 deps, 100% V8 coverage)
        ▲
        │ imports pure types & functions
        │
src/infrastructure/exchanges/shadowExchangeAdapter.ts  (Implements ExchangePort)
        ▲
        │ injected via Dependency Inversion (no changes to src/application/)
        │
src/application/executeSpotSignal.ts & reconcilePendingOrders.ts
```

## Module 1: `src/domain/copy/shadowCopyEngine.ts`

### Types & Constants
- `BPS_DENOMINATOR = parseDecimal('10000')`
- `ShadowConfig`:
  - `initialQuoteBalanceUsd: Decimal`
  - `feeBps: Decimal`
  - `slippageBps: Decimal`
  - `quoteAsset?: string` (defaults to `'USDT'`, normalized trimmed uppercase)
- `ShadowPosition`:
  - `symbol: string`
  - `quantity: Decimal`
  - `averageEntryPrice: Decimal`
  - `realizedPnlUsd: Decimal`
  - `totalFeesPaidUsd: Decimal`
- `ShadowFill`:
  - `clientOrderId: string`
  - `shadowOrderId: string` (`shadow-${clientOrderId}`)
  - `symbol: string`
  - `side: OrderSide`
  - `orderType: OrderType`
  - `quantity: Decimal`
  - `referencePrice: Decimal`
  - `executionPrice: Decimal`
  - `grossNotionalUsd: Decimal`
  - `feeUsd: Decimal`
  - `realizedPnlUsd: Decimal`
  - `executedAtMs: number`
- `ShadowPortfolioState`:
  - `quoteAsset: string`
  - `quoteBalanceUsd: Decimal`
  - `positions: Readonly<Record<string, ShadowPosition>>`
  - `realizedPnlUsd: Decimal`
  - `totalFeesPaidUsd: Decimal`
  - `tradeCount: number`
  - `fills: readonly ShadowFill[]`

### Pure Functions
1. `createShadowPortfolio(config: ShadowConfig): CreateShadowPortfolioResult`
   - Validates `initialQuoteBalanceUsd > 0`, `feeBps >= 0 && feeBps < 10000`, `slippageBps >= 0 && slippageBps < 10000`, normalized `quoteAsset.length > 0`.
2. `simulateSpotFill(state: ShadowPortfolioState, config: ShadowConfig, input: SimulateSpotFillInput): SimulateSpotFillResult`
   - Validates config, `clientOrderId.trim().length > 0`, `symbol.trim().length > 0`, `quantity > 0`, `referencePrice > 0`, integer `executedAtMs >= 0`.
   - Validates `orderType === 'MARKET' ? limitPrice === undefined : (limitPrice !== undefined && limitPrice > 0)` (else `INVALID_PRICE`).
   - Computes adverse slippage:
     - `slippageAmount = mulCeil(referencePrice, divFloor(config.slippageBps, BPS_DENOMINATOR))`
     - `BUY`: `executionPrice = add(referencePrice, slippageAmount)`
     - `SELL`: `executionPrice = sub(referencePrice, slippageAmount)` (fails closed with `INVALID_PRICE` if `<= 0`).
   - Checks `LIMIT` crossing:
     - `BUY`: if `limitPrice < executionPrice` → `{ ok: false, reason: 'LIMIT_PRICE_NOT_MET' }`.
     - `SELL`: if `limitPrice > executionPrice` → `{ ok: false, reason: 'LIMIT_PRICE_NOT_MET' }`.
   - Executes `BUY`:
     - `grossNotionalUsd = mulCeil(quantity, executionPrice)`
     - `feeUsd = mulCeil(grossNotionalUsd, divFloor(config.feeBps, BPS_DENOMINATOR))`
     - `totalCost = add(grossNotionalUsd, feeUsd)`
     - If `totalCost > state.quoteBalanceUsd` → `{ ok: false, reason: 'INSUFFICIENT_QUOTE_BALANCE' }`.
     - Weighted average entry price updates across existing + new quantity; `realizedPnlDelta = sub(ZERO_DECIMAL, feeUsd)`.
   - Executes `SELL`:
     - Looks up `positions[symbol]`; if missing or `existing.quantity < quantity` → `{ ok: false, reason: 'INSUFFICIENT_BASE_BALANCE' }`.
     - `grossProceeds = mulFloor(quantity, executionPrice)`
     - `feeUsd = mulCeil(grossProceeds, divFloor(config.feeBps, BPS_DENOMINATOR))`
     - `netProceeds = sub(grossProceeds, feeUsd)`
     - `costBasis = mulFloor(quantity, existing.averageEntryPrice)`
     - `realizedPnlDelta = sub(netProceeds, costBasis)`
     - Removes symbol from `positions` if `nextQuantity === ZERO_DECIMAL`.
   - Returns frozen next `ShadowPortfolioState` and frozen `ShadowFill`.
3. `calculateShadowEquity(state: ShadowPortfolioState, markPrices: Readonly<Record<string, Decimal>>): ShadowEquityResult`
   - Iterates `Object.values(state.positions)`; requires strictly positive mark price for each open symbol (`MISSING_MARK_PRICE` otherwise).
   - Computes `positionValue = mulFloor(pos.quantity, markPrice)` and `positionCost = mulFloor(pos.quantity, pos.averageEntryPrice)`.
   - Returns `totalEquityUsd = quoteBalanceUsd + positionsValueUsd`, `unrealizedPnlUsd = positionsValueUsd - totalCostBasis`, `realizedPnlUsd`, `totalFeesPaidUsd`.

## Module 2: `src/infrastructure/exchanges/shadowExchangeAdapter.ts`

- `ShadowExchangeError extends Error` with `readonly ambiguousOutcome = false` and `readonly code: string`.
- `ShadowExchangeAdapter extends ExchangePort` with `getPortfolioState(): ShadowPortfolioState`.
- `createShadowExchangeAdapter(options)` validates initial config via `createShadowPortfolio` (throws `ShadowExchangeError('INVALID_CONFIG')` if invalid).
- Tracks `ordersByClientOrderId: Map<string, { symbol: string; snapshot: ExchangeOrderSnapshot }>`.
- `getAccountBalance(asset)` normalizes `asset.trim().toUpperCase()`, returning `quoteBalanceUsd` for `quoteAsset`, or the open position quantity for `${asset}${quoteAsset}`, else `ZERO_DECIMAL`.
