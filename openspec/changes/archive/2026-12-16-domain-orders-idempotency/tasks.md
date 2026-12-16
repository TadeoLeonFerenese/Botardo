# Tasks: Domain Orders, Idempotency & Hexagonal Ports

## Phase 1: Deterministic `clientOrderId` (`src/domain/orders/clientOrderId.ts`) — Strict TDD

- [x] 1.1 [RED] Create `src/domain/orders/clientOrderId.test.ts` covering: deterministic 30-char output (`^bot_t_[0-9a-f]{24}$` / `^bot_l_[0-9a-f]{24}$`), distinct outputs when `mode`/`strategyId`/`symbol`/`side`/`intentId` changes, length-prefix collision resistance (`ab`+`c` vs `a`+`bc`), blank input rejection, and `isValidClientOrderId` (valid 30-char, max 36-char, 37-char invalid, space/empty invalid); confirm test fails
- [x] 1.2 [GREEN] Create `src/domain/orders/clientOrderId.ts` implementing pure dual FNV-1a 64-bit hash generator and Binance Spot validator; confirm `clientOrderId.test.ts` passes
- [x] 1.3 [REFACTOR] Verify 100% coverage and zero purity violations on `clientOrderId.ts`

## Phase 2: Spot Order State Machine (`src/domain/orders/orderStateMachine.ts`) — Strict TDD

- [x] 2.1 [RED] Create `src/domain/orders/orderStateMachine.test.ts` covering: valid `MARKET` & `LIMIT` intent creation (`PENDING_SUBMIT`, `filledQuantity=0`, frozen), invalid intent rejections (bad `clientOrderId`, blank `symbol`, `quantity <= 0`, `LIMIT` without positive `limitPrice`, `MARKET` with `limitPrice`, invalid timestamp), legal transitions (`PENDING_SUBMIT -> SUBMITTED -> PARTIALLY_FILLED -> PARTIALLY_FILLED -> FILLED`, `PENDING_SUBMIT -> UNKNOWN_OUTCOME -> FILLED / FAILED_BEFORE_EXCHANGE`), terminal immutability for all 5 terminal states (`TERMINAL_STATE`), illegal non-terminal transitions (`INVALID_TRANSITION`), missing `exchangeOrderId` on `SUBMITTED`, and invalid/non-monotonic `filledQuantity` on `PARTIALLY_FILLED` (`INVALID_QUANTITY`); confirm test fails
- [x] 2.2 [GREEN] Create `src/domain/orders/orderStateMachine.ts` implementing `ORDER_SIDES`, `ORDER_TYPES`, `ORDER_STATUSES`, `TERMINAL_ORDER_STATUSES`, `isTerminalOrderStatus`, `createSpotOrderIntent`, and `transitionOrderState`; confirm `orderStateMachine.test.ts` passes
- [x] 2.3 [REFACTOR] Verify 100% coverage and `exactOptionalPropertyTypes` cleanliness on `orderStateMachine.ts`

## Phase 3: Hexagonal Domain Ports (`src/domain/ports/`)

- [x] 3.1 Create `src/domain/ports/exchangePort.ts` (spot-only `ExchangePort` using `Decimal` and `SpotOrder` types)
- [x] 3.2 Create `src/domain/ports/botRepositoryPort.ts` (`recordOrderIntentIfAbsent`, `updateOrder`, `getOrderByClientOrderId`, `listOrdersPendingReconciliation`, `getBotRiskState`, `setBotRiskState`, `appendAuditEvent`)
- [x] 3.3 Create `src/domain/ports/signalFeedPort.ts` (`SignalFeedPort`, `TradeSignal`) and `src/domain/ports/alertNotifierPort.ts` (`AlertNotifierPort`, `AlertEvent`, `AlertSeverity`)

## Phase 4: Full Quality Gates

- [x] 4.1 Run `npm run typecheck`, `npx tsc -p tsconfig.build.json --noEmit`, `npm run lint`, `npm run format:check`, and `npm run test:coverage` confirming **100% lines/branches/functions/statements** across `src/domain/**`
