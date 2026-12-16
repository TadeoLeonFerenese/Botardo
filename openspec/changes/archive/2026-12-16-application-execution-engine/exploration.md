## Exploration: application-execution-engine

### Current State
- Domain layer complete (`100%` coverage): `exchangeMode.ts`, `risk/{decimal,positionSizing,stopLossGuard,circuitBreaker}.ts`, `orders/{clientOrderId,orderStateMachine}.ts`, and 4 hexagonal ports (`ExchangePort`, `BotRepositoryPort`, `SignalFeedPort`, `AlertNotifierPort`).
- Infrastructure adapters complete: `env.ts`, `logger.ts`, `sqliteBotRepository.ts`, `binanceSpotAdapter.ts`, `flashOutlierFilter.ts`.
- `src/application/` currently contains only `.gitkeep`.

### Affected Areas
- `src/application/executeSpotSignal.ts` + `.test.ts` — end-to-end persist-before-HTTP spot signal orchestrator
- `src/application/reconcilePendingOrders.ts` + `.test.ts` — startup/periodic reconciliation of non-terminal orders against `ExchangePort`
- `src/application/botControlUseCases.ts` + `.test.ts` — `triggerKillSwitch` and `reactivateBot` with `audit_events` + `AlertNotifierPort`

### Approaches

**Decisión 1 — Desacoplamiento hexagonal en `src/application/`**
- `src/application/` importa **solo** `src/domain/**` (puertos + risk + orders + exchangeMode), nunca `src/infrastructure/**`.
- Para clasificar errores de `ExchangePort.placeSpotOrder` sin importar `binanceSpotAdapter.ts`, se inspecciona una interfaz estructural `{ ambiguousOutcome?: boolean }`: solo `ambiguousOutcome === false` se trata como rechazo definitivo (`REJECTED`); cualquier otro error (timeout, 5xx, error inesperado) cae **fail-closed** en `UNKNOWN_OUTCOME` + alerta `CRITICAL` para reconciliación.

**Decisión 2 — Secuencia estricta en `executeSpotSignal`**
1. Consultar `getBotRiskState()` + `evaluateCircuitBreaker(dailyPnlUsd)` → si está frenado o recién supera `MAX_DAILY_LOSS_PCT`, persistir `HALTED_DAILY_LOSS` + `audit_events` + alerta `CRITICAL` y cortar sin llamar al exchange.
2. Consultar `getSymbolRules(symbol)` + `calculateSpotPositionSize(...)` → si rechaza sizing, cortar sin persistir ni llamar al exchange.
3. Generar `clientOrderId` determinístico + `createSpotOrderIntent` (`PENDING_SUBMIT`).
4. **Persist-before-HTTP:** `recordOrderIntentIfAbsent(intent)` → si `created: false`, retornar `DUPLICATE_INTENT` sin llamar a `placeSpotOrder`.
5. Llamar `placeSpotOrder(intent)`:
   - Éxito inmediato (`FILLED` o `PARTIALLY_FILLED` en orden `MARKET`): transicionar `PENDING_SUBMIT → SUBMITTED` (con `exchangeOrderId`) y luego al estado final, persistir con `updateOrder`.
   - Rechazo definitivo (`ambiguousOutcome === false`): `PENDING_SUBMIT → REJECTED`, persistir + `audit_events`.
   - Error ambiguo/desconocido: `PENDING_SUBMIT → UNKNOWN_OUTCOME`, persistir + `audit_events` + alerta `CRITICAL`.

**Decisión 3 — Reconciliación al arranque (`reconcilePendingOrders`)**
- Recorre `listOrdersPendingReconciliation()` en orden cronológico.
- Si `getOrderByClientOrderId` devuelve `null` (`-2013`): para `PENDING_SUBMIT` o `UNKNOWN_OUTCOME` transiciona a `FAILED_BEFORE_EXCHANGE`; para `SUBMITTED`/`PARTIALLY_FILLED` alerta `CRITICAL` y marca `unresolved` sin corromper estado.
- Si devuelve snapshot actualizado: aplica transiciones válidas y persiste.
- Si una consulta falla por red, registra en `errors` y continúa con el resto.

### Recommendation
3 casos de uso cohesivos en `src/application/` (`executeSpotSignal`, `reconcilePendingOrders`, `botControlUseCases`), 100% desacoplados de infraestructura, testeados en Strict TDD con fakes en memoria y un test de integración con `sqliteBotRepository` real (`:memory:`).

### Risks
- **HIGH RISK** (orquesta ejecución de órdenes reales, circuit breaker, kill-switch y reconciliación): un error en el orden persist-before-HTTP o en el manejo de errores ambiguos puede causar órdenes duplicadas o pérdida de control de riesgo.
- Mitigación: tests explícitos verificando orden de llamadas (persistencia ANTES de `placeSpotOrder`), idempotencia ante señales duplicadas, y transición a `UNKNOWN_OUTCOME` en timeouts.

### Ready for Proposal
Sí.
