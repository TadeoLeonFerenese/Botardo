# Exploration: telegram-control-bot

## Context

Botardo's core autonomous engine is complete (official Binance Spot REST + Market Data, pure Decimal EMA/RSI/ATR strategy, flash-outlier filter, stop-loss guard, SQLite WAL orders/positions/daily-PnL ledger, Shadow Paper Trading adapter, hardened Fastify v5 API, and Docker packaging).

The user wants remote monitoring and emergency control from their phone via a Telegram chatbot while preserving Botardo's zero-trust, fail-closed security posture.

## Key Security & Architectural Decisions

1. **Zero Heavy SDKs**: Use native Node 24 `fetch` directly against the official Telegram Bot API (`https://api.telegram.org`) with `AbortSignal.timeout`.
2. **Strict Fail-Closed Allowlist (`TELEGRAM_ALLOWED_CHAT_ID`)**:
   - `env.ts` enforces pairing: if `TELEGRAM_BOT_TOKEN` is set without `TELEGRAM_ALLOWED_CHAT_ID` (or vice versa), startup MUST fail fast with `EnvConfigError`.
   - Unauthorized chat IDs are silently ignored (zero reply, zero command execution) so strangers cannot even probe the bot.
3. **Zero Token Leakage**:
   - Add `telegramBotToken` / `*.telegramBotToken` to Pino `REDACTED_PATHS`.
   - Error messages from Telegram HTTP calls NEVER include the request URL or bot token.
4. **Fault Isolation**:
   - Outbound alert delivery failures (`sendMessage` timeout/5xx) are logged via `onError` and NEVER crash or block trade execution or stop-loss dispatch.
   - Telegram polling runs outbound-only (`getUpdates`) — zero inbound webhooks or public ports required!
