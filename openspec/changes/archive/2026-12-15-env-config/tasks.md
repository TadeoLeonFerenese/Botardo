# Tasks: Fail-Closed Environment Config & Redacted Logger

## Phase 1: Dependencies & Safe Template

- [x] 1.1 Install runtime dependencies `zod` and `pino` via `npm install zod pino` (outside sandbox) and verify `package.json` + `package-lock.json`
- [x] 1.2 Create `.env.example` at repository root documenting all variables with `EXCHANGE_MODE=TESTNET`, conservative risk ceiling comments, and zero real secrets

## Phase 2: Redacted Logger (`src/infrastructure/logging/logger.ts`) — Strict TDD

- [x] 2.1 [RED] Create `src/infrastructure/logging/logger.test.ts` testing level filtering (`warn` drops `info`), top-level & nested redaction (`apiKey`, `apiSecret`, `authorization`, `token`, `exchange.apiSecret`), case-sensitive header redaction (`req.headers.authorization`, `req.headers.Authorization`, `headers['x-mbx-apikey']`, `headers['X-MBX-APIKEY']`), and preservation of `mode`/`symbol`/`clientOrderId`; confirm `npx vitest run src/infrastructure/logging/logger.test.ts` fails
- [x] 2.2 [GREEN] Create `src/infrastructure/logging/logger.ts` exporting `LOG_LEVELS`, `LogLevel`, `REDACTED_PATHS`, `REDACT_CENSOR`, and `createLogger(options, destination?)` on Pino; confirm `logger.test.ts` passes
- [x] 2.3 [REFACTOR] Clean up types/helpers in `logger.ts` ensuring zero warnings under `npm run typecheck` and `npm run lint`

## Phase 3: Fail-Closed Env Parser (`src/infrastructure/config/env.ts`) — Strict TDD

- [x] 3.1 [RED] Create `src/infrastructure/config/env.test.ts` covering: `{}` → safe `TESTNET` defaults; invalid `EXCHANGE_MODE` (`live`, `PROD`, `FUTURES`) fails fast; valid `LIVE` succeeds with `https://api.binance.com`; missing/whitespace-only for each of the 6 required `LIVE` vars or `API_BEARER_TOKEN` < 32 chars fails fast; risk/transport invariants (`MAX_CAPITAL_USD <= 0`, `MAX_POSITION_USD > MAX_CAPITAL_USD`, `MAX_DAILY_LOSS_PCT <= 0` or `> 100`, `HTTP_TIMEOUT_MS < 500` or `> 3000`, invalid `PORT`, HTTP non-HTTPS URL, cross-env URL mismatch); secret-safe error messages (raw token/keys never leaked); `.env.example` parses cleanly via `parseEnv`; confirm `npx vitest run src/infrastructure/config/env.test.ts` fails
- [x] 3.2 [GREEN] Create `src/infrastructure/config/env.ts` exporting `parseEnv`, `EnvConfigError`, `AppEnv`, `TestnetEnv`, `LiveEnv`, `DEFAULT_TESTNET_BASE_URL`, `DEFAULT_LIVE_BASE_URL` reusing `src/domain/exchangeMode.ts` and `LOG_LEVELS` from `logger.ts`; confirm `env.test.ts` passes
- [x] 3.3 [REFACTOR] Verify blank-string handling, `Object.freeze`, and strict `exactOptionalPropertyTypes` cleanliness; confirm all tests stay green

## Phase 4: Full Verification Gates

- [x] 4.1 Run `npm run typecheck`, `npx tsc -p tsconfig.build.json --noEmit`, `npm run lint`, `npm run format:check`, and `npm run test:coverage` (100% on `src/domain/**` + full green suite)
- [x] 4.2 Verify `src/domain/**` remains untouched and pure, and `.env.example` is NOT ignored by Git (`git check-ignore -q .env.example` exits 1)
