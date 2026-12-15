# Skill Registry — botardo

Generated: 2026-12-15 by sdd-init

## User Skills (trigger table)

| Skill | Trigger | Path |
|-------|---------|------|
| worker-engineer | Implementar código, crear componentes o refactorizar siguiendo specs (TDD estricto) | ~/.gemini/config/skills/worker-engineer/SKILL.md |
| strict-judge | Antes de cerrar una tarea: tsc --noEmit, lint 0 warnings, 100% tests | ~/.gemini/config/skills/strict-judge/SKILL.md |
| spec-architect | Planificar features, specs Gherkin, contratos TypeScript/Zod | ~/.gemini/config/skills/spec-architect/SKILL.md |
| judgment-day | "judgment day", review adversarial, dual review | ~/.gemini/config/skills/judgment-day/SKILL.md |
| branch-pr | Crear PR / preparar cambios para review | ~/.gemini/config/skills/branch-pr/SKILL.md |
| issue-creation | Crear issue de GitHub, bug report, feature request | ~/.gemini/config/skills/issue-creation/SKILL.md |
| skill-creator | Crear nuevas skills de agente | ~/.gemini/config/skills/skill-creator/SKILL.md |
| go-testing | Tests en Go / Bubbletea (NO aplica a este proyecto) | ~/.gemini/config/skills/go-testing/SKILL.md |

## Project Conventions

| File | Notes |
|------|-------|
| AGENT.md | Contexto del proyecto: seguridad fail-closed, stack, hexagonal, reglas de desarrollo |

## Compact Rules

### botardo (from AGENT.md)
- `EXCHANGE_MODE` default `TESTNET`; `LIVE` exige `MAX_CAPITAL_USD`, `MAX_POSITION_USD`, `MAX_DAILY_LOSS_PCT`, `API_BEARER_TOKEN` o fail-fast al arrancar.
- Solo Spot (fase 1). Cero apalancamiento/Futuros. API keys sin permiso `withdraw`.
- Toda orden: `clientOrderId` determinístico persistido en SQLite ANTES del HTTP al exchange.
- Circuit breaker: stop-loss por posición, `MAX_DAILY_LOSS_PCT` → `HALTED_DAILY_LOSS` (reactivación manual); `POST /v1/bot/kill-switch` + `audit_events`.
- HTTP timeout 3s, validación Zod de toda respuesta del exchange, rechazo de outliers >4σ.
- Cero secretos en repo/logs: `.env` en `.gitignore`, `.env.example`, Pino `redact` (`apiKey`, `apiSecret`, `authorization`, `token`).
- TS estricto: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, ESM. Node 24.
- Hexagonal: `src/domain` puro (sin red/DB/`process.env`) con 100% cobertura; `src/application` casos de uso; `src/infrastructure` adapters.
- Exchange adapter: `fetch` + `node:crypto` HMAC-SHA256 + `ws` + Zod. PROHIBIDO SDKs de terceros para firmar.
- No `npm run build` salvo pedido explícito. Validar con `npm run typecheck`, `npm run lint`, `npm run format:check`, `npx vitest run`.
- Conventional commits. Cero atribución IA.

### worker-engineer
- TDD estricto: RED → GREEN → REFACTOR. Implementación atómica.

### strict-judge
- Gate final: typecheck limpio, lint 0 warnings, 100% tests pasando.
