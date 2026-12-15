## Exploration: project-bootstrap

### Current State
- Repo greenfield: solo `AGENT.md`, `openspec/` y `.atl/`. Sin `package.json`, sin `src/`, sin `git init`.
- Entorno: Node v24.7.0, npm 11.6.2, Windows.
- AGENT.md fija: TS estricto (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, ESM), Vitest + coverage-v8 con 100% en `src/domain/**`, scripts `typecheck`, `lint`, `format:check`, prohibido `build` salvo pedido, `.env` en `.gitignore`.
- Strict TDD declarado pero NO ejecutable hasta que exista el runner.

### Affected Areas
- `package.json` — nuevo: scripts, `engines`, `type: module`, devDependencies
- `tsconfig.json` — nuevo: flags estrictos de AGENT.md + extras
- `vitest.config.ts` — nuevo: thresholds por glob (100% `src/domain/**`)
- `eslint.config.js`, `.prettierrc.json`, `.prettierignore` — nuevos
- `.gitignore`, `.nvmrc`, `.editorconfig` — nuevos
- `src/domain|application|infrastructure/` — esqueleto hexagonal
- `openspec/config.yaml` — actualizar `testing.status` al cerrar

### Approaches

**Decisión 1 — Lint/format**
1. **ESLint (flat) + typescript-eslint `strictTypeChecked` + Prettier**
   - Pros: usa el TypeScript Compiler API oficial (`tsc`), no una inferencia aproximada; cobertura total de reglas críticas (`no-floating-promises`, `no-misused-promises`, `no-unsafe-*`, `switch-exhaustiveness-check`, `strict-boolean-expressions`) sin silencios en genéricos complejos; `no-restricted-imports` y `no-restricted-properties` para blindar `src/domain`. Máxima madurez y estabilidad.
   - Cons: más lento que Biome (en un backend chico/mediano son ~2-3s), más devDependencies.
   - Effort: Low
2. **Biome v2**
   - Pros: un solo binario Rust, milisegundos; ya incorporó inferencia de tipos con `noFloatingPromises` y `useAwaitThenable`.
   - Cons: motor de inferencia propio (no `tsc`), varias reglas type-aware siguen en `nursery`, y los tipos que no logra inferir los ignora en silencio. Inaceptable como único gate en código que opera dinero.
   - Effort: Low

**Decisión 2 — Ejecución de TS (dev vs producción 24/7)**
1. **Híbrido estable: Node 24 nativo en dev + `tsc` a JS puro (`dist/`) en producción (`tsconfig.build.json`)**
   - Pros: en dev, cero `tsx`/`ts-node` (Node 24 ejecuta `.ts` nativamente); en producción 24/7, `node dist/index.js` ejecuta JavaScript ESM puro en V8 sin parser WASM de type-stripping en caliente ni dependencia de versión menor (verificado: en Node `24.7.0` local, strip-types sigue siendo `Experimental`; recién en `24.12.0` llegó a Stability Index 2). Con `erasableSyntaxOnly` + `verbatimModuleSyntax` + `rewriteRelativeImportExtensions` (TS 5.8+), el mismo código `.ts` corre directo en dev y compila limpio a `.js` para prod.
   - Cons: prohíbe `enum`, `namespace` y parameter properties (sano: uniones literales + `as const`); requiere mantener `tsconfig.build.json` además de `tsconfig.json`.
   - Effort: Low
2. **Solo type stripping nativo en producción**
   - Pros: sin paso de build nunca.
   - Cons: en `24.7.0` es experimental (obliga a subir a `>=24.12.0`); agrega parser WASM (amaro/SWC) al arranque del proceso 24/7.
   - Effort: Low
3. **tsx**
   - Pros: tolera toda la sintaxis TS.
   - Cons: dependencia externa (esbuild) en runtime, diverge del Node real.
   - Effort: Low

**Decisión 3 — Alcance de dependencias**
1. **Solo devDependencies de tooling** (fastify/drizzle/zod/pino llegan en sus propios changes)
   - Pros: cero deps sin uso, cambios atómicos, auditoría más simple.
   - Cons: más changes posteriores.
2. **Instalar todo el stack ya** — rechazado: deps muertas y sin tests que las cubran.

**Decisión 4 — Blindaje de capa domain**
- `no-restricted-imports` en `src/domain/**` contra `node:*` (salvo puros), `fastify`, `drizzle-orm`, `@libsql/*`, `ws`, y `no-restricted-globals`/`no-restricted-properties` contra `process.env`. Hace que la regla hexagonal de AGENT.md sea verificable por máquina, no por buena voluntad.

### Recommendation
ESLint + `typescript-eslint` (`strictTypeChecked`) + Prettier; ejecución híbrida estable (Node 24 nativo en dev con `erasableSyntaxOnly` + `tsconfig.build.json` para emitir JS ESM puro a `dist/` en producción 24/7, sin ejecutar `build` durante desarrollo normal); solo deps de tooling; guardrails de dominio vía lint; smoke test en `src/domain` que pruebe el pipeline completo (test + coverage 100%). Diferir: `.env.example`/`env.ts` (change `env-config`), aritmética decimal/entera (primer change de dominio), CI y git hooks.

### Risks
- Sin red en el sandbox: versiones exactas se resuelven en apply (`npm install` fuera de sandbox). No fijar majors a ciegas.
- `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` pueden chocar con tipos de libs futuras (Fastify/drizzle) — se evalúa en cada change.
- Threshold 100% con `src/domain` casi vacío pasa trivialmente; el valor real aparece con el primer módulo de dominio.

### Ready for Proposal
Sí.
