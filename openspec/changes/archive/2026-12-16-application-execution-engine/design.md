# Design: Application Execution Engine

## Technical Approach

Implement 3 pure-port orchestrators in `src/application/` (`executeSpotSignal.ts`, `reconcilePendingOrders.ts`, `botControlUseCases.ts`) depending exclusively on `src/domain/**` (zero imports from `src/infrastructure/**`). A shared internal helper `advanceOrderToSnapshot(order, snapshot)` cleanly bridges intermediate `PENDING_SUBMIT → SUBMITTED → FILLED/PARTIALLY_FILLED` transitions when Binance fills a `MARKET` order synchronously.

## Architecture Decisions

| Topic | Options | Tradeoff | Decision |
|---|---|---|---|
| Exchange Error Classification | Import `ExchangeApiError` from infra vs Structural check `{ ambiguousOutcome?: boolean }` | Importing infra breaks hexagonal inward dependency. Structural check (`ambiguousOutcome === false` → definite rejection; everything else → `UNKNOWN_OUTCOME`) is both decoupled and fail-closed. | **Structural fail-closed guard** |
| Immediate `MARKET` Fill | Relax `orderStateMachine` vs Step `PENDING_SUBMIT → SUBMITTED → FILLED` | Relaxing the state machine weakens invariants; stepping through `SUBMITTED` with `exchangeOrderId` keeps every state invariant intact. | **Two-step transition helper** |
| Partial Reconciliation Faults | Abort whole batch on 1 network error vs Isolate per-order errors | Aborting stalls reconciliation of all remaining orders after one bad symbol. Per-order `try/catch` collects `errors` and keeps reconciling. | **Per-order fault isolation** |

## Execution & Reconciliation Flow

```
  TradeSignal ──► executeSpotSignal()
                    ├── 1. getBotRiskState() + evaluateCircuitBreaker()
                    │       └── halted/breached ──► persist HALTED_DAILY_LOSS + audit + CRITICAL alert -> STOP
                    ├── 2. getSymbolRules() + calculateSpotPositionSize()
                    │       └── rejected ──► STOP (no DB write, no exchange order)
                    ├── 3. generateClientOrderId() + createSpotOrderIntent(PENDING_SUBMIT)
                    ├── 4. recordOrderIntentIfAbsent() [PERSIST BEFORE HTTP]
                    │       └── created:false ──► DUPLICATE_INTENT -> STOP
                    └── 5. exchange.placeSpotOrder()
                            ├── ok ──► advanceOrderToSnapshot() + updateOrder()
                            ├── ambiguousOutcome===false ──► REJECTED + updateOrder() + audit
                            └── timeout/5xx/unknown ──► UNKNOWN_OUTCOME + updateOrder() + audit + CRITICAL alert
```

## File Changes

| File | Action | Description |
|---|---|---|
| `src/application/orderTransitionHelper.ts` | Create | Shared pure helper `advanceOrderToSnapshot(order, snapshot)` used by both `executeSpotSignal` and `reconcilePendingOrders` |
| `src/application/executeSpotSignal.ts` + `.test.ts` | Create | `executeSpotSignal(deps, input)` + discriminated `ExecuteSpotSignalResult` |
| `src/application/reconcilePendingOrders.ts` + `.test.ts` | Create | `reconcilePendingOrders(deps, nowMs)` + `ReconciliationSummary` |
| `src/application/botControlUseCases.ts` + `.test.ts` | Create | `triggerKillSwitch` & `reactivateBot` |

## Interfaces / Contracts

```ts
export interface ExecutionDependencies {
  readonly mode: ExchangeMode;
  readonly exchange: ExchangePort;
  readonly repository: BotRepositoryPort;
  readonly alerts: AlertNotifierPort;
  readonly nowMs?: () => number;
}

export interface ReconciliationSummary {
  readonly checked: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly unresolved: readonly string[];
  readonly errors: readonly { readonly clientOrderId: string; readonly message: string }[];
}
```

## Testing Strategy

| Layer | What to Test | Approach |
|---|---|---|
| Unit (Strict TDD) | All 3 use cases: call-order proof (`recordOrderIntentIfAbsent` before `placeSpotOrder`), duplicate short-circuit, daily loss breach, sizing rejection, immediate `FILLED`, definite `REJECTED`, ambiguous `UNKNOWN_OUTCOME` + alert, reconciliation of missing/filled/anomalous/erroring orders, kill-switch & manual reactivation | Vitest with lightweight in-memory `BotRepositoryPort` / `ExchangePort` / `AlertNotifierPort` fakes |
| Integration | End-to-end `executeSpotSignal` + `reconcilePendingOrders` wired to real `:memory:` `sqliteBotRepository` | Vitest integration test inside `executeSpotSignal.test.ts` |

## Migration / Rollout

No migration or new dependencies required.

## Open Questions

None.
