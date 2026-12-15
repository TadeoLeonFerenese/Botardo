## Exploration: env-config

### Current State
- `project-bootstrap` archived. Strict TS (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`), ESLint `strictTypeChecked`, Prettier, and Vitest (100% domain coverage) are active.
- `src/domain/exchangeMode.ts` exists (`EXCHANGE_MODES`, `DEFAULT_EXCHANGE_MODE = 'TESTNET'`, `isExchangeMode`).
- `src/infrastructure/config/.gitkeep` exists; no `env.ts`, no `.env.example`, no runtime dependencies (`zod`, `pino`) installed yet.
- `.gitignore` already excludes `.env*` while allowing `!.env.example`.

### Affected Areas
- `package.json`, `package-lock.json` — add runtime dependencies `zod` (v4) and `pino`
- `src/infrastructure/config/env.ts` + `env.test.ts` — fail-closed env schema and parser
- `src/infrastructure/logging/logger.ts` + `logger.test.ts` — Pino logger factory with mandatory `redact`
- `.env.example` — documented safe defaults (`EXCHANGE_MODE=TESTNET`, zero real secrets)

### Approaches

**Decisión 1 — Carga de `.env` local**
1. **Node 24 nativo (`--env-file-if-exists=.env`) + `parseEnv(rawEnv)` puro**
   - Pros: cero dependencia `dotenv`; `parseEnv` recibe un objeto plano inyectable → tests unitarios determinísticos sin mutar `process.env`.
   - Cons: scripts de arranque local pasan el flag `--env-file-if-exists=.env`.
   - Effort: Low
2. **`dotenv` importado en `env.ts`**
   - Pros: carga automática al importar.
   - Cons: efecto secundario al importar (mala práctica testeable) y dependencia innecesaria en Node 24.
   - Effort: Low

**Decisión 2 — Esquema discriminado `TESTNET` vs `LIVE` en Zod v4**
1. **Discriminated/refined schema con validación cruzada de invariantes**
   - `EXCHANGE_MODE` default `'TESTNET'`; cualquier valor no vacío distinto de `'TESTNET' | 'LIVE'` falla (nunca cae silenciosamente a default).
   - En `LIVE`: exige `MAX_CAPITAL_USD`, `MAX_POSITION_USD`, `MAX_DAILY_LOSS_PCT`, `API_BEARER_TOKEN` (min 32 chars), `BINANCE_API_KEY`, `BINANCE_API_SECRET`.
   - Invariantes en ambos modos: `MAX_CAPITAL_USD > 0`, `0 < MAX_POSITION_USD <= MAX_CAPITAL_USD`, `0 < MAX_DAILY_LOSS_PCT <= 100`, `500 <= HTTP_TIMEOUT_MS <= 3000`, `HOST` default `127.0.0.1`, URL de `TESTNET` no puede apuntar a `api.binance.com` ni `LIVE` a `testnet.binance.vision`.
   - Mensajes de error jamás imprimen el valor crudo de secretos.
   - Effort: Low

**Decisión 3 — Redacción de secretos en Pino**
- `fast-redact` en Pino es **case-sensitive**. Configurar paths explícitos y wildcards de 1 nivel (`apiKey`, `apiSecret`, `authorization`, `token`, `*.apiKey`, `*.apiSecret`, `*.authorization`, `*.token`) + headers HTTP y de Binance en ambas capitalizaciones (`req.headers.authorization`, `req.headers.Authorization`, `req.headers["x-mbx-apikey"]`, `req.headers["X-MBX-APIKEY"]`, y sus variantes `headers.*`), con `censor: '[REDACTED]'`.
- `createLogger(options, destination?)` acepta stream destino para testear en Vitest que ningún secreto aparece en el JSON emitido.

### Recommendation
`parseEnv(rawEnv)` puro con Zod v4 + Node 24 `--env-file-if-exists=.env` + `createLogger` con Pino `redact` case-aware y stream inyectable para pruebas reales de no-filtración.

### Risks
- **HIGH RISK** (toca techos de riesgo y secretos): un bug en `EXCHANGE_MODE` o `EXCHANGE_BASE_URL` podría enviar tráfico a `LIVE` por error; un path omitido en `redact` podría volcar `apiSecret` o `X-MBX-APIKEY` en disco.
- Zod v4 + `exactOptionalPropertyTypes`: usar tipos explícitos sin asignar `undefined` a propiedades opcionales.
- `npm install zod pino` requerirá ejecutarse fuera del sandbox (red).

### Ready for Proposal
Sí.
