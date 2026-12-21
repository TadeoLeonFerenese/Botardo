# Proposal: Hardened Telegram Control & Alert Bot (`telegram-control-bot`)

**Risk Level**: HIGH (remote kill-switch & reactivation control, bot token handling, chat allowlist enforcement)
**Artifact Store**: `hybrid` (`openspec/` + Engram)

## Intent

Provide outbound-only Telegram alerting (`AlertNotifierPort`) and allowlist-locked remote control commands (`/status`, `/killswitch`, `/reactivate`, `/reconcile`, `/help`) using native `fetch` with zero external SDKs, secret-free errors/logs, and fail-closed startup validation.

## Scope

### In Scope
1. `src/infrastructure/logging/logger.ts`: add `telegramBotToken` redaction paths.
2. `src/infrastructure/config/env.ts` + `.env.example`: optional paired `TELEGRAM_BOT_TOKEN` + `TELEGRAM_ALLOWED_CHAT_ID` (fail-closed if only one is set or chat ID is non-numeric).
3. `src/infrastructure/telegram/telegramCommandRouter.ts`: strict `allowedChatId` check and command dispatch (`/status`, `/killswitch`, `/reactivate`, `/reconcile`, `/help`).
4. `src/infrastructure/telegram/telegramBotAdapter.ts`: native `fetch` Telegram Bot API adapter implementing `AlertNotifierPort` + outbound long-polling `pollOnce`/`start`/`stop` with token-free error sanitization.
5. `src/main.ts` + `src/infrastructure/runtime/lifecycle.ts`: composite Pino + Telegram alert notifier and clean shutdown stop hook.

### Out of Scope
- Inbound Telegram webhooks (outbound polling keeps attack surface at zero open ports).
- Multi-user RBAC (single operator allowlist by design).

## Affected Capabilities (New Specs)
- `telegram-control-bot`
