# Proposal: Fail-Closed Environment Config & Redacted Logger

## Intent

`botardo` todavía no tiene validación de entorno ni logger seguro. Antes de tocar persistencia, exchange o API HTTP, el arranque debe ser **fail-closed**: default en `TESTNET`, bloqueo inmediato si falta o es inválido algún techo de riesgo o secreto en `LIVE`, y garantía verificada de que ningún secreto salga en logs.

## Scope

### In Scope
- Instalar runtime dependencies `zod` (v4) y `pino`
- `src/infrastructure/config/env.ts`: `parseEnv(rawEnv)` tipado e inmutable con default `EXCHANGE_MODE=TESTNET`, modo `LIVE` fail-fast (`MAX_CAPITAL_USD`, `MAX_POSITION_USD`, `MAX_DAILY_LOSS_PCT`, `API_BEARER_TOKEN`, `BINANCE_API_KEY`, `BINANCE_API_SECRET`), invariantes de riesgo/timeout/host/URL, y errores que jamás filtran valores secretos
- `src/infrastructure/logging/logger.ts`: `createLogger` con Pino + `redact` obligatorio (`apiKey`, `apiSecret`, `authorization`, `token`, `x-mbx-apikey` en variantes de casing y headers)
- `.env.example` documentado con defaults seguros (`TESTNET`) y cero secretos
- Suite TDD en Vitest cubriendo `env.ts` y pruebas de no-filtración en `logger.ts`

### Out of Scope
- Carga de secrets externos (Vault/KMS)
- Rotación o transporte de logs a archivos/SIEM (`pino-pretty` / transports externos)
- Fastify, SQLite o llamadas HTTP al exchange

## Capabilities

### New Capabilities
- `env-config`: validación fail-closed de configuración y techos de riesgo al arranque (`TESTNET` vs `LIVE`)
- `redacted-logging`: logging estructurado JSON con censura garantizada de credenciales y headers sensibles

### Modified Capabilities
- None

## Approach

Ver `exploration.md`. `parseEnv(rawEnv)` puro sobre Zod v4 reutilizando `src/domain/exchangeMode.ts` (infra → domain), sin dependencia `dotenv` (Node 24 soporta `--env-file-if-exists=.env`). `createLogger` sobre Pino con `redact` case-aware y stream inyectable para verificar por test que ningún secreto aparece serializado.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `package.json`, `package-lock.json` | Modified | Agregar `zod` y `pino` |
| `src/infrastructure/config/env.ts` + `.test.ts` | New | Parser fail-closed y tests |
| `src/infrastructure/logging/logger.ts` + `.test.ts` | New | Factory Pino con `redact` y tests |
| `.env.example` | New | Plantilla documentada sin secretos |

## Risks

**Risk Level: HIGH** *(toca techos de riesgo y manejo de secretos — regla de `openspec/config.yaml`)*.

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Envío accidental a `LIVE` por default o URL cruzada | Low | Default `TESTNET`, rechazo de valores inválidos, validación URL↔modo |
| Filtración de secretos en errores de Zod o logs Pino | Med | Formateador de error sin `input` crudo + tests de no-filtración en Pino (case-sensitive) |
| Fricción Zod v4 con `exactOptionalPropertyTypes` | Low | Tipos explícitos y validación con `npm run typecheck` |

## Rollback Plan

Revertir el commit de `env-config` (`git revert`) y remover `zod`/`pino` de `package.json`. Sin migraciones ni estado persistido.

## Dependencies

- Acceso a npm registry para instalar `zod` y `pino` (fuera del sandbox)

## Success Criteria

- [ ] `parseEnv({})` resuelve `EXCHANGE_MODE='TESTNET'`, `https://testnet.binance.vision`, `HOST='127.0.0.1'`, `HTTP_TIMEOUT_MS=3000`
- [ ] `parseEnv({ EXCHANGE_MODE: 'LIVE', ... })` falla si falta o es inválida cualquiera de las 6 variables obligatorias o si `MAX_POSITION_USD > MAX_CAPITAL_USD`
- [ ] Ningún error de `parseEnv` ni log de `createLogger` contiene valores de `apiKey`, `apiSecret`, `authorization`, `token` ni `X-MBX-APIKEY`
- [ ] `typecheck`, `lint`, `format:check` y `test:coverage` pasan en verde
