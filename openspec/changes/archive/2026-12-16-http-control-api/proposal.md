# Proposal: Hardened HTTP Control API & 24/7 Runtime Lifecycle (`http-control-api`)

**Risk Level**: HIGH (external HTTP surface, Bearer authentication, kill-switch & reactivation control, graceful shutdown)
**Artifact Store**: `hybrid` (`openspec/` + Engram)

## Intent

Expose a hardened, fail-closed Fastify v5 HTTP control plane (`GET /health`, `GET /v1/bot/status`, `POST /v1/bot/kill-switch`, `POST /v1/bot/reactivate`, `POST /v1/bot/reconcile`), constant-time Bearer authentication, idempotent graceful shutdown (`SIGTERM`/`SIGINT`), and the composition root (`src/main.ts`) that reconciles pending orders on startup before accepting requests.

## Scope

### In Scope
1. Dependencies: `fastify` (v5), `@fastify/helmet`, `@fastify/cors`, `@fastify/rate-limit`.
2. `src/infrastructure/http/bearerAuth.ts`: constant-time Bearer auth (`SHA-256` + `timingSafeEqual`) with fail-closed `503` when token is unconfigured.
3. `src/infrastructure/http/server.ts`: Fastify v5 server with Helmet, fail-closed CORS, rate limiting, Zod v4 payload validation, secret-free error handling, and control endpoints wired to `botControlUseCases` and `reconcilePendingOrders`.
4. `src/infrastructure/runtime/lifecycle.ts`: idempotent `SIGTERM`/`SIGINT` graceful shutdown closing HTTP server and SQLite handle cleanly.
5. `src/main.ts`: composition root wiring `loadEnv` → `createLogger` → `openDatabase` → `SqliteBotRepository` → `ExchangePort` (Binance or Shadow fallback) → startup `reconcilePendingOrders` → `createHttpControlServer` → `registerGracefulShutdown`.

### Out of Scope
- Strategy signal ingestion endpoints or WebSocket market data streams (separate future change).
- TLS termination (handled by reverse proxy in deployment).

## Affected Capabilities (New Specs)
- `http-control-api`
- `runtime-lifecycle`
