# Proposal: SQLite Persistence Adapter (`BotRepositoryPort`)

## Intent

`botardo` ya tiene su dominio puro (riesgo, idempotencia y puertos), pero todavía no persiste nada en disco. Para garantizar **persist-before-HTTP**, supervivencia del estado `HALTED_DAILY_LOSS` / `HALTED_KILL_SWITCH` ante reinicios 24/7 y trazabilidad en `audit_events`, debemos implementar `BotRepositoryPort` sobre SQLite con `drizzle-orm` + `@libsql/client`.

## Scope

### In Scope
- Instalar `drizzle-orm` y `@libsql/client`
- `src/infrastructure/db/schema.ts`: tablas `orders` (`client_order_id` PK + índice `status`), `bot_state` (singleton `id = 1`), `audit_events`
- `src/infrastructure/db/client.ts`: apertura de `@libsql/client`, creación automática de carpeta padre para `file:...`, PRAGMAs de durabilidad (`WAL`, `synchronous=FULL`, `busy_timeout=5000`, `foreign_keys=ON`) y bootstrap idempotente de tablas
- `src/infrastructure/db/sqliteBotRepository.ts` + `.test.ts`: implementación completa de `BotRepositoryPort` con `Decimal` serializado en `TEXT` exacto y tests de integración reales (incluyendo cierre y reapertura de archivo SQLite)

### Out of Scope
- Migraciones SQL versionadas con `drizzle-kit` (diferido hasta tener el esquema estabilizado)
- Adapter de Binance (`binance-spot-adapter`) y endpoints HTTP (`http-control-api`)

## Capabilities

### New Capabilities
- `sqlite-persistence`: persistencia durable en SQLite (WAL + `synchronous=FULL`), idempotencia atómica `recordOrderIntentIfAbsent`, persistencia de `BotRiskState` y registro de `audit_events`

### Modified Capabilities
- None

## Approach

Ver `exploration.md`. `drizzle-orm/libsql` sobre `@libsql/client` con `TEXT` exacto (`formatDecimal`/`parseDecimal`), `INSERT ... ON CONFLICT DO NOTHING` para `recordOrderIntentIfAbsent`, y tests reales en `:memory:` y archivo temporal en disco.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `package.json`, `package-lock.json` | Modified | Agregar `drizzle-orm` y `@libsql/client` |
| `src/infrastructure/db/schema.ts` | New | Esquema Drizzle (`orders`, `bot_state`, `audit_events`) |
| `src/infrastructure/db/client.ts` | New | Cliente libSQL, PRAGMAs WAL/FULL y bootstrap de tablas |
| `src/infrastructure/db/sqliteBotRepository.ts` + `.test.ts` | New | Implementación y tests de `BotRepositoryPort` |

## Risks

**Risk Level: HIGH** *(toca persistencia de órdenes, idempotencia y estado de riesgo — regla de `openspec/config.yaml`)*.

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Duplicación de órdenes ante reintento concurrente | Low | `PRIMARY KEY(client_order_id)` + `onConflictDoNothing` + test de concurrencia |
| Pérdida de estado `HALTED_*` tras reinicio del proceso | Low | `bot_state` en SQLite con `WAL` + `synchronous=FULL` + test de cierre/reapertura en archivo |
| Incompatibilidad nativa de `@libsql/client` en Windows/Node 24 | Low | Verificar en `sdd-apply` con tests reales en disco |

## Rollback Plan

Revertir el commit de `sqlite-persistence` (`git revert`) y remover `drizzle-orm`/`@libsql/client`. Sin datos de producción existentes.

## Dependencies

- `src/domain/ports/botRepositoryPort.ts`, `src/domain/orders/orderStateMachine.ts`, `src/domain/risk/decimal.ts`
- Acceso a npm registry para instalar `drizzle-orm` y `@libsql/client` (fuera del sandbox)

## Success Criteria

- [ ] `recordOrderIntentIfAbsent` inserta la primera vez (`created: true`) y devuelve la orden existente en reintentos/concurrencia (`created: false`)
- [ ] `orders`, `bot_state` (`HALTED_DAILY_LOSS` / `HALTED_KILL_SWITCH`) y `audit_events` sobreviven cierre y reapertura de un archivo `.db` en disco con `journal_mode = wal`
- [ ] `listOrdersPendingReconciliation` devuelve solo estados no terminales ordenados por `createdAtMs ASC`
- [ ] `typecheck`, `lint`, `format:check` y `test:coverage` pasan en verde
