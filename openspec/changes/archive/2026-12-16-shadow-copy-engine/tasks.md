# Tasks: Shadow Copy & Paper Trading Engine (`shadow-copy-engine`)

**Mode**: Strict TDD (Red → Green → Refactor per module; 100% V8 coverage mandatory on `src/domain/copy/shadowCopyEngine.ts`).

## Phase 1: Pure Domain Shadow Copy Engine (`src/domain/copy/shadowCopyEngine.ts`)

- [x] 1.1 [RED] Create `src/domain/copy/shadowCopyEngine.test.ts` covering `createShadowPortfolio` (valid + invalid configs), `simulateSpotFill` (BUY/SELL round-trip with adverse slippage + fees + exact realized PnL, weighted-average entry price on multiple buys, partial sell + full close, `INSUFFICIENT_QUOTE_BALANCE`, `INSUFFICIENT_BASE_BALANCE`, `LIMIT_PRICE_NOT_MET` on BUY & SELL, `INVALID_INPUT`, `INVALID_PRICE`), and `calculateShadowEquity` (positive/negative unrealized PnL, closed portfolio, `MISSING_MARK_PRICE`). Verify tests fail first.
- [x] 1.2 [GREEN] Implement `src/domain/copy/shadowCopyEngine.ts` with pure exact `Decimal` arithmetic and zero external dependencies.
- [x] 1.3 [REFACTOR] Verify 100% Stmts/Branch/Funcs/Lines coverage on `src/domain/copy/shadowCopyEngine.ts` and zero ESLint warnings.

## Phase 2: Shadow Exchange Adapter (`src/infrastructure/exchanges/shadowExchangeAdapter.ts`)

- [x] 2.1 [RED] Create `src/infrastructure/exchanges/shadowExchangeAdapter.test.ts` covering `ExchangePort` methods (`placeSpotOrder`, idempotent retry, `getOrderByClientOrderId`, `cancelOrder` rejection, `getSymbolRules`, `getAccountBalance` for quote/base/unheld assets), `ShadowExchangeError` (`ambiguousOutcome: false`), and an end-to-end integration test running `executeSpotSignal` + real `:memory:` SQLite repository against `ShadowExchangeAdapter` (FILLED on valid BUY, REJECTED on insufficient virtual balance). Verify tests fail first.
- [x] 2.2 [GREEN] Implement `src/infrastructure/exchanges/shadowExchangeAdapter.ts` using `shadowCopyEngine`.
- [x] 2.3 [REFACTOR] Ensure strict TypeScript compliance (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, zero `as` casts).

## Phase 3: Full Verification Gate

- [x] 3.1 Run `npm run typecheck`, `npx tsc -p tsconfig.build.json --noEmit`, `npm run lint`, `npm run format:check`, and `npm run test:coverage` confirming 100% domain coverage and all tests green.
