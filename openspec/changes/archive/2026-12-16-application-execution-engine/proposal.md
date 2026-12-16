# Proposal: Application Execution Engine (Orchestration, Reconciliation & Kill Switch)

## Intent

Unir el dominio puro (riesgo + órdenes + puertos) en casos de uso orquestadores en `src/application/` que ejecuten señales spot con garantía **persist-before-HTTP**, reconcilien órdenes pendientes tras reinicios y gestionen el kill-switch y la reactivación manual con auditoría completa.

## Scope

### In Scope
- `src/application/executeSpotSignal.ts` + `.test.ts`: orquestación fail-closed (circuit breaker → sizing → `clientOrderId` → `recordOrderIntentIfAbsent` → `placeSpotOrder` → transición + persistencia + alertas)
- `src/application/reconcilePendingOrders.ts` + `.test.ts`: reconciliación cronológica al arranque de órdenes no terminales contra `ExchangePort`
- `src/application/botControlUseCases.ts` + `.test.ts`: `triggerKillSwitch` (`HALTED_KILL_SWITCH` + `audit_events` + alerta `CRITICAL`) y `reactivateBot` (confirmación manual obligatoria)

### Out of Scope
- `shadowCopyEngine` (change `shadow-copy-engine`)
- Servidor HTTP Fastify v5 y wiring de entrypoint (`http-control-api`)

## Capabilities

### New Capabilities
- `order-execution-orchestration`: ejecución idempotente persist-before-HTTP con circuit breaker, sizing y manejo fail-closed de errores ambiguos
- `order-reconciliation`: resolución de órdenes pendientes (`PENDING_SUBMIT`, `UNKNOWN_OUTCOME`, `SUBMITTED`, `PARTIALLY_FILLED`) tras reinicios
- `bot-control`: kill-switch inmediato y reactivación manual auditada

### Modified Capabilities
- None

## Approach

Ver `exploration.md`. `src/application/` depende únicamente de `src/domain/**` (cero imports de `src/infrastructure/**`). Cualquier error de `placeSpotOrder` que no declare `ambiguousOutcome === false` cae fail-closed a `UNKNOWN_OUTCOME` + alerta `CRITICAL`.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `src/application/executeSpotSignal.ts` + `.test.ts` | New | Caso de uso de ejecución spot idempotente |
| `src/application/reconcilePendingOrders.ts` + `.test.ts` | New | Caso de uso de reconciliación al arranque |
| `src/application/botControlUseCases.ts` + `.test.ts` | New | `triggerKillSwitch` y `reactivateBot` |

## Risks

**Risk Level: HIGH** *(orquesta ejecución de órdenes, límites de riesgo y kill-switch — regla de `openspec/config.yaml`)*.

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Envío HTTP antes de persistir en SQLite | Low | Test explícito verificando orden de ejecución (`recordOrderIntentIfAbsent` antes de `placeSpotOrder`) |
| Re-envío de orden duplicada ante señal repetida | Low | Short-circuit inmediato cuando `created: false` + test dedicado |
| Timeout tratado como rechazo definitivo | Low | Default fail-closed a `UNKNOWN_OUTCOME` + alerta `CRITICAL` |

## Rollback Plan

Revertir el commit de `application-execution-engine` (`git revert`). Solo archivos nuevos en `src/application/`.

## Dependencies

- `src/domain/{exchangeMode,risk/*,orders/*,ports/*}`. Zero new npm packages.

## Success Criteria

- [ ] `executeSpotSignal` bloquea si el bot está frenado o supera `MAX_DAILY_LOSS_PCT`, persiste ANTES de llamar a `placeSpotOrder`, evita duplicados y marca `UNKNOWN_OUTCOME` en errores ambiguos
- [ ] `reconcilePendingOrders` resuelve `PENDING_SUBMIT`/`UNKNOWN_OUTCOME` ausentes a `FAILED_BEFORE_EXCHANGE`, sincroniza fills y continúa ante errores de red individuales
- [ ] `triggerKillSwitch` y `reactivateBot` actualizan `BotRiskState`, registran `audit_events` y notifican alertas
- [ ] `typecheck`, `lint`, `format:check` y `test:coverage` pasan en verde
