# Tasks: SQLite Persistence Adapter (`BotRepositoryPort`)

## Phase 1: Dependencies & Database Schema / Client

- [x] 1.1 Install runtime dependencies `drizzle-orm` and `@libsql/client` via `npm install drizzle-orm @libsql/client` (outside sandbox)
- [x] 1.2 Create `src/infrastructure/db/schema.ts` defining Drizzle tables `orders`, `botState`, and `auditEvents`
- [x] 1.3 Create `src/infrastructure/db/client.ts` implementing `openDatabase(databaseUrl)` with parent-dir creation for `file:` URLs, PRAGMAs (`WAL`, `synchronous=FULL`, `busy_timeout=5000`, `foreign_keys=ON`), and idempotent DDL bootstrap

## Phase 2: SQLite `BotRepositoryPort` Implementation — Strict TDD

- [x] 2.1 [RED] Create `src/infrastructure/db/sqliteBotRepository.test.ts` covering: atomic `recordOrderIntentIfAbsent` (first insert + duplicate + concurrent `Promise.all`, exact 8-decimal `Decimal` round-trip including `LIMIT` price), `getOrderByClientOrderId` (found & `null`), `updateOrder` (persists transitions + throws `OrderNotFoundError` on missing order), `listOrdersPendingReconciliation` (only 4 non-terminal statuses sorted `createdAtMs ASC`), `getBotRiskState`/`setBotRiskState` (default `'ACTIVE'`, transitions to `HALTED_DAILY_LOSS` / `HALTED_KILL_SWITCH`), `appendAuditEvent` (with & without metadata), and a real temp-file `.db` test verifying `PRAGMA journal_mode = wal`, `synchronous = 2`, idempotent re-init, and survival of `orders`, `HALTED_DAILY_LOSS`, and `audit_events` across `close()` + reopen; confirm test fails
- [x] 2.2 [GREEN] Create `src/infrastructure/db/sqliteBotRepository.ts` implementing `createSqliteBotRepository(db)` and `OrderNotFoundError`; confirm `sqliteBotRepository.test.ts` passes
- [x] 2.3 [REFACTOR] Ensure zero `as` casts where avoidable, strict `exactOptionalPropertyTypes` compliance, and clean Drizzle typing

## Phase 3: Full Quality Gates

- [x] 3.1 Run `npm run typecheck`, `npx tsc -p tsconfig.build.json --noEmit`, `npm run lint`, `npm run format:check`, and `npm run test:coverage` (100% on `src/domain/**` + full green suite)
- [x] 3.2 Confirm `src/domain/**` untouched and no temporary `.db` files left in workspace
