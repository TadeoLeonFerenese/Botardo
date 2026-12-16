# Exploration: http-control-api

## Current Codebase State

- `src/infrastructure/config/env.ts` already parses `HOST` (default `127.0.0.1`), `PORT` (default `3001`), `DATABASE_URL`, `LOG_LEVEL`, `EXCHANGE_MODE` (`TESTNET` default), `API_BEARER_TOKEN` (required >=32 chars in `LIVE`, optional in `TESTNET`), and Binance credentials.
- `src/infrastructure/logging/logger.ts` provides case-aware redacted Pino logger (`createLogger`).
- `src/application/botControlUseCases.ts` exposes `triggerKillSwitch` and `reactivateBot`.
- `src/application/reconcilePendingOrders.ts` exposes startup/on-demand pending order reconciliation.
- `src/infrastructure/db/client.ts` + `sqliteBotRepository.ts` provide durable WAL SQLite persistence.
- `src/infrastructure/exchanges/{binanceSpotAdapter,shadowExchangeAdapter}.ts` both implement `ExchangePort`.
- Missing pieces for a production 24/7 daemon:
  1. Hardened HTTP control plane (`Fastify v5` + `@fastify/helmet` + `@fastify/cors` + `@fastify/rate-limit` + constant-time Bearer auth).
  2. Idempotent graceful shutdown (`SIGTERM`/`SIGINT`) closing HTTP server and SQLite cleanly.
  3. Composition root (`src/main.ts`) wiring env → logger → SQLite → exchange adapter → startup reconciliation → HTTP server → graceful shutdown.

## Architectural Decisions

1. **Constant-Time Fail-Closed Auth (`src/infrastructure/http/bearerAuth.ts`)**:
   - SHA-256 hash both expected and provided tokens before `node:crypto` `timingSafeEqual` (eliminates length-oracle timing leaks).
   - If `apiBearerToken` is undefined/empty, ALL `/v1/*` routes fail closed with `503 AUTH_NOT_CONFIGURED` (never open unauthenticated control endpoints).
   - Missing/invalid `Authorization: Bearer <token>` returns `401 UNAUTHORIZED`.
2. **Fastify v5 Hardened Control Server (`src/infrastructure/http/server.ts`)**:
   - `@fastify/helmet` enabled by default.
   - `@fastify/cors` defaults to `origin: false` (fail-closed) unless explicit origins are provided.
   - `@fastify/rate-limit` enabled with configurable `max` and `timeWindow`.
   - Strict Zod v4 body validation on `POST /v1/bot/kill-switch` and `POST /v1/bot/reactivate`.
   - Centralized error handler returning generic `500 INTERNAL_ERROR` (never leaks stack traces or secrets).
   - Fully testable via `server.inject(...)` without binding OS sockets.
3. **Graceful Shutdown & Composition Root (`src/infrastructure/runtime/lifecycle.ts`, `src/main.ts`)**:
   - Re-entrancy guard prevents double-close on repeated signals.
   - Startup executes `reconcilePendingOrders` BEFORE `server.listen(...)` so pending crash orders are reconciled prior to serving traffic.
   - `TESTNET` without Binance keys safely falls back to `ShadowExchangeAdapter` (paper mode).
