# local-web-dashboard Specification

## Purpose

Defines the loopback real-time telemetry store, secret-free dashboard snapshot endpoint, CSP-strict web UI assets, and Telegram timeout adjustment.

## Requirements

### Requirement: Secret-Free Real-Time Telemetry Snapshot and CSP-Safe UI

`createHttpControlServer` MUST serve `GET /` (`text/html`), `GET /dashboard.js` (`application/javascript`, preserving `@fastify/helmet` `script-src 'self'` with zero inline scripts), and `GET /dashboard/snapshot` returning mode, risk state, live symbol telemetry (price, EMA/RSI/ATR indicators, last outcome), open positions, daily UTC PnL, recent orders, and recent audit events — with ZERO secrets, tokens, or API keys.

#### Scenario: Dashboard HTML, external script, and telemetry snapshot render cleanly with Helmet headers

- GIVEN a running `createHttpControlServer` wired to `telemetryStore`, `PositionLedgerPort`, and SQLite repository
- WHEN `GET /`, `GET /dashboard.js`, and `GET /dashboard/snapshot` are requested
- THEN `GET /` SHALL return `200` HTML referencing `/dashboard.js` without inline `<script>`, `GET /dashboard.js` SHALL return `200` JavaScript, and `GET /dashboard/snapshot` SHALL return `200` JSON with live telemetry and zero secrets

### Requirement: Telegram Outbound Timeout Resilience

`createTelegramBotAdapter` MUST default to an `8000ms` outbound timeout (capped at `8000ms`) so transient Telegram TLS handshakes do not spuriously abort while Binance Spot REST remains strictly `<= 3000ms`.

#### Scenario: Telegram adapter accepts up to 8000ms timeout without truncating to 3000ms

- GIVEN `createTelegramBotAdapter` initialized without explicit timeout or with `httpTimeoutMs: 8000`
- WHEN `pollOnce()` runs
- THEN it SHALL succeed cleanly and sanitize any error without exposing the bot token
