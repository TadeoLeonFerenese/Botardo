# Tasks: Hardened Telegram Control & Alert Bot (`telegram-control-bot`)

**Mode**: Strict TDD.

## Phase 1: Log Redaction & Env Validation
- [x] 1.1 Add `telegramBotToken` redaction paths to `src/infrastructure/logging/logger.ts` (+ test in `logger.test.ts`).
- [x] 1.2 Add paired `TELEGRAM_BOT_TOKEN` + `TELEGRAM_ALLOWED_CHAT_ID` validation to `src/infrastructure/config/env.ts`, `.env.example`, and `env.test.ts`.

## Phase 2: Telegram Command Router & Bot Adapter
- [x] 2.1 [RED/GREEN] Create `src/infrastructure/telegram/telegramCommandRouter.test.ts` and implement `src/infrastructure/telegram/telegramCommandRouter.ts`.
- [x] 2.2 [RED/GREEN] Create `src/infrastructure/telegram/telegramBotAdapter.test.ts` and implement `src/infrastructure/telegram/telegramBotAdapter.ts`.

## Phase 3: Composition Root & Shutdown Wiring
- [x] 3.1 Wire optional Telegram alerts + polling into `src/main.ts` and stop cleanly on shutdown.

## Phase 4: Full Verification Gate
- [x] 4.1 Run hexagonal/domain purity guards, `typecheck`, `tsc -p tsconfig.build.json --noEmit`, `lint`, `format:check`, and `test:coverage`.
