# Design: Hardened Telegram Control & Alert Bot

1. **Env & Logger**:
   - `REDACTED_PATHS` adds `'telegramBotToken'`, `'*.telegramBotToken'`.
   - `BaseAppEnv` adds optional `telegramBotToken?: string` and `telegramAllowedChatId?: string`.
   - Pairing guard in `parseEnv`: `(token !== undefined) !== (chatId !== undefined)` -> `EnvConfigError`.

2. **`src/infrastructure/telegram/telegramCommandRouter.ts`**:
   - Pure async router (`handleTelegramCommand(deps, incoming)`) depending only on `BotRepositoryPort`, `PositionLedgerPort`, `ExchangePort`, `AlertNotifierPort`, `mode`, `allowedChatId`.
   - Supports `/status`, `/killswitch`, `/reactivate`, `/reconcile`, `/help` (strips optional `@BotName` suffix).

3. **`src/infrastructure/telegram/telegramBotAdapter.ts`**:
   - Native `fetch` against `https://api.telegram.org/bot${token}/${method}` (token never included in thrown/logged strings).
   - Strict Zod v4 parsing of `getUpdates` response.
   - `notify(event)` formats severity + code + message and calls `sendMessage` with `AbortSignal.timeout(<=3000ms)`; catches errors and forwards sanitized message to `onError`.
   - `pollOnce()` fetches updates from `offset`, processes authorized text messages, sends replies, and advances `offset = maxUpdateId + 1`.
   - `start()` / `stop()` manages non-overlapping polling interval cleanly.

4. **Composition Root (`src/main.ts`)**:
   - Wires composite `AlertNotifierPort` (Pino + optional Telegram) and registers `telegramBot.stop()` inside `registerGracefulShutdown`.
