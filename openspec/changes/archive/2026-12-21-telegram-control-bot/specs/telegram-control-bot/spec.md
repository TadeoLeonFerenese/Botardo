# telegram-control-bot Specification

## Purpose

Defines the hardened, outbound-only Telegram alert and remote control integration (`src/infrastructure/telegram/`) and fail-closed Telegram environment validation.

## Requirements

### Requirement: Fail-Closed Paired Telegram Configuration and Token Redaction

`parseEnv` MUST allow both `TELEGRAM_BOT_TOKEN` and `TELEGRAM_ALLOWED_CHAT_ID` to be omitted, MUST reject configurations where only one of the two is provided, MUST require `TELEGRAM_ALLOWED_CHAT_ID` to match `/^-?\d+$/`, and MUST NEVER include the raw token in `EnvConfigError`. Pino `REDACTED_PATHS` MUST redact `telegramBotToken` and `*.telegramBotToken`.

#### Scenario: Missing allowlist chat ID with bot token fails fast without leaking token

- GIVEN `TELEGRAM_BOT_TOKEN='123456:SUPER_SECRET_BOT_TOKEN'` with no `TELEGRAM_ALLOWED_CHAT_ID`
- WHEN `parseEnv` runs
- THEN it SHALL throw `EnvConfigError` referencing `TELEGRAM_ALLOWED_CHAT_ID` and SHALL NOT contain `SUPER_SECRET_BOT_TOKEN`

### Requirement: Strict Allowlist Command Routing

`handleTelegramCommand` MUST silently ignore any message whose `chatId !== allowedChatId` (`authorized: false`, zero side effects, zero reply). For authorized messages, it MUST handle `/status`, `/killswitch [reason]`, `/reactivate [confirmation]`, `/reconcile`, and `/help` using the existing application use cases (`triggerKillSwitch`, `reactivateBot`, `reconcilePendingOrders`) and `PositionLedgerPort`.

#### Scenario: Unauthorized chat ID is ignored while authorized operator executes kill switch and reactivate

- GIVEN a router locked to `allowedChatId: '999001'`
- WHEN chat `'111222'` sends `/killswitch hack` and chat `'999001'` sends `/killswitch Emergency`, `/reactivate   `, and `/reactivate Verified fills`
- THEN `'111222'` SHALL return `{ authorized: false }` leaving state `'ACTIVE'`, `'999001'` `/killswitch` SHALL set `'HALTED_KILL_SWITCH'`, blank `/reactivate` SHALL remain halted, and valid `/reactivate` SHALL restore `'ACTIVE'`

### Requirement: Outbound Native Fetch Alerting and Polling Without Token Leakage

`createTelegramBotAdapter` MUST implement `AlertNotifierPort` via native `fetch` `POST /sendMessage` with `AbortSignal.timeout(<=3000ms)` and poll updates via `GET /getUpdates` advancing `offset = update_id + 1`. Any HTTP/network error reported via `onError` MUST scrub/omit the bot token and NEVER crash the caller.

#### Scenario: Adapter sends alerts, polls commands once, and scrubs bot token on HTTP failure

- GIVEN a mocked `fetch` returning a valid `getUpdates` message from `allowedChatId` and later HTTP 500 on `sendMessage`
- WHEN `pollOnce()` and `notify()` execute
- THEN `pollOnce()` SHALL route the command, reply via `sendMessage`, and advance offset; HTTP 500 on `notify()` SHALL report a sanitized error without the raw bot token and SHALL NOT throw
