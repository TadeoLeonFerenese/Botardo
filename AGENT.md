# AGENT.md — Contexto del Proyecto: Botardo

Motor 24/7 de ejecución automatizada, gestión de riesgo estricta y simulación (_Paper Trading_ / _Shadow Copy_), desacoplado de la app cliente `botardo`.

---

## 1. Reglas de Seguridad Innegociables (Security First — Fail-Closed)

1. **Default Seguro (`TESTNET`):** `EXCHANGE_MODE` arranca SIEMPRE en `TESTNET` (`https://testnet.binance.vision`). Habilitar `LIVE` exige explícitamente todas las variables de techo de riesgo (`MAX_CAPITAL_USD`, `MAX_POSITION_USD`, `MAX_DAILY_LOSS_PCT`, `API_BEARER_TOKEN`) y falla al arrancar (_fail-fast_) si falta alguna.
2. **Solo Spot en Fase 1:** Cero apalancamiento / cero Futuros. Las API keys operativas jamás deben tener permiso de retiro (`withdraw`).
3. **Idempotencia Estricta:** Toda orden lleva un `clientOrderId` determinístico persistido en SQLite **antes** de enviar la petición HTTP al exchange, evitando órdenes duplicadas ante reintentos o reinicios.
4. **Circuit Breaker & Kill Switch:**
   - Stop-loss duro por posición y límite de pérdida diaria (`MAX_DAILY_LOSS_PCT`).
   - Al superar la pérdida diaria, el bot pasa a `HALTED_DAILY_LOSS` hasta reactivación manual.
   - `POST /v1/bot/kill-switch` detiene inmediatamente nuevas ejecuciones y registra evento en `audit_events`.
5. **Integridad de Datos:** Timeout estricto de 3s en llamadas HTTP, validación Zod de cada respuesta del exchange y rechazo de anomalías (>4σ flash outlier).
6. **Cero Secretos en Repo o Logs:** `.env` en `.gitignore`, `.env.example` documentado y `redact` obligatorio en Pino (`apiKey`, `apiSecret`, `authorization`, `token`).

---

## 2. Stack Tecnológico

- **Runtime:** Node.js 24 LTS + TypeScript estricto (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, ESM).
- **API Control Remoto:** Fastify v5 + `@fastify/cors` + `@fastify/helmet` + `@fastify/rate-limit` + Zod.
- **Persistencia:** SQLite local (`file:./data/bot.db`) vía `drizzle-orm` + `@libsql/client`.
- **Adapter Exchange:** `fetch` nativo + `node:crypto` (HMAC-SHA256) + `ws` + Zod (prohibido usar SDKs de terceros para firmar órdenes).
- **Testing:** Vitest + `@vitest/coverage-v8` (**Strict TDD**, 100% cobertura obligatoria en `src/domain/**`).

---

## 3. Arquitectura Hexagonal

- `src/domain/`: lógica pura (cero red, DB o `process.env`), 100% cobertura de tests.
  - `risk/` (`positionSizing`, `stopLossGuard`, `circuitBreaker`)
  - `orders/` (máquina de estados e idempotencia)
  - `copy/` (`shadowCopyEngine`)
  - `ports/` (`ExchangePort`, `SignalFeedPort`, `BotRepositoryPort`, `AlertNotifierPort`)
- `src/application/`: casos de uso orquestadores.
- `src/infrastructure/`: `config/env.ts`, `db/`, `exchanges/`, `http/`, `alerts/`.

---

## 4. Reglas de Desarrollo

- Prohibido ejecutar `npm run build` tras cambios salvo pedido explícito; validar con `npm run typecheck`, `npm run lint`, `npm run format:check` y `npx vitest run`.
- Conventional commits únicamente. Cero atribuciones de IA (`Co-Authored-By`).
