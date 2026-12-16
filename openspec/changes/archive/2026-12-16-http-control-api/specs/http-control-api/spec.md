# http-control-api Specification

## Purpose

Defines the hardened Fastify v5 HTTP control plane (`src/infrastructure/http/server.ts`) and constant-time Bearer authentication (`src/infrastructure/http/bearerAuth.ts`).

## Requirements

### Requirement: Constant-Time Fail-Closed Bearer Authentication

All `/v1/*` routes MUST verify the `Authorization: Bearer <token>` header using constant-time comparison (`SHA-256` digest + `node:crypto` `timingSafeEqual`). If `apiBearerToken` is unconfigured/empty, `/v1/*` routes MUST fail closed with `503` (`{ error: 'AUTH_NOT_CONFIGURED' }`). Missing, malformed, or wrong tokens MUST return `401` (`{ error: 'UNAUTHORIZED' }`).

#### Scenario: Protected routes fail closed on missing token, invalid token, and unconfigured auth

- GIVEN a server configured with a 32+ char `apiBearerToken` vs a server with no `apiBearerToken`
- WHEN `GET /v1/bot/status` is requested without header, with wrong token, and against the unconfigured server
- THEN missing/wrong token SHALL return `401` and the unconfigured server SHALL return `503`

### Requirement: Public Healthcheck and Security Headers

`GET /health` MUST be accessible without authentication, return `200` with `{ status: 'ok', mode, riskState }`, include `@fastify/helmet` security headers, and enforce `@fastify/rate-limit` on excessive requests (`429`).

#### Scenario: Healthcheck returns status with Helmet headers and rate limiter triggers 429

- GIVEN a server with `rateLimitMax: 2`
- WHEN `GET /health` is called 3 times
- THEN the first two responses SHALL return `200` with `x-content-type-options: nosniff` and the third SHALL return `429`

### Requirement: Authenticated Kill-Switch, Reactivation, and Reconciliation Endpoints

- `POST /v1/bot/kill-switch` MUST validate `{ actor, reason }` (non-empty strings, else `400`), call `triggerKillSwitch`, and return `200 { ok: true, riskState: 'HALTED_KILL_SWITCH' }`.
- `POST /v1/bot/reactivate` MUST validate `{ actor, confirmation }`, call `reactivateBot`, and return `200 { ok: true, riskState: 'ACTIVE' }` on valid confirmation or `400 { ok: false, reason }` on blank confirmation.
- `POST /v1/bot/reconcile` MUST invoke `reconcilePendingOrders` and return `200 { reconciledCount, unresolvedCount, errorCount }`.

#### Scenario: Authenticated operator triggers kill switch, fails blank reactivation, and succeeds with valid confirmation

- GIVEN an authenticated operator against a server wired to an in-memory SQLite repository
- WHEN the operator calls `POST /v1/bot/kill-switch`, then `POST /v1/bot/reactivate` with blank confirmation, then `POST /v1/bot/reactivate` with valid confirmation
- THEN kill switch SHALL return `200` with `HALTED_KILL_SWITCH`, blank reactivation SHALL return `400` leaving the bot halted, and valid reactivation SHALL return `200` restoring `ACTIVE`
