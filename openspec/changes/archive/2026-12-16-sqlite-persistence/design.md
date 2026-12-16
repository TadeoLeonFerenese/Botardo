# Design: SQLite Persistence Adapter (`BotRepositoryPort`)

## Technical Approach

Implement `BotRepositoryPort` in `src/infrastructure/db/` using `drizzle-orm/libsql` and `@libsql/client`. All `Decimal` values serialize to canonical base-10 `TEXT` via `formatDecimal`/`parseDecimal` (zero SQLite `REAL` float drift). Database initialization applies crash-durability PRAGMAs (`WAL`, `synchronous=FULL`, `busy_timeout=5000`, `foreign_keys=ON`) and idempotently creates `orders`, `bot_state`, and `audit_events`.

## Architecture Decisions

| Topic | Options | Tradeoff | Decision |
|---|---|---|---|
| Decimal Storage | SQLite `REAL` vs `INTEGER` vs `TEXT` (`formatDecimal`) | `REAL` is float64; `INTEGER` risks 64-bit overflow on large scaled `bigint`. `TEXT` is exact, human-readable in SQLite tools, and matches `parseDecimal`. | **`TEXT` canonical strings** |
| Idempotent Insert | `SELECT` then `INSERT` vs `INSERT ... ON CONFLICT DO NOTHING` | `SELECT`-then-`INSERT` has a TOCTOU race under concurrent signals. `PRIMARY KEY(client_order_id)` + `onConflictDoNothing().returning()` is atomic in SQLite. | **`onConflictDoNothing().returning()`** |
| Missing-Order Update | Silent 0-row `UPDATE` vs Throw `OrderNotFoundError` | Silent no-op hides state corruption bugs in production. Checking `.returning()` fails loudly. | **Throw `OrderNotFoundError`** |
| Schema Init | External `drizzle-kit` CLI vs In-app idempotent DDL | In-app `CREATE TABLE IF NOT EXISTS` works identically in prod boot, `:memory:` tests, and temp-file tests with zero external step. | **Idempotent DDL in `openDatabase()`** |

## Data Flow

```
  openDatabase(databaseUrl)
     ├── file:* -> mkdirSync(dirname, { recursive: true })
     ├── createClient({ url })
     ├── PRAGMA journal_mode=WAL; synchronous=FULL; busy_timeout=5000; foreign_keys=ON
     └── CREATE TABLE/INDEX IF NOT EXISTS (orders, bot_state, audit_events)
               │
               ▼
  createSqliteBotRepository(db) ──implements──► BotRepositoryPort
     ├── recordOrderIntentIfAbsent -> INSERT ON CONFLICT DO NOTHING -> { created, order/existingOrder }
     ├── updateOrder               -> UPDATE ... RETURNING (throws OrderNotFoundError if 0 rows)
     ├── listOrdersPendingReconciliation -> SELECT WHERE status IN (4 non-terminals) ORDER BY created_at_ms ASC
     ├── getBotRiskState / setBotRiskState -> singleton bot_state (id = 1)
     └── appendAuditEvent          -> INSERT INTO audit_events
```

## File Changes

| File | Action | Description |
|---|---|---|
| `package.json`, `package-lock.json` | Modify | Add `drizzle-orm` and `@libsql/client` |
| `src/infrastructure/db/schema.ts` | Create | Drizzle `sqliteTable` definitions: `orders`, `botState`, `auditEvents` |
| `src/infrastructure/db/client.ts` | Create | `openDatabase(databaseUrl)` returning `{ client, db, close }`, PRAGMAs, idempotent DDL |
| `src/infrastructure/db/sqliteBotRepository.ts` | Create | `createSqliteBotRepository(db)`, `OrderNotFoundError`, `Decimal` mappers |
| `src/infrastructure/db/sqliteBotRepository.test.ts` | Create | Integration/TDD suite (`:memory:` + real temp `.db` file verifying WAL, FULL sync, concurrency, restart persistence) |

## Interfaces / Contracts

```ts
export interface DatabaseHandle {
  readonly client: Client;
  readonly db: BotDatabase;
  close(): void;
}
```

Tables (`src/infrastructure/db/schema.ts`):
- `orders`: `client_order_id TEXT PK`, `mode TEXT`, `symbol TEXT`, `side TEXT`, `order_type TEXT`, `quantity TEXT`, `filled_quantity TEXT`, `limit_price TEXT NULL`, `exchange_order_id TEXT NULL`, `status TEXT`, `created_at_ms INTEGER`, `updated_at_ms INTEGER`; index `idx_orders_status ON orders(status)`.
- `bot_state`: `id INTEGER PK CHECK (id = 1)`, `risk_state TEXT NOT NULL`, `updated_at_ms INTEGER NOT NULL`.
- `audit_events`: `id INTEGER PK AUTOINCREMENT`, `event_type TEXT`, `actor TEXT`, `reason TEXT`, `metadata_json TEXT NULL`, `created_at_ms INTEGER`.

Non-terminal statuses queried by `listOrdersPendingReconciliation()`:
`['PENDING_SUBMIT', 'UNKNOWN_OUTCOME', 'SUBMITTED', 'PARTIALLY_FILLED']`.

## Testing Strategy

| Layer | What to Test | Approach |
|---|---|---|
| Integration (Vitest) | All 7 `BotRepositoryPort` methods, exact `Decimal` round-trip, concurrent `recordOrderIntentIfAbsent`, `OrderNotFoundError`, reconciliation filtering/ordering, audit metadata, file-backed WAL/FULL PRAGMAs + close/reopen restart survival | Real SQLite via `@libsql/client` (`:memory:` and `mkdtempSync` temp file cleaned in `afterEach`) |

## Migration / Rollout

No migration required (first DB tables). `data/` is already gitignored.

## Open Questions

None.
