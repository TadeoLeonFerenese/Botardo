# Proposal: Autonomous 24/7 Trading Loop, Persistent Position/PnL Ledger & Docker Packaging

**Risk Level**: HIGH (autonomous order scheduling, durable position/PnL state across restarts, fail-closed startup defaults)
**Artifact Store**: `hybrid` (`openspec/` + Engram)

## Intent

Complete the core autonomous execution loop of Botardo so the bot can run 24/7 in Paper/Testnet or Live mode with durable SQLite open-position & daily-PnL tracking, non-overlapping scheduled cycles, clean shutdown draining, and production Docker packaging.

## Scope

### In Scope
1. `src/domain/ports/positionLedgerPort.ts`: pure type-only port for open Spot positions and UTC daily realized PnL.
2. `src/infrastructure/db/{schema,client,sqlitePositionLedger}.ts`: `open_positions` and `daily_pnl` SQLite tables + Drizzle WAL implementation with restart-survival tests.
3. `src/application/tradingLoop.ts`: non-overlapping scheduler (0 `infrastructure` imports) calling `reconcilePendingOrders` + `runTradingCycle`, updating `PositionLedgerPort` on filled BUY/SELL/stop-loss executions, and isolating transient errors.
4. `src/infrastructure/config/env.ts` + `.env.example`: backward-compatible trading loop env vars (`TRADING_ENABLED=false` default, `TRADING_SYMBOLS`, `TRADING_INTERVAL`, `TRADING_POLL_MS`, `TRADING_NOTIONAL_USD`).
5. `src/main.ts` + `src/infrastructure/runtime/lifecycle.ts`: wire full autonomous loop + `stopLoop` during graceful shutdown.
6. `package.json` (`start`, `dev`), `Dockerfile` (multi-stage Node 24 non-root), `.dockerignore`.

### Out of Scope
- Telegram chatbot & outbound Telegram alerts (next change after core loop).

## Affected Capabilities (New Specs)
- `position-pnl-ledger`
- `autonomous-trading-loop`
