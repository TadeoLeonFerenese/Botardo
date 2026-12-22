import { describe, expect, it, vi } from 'vitest';
import type { SpotSymbolRules } from '../../domain/ports/exchangePort.ts';
import { parseDecimal, ZERO_DECIMAL } from '../../domain/risk/decimal.ts';
import { openDatabase } from '../db/client.ts';
import { createSqliteBotRepository } from '../db/sqliteBotRepository.ts';
import { createSqlitePositionLedger } from '../db/sqlitePositionLedger.ts';
import { createShadowExchangeAdapter } from '../exchanges/shadowExchangeAdapter.ts';
import { createTelegramBotAdapter } from './telegramBotAdapter.ts';

const SECRET_TOKEN = '123456:ULTRA_SECRET_TELEGRAM_TOKEN';
const ALLOWED_CHAT_ID = '999001';

const BTC_RULES: SpotSymbolRules = {
  symbol: 'BTCUSDT',
  stepSize: parseDecimal('0.001'),
  minNotionalUsd: parseDecimal('10'),
  tickSize: parseDecimal('0.01'),
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('telegramBotAdapter', () => {
  it('polls authorized commands, replies via sendMessage, advances offset, and scrubs token on errors', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const ledger = createSqlitePositionLedger(dbHandle.db);
    const exchange = createShadowExchangeAdapter({
      config: {
        initialQuoteBalanceUsd: parseDecimal('1000'),
        feeBps: ZERO_DECIMAL,
        slippageBps: ZERO_DECIMAL,
      },
      symbolRules: { BTCUSDT: BTC_RULES },
      getReferencePrice: () => Promise.resolve(parseDecimal('100')),
    });

    let callIndex = 0;
    const fetchMock = vi.fn<typeof fetch>((input) => {
      callIndex += 1;
      const url = typeof input === 'string' ? input : '';
      if (url.includes('/getUpdates')) {
        if (callIndex === 1) {
          return Promise.resolve(
            jsonResponse({
              ok: true,
              result: [
                {
                  update_id: 100,
                  message: { chat: { id: 555555 }, text: '/killswitch unauthorized' },
                },
                {
                  update_id: 101,
                  message: { chat: { id: 999001 }, text: '/status' },
                },
              ],
            }),
          );
        }
        return Promise.resolve(jsonResponse({ ok: true, result: [] }));
      }

      if (url.includes('/sendMessage')) {
        // First sendMessage succeeds (reply to /status), second fails with HTTP 500 (alert notify)
        if (callIndex === 2) {
          return Promise.resolve(jsonResponse({ ok: true, result: { message_id: 1 } }));
        }
        return Promise.resolve(jsonResponse({ ok: false, description: 'Internal' }, 500));
      }

      return Promise.resolve(jsonResponse({ ok: false }, 404));
    });

    const reportedErrors: string[] = [];
    const adapter = createTelegramBotAdapter({
      botToken: SECRET_TOKEN,
      allowedChatId: ALLOWED_CHAT_ID,
      mode: 'TESTNET',
      repository,
      ledger,
      exchange,
      fetchFn: fetchMock,
      onError: (_context, error) => {
        reportedErrors.push(error instanceof Error ? error.message : String(error));
      },
    });

    try {
      // Poll 1: ignores chat 555555, replies to chat 999001 /status, advances offset to 102
      await adapter.pollOnce();
      expect(await repository.getBotRiskState()).toBe('ACTIVE');

      // Poll 2: verifies offset=102 was sent
      await adapter.pollOnce();
      const secondPollUrl = fetchMock.mock.calls[2]?.[0];
      expect(secondPollUrl).toContain('offset=102');

      // Repetitive MARKET_PRICE_OUTLIER noise MUST be silenced (zero fetch calls)
      const callsBeforeOutlier = fetchMock.mock.calls.length;
      await adapter.notify({
        severity: 'WARN',
        code: 'MARKET_PRICE_OUTLIER',
        message: 'Skipped trading cycle for BTCUSDT: FLASH_OUTLIER',
        timestampMs: 1_700_000_000_000,
      });
      expect(fetchMock.mock.calls.length).toBe(callsBeforeOutlier);

      // Outbound CRITICAL alert notify fails with HTTP 500 -> must NOT throw and must NOT leak SECRET_TOKEN
      await expect(
        adapter.notify({
          severity: 'CRITICAL',
          code: 'DAILY_LOSS_HALT',
          message: 'Daily loss breached',
          timestampMs: 1_700_000_000_000,
        }),
      ).resolves.toBeUndefined();

      expect(reportedErrors).toHaveLength(1);
      expect(reportedErrors[0]).not.toContain(SECRET_TOKEN);
    } finally {
      adapter.stop();
      dbHandle.close();
    }
  });
});
