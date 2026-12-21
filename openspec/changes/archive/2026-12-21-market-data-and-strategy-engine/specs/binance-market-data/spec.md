# binance-market-data Specification

## Purpose

Defines the official outbound-only Binance Spot Market Data adapter (`src/infrastructure/exchanges/binanceMarketDataAdapter.ts`) implementing `MarketDataPort`.

## Requirements

### Requirement: Official Binance Klines & Ticker Fetching With Strict Validation

`createBinanceMarketDataAdapter` MUST fetch `GET /api/v3/klines` and `GET /api/v3/ticker/price` from the configured official Binance base URL using native `fetch` with `AbortSignal.timeout(<=3000ms)` and strict Zod v4 parsing. `getClosedCandles` MUST exclude any candle whose `closeTimeMs > nowMs` so strategies never act on forming candles.

#### Scenario: getClosedCandles parses valid klines and excludes forming candles

- GIVEN Binance `/api/v3/klines` returning 2 closed candles (`closeTimeMs <= nowMs`) and 1 forming candle (`closeTimeMs > nowMs`)
- WHEN `getClosedCandles('BTCUSDT', '15m', 3)` is called
- THEN it SHALL return exactly the 2 closed `Candle` objects with exact `Decimal` OHLCV values and `isClosed: true`

#### Scenario: Malformed JSON or HTTP failure throws typed market data error

- GIVEN Binance `/api/v3/ticker/price` returning HTTP 500 or non-numeric price `"NaN"`
- WHEN `getLatestPrice('BTCUSDT')` is called
- THEN it SHALL throw `MarketDataError` without leaking sensitive details
