# Design: Autonomous 24/7 Trading Loop, Ledger & Docker Packaging

1. **`src/domain/ports/positionLedgerPort.ts`** (pure type-only interface):
   - `PersistedSpotPosition`: `{ symbol, quantity, entryPrice, stopLossPct, openedAtMs, updatedAtMs }`.
   - `PositionLedgerPort`: `getOpenPosition`, `listOpenPositions`, `upsertOpenPosition`, `deleteOpenPosition`, `getDailyRealizedPnlUsd`, `addDailyRealizedPnlUsd`.

2. **`src/infrastructure/db/{schema,client,sqlitePositionLedger}.ts`**:
   - Tables `open_positions` (`symbol TEXT PRIMARY KEY`, `quantity`, `entry_price`, `stop_loss_pct`, `opened_at_ms`, `updated_at_ms`) and `daily_pnl` (`utc_day TEXT PRIMARY KEY`, `realized_pnl_usd`, `updated_at_ms`).
   - Exact `Decimal` serialization via `formatDecimal`/`parseDecimal`.

3. **`src/application/tradingLoop.ts`** (0 `infrastructure` imports):
   - `createAutonomousTradingLoop(deps, config)` returning `{ runOnce, start, stop, isRunning }`.
   - Guards re-entrancy via `inFlight` boolean.
   - Calls `reconcilePendingOrders` + iterates `symbols`, passing hydrated `openPosition`, `currentExposureUsd`, and `dailyPnlUsd` into `runTradingCycle`.
   - Updates `PositionLedgerPort` on `FILLED` BUY (upsert position) and `FILLED` SELL/stop-loss (delete position + add realized PnL delta).

4. **Env Config, `src/main.ts`, `lifecycle.ts`, & Docker**:
   - `TRADING_ENABLED` defaults to `false` (fail-closed).
   - `registerGracefulShutdown` accepts optional `stopLoop?: () => void` called before `closeServer()` and `closeDatabase()`.
   - Multi-stage Node 24 Alpine `Dockerfile` running as non-root `node` user with `/health` healthcheck.
