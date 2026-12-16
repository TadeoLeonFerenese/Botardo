# Tasks: Application Execution Engine

## Phase 1: Bot Control Use Cases (`src/application/botControlUseCases.ts`) — Strict TDD

- [x] 1.1 [RED] Create `src/application/botControlUseCases.test.ts` covering `triggerKillSwitch` (`HALTED_KILL_SWITCH`, `KILL_SWITCH_TRIGGERED` audit event, `CRITICAL` alert) and `reactivateBot` (blank confirmation rejected keeping halt state; valid confirmation sets `'ACTIVE'`, appends `BOT_REACTIVATED` audit event, emits `WARN` alert); confirm test fails
- [x] 1.2 [GREEN] Create `src/application/botControlUseCases.ts` implementing `triggerKillSwitch` and `reactivateBot`; confirm `botControlUseCases.test.ts` passes
- [x] 1.3 [REFACTOR] Verify clean domain-only imports and strict typing

## Phase 2: Spot Signal Execution (`src/application/executeSpotSignal.ts`) — Strict TDD

- [x] 2.1 [RED] Create `src/application/executeSpotSignal.test.ts` covering: already halted bot blocks exchange; daily loss breach persists `HALTED_DAILY_LOSS` + audit + `CRITICAL` alert and blocks exchange; sizing rejection aborts without DB write; strict call-order proof (`recordOrderIntentIfAbsent` called BEFORE `placeSpotOrder`); duplicate signal short-circuits as `DUPLICATE_INTENT` with 0 exchange calls; immediate `MARKET` `FILLED` transitions cleanly through `SUBMITTED -> FILLED`; definite rejection (`ambiguousOutcome: false`) transitions to `REJECTED` + audit; timeout/unknown error transitions to `UNKNOWN_OUTCOME` + audit + `CRITICAL` alert; plus an integration test against real `:memory:` `sqliteBotRepository`; confirm test fails
- [x] 2.2 [GREEN] Create `src/application/orderTransitionHelper.ts` and `src/application/executeSpotSignal.ts`; confirm `executeSpotSignal.test.ts` passes
- [x] 2.3 [REFACTOR] Verify clean error classification and zero infra imports in `src/application/`

## Phase 3: Pending Order Reconciliation (`src/application/reconcilePendingOrders.ts`) — Strict TDD

- [x] 3.1 [RED] Create `src/application/reconcilePendingOrders.test.ts` covering: `PENDING_SUBMIT` & `UNKNOWN_OUTCOME` absent on exchange (`null`) resolve to `FAILED_BEFORE_EXCHANGE` + audit; `UNKNOWN_OUTCOME` returning `FILLED` advances and persists; `SUBMITTED` returning `null` emits `CRITICAL` alert and reports `unresolved` without mutating; unchanged order increments `unchanged`; network failure on one order records `errors` while still reconciling subsequent orders; confirm test fails
- [x] 3.2 [GREEN] Create `src/application/reconcilePendingOrders.ts` using `orderTransitionHelper.ts`; confirm `reconcilePendingOrders.test.ts` passes
- [x] 3.3 [REFACTOR] Verify clean summary types and strict typing

## Phase 4: Full Quality Gates

- [x] 4.1 Run `npm run typecheck`, `npx tsc -p tsconfig.build.json --noEmit`, `npm run lint`, `npm run format:check`, and `npm run test:coverage` (100% on `src/domain/**` + full green suite)
