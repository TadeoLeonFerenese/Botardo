# Exploration: autonomous-trading-loop-and-ledger

## Context

Botardo now has all core building blocks (risk math, idempotent orders, SQLite WAL, Binance Spot REST + Market Data adapters, Shadow Copy Paper Trading adapter, pure Decimal EMA/RSI/ATR Spot strategy, `runTradingCycle`, hardened Fastify v5 control API, and graceful shutdown).

To run 24/7 hands-free in Paper/Testnet or Live mode, four operational bridges remain:
1. Durable persistence of open Spot positions and UTC daily realized PnL in SQLite (`PositionLedgerPort`, respecting Interface Segregation so `BotRepositoryPort` remains untouched).
2. A non-overlapping autonomous trading loop (`src/application/tradingLoop.ts`, 0 `infrastructure` imports) coordinating periodic reconciliation, ledger state hydration, `runTradingCycle`, and ledger updates on fills.
3. Composition root (`src/main.ts`) wiring live `binanceMarketDataAdapter` + `evaluateFlashOutlier` + `sqlitePositionLedger` + `ShadowExchangeAdapter` (using live Binance reference prices in `TESTNET` without API keys) or `BinanceSpotAdapter`, guarded by fail-closed `TRADING_ENABLED=false` default.
4. Production 24/7 packaging (`package.json` `start`/`dev` scripts, multi-stage non-root Node 24 `Dockerfile`, `.dockerignore`, `.env.example`).
