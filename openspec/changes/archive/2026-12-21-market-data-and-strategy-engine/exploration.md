# Exploration: market-data-and-strategy-engine

## Context & Architectural Constraints

- Botardo must operate 100% autonomously without coupling to external mobile apps (`quant-pulse`) or scraping third-party web pages (spoofing, downtime, latency risks).
- Market data MUST be fetched outbound-only over HTTPS directly from official Binance Spot endpoints (`GET /api/v3/klines`, `GET /api/v3/ticker/price`) with `AbortSignal.timeout(<=3000ms)` and Zod v4 strict schema validation.
- Existing components ready to compose:
  - `src/domain/risk/decimal.ts` (exact 8-decimal `Decimal` `bigint` math)
  - `src/domain/risk/stopLossGuard.ts` (`evaluateStopLoss`)
  - `src/infrastructure/exchanges/flashOutlierFilter.ts` (`evaluateFlashOutlier`, >4σ spike rejection)
  - `src/application/executeSpotSignal.ts` (circuit breaker, sizing, persist-before-HTTP, idempotency)

## Key Architectural Decisions

1. **Pure Domain Strategy Core (`src/domain/strategy/{indicators,spotStrategy}.ts`)**:
   - Zero external deps, exact `Decimal` math, **100% V8 coverage mandatory**.
   - Indicators: EMA series, Wilder RSI, and ATR computed strictly on **closed candles** (`isClosed === true`) to prevent intra-candle repainting.
   - Strategy: Trend + Momentum Spot strategy (EMA crossover/trend + RSI band filter + ATR-derived clamped stop-loss percentage). Fail-closed on invalid config, non-monotonic timestamps, or insufficient closed candles.
2. **Hexagonal Port (`src/domain/ports/marketDataPort.ts`)**:
   - `getClosedCandles(symbol, interval, limit)` and `getLatestPrice(symbol)` keep `src/application/` completely isolated from Binance HTTP details.
3. **Official Binance Market Data Adapter (`src/infrastructure/exchanges/binanceMarketDataAdapter.ts`)**:
   - Direct `fetch` to official Binance `/api/v3/klines` and `/api/v3/ticker/price`, Zod v4 parsing, `<= 3000ms` timeout, automatic exclusion of the still-forming candle (`closeTimeMs > nowMs`).
4. **Orchestrated Trading Cycle (`src/application/runTradingCycle.ts`)**:
   - 0 `infrastructure` imports (outlier validation injected via `validatePrice` callback, wired to `evaluateFlashOutlier` at composition root).
   - Evaluates outlier rejection BEFORE stop-loss so flash spikes never trigger false stop-loss liquidations.
   - Deterministic `intentId` keyed by `(action, symbol, interval, lastCandle.closeTimeMs)` guarantees at-most-once execution per closed candle.
