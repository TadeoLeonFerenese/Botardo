## Exploration: sqlite-persistence

### Current State
- `BotRepositoryPort` is defined in `src/domain/ports/botRepositoryPort.ts` with 7 methods: `recordOrderIntentIfAbsent`, `updateOrder`, `getOrderByClientOrderId`, `listOrdersPendingReconciliation`, `getBotRiskState`, `setBotRiskState`, `appendAuditEvent`.
- `src/infrastructure/db/` contains only `.gitkeep`.
- `DATABASE_URL` already defaults to `file:./data/bot.db` in `src/infrastructure/config/env.ts`; `.gitignore` excludes `data/`, `*.db`, `*.db-wal`, `*.db-shm`.
- `drizzle-orm` and `@libsql/client` are not yet installed.

### Affected Areas
- `package.json`, `package-lock.json` — add runtime deps `drizzle-orm` and `@libsql/client`
- `src/infrastructure/db/schema.ts` — Drizzle SQLite tables (`orders`, `bot_state`, `audit_events`)
- `src/infrastructure/db/client.ts` — `@libsql/client` factory + crash-durability PRAGMAs (`WAL`, `synchronous=FULL`, `busy_timeout=5000`, `foreign_keys=ON`) + idempotent schema bootstrap + parent directory creation for `file:` URLs
- `src/infrastructure/db/sqliteBotRepository.ts` + `.test.ts` — Drizzle implementation of `BotRepositoryPort`

### Approaches

**Decisión 1 — Representación de dinero/cantidades en SQLite**
1. **Columnas `TEXT` con `formatDecimal` / `parseDecimal` (`Decimal` 1e8)**
   - Pros: cero pérdida de precisión (SQLite `REAL` es IEEE-754 float64; `INTEGER` 64-bit puede overflowear en `bigint` grandes), 100% consistente con `src/domain/risk/decimal.ts`.
   - Cons: ordenamiento numérico en SQL requeriría cast (no ordenamos órdenes por cantidad sino por `created_at_ms`).
   - Effort: Low
2. **Columnas `REAL`** — rechazado: introduce deriva de punto flotante en DB.

**Decisión 2 — Idempotencia `recordOrderIntentIfAbsent`**
- `orders.client_order_id TEXT PRIMARY KEY` + `INSERT ... ON CONFLICT DO NOTHING` (`onConflictDoNothing`).
- Si inserta 1 fila → `{ created: true, order }`; si 0 filas → `SELECT` por `client_order_id` → `{ created: false, existingOrder }`.
- Pros: atómico a nivel motor SQLite, inmune a condiciones de carrera ante reintentos simultáneos.

**Decisión 3 — Durabilidad 24/7 ante cortes de energía/crash**
- Al abrir la conexión: `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = FULL`, `PRAGMA busy_timeout = 5000`, `PRAGMA foreign_keys = ON`.
- `bot_state` singleton (`id INTEGER PRIMARY KEY CHECK (id = 1)`) con default `'ACTIVE'`, garantizando que `HALTED_DAILY_LOSS` y `HALTED_KILL_SWITCH` sobrevivan cualquier reinicio del proceso.

**Decisión 4 — Inicialización de tablas**
- `initializeDatabase(client)` ejecuta `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS` + PRAGMAs de forma idempotente; permite tests en `:memory:` y archivos temporales sin depender de CLI externo en tiempo de ejecución.

### Recommendation
`drizzle-orm` + `@libsql/client` con `TEXT` exacto para `Decimal`, `PRIMARY KEY (client_order_id)` + `onConflictDoNothing` para persist-before-HTTP, PRAGMAs `WAL` + `synchronous=FULL` + `busy_timeout=5000`, y tests reales contra SQLite en memoria y archivo temporal (probando persistencia tras cerrar y reabrir).

### Risks
- **HIGH RISK** (toca persistencia de órdenes, idempotencia y estado de halt): una falla en `recordOrderIntentIfAbsent` o en la persistencia de `HALTED_DAILY_LOSS` tras reinicio podría duplicar órdenes o reactivar un bot frenado.
- Compatibilidad de `@libsql/client` en Windows + Node 24: verificar al instalar en `sdd-apply` (fuera del sandbox).

### Ready for Proposal
Sí.
