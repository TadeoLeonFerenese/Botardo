# Tasks: Market Data, Pure Spot Strategy & Trading Cycle (`market-data-and-strategy-engine`)

**Mode**: Strict TDD (Red → Green → Refactor; 100% V8 coverage mandatory on `src/domain/**`).

## Phase 1: Pure Domain Port, Indicators & Spot Strategy
- [x] 1.1 Create `src/domain/ports/marketDataPort.ts`.
- [x] 1.2 [RED/GREEN] Create `src/domain/strategy/indicators.test.ts` and implement `src/domain/strategy/indicators.ts` (EMA, RSI, ATR — 100% V8 coverage).
- [x] 1.3 [RED/GREEN] Create `src/domain/strategy/spotStrategy.test.ts` and implement `src/domain/strategy/spotStrategy.ts` (100% V8 coverage).

## Phase 2: Official Binance Market Data Adapter
- [x] 2.1 [RED/GREEN] Create `src/infrastructure/exchanges/binanceMarketDataAdapter.test.ts` and implement `src/infrastructure/exchanges/binanceMarketDataAdapter.ts` (Zod v4, <=3000ms timeout, closed-candle filtering).

## Phase 3: Trading Cycle Orchestration Use Case
- [x] 3.1 [RED/GREEN] Create `src/application/runTradingCycle.test.ts` (incl. real `evaluateFlashOutlier` + `ShadowExchangeAdapter` + `:memory:` SQLite integration) and implement `src/application/runTradingCycle.ts` (0 `infrastructure` imports).

## Phase 4: Full Verification Gate
- [x] 4.1 Verify 0 `infrastructure` imports in `src/application/*.ts` and 0 external leaks in `src/domain/strategy/*.ts`, and run `typecheck`, `tsc -p tsconfig.build.json --noEmit`, `lint`, `format:check`, and `test:coverage`.
