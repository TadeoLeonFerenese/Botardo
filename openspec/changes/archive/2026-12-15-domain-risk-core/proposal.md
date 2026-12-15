# Proposal: Domain Risk Core (Exact Math, Sizing, Stop-Loss & Circuit Breaker)

## Intent

`botardo` todavía no tiene lógica de riesgo. Antes de conectar persistencia o exchange, el núcleo `src/domain/risk/` debe garantizar cálculos exactos sin punto flotante (`number` IEEE-754) y reglas fail-closed para tamaño de posición, stop-loss duro y circuit breaker diario.

## Scope

### In Scope
- `src/domain/risk/decimal.ts` + `.test.ts`: aritmética exacta `bigint` (escala `1e8`), parsing/formateo de strings decimales, suma/resta/multiplicación/división con redondeo explícito (`floor` / `ceil` / `round`)
- `src/domain/risk/positionSizing.ts` + `.test.ts`: cálculo de cantidad spot respetando `MAX_POSITION_USD`, `MAX_CAPITAL_USD`, capital disponible, `stepSize` (floor) y `minNotional`
- `src/domain/risk/stopLossGuard.ts` + `.test.ts`: evaluación pura de stop-loss duro por posición (`currentPrice <= stopLossPrice`)
- `src/domain/risk/circuitBreaker.ts` + `.test.ts`: transición a `HALTED_DAILY_LOSS` cuando la pérdida diaria alcanza o supera `MAX_DAILY_LOSS_PCT`, con reactivación únicamente manual

### Out of Scope
- Persistencia en SQLite o eventos `audit_events`
- Llamadas HTTP al exchange o WebSockets
- Máquina de estados de órdenes (`src/domain/orders/`) y `shadowCopyEngine` (`src/domain/copy/`)

## Capabilities

### New Capabilities
- `risk-math`: aritmética decimal exacta sin floats (`bigint` escala `1e8`)
- `risk-guards`: `positionSizing`, `stopLossGuard` y `circuitBreaker` puros y determinísticos

### Modified Capabilities
- None

## Approach

Ver `exploration.md`. Cero dependencias externas en `src/domain/risk/`: fixed-point `bigint` (`SCALE = 100_000_000n`) y funciones puras con tipos discriminados.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `src/domain/risk/decimal.ts` + `.test.ts` | New | Aritmética exacta `bigint` |
| `src/domain/risk/positionSizing.ts` + `.test.ts` | New | Sizing spot + clamps de riesgo |
| `src/domain/risk/stopLossGuard.ts` + `.test.ts` | New | Guard de stop-loss duro |
| `src/domain/risk/circuitBreaker.ts` + `.test.ts` | New | Circuit breaker diario |

## Risks

**Risk Level: HIGH** *(toca gestión de riesgo y cálculo de órdenes — regla de `openspec/config.yaml`)*.

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Overflow o pérdida de precisión en multiplicación/división | Low | `bigint` nativo + tests con valores extremos y decimales de 8 dígitos |
| Redondeo hacia arriba excede `MAX_POSITION_USD` o `stepSize` | Low | `floor` obligatorio en sizing y tests de frontera |
| Circuit breaker no se dispara justo en el límite | Low | Comparación `>=` en pérdida diaria y test exacto en `MAX_DAILY_LOSS_PCT` |

## Rollback Plan

Revertir el commit de `domain-risk-core` (`git revert`). Solo archivos nuevos en `src/domain/risk/`.

## Dependencies

- Ninguna externa (`src/domain/` puro).

## Success Criteria

- [ ] 100% cobertura (líneas, ramas, funciones, statements) en `src/domain/risk/**`
- [ ] Cero imports prohibidos ni `process.env` en `src/domain/**`
- [ ] `typecheck`, `lint`, `format:check` y `test:coverage` pasan en verde
