# Proposal: Local Real-Time Web Dashboard & Telegram Timeout Polish (`local-web-dashboard`)

**Risk Level**: LOW-MEDIUM (read-only loopback telemetry UI, CSP-strict same-origin assets, zero secret exposure)
**Artifact Store**: `hybrid` (`openspec/` + Engram)

## Intent

Give the operator a clean, real-time visual dashboard at `http://127.0.0.1:3001/` showing live crypto price, EMA/RSI/ATR indicators, trading cycle outcomes, open positions, daily UTC PnL, recent orders, and audit events from SQLite — without adding frontend build bloat or weakening `@fastify/helmet` CSP — while raising Telegram Bot API outbound timeout to `8000ms` (keeping Binance strictly `<= 3000ms`).

## Scope

### In Scope
1. `src/application/runTradingCycle.ts` + `src/application/telemetryStore.ts`: attach `latestPrice` and strategy `indicators` to cycle results and maintain a bounded in-memory telemetry ring buffer (0 `infrastructure` imports).
2. `src/infrastructure/db/sqliteBotRepository.ts`: add read-only `listRecentOrders(limit)` and `listRecentAuditEvents(limit)` helpers.
3. `src/infrastructure/http/dashboardAssets.ts` + `src/infrastructure/http/server.ts`: serve `GET /` (HTML), `GET /dashboard.js` (same-origin JS so Helmet `script-src 'self'` remains strict), and `GET /dashboard/snapshot` (secret-free JSON telemetry).
4. `src/infrastructure/telegram/telegramBotAdapter.ts`: bump Telegram API timeout ceiling/default to `8000ms` to prevent cold TLS timeouts.
5. `src/main.ts`: wire `telemetryStore`, `ledger`, and SQLite read queries into `createHttpControlServer`.

## Affected Capabilities (New Specs)
- `local-web-dashboard`
