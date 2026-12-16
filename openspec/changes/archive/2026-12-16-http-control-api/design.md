# Design: Hardened HTTP Control API & 24/7 Runtime Lifecycle

## Module 1: `src/infrastructure/http/bearerAuth.ts`
- `verifyBearerToken(authorizationHeader: string | undefined, expectedToken: string | undefined): BearerAuthResult`
  - Returns `'NOT_CONFIGURED'` if `expectedToken === undefined || expectedToken.trim().length === 0`.
  - Extracts `Bearer <token>` (case-insensitive `Bearer` prefix, non-empty token).
  - Hashes both with `createHash('sha256')` and compares with `timingSafeEqual`.
  - Returns `'AUTHORIZED'` or `'UNAUTHORIZED'`.

## Module 2: `src/infrastructure/http/server.ts`
- `createHttpControlServer(deps: HttpControlServerDeps): Promise<FastifyInstance>`
  - Registers `@fastify/helmet`, `@fastify/cors` (`origin: deps.corsOrigins ?? false`), `@fastify/rate-limit` (`max: deps.rateLimitMax ?? 60`, `timeWindow: deps.rateLimitWindowMs ?? 60_000`).
  - `GET /health` → reads `repository.getBotRiskState()` → `200 { status: 'ok', mode, riskState }`.
  - Scoped `/v1` plugin with `onRequest` hook calling `verifyBearerToken`:
    - `GET /v1/bot/status` → `200 { mode, riskState, pendingOrdersCount }`.
    - `POST /v1/bot/kill-switch` → Zod v4 body `{ actor, reason }` → `triggerKillSwitch`.
    - `POST /v1/bot/reactivate` → Zod v4 body `{ actor, confirmation }` → `reactivateBot`.
    - `POST /v1/bot/reconcile` → `reconcilePendingOrders`.
  - Error handler maps unexpected errors to `500 { error: 'INTERNAL_ERROR' }` without leaking stack/secrets.

## Module 3: `src/infrastructure/runtime/lifecycle.ts`
- `registerGracefulShutdown({ closeServer, closeDatabase, logger, onExit, signalTarget })`:
  - Tracks `isShuttingDown` boolean; attaches `SIGTERM` & `SIGINT` listeners; returns `unregister()`.

## Module 4: `src/main.ts`
- `startBot(rawEnv = process.env)` wires `loadEnv` → `createLogger` → `openDatabase` → `createSqliteBotRepository` → `ExchangePort` (Binance if keys present, else `ShadowExchangeAdapter` in `TESTNET`) → `reconcilePendingOrders` → `createHttpControlServer` → `server.listen({ host, port })` → `registerGracefulShutdown`.
