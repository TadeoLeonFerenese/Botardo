# Tasks: Autonomous 24/7 Trading Loop, Ledger & Docker Packaging

**Mode**: Strict TDD.

## Phase 1: Position & Daily PnL Ledger
- [x] 1.1 Create `src/domain/ports/positionLedgerPort.ts`.
- [x] 1.2 Add `open_positions` and `daily_pnl` tables to `src/infrastructure/db/schema.ts` and `src/infrastructure/db/client.ts`.
- [x] 1.3 [RED/GREEN] Create `src/infrastructure/db/sqlitePositionLedger.test.ts` (incl. restart survival) and implement `src/infrastructure/db/sqlitePositionLedger.ts`.

## Phase 2: Autonomous Trading Loop Scheduler
- [x] 2.1 [RED/GREEN] Create `src/application/tradingLoop.test.ts` (end-to-end BUY -> persist -> stop-loss SELL -> realized PnL + non-overlap guard + error isolation) and implement `src/application/tradingLoop.ts`.

## Phase 3: Env Config, Composition Root & 24/7 Packaging
- [x] 3.1 Extend `src/infrastructure/config/env.ts` (+ tests) and `.env.example` with fail-closed `TRADING_ENABLED=false` and trading loop settings.
- [x] 3.2 Add optional `stopLoop` hook to `src/infrastructure/runtime/lifecycle.ts` and wire full autonomous runtime in `src/main.ts`.
- [x] 3.3 Add `start` / `dev` scripts to `package.json`, create `Dockerfile` and `.dockerignore`.

## Phase 4: Full Verification Gate
- [x] 4.1 Run hexagonal/domain purity guards, `typecheck`, `tsc -p tsconfig.build.json --noEmit`, `lint`, `format:check`, and `test:coverage`.
