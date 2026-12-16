# Proposal: Shadow Copy & Paper Trading Engine (`shadow-copy-engine`)

**Risk Level**: MEDIUM (virtual accounting accuracy, fee/slippage realism, strict isolation from live exchange dispatch)
**Artifact Store**: `hybrid` (`openspec/` + Engram)

## Intent

Provide a deterministic, exact-arithmetic Paper Trading / Shadow Copy engine (`src/domain/copy/shadowCopyEngine.ts`) and an `ExchangePort`-compliant adapter (`src/infrastructure/exchanges/shadowExchangeAdapter.ts`) so `botardo` can simulate signals end-to-end through `executeSpotSignal` with realistic fees, adverse slippage, spot-only balance guards, and mark-to-market PnL without risking real funds or polluting application use cases with mode flags.

## Scope

### In Scope
1. `src/domain/copy/shadowCopyEngine.ts` (+ 100% coverage unit tests):
   - `createShadowPortfolio(config)` with fail-closed validation (`initialQuoteBalanceUsd > 0`, `feeBps >= 0`, `slippageBps >= 0`).
   - `simulateSpotFill(state, config, input)` with conservative `Decimal` slippage, fee deduction, weighted-average entry price tracking, spot-only balance enforcement (no shorting), `LIMIT` price check, and deterministic `shadowOrderId`.
   - `calculateShadowEquity(state, markPrices)` computing realized PnL, unrealized PnL, fees paid, and total equity (fail-closed on missing/non-positive mark prices).
2. `src/infrastructure/exchanges/shadowExchangeAdapter.ts` (+ unit & integration tests with `executeSpotSignal`):
   - Full `ExchangePort` implementation backed by `shadowCopyEngine`.
   - Idempotent `placeSpotOrder` & `getOrderByClientOrderId` by `clientOrderId`.
   - Explicit non-ambiguous `ShadowExchangeError` (`ambiguousOutcome: false`) on rejected fills so `executeSpotSignal` classifies them as `REJECTED` cleanly.
   - `getAccountBalance(asset)` reflecting live virtual quote and base balances.

### Out of Scope
- Live orderbook depth / partial-fill simulation.
- SQLite persistence of shadow portfolio snapshots (can be added as a follow-up if needed).
- HTTP endpoints or CLI runners (covered by `http-control-api`).

## Approach

- Follow Strict TDD (Red → Green → Refactor).
- Maintain **100%** V8 coverage across `src/domain/copy/shadowCopyEngine.ts` (zero external imports).
- Verify end-to-end compatibility by running `executeSpotSignal` against `ShadowExchangeAdapter` + `:memory:` SQLite repository in an integration test.

## Affected Capabilities (New Specs)
- `shadow-copy-engine` (pure domain virtual portfolio, slippage/fee fill simulator, mark-to-market equity)
- `shadow-exchange-adapter` (`ExchangePort` paper-trading adapter)
