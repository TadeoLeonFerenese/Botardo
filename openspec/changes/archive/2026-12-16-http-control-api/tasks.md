# Tasks: Hardened HTTP Control API & 24/7 Runtime Lifecycle (`http-control-api`)

**Mode**: Strict TDD (Red → Green → Refactor).

## Phase 1: Dependencies & Constant-Time Bearer Auth
- [x] 1.1 Install `fastify`, `@fastify/helmet`, `@fastify/cors`, `@fastify/rate-limit`.
- [x] 1.2 [RED/GREEN] Create `src/infrastructure/http/bearerAuth.test.ts` and implement `src/infrastructure/http/bearerAuth.ts`.

## Phase 2: Hardened Fastify v5 Control Server
- [x] 2.1 [RED] Create `src/infrastructure/http/server.test.ts` using `server.inject` + `:memory:` SQLite covering auth (`401`/`503`), `GET /health` + Helmet + rate-limit `429`, `GET /v1/bot/status`, `POST /v1/bot/kill-switch`, `POST /v1/bot/reactivate` (blank `400` + valid `200`), and `POST /v1/bot/reconcile`.
- [x] 2.2 [GREEN] Implement `src/infrastructure/http/server.ts`.

## Phase 3: Graceful Shutdown & Composition Root
- [x] 3.1 [RED/GREEN] Create `src/infrastructure/runtime/lifecycle.test.ts` and implement `src/infrastructure/runtime/lifecycle.ts` (idempotent `SIGTERM`/`SIGINT` cleanup + error exit code `1`).
- [x] 3.2 Implement `src/main.ts` composition root with startup reconciliation before HTTP listen.

## Phase 4: Full Verification Gate
- [x] 4.1 Run `npm run typecheck`, `npx tsc -p tsconfig.build.json --noEmit`, `npm run lint`, `npm run format:check`, and `npm run test:coverage`.
