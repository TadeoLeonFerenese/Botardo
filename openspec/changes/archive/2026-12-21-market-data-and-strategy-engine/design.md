# Design: Market Data, Pure Spot Strategy & Trading Cycle

## Layering (100% Hexagonal)

```
src/domain/ports/marketDataPort.ts           (Port: Candle, CandleInterval, MarketDataPort)
src/domain/strategy/indicators.ts            (Pure Decimal EMA, RSI, ATR — 100% coverage)
src/domain/strategy/spotStrategy.ts          (Pure closed-candle Spot strategy — 100% coverage)
        ▲
        │
src/application/runTradingCycle.ts           (0 infra imports; orchestrates marketData -> validatePrice -> stopLoss -> strategy -> executeSpotSignal)
        ▲
        │
src/infrastructure/exchanges/binanceMarketDataAdapter.ts  (Implements MarketDataPort via official Binance REST v3 + Zod v4 + <=3000ms timeout)
```

## Module Details

1. **`src/domain/strategy/indicators.ts`**:
   - `calculateEmaSeries(values, period)`: SMA seed over first `period` elements + exact `Decimal` EMA recurrence `k = 2 / (period + 1)`.
   - `calculateRsi(closes, period)`: Wilder smoothing over gains/losses (`period >= 2`, `closes.length >= period + 1`); flat series -> `50`, zero-loss positive-gain -> `100`.
   - `calculateAtr(candles, period)`: True Range over `period` bars (`candles.length >= period + 1`) with Wilder smoothing; validates `high >= low > 0` and `close > 0`.

2. **`src/domain/strategy/spotStrategy.ts`**:
   - Filters `candles.filter(c => c.isClosed)`.
   - Validates config (`fastEmaPeriod >= 2`, `slowEmaPeriod > fastEmaPeriod`, `rsiPeriod >= 2`, `0 < rsiBuyMin < rsiBuyMax < rsiOverboughtExit <= 100`, `atrPeriod >= 1`, `atrStopMultiplier > 0`, `0 < minStopLossPct <= maxStopLossPct < 100`).
   - Validates monotonic `closeTimeMs` and positive OHLC ranges.
   - `BUY` when `!hasOpenPosition && fastEma > slowEma && lastClose > fastEma && rsi >= rsiBuyMin && rsi <= rsiBuyMax`, returning clamped ATR stop-loss percentage.
   - `SELL` when `hasOpenPosition && (fastEma < slowEma || rsi >= rsiOverboughtExit)`.

3. **`src/infrastructure/exchanges/binanceMarketDataAdapter.ts`**:
   - `GET ${baseUrl}/api/v3/klines?symbol=...&interval=...&limit=...` and `GET ${baseUrl}/api/v3/ticker/price?symbol=...`.
   - `AbortSignal.timeout(Math.min(httpTimeoutMs, 3000))`.
   - Excludes forming candles where `closeTimeMs > nowMs`.
   - Throws `MarketDataError` on network/HTTP/Zod errors.

4. **`src/application/runTradingCycle.ts`**:
   - Fetches closed candles + latest price.
   - Runs optional `validatePrice(latestPrice, recentCloses)` (wired to `evaluateFlashOutlier` in production/tests) — aborts with `WARN` alert on outlier.
   - Evaluates `evaluateStopLoss` if `openPosition` is present -> dispatches `SELL` via `executeSpotSignal`.
   - Evaluates `evaluateSpotStrategy` -> dispatches `BUY`/`SELL` via `executeSpotSignal` with deterministic candle-keyed `intentId`.
