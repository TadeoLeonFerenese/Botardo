# Proposal: Project Bootstrap

## Intent

El repo no tiene tooling. Strict TDD, typecheck y lint están declarados en AGENT.md pero no se pueden ejecutar. Sin esta base, ningún change posterior (riesgo, órdenes, exchange) puede cumplir las reglas de calidad ni de seguridad.

## Scope

### In Scope
- `git init` + `.gitignore` (`.env*` salvo `.env.example`, `data/`, `*.db`, `node_modules/`, `dist/`, `coverage/`)
- `package.json` ESM, `engines.node >=24`, scripts: `typecheck`, `lint`, `format`, `format:check`, `test`, `test:coverage`
- `tsconfig.json` estricto (`noEmit: true`, AGENT.md + `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noImplicitOverride`, `noPropertyAccessFromIndexSignature`, `module: nodenext`) + `tsconfig.build.json` (`rewriteRelativeImportExtensions`, `outDir: dist`) para emitir JS puro en producción 24/7
- Vitest + coverage-v8 con threshold 100% en `src/domain/**`
- ESLint flat + typescript-eslint `strictTypeChecked` + Prettier; guardrails de pureza en `src/domain/**`
- Esqueleto hexagonal + smoke test de dominio (primer ciclo RED→GREEN)
- `.nvmrc`, `.editorconfig`

### Out of Scope
- Dependencias de runtime (Fastify, Zod, drizzle, Pino, ws)
- `src/infrastructure/config/env.ts` y `.env.example` → change `env-config`
- CI, git hooks, Docker

## Capabilities

### New Capabilities
- `dev-tooling`: quality gates ejecutables (typecheck, lint, format, test, coverage) y sus umbrales
- `repo-hygiene`: exclusión de secretos/datos del repo y guardrails de arquitectura (pureza de domain)

### Modified Capabilities
- None

## Approach

Ver `exploration.md`. En desarrollo: Node 24 nativo (sin `tsx`) y validación vía `tsc --noEmit`. En producción 24/7: `tsconfig.build.json` emite JS ESM puro (`dist/`) para correr en V8 sin type-stripping en caliente ni dependencia de versión menor de Node (en `24.7.0` strip-types sigue siendo experimental). Lint type-aware sobre `tsc` (`strictTypeChecked`) porque no silencia tipos complejos y detecta promesas sin `await`. `no-restricted-imports`/`no-restricted-properties` vuelven verificable la pureza de `src/domain`.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `package.json`, `package-lock.json` | New | Scripts y devDependencies |
| `tsconfig.json`, `tsconfig.build.json` | New | Compilador estricto (dev typecheck + prod JS emit) |
| `vitest.config.ts` | New | Runner + thresholds |
| `eslint.config.js`, `.prettierrc.json`, `.prettierignore` | New | Calidad |
| `.gitignore`, `.nvmrc`, `.editorconfig` | New | Higiene |
| `src/domain/`, `src/application/`, `src/infrastructure/` | New | Esqueleto |
| `openspec/config.yaml` | Modified | `testing.status` → installed |

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Versiones incompatibles (sin red para verificar ahora) | Med | Resolver en apply, commitear lockfile |
| Flags estrictos chocan con tipos de libs futuras | Med | Evaluar por change; nunca relajar `strict` global |
| Guardrails de lint demasiado agresivos | Low | Lista explícita de imports permitidos |
| Commit accidental de `.env` | Low | `.gitignore` antes del primer commit |

Risk level: **Low** (no toca órdenes, riesgo ni secretos).

## Rollback Plan

Solo archivos nuevos. Revertir = `git revert` del commit de bootstrap o borrar los archivos listados. Sin estado externo ni datos.

## Dependencies

- Acceso a npm registry para `npm install` (fuera del sandbox)

## Success Criteria

- [ ] `npm run typecheck`, `npm run lint`, `npm run format:check` y `npx vitest run` pasan en limpio
- [ ] `npm run test:coverage` falla si `src/domain/**` baja de 100%
- [ ] Importar `fastify` o leer `process.env` desde `src/domain` produce error de lint
- [ ] `git status` no muestra `.env` ni `data/`
