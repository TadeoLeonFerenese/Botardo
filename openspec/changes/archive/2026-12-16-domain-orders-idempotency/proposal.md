# Proposal: Domain Orders, Idempotency & Hexagonal Ports

## Intent

Para evitar órdenes duplicadas ante timeouts, reintentos o reinicios 24/7, `botardo` necesita en `src/domain/` un generador determinístico de `clientOrderId` (compatible con Binance Spot `<= 36` chars), una máquina de estados de órdenes spot fail-closed con soporte de reconciliación (`UNKNOWN_OUTCOME`), y los 4 puertos hexagonales que desacoplan el dominio de SQLite, Binance y alertas.

## Scope

### In Scope
- `src/domain/orders/clientOrderId.ts` + `.test.ts`: generación determinística pura (`bot_<t|l>_<24hex>`, 30 chars) y validación de formato Binance Spot (`<= 36` chars)
- `src/domain/orders/orderStateMachine.ts` + `.test.ts`: creación de orden spot (`PENDING_SUBMIT`), validación `MARKET`/`LIMIT`, transiciones permitidas/prohibidas, estados terminales inmutables y chequeo de cantidades llenadas (`Decimal`)
- `src/domain/ports/`: interfaces puras `ExchangePort`, `BotRepositoryPort`, `SignalFeedPort`, `AlertNotifierPort`

### Out of Scope
- Implementación SQLite/Drizzle de `BotRepositoryPort` (siguiente change `sqlite-persistence`)
- Adapter HTTP/WS de Binance (change `binance-spot-adapter`)
- `shadowCopyEngine` (`src/domain/copy/`) y casos de uso en `src/application/`

## Capabilities

### New Capabilities
- `order-idempotency`: generación determinística y validación de `clientOrderId` compatible con Binance Spot
- `order-lifecycle`: máquina de estados de órdenes spot con reconciliación e inmutabilidad terminal
- `domain-ports`: contratos hexagonales (`ExchangePort`, `BotRepositoryPort`, `SignalFeedPort`, `AlertNotifierPort`)

### Modified Capabilities
- None

## Approach

Ver `exploration.md`. Dominio 100% puro sin `node:crypto` ni dependencias externas: hash determinístico dual 64-bit FNV-1a (`bot_<t|l>_<24hex>`), máquina de estados con uniones discriminadas (`ok: true | false`) y tipos exactos `Decimal` de `src/domain/risk/decimal.ts`.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `src/domain/orders/clientOrderId.ts` + `.test.ts` | New | Generador y validador determinístico |
| `src/domain/orders/orderStateMachine.ts` + `.test.ts` | New | Máquina de estados spot + reconciliación |
| `src/domain/ports/{exchange,botRepository,signalFeed,alertNotifier}Port.ts` | New | Contratos hexagonales |

## Risks

**Risk Level: HIGH** *(toca ejecución de órdenes e idempotencia — regla de `openspec/config.yaml`)*.

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| `clientOrderId` excede 36 chars o usa chars inválidos | Low | Formato fijo 30 chars `[a-z0-9_]` + validador + tests |
| Re-ejecución o mutación de orden terminal (`FILLED`/`CANCELED`) | Low | Tabla explícita de transiciones + tests de cada par inválido |
| Vitest coverage sobre archivos type-only en `src/domain/ports/` | Low | Verificar en `sdd-apply` que `test:coverage` mantenga 100% |

## Rollback Plan

Revertir el commit de `domain-orders-idempotency` (`git revert`). Solo archivos nuevos en `src/domain/orders/` y `src/domain/ports/`.

## Dependencies

- `src/domain/exchangeMode.ts` y `src/domain/risk/{decimal,circuitBreaker}.ts` (ya existentes).

## Success Criteria

- [ ] Misma tupla `(mode, strategyId, symbol, side, intentId)` produce siempre el mismo `clientOrderId` de 30 chars Binance-safe
- [ ] Estados terminales rechazan toda transición; `UNKNOWN_OUTCOME` permite reconciliación hacia estados válidos del exchange
- [ ] `typecheck`, `lint`, `format:check` y `test:coverage` (**100%** en `src/domain/**`) pasan en verde
