# Tasks: Project Bootstrap

## Phase 1: Repository Hygiene & Runtime Pins

- [x] 1.1 Initialize Git repository (`git init`) on branch `main`
- [x] 1.2 Create `.gitignore` excluding `.env*` (except `!.env.example`), `data/`, `*.db`, `*.db-wal`, `*.db-shm`, `node_modules/`, `dist/`, `coverage/`
- [x] 1.3 Create `.nvmrc` (`24`) and `.editorconfig` (LF, 2-space indent, UTF-8, final newline)
- [x] 1.4 Create Hexagonal directory skeleton via `.gitkeep` in `src/domain/{risk,orders,copy,ports}`, `src/application`, and `src/infrastructure/{config,db,exchanges,http,alerts}`

## Phase 2: Package, Compiler & Quality Tooling

- [x] 2.1 Create `package.json` (`"type": "module"`, `engines.node >=24.0.0`, scripts: `typecheck`, `lint`, `format`, `format:check`, `test`, `test:watch`, `test:coverage`, `build`)
- [x] 2.2 Install tooling devDependencies (`typescript`, `@types/node`, `vitest`, `@vitest/coverage-v8`, `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-config-prettier`, `prettier`) outside sandbox so `package-lock.json` is generated
- [x] 2.3 Create `tsconfig.json` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noPropertyAccessFromIndexSignature`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `noEmit: true`, `module: NodeNext`)
- [x] 2.4 Create `tsconfig.build.json` extending `tsconfig.json` (`noEmit: false`, `allowImportingTsExtensions: false`, `rewriteRelativeImportExtensions: true`, `rootDir: src`, `outDir: dist`, excluding `**/*.test.ts`)
- [x] 2.5 Create `vitest.config.ts` with `node` env, `v8` coverage, and 100% thresholds (lines/branches/functions/statements) on `src/domain/**/*.ts`
- [x] 2.6 Create `eslint.config.js` with `strictTypeChecked` + `stylisticTypeChecked`, `projectService`, `disableTypeChecked` on `*.js`, `switch-exhaustiveness-check`, domain purity rules (`src/domain/**/*.ts`), and `eslint-config-prettier`
- [x] 2.7 Create `.prettierrc.json` and `.prettierignore` (ignoring `dist/`, `coverage/`, `openspec/`, `.atl/`, `package-lock.json`)

## Phase 3: Domain Smoke Module (Strict TDD)

- [x] 3.1 [RED] Create `src/domain/exchangeMode.test.ts` covering `DEFAULT_EXCHANGE_MODE === 'TESTNET'`, valid modes (`TESTNET`, `LIVE`), and invalid inputs (`''`, `'testnet'`, `'FUTURES'`); confirm `npx vitest run` fails
- [x] 3.2 [GREEN] Create `src/domain/exchangeMode.ts` using `as const` union (erasable syntax) and `isExchangeMode(value: string)` type predicate; confirm `npx vitest run` passes
- [x] 3.3 [REFACTOR] Run `npm run format:check`, `npm run typecheck`, `npm run lint`, and `npm run test:coverage` (100% on `src/domain/**`)

## Phase 4: Spec Gate Verification & Metadata Update

- [x] 4.1 Verify `repo-hygiene`: `git check-ignore` matches `.env`, `.env.local`, `data/bot.db`, `dist/`, `coverage/` and does NOT match `.env.example`
- [x] 4.2 Verify `repo-hygiene` & `dev-tooling` negative checks (via temporary check, then clean up): `process.env` or `fastify` import in `src/domain/**` fails `npm run lint`; floating promise fails `npm run lint`; uncovered branch in `src/domain/**` fails `npm run test:coverage`
- [x] 4.3 Update `openspec/config.yaml` (`testing.status: "installed"`) and refresh `sdd/botardo/testing-capabilities` in Engram
