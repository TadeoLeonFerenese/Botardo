import { z } from 'zod';
import type { ExchangeMode } from '../../domain/exchangeMode.ts';
import type { AlertEvent, AlertNotifierPort } from '../../domain/ports/alertNotifierPort.ts';
import type { BotRepositoryPort } from '../../domain/ports/botRepositoryPort.ts';
import type { ExchangePort } from '../../domain/ports/exchangePort.ts';
import type { PositionLedgerPort } from '../../domain/ports/positionLedgerPort.ts';
import { handleTelegramCommand } from './telegramCommandRouter.ts';

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const MAX_TELEGRAM_TIMEOUT_MS = 8000;
const DEFAULT_POLL_INTERVAL_MS = 5000;

const telegramUpdateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      chat: z.object({
        id: z.union([z.number().int(), z.string()]),
      }),
      text: z.string().optional(),
    })
    .optional(),
});

const getUpdatesResponseSchema = z.object({
  ok: z.boolean(),
  result: z.array(telegramUpdateSchema).optional(),
});

export interface TelegramBotAdapterOptions {
  readonly botToken: string;
  readonly allowedChatId: string;
  readonly mode: ExchangeMode;
  readonly repository: BotRepositoryPort;
  readonly ledger: PositionLedgerPort;
  readonly exchange: ExchangePort;
  readonly pollIntervalMs?: number;
  readonly httpTimeoutMs?: number;
  readonly fetchFn?: typeof fetch;
  readonly nowMs?: () => number;
  readonly onError?: (context: string, error: unknown) => void;
}

export interface TelegramBotAdapter extends AlertNotifierPort {
  sendText(text: string): Promise<void>;
  pollOnce(): Promise<void>;
  start(): void;
  stop(): void;
}

function sanitizeTelegramError(error: unknown, botToken: string): Error {
  const rawMessage = error instanceof Error ? error.message : 'Telegram request failed';
  const scrubbed = rawMessage.split(botToken).join('[REDACTED]');
  return new Error(scrubbed);
}

export function createTelegramBotAdapter(options: TelegramBotAdapterOptions): TelegramBotAdapter {
  const fetchImpl = options.fetchFn ?? fetch;
  const sendTimeoutMs = Math.min(
    Math.max(options.httpTimeoutMs ?? MAX_TELEGRAM_TIMEOUT_MS, 500),
    MAX_TELEGRAM_TIMEOUT_MS,
  );
  const pollIntervalMs = Math.max(options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS, 1000);

  let nextOffset = 0;
  let polling = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  async function sendText(text: string): Promise<void> {
    const url = `${TELEGRAM_API_BASE}/bot${options.botToken}/sendMessage`;
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: options.allowedChatId,
          text,
        }),
        signal: AbortSignal.timeout(sendTimeoutMs),
      });
    } catch (error) {
      throw sanitizeTelegramError(error, options.botToken);
    }

    if (!response.ok) {
      throw new Error(`Telegram sendMessage failed with HTTP ${String(response.status)}`);
    }
  }

  const adapter: TelegramBotAdapter = {
    sendText,

    async notify(event: AlertEvent): Promise<void> {
      const formatted = `[${event.severity}] ${event.code}\n${event.message}`;
      try {
        await sendText(formatted);
      } catch (error) {
        options.onError?.('telegram:notify', sanitizeTelegramError(error, options.botToken));
      }
    },

    async pollOnce(): Promise<void> {
      if (polling) {
        return;
      }
      polling = true;

      try {
        const query = nextOffset > 0 ? `?offset=${String(nextOffset)}&timeout=0` : '?timeout=0';
        const url = `${TELEGRAM_API_BASE}/bot${options.botToken}/getUpdates${query}`;

        const response = await fetchImpl(url, {
          method: 'GET',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(sendTimeoutMs),
        });

        if (!response.ok) {
          throw new Error(`Telegram getUpdates failed with HTTP ${String(response.status)}`);
        }

        const raw: unknown = await response.json();
        const parsed = getUpdatesResponseSchema.safeParse(raw);
        if (!parsed.success || !parsed.data.ok || parsed.data.result === undefined) {
          throw new Error('Invalid Telegram getUpdates response payload');
        }

        for (const update of parsed.data.result) {
          if (update.update_id >= nextOffset) {
            nextOffset = update.update_id + 1;
          }

          const message = update.message;
          if (message?.text === undefined) {
            continue;
          }

          const result = await handleTelegramCommand(
            {
              mode: options.mode,
              allowedChatId: options.allowedChatId,
              repository: options.repository,
              ledger: options.ledger,
              exchange: options.exchange,
              alerts: adapter,
              ...(options.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
            },
            {
              chatId: String(message.chat.id),
              text: message.text,
            },
          );

          if (result.authorized) {
            await sendText(result.replyText);
          }
        }
      } catch (error) {
        options.onError?.('telegram:pollOnce', sanitizeTelegramError(error, options.botToken));
      } finally {
        polling = false;
      }
    },

    start(): void {
      if (timer !== null) {
        return;
      }
      void adapter.pollOnce();
      timer = setInterval(() => {
        void adapter.pollOnce();
      }, pollIntervalMs);
    },

    stop(): void {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
  };

  return adapter;
}
