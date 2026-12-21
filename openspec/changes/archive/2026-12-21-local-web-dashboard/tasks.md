# Tasks: Local Real-Time Web Dashboard & Telegram Timeout Polish

- [x] 1.1 Enrich `runTradingCycle.ts` results with `latestPrice` and `indicators`, and create `src/application/telemetryStore.ts` + `.test.ts`.
- [x] 1.2 Add `listRecentOrders` and `listRecentAuditEvents` read helpers to `src/infrastructure/db/sqliteBotRepository.ts` (exported read helper `createSqliteDashboardReader`).
- [x] 1.3 Bump Telegram Bot API default/max timeout to `8000ms` in `src/infrastructure/telegram/telegramBotAdapter.ts`.
- [x] 1.4 Create `src/infrastructure/http/dashboardAssets.ts` (CSP-strict HTML + `/dashboard.js`) and wire `GET /`, `GET /dashboard.js`, `GET /dashboard/snapshot` in `src/infrastructure/http/server.ts` (+ tests in `server.test.ts`).
- [x] 1.5 Wire `telemetryStore`, `ledger`, and `dashboardReader` into `src/main.ts`.
- [x] 1.6 Run all quality gates (`APP_LEAKS`, `DOM_LEAKS`, `typecheck`, `tsc build --noEmit`, `lint`, `format:check`, `test:coverage`).
