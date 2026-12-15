## Exploration: domain-risk-core

### Current State
- `src/domain/risk/` only contains `.gitkeep`.
- `src/domain/exchangeMode.ts` exists (`TESTNET` default, `isExchangeMode`).
- Vitest enforces **100% coverage** (lines, branches, functions, statements) on `src/domain/**/*.ts`.
- ESLint enforces domain purity: zero `node:*`, zero `fastify`/`drizzle-orm`/`ws`/`pino`/`undici`, zero `process.env`, zero `fetch`/`WebSocket`.

### Affected Areas
- `src/domain/risk/decimal.ts` + `decimal.test.ts` — exact fixed-point arithmetic (zero float `number` for money/qty/prices)
- `src/domain/risk/positionSizing.ts` + `positionSizing.test.ts` — spot position sizing clamped by `MAX_POSITION_USD`, `MAX_CAPITAL_USD`, and exchange `stepSize`/`minNotional`
- `src/domain/risk/stopLossGuard.ts` + `stopLossGuard.test.ts` — hard stop-loss evaluation per open position
- `src/domain/risk/circuitBreaker.ts` + `circuitBreaker.test.ts` — daily loss limit (`MAX_DAILY_LOSS_PCT`) -> `HALTED_DAILY_LOSS` state transition (manual reactivation only)

### Approaches

**Decisión 1 — Aritmética exacta en `src/domain/risk/`**
1. **Fixed-point `bigint` con escala fija (`1e8` satoshis/micro-unidades, cero dependencias)**
   - Pros: cero dependencias externas en `src/domain`, determinístico, rápido, inmune a `0.1 + 0.2 !== 0.3`, redondeo explícito hacia abajo (`floor` para cantidades de orden) o hacia arriba.
   - Cons: requiere helpers de conversión `fromDecimalString` / `toDecimalString` y cuidado con multiplicaciones (`(a * b) / SCALE`).
   - Effort: Low
2. **`decimal.js` (dependencia externa)**
   - Pros: API rica de precisión arbitraria.
   - Cons: dependencia externa en el núcleo de dominio, más peso en memoria.
   - Effort: Low

**Decisión 2 — Diseño de `positionSizing`, `stopLossGuard`, `circuitBreaker`**
- Funciones puras que reciben inputs validados y devuelven resultados discriminados (`{ ok: true, ... } | { ok: false, reason }`), sin lanzar excepciones innecesarias ni mutar estado global.
- `circuitBreaker` modela explícitamente los estados `ACTIVE` | `HALTED_DAILY_LOSS` | `HALTED_KILL_SWITCH`; una vez en `HALTED_DAILY_LOSS`, solo una acción explícita de reactivación manual lo devuelve a `ACTIVE`.

### Recommendation
Fixed-point `bigint` (escala `1e8`, cero dependencias) + funciones puras con resultados discriminados en `src/domain/risk/`, cubiertas al 100% en Vitest.

### Risks
- **HIGH RISK** (toca límites de riesgo y cálculo de tamaño de orden): un error de redondeo o signo podría permitir órdenes por encima de `MAX_POSITION_USD` o no disparar el `circuitBreaker` al alcanzar `MAX_DAILY_LOSS_PCT`.
- Mitigación: rounding conservador (`floor` en sizing, `>=` en triggers de stop-loss y daily loss) + 100% cobertura de ramas y casos límite.

### Ready for Proposal
Sí.
