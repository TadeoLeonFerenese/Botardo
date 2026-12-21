# Proposal: Official Binance Market Data, Pure Spot Strategy & Trading Cycle (`market-data-and-strategy-engine`)

**Risk Level**: HIGH (live market data ingestion, automated entry/exit signal generation, stop-loss liquidation)
**Artifact Store**: `hybrid` (`openspec/` + Engram)

## Intent

Give Botardo autonomous, secure, outbound-only market reading and decision-making: pure `Decimal` technical indicators (`EMA`, `RSI`, `ATR`), a fail-closed closed-candle Spot strategy, an official Binance Spot Market Data adapter (`MarketDataPort`), and `runTradingCycle` orchestrating outlier filtering, stop-loss protection, strategy evaluation, and idempotent order execution.

## Scope

### In Scope
1. `src/domain/ports/marketDataPort.ts`: `CandleInterval`, `Candle`, and `MarketDataPort`.
2. `src/domain/strategy/indicators.ts` (100% coverage): `calculateEmaSeries`, `calculateRsi`, `calculateAtr`.
3. `src/domain/strategy/spotStrategy.ts` (100% coverage): `evaluateSpotStrategy` (closed-candle EMA trend + RSI filter + ATR stop-loss suggestion).
4. `src/infrastructure/exchanges/binanceMarketDataAdapter.ts`: zero-SDK Binance `/api/v3/klines` & `/api/v3/ticker/price` adapter with Zod v4, `<= 3000ms` timeout, and unclosed-candle exclusion.
5. `src/application/runTradingCycle.ts`: fail-closed trading tick orchestrating market data → flash outlier guard → `evaluateStopLoss` → `evaluateSpotStrategy` → `executeSpotSignal`.

### Out of Scope
- Telegram control bot / external alert adapters (planned for the next change).
- WebSocket streaming or multi-exchange arbitrage.

## Affected Capabilities (New Specs)
- `spot-strategy-engine`
- `binance-market-data`
- `trading-cycle-orchestration`
