# Design: Project Bootstrap

## Technical Approach

Bootstrap minimal, battle-tested tooling for `botardo` satisfying `dev-tooling` and `repo-hygiene` specs: Node 24 ESM + strict TypeScript (`noEmit` in dev, pure JS `dist/` via `tsconfig.build.json` in 24/7 prod), ESLint flat with `typescript-eslint` `strictTypeChecked` + domain-purity rules, Prettier, and Vitest with 100% coverage threshold on `src/domain/**`. Zero runtime dependencies added here.

## Architecture Decisions

| Topic | Options | Tradeoff | Decision |
|---|---|---|---|
| Linter / Formatter | ESLint + `typescript-eslint` `strictTypeChecked` + Prettier vs Biome v2 | Biome is faster (Rust) and has `noFloatingPromises`, but uses partial inference that silently skips complex types and keeps rules in `nursery`. ESLint uses official `tsc` API (~2–3s on backend). | **ESLint + `typescript-eslint` + Prettier** |
| TS Execution | Pure strip-types vs `tsx` vs Hybrid (Node 24 dev + `tsc` JS prod) | Local Node `24.7.0` marks strip-types Experimental (stable in `24.12.0`). `tsx` adds esbuild at runtime. Pure JS (`dist/*.js`) runs directly on V8 with zero runtime parser. | **Hybrid: Node 24 dev + `tsconfig.build.json` prod** |
| Domain Purity | Convention in docs vs ESLint rules | Docs get violated under pressure; lint fails CI/local automatically. | **ESLint `no-restricted-imports/properties/globals`** |
| Smoke Module | Dummy `add()` vs `src/domain/exchangeMode.ts` | `exchangeMode` (`'TESTNET' \| 'LIVE'`, default `'TESTNET'`) validates branches, `as const` erasable syntax, and anchors AGENT.md Rule 1. | **`src/domain/exchangeMode.ts`** |

## Flow: Dev Gates vs Production Emit

```
  src/**/*.ts ──┬──► npm run typecheck      (tsc --noEmit, strict + erasable)
                ├──► npm run lint           (eslint --max-warnings=0, tsc projectService + domain guardrails)
                ├──► npm run format:check   (prettier --check)
                ├──► npm run test:coverage  (vitest + v8, 100% on src/domain/**)
                └──► [deploy only] npm run build (tsconfig.build.json ─► dist/**/*.js pure ESM)
```

## File Changes

| File | Action | Description |
|---|---|---|
| `.gitignore`, `.nvmrc`, `.editorconfig` | Create | Exclude `.env*` (keep `!.env.example`), `data/`, `*.db`, `dist/`, `coverage/`; pin Node 24 |
| `package.json` | Create | `"type": "module"`, `engines.node >=24.0.0`, scripts, tooling devDependencies only |
| `tsconfig.json` | Create | Strict dev/typecheck config (`noEmit: true`, `allowImportingTsExtensions: true`) |
| `tsconfig.build.json` | Create | Extends `tsconfig.json`; `noEmit: false`, `allowImportingTsExtensions: false`, `rewriteRelativeImportExtensions: true`, `outDir: dist`, excludes tests |
| `vitest.config.ts` | Create | Node env, v8 coverage, 100% glob threshold on `src/domain/**/*.ts` |
| `eslint.config.js` | Create | Flat config: `strictTypeChecked` + `stylisticTypeChecked`, `disableTypeChecked` on `*.js`, domain purity rules, `eslint-config-prettier` |
| `.prettierrc.json`, `.prettierignore` | Create | Deterministic formatting; ignore `dist/`, `coverage/`, `openspec/`, `.atl/` |
| `src/domain/exchangeMode.ts` + `.test.ts` | Create | Pure domain smoke module (`EXCHANGE_MODES`, `DEFAULT_EXCHANGE_MODE`, `isExchangeMode`) |
| `src/{domain,application,infrastructure}/**/.gitkeep` | Create | Hexagonal skeleton (`risk`, `orders`, `copy`, `ports`, `config`, `db`, `exchanges`, `http`, `alerts`) |
| `openspec/config.yaml` | Modify | Update `testing.status` to `installed` after verification |

## Interfaces / Contracts

Key non-obvious compiler split (avoids `TS5096` when emitting):

```json
// tsconfig.build.json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "noEmit": false,
    "allowImportingTsExtensions": false,
    "rewriteRelativeImportExtensions": true,
    "rootDir": "src",
    "outDir": "dist",
    "sourceMap": true
  },
  "include": ["src"],
  "exclude": ["src/**/*.test.ts", "src/**/*.spec.ts"]
}
```

Domain purity block (`eslint.config.js` on `src/domain/**/*.ts`):
- `no-restricted-imports`: deny `node:*`, `fastify`, `@fastify/*`, `drizzle-orm`, `@libsql/*`, `ws`, `pino`, `undici`, and any path matching `**/infrastructure/**` or `**/application/**`.
- `no-restricted-properties`: deny `process.env`.
- `no-restricted-globals`: deny `fetch`, `WebSocket`.

## Testing Strategy

| Layer | What to Test | Approach |
|---|---|---|
| Unit (TDD) | `exchangeMode` defaults (`TESTNET`), valid modes, invalid inputs | Vitest RED → GREEN → REFACTOR; verify 100% lines/branches/funcs/stmts |
| Negative Gate Checks | Coverage <100%, floating promise, `process.env` / `fastify` in `src/domain`, `.gitignore` on `.env` & `.env.example` | Temporary fault injection / `git check-ignore` during verification, then clean up |

## Migration / Rollout

No migration required (greenfield repository). Initialize Git before staging any files.

## Open Questions

None. Package versions resolve cleanly during `npm install` (outside sandbox).
