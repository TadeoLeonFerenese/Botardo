## Exploration: domain-orders-idempotency

### Current State
- `src/domain/exchangeMode.ts` and `src/domain/risk/{decimal,positionSizing,stopLossGuard,circuitBreaker}.ts` exist at 100% test coverage.
- `src/domain/orders/` and `src/domain/ports/` contain only `.gitkeep`.
- ESLint enforces strict domain purity (no `node:*`, no `node:crypto`, no HTTP/DB imports, no `process.env`).
- Vitest enforces 100% coverage across `src/domain/**/*.ts`.

### Affected Areas
- `src/domain/orders/clientOrderId.ts` + `.test.ts` — deterministic, Binance-compatible (`<= 36` chars, `^[a-z0-9_]+$`) `clientOrderId` generator
- `src/domain/orders/orderStateMachine.ts` + `.test.ts` — spot order lifecycle & idempotent state transitions (including `UNKNOWN_OUTCOME` for crash/timeout reconciliation)
- `src/domain/ports/exchangePort.ts` — spot-only exchange port contract
- `src/domain/ports/botRepositoryPort.ts` — persist-before-HTTP & audit event repository contract
- `src/domain/ports/signalFeedPort.ts` — incoming signal feed contract
- `src/domain/ports/alertNotifierPort.ts` — critical alert notification contract

### Approaches

**Decisión 1 — Generación determinística de `clientOrderId` sin `node:crypto`**
1. **Hash determinístico puro en TS (doble FNV-1a 64-bit → 128 bits = 24–32 hex) con prefijo `bot_<t|l>_`**
   - Formato: `bot_t_<24hex>` o `bot_l_<24hex>` (30 chars exactos, siempre `<= 36` chars exigido por Binance Spot `newClientOrderId` regex `^[\.A-Z\:/a-z0-9_-]{1,36}$`).
   - Pros: cero dependencias externas, respeta pureza de `src/domain` (sin `node:crypto`), 100% determinístico para la misma tupla `(mode, strategyId, symbol, side, intentId)`, distingue `TESTNET` vs `LIVE` a simple vista en logs/exchange.
   - Cons: no es criptográfico (no necesita serlo: es clave de idempotencia, no firma HMAC).
   - Effort: Low
2. **Inyectar `HashPort` desde `infrastructure` (`node:crypto` SHA-256)**
   - Pros: SHA-256 estándar.
   - Cons: complica innecesariamente un cálculo puro de dominio con un puerto extra para un ID de idempotencia.
   - Effort: Medium

**Decisión 2 — Máquina de estados de orden spot con reconciliación**
- Estados explícitos (`as const`, sin `enum`):
  - Inicial (persistido en SQLite ANTES del HTTP): `PENDING_SUBMIT`
  - En vuelo / ambiguo tras timeout o crash: `UNKNOWN_OUTCOME`
  - Activos en exchange: `SUBMITTED`, `PARTIALLY_FILLED`
  - Terminales (inmutables): `FILLED`, `CANCELED`, `REJECTED`, `EXPIRED`, `FAILED_BEFORE_EXCHANGE`
- Invariantes:
  - Ningún estado terminal puede transicionar a otro estado.
  - `PARTIALLY_FILLED` exige `0 < filledQty < quantity`; `FILLED` exige `filledQty === quantity`.
  - `LIMIT` exige `limitPrice > 0`; `MARKET` prohíbe `limitPrice`.
  - Solo Spot (`BUY` | `SELL`, `MARKET` | `LIMIT`); cero conceptos de margen/apalancamiento/futuros.

**Decisión 3 — Puertos Hexagonales (`src/domain/ports/`)**
- Interfaces puras TypeScript (`export interface ...`) que usan `Decimal`, `ExchangeMode`, `BotRiskState`, `SpotOrder`, `OrderStatus`.
- `BotRepositoryPort.recordOrderIntentIfAbsent(order)` formaliza el contrato "persistir antes del HTTP": si el `clientOrderId` ya existe, devuelve `{ created: false, existingOrder }` para evitar duplicados.

### Recommendation
Generador determinístico puro de 30 chars (`bot_<t|l>_<24hex>`), máquina de estados spot fail-closed con `UNKNOWN_OUTCOME` para reconciliación, y los 4 puertos hexagonales en `src/domain/ports/`.

### Risks
- **HIGH RISK** (toca ejecución de órdenes e idempotencia): un `clientOrderId` no determinístico o >36 chars provoca rechazos en Binance u órdenes duplicadas; una transición inválida podría re-ejecutar una orden ya `FILLED` o `CANCELED`.
- Mitigación: validación estricta de entradas y transiciones + 100% cobertura de ramas en Vitest.

### Ready for Proposal
Sí.
