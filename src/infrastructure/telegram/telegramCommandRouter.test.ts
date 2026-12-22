import { describe, expect, it } from 'vitest';
import type { AlertEvent, AlertNotifierPort } from '../../domain/ports/alertNotifierPort.ts';
import type { SpotSymbolRules } from '../../domain/ports/exchangePort.ts';
import { parseDecimal, ZERO_DECIMAL } from '../../domain/risk/decimal.ts';
import { openDatabase } from '../db/client.ts';
import { createSqliteBotRepository } from '../db/sqliteBotRepository.ts';
import { createSqlitePositionLedger } from '../db/sqlitePositionLedger.ts';
import { createShadowExchangeAdapter } from '../exchanges/shadowExchangeAdapter.ts';
import { handleTelegramCommand } from './telegramCommandRouter.ts';

const BTC_RULES: SpotSymbolRules = {
  symbol: 'BTCUSDT',
  stepSize: parseDecimal('0.001'),
  minNotionalUsd: parseDecimal('10'),
  tickSize: parseDecimal('0.01'),
};

describe('telegramCommandRouter', () => {
  it('silently ignores unauthorized chat IDs and executes authorized operator commands', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const ledger = createSqlitePositionLedger(dbHandle.db);
    const sentAlerts: AlertEvent[] = [];
    const alerts: AlertNotifierPort = {
      notify: (event) => {
        sentAlerts.push(event);
        return Promise.resolve();
      },
    };
    const exchange = createShadowExchangeAdapter({
      config: {
        initialQuoteBalanceUsd: parseDecimal('1000'),
        feeBps: ZERO_DECIMAL,
        slippageBps: ZERO_DECIMAL,
      },
      symbolRules: { BTCUSDT: BTC_RULES },
      getReferencePrice: () => Promise.resolve(parseDecimal('100')),
    });

    const deps = {
      mode: 'TESTNET' as const,
      allowedChatId: '999001',
      repository,
      ledger,
      exchange,
      alerts,
      nowMs: () => Date.UTC(2026, 11, 21, 14, 0, 0),
    };

    try {
      // Stranger MUST be ignored with zero side effects
      const stranger = await handleTelegramCommand(deps, {
        chatId: '111222',
        text: '/killswitch hack',
      });
      expect(stranger).toEqual({ authorized: false });
      expect(await repository.getBotRiskState()).toBe('ACTIVE');

      // Authorized /status (also handles @BotName suffix)
      const statusRes = await handleTelegramCommand(deps, {
        chatId: '999001',
        text: '/status@botardo_bot',
      });
      expect(statusRes.authorized).toBe(true);
      if (statusRes.authorized) {
        expect(statusRes.replyText).toContain('TESTNET');
        expect(statusRes.replyText).toContain('ACTIVO');
      }

      // Authorized /killswitch
      const killRes = await handleTelegramCommand(deps, {
        chatId: '999001',
        text: '/killswitch Emergency stop',
      });
      expect(killRes.authorized).toBe(true);
      expect(await repository.getBotRiskState()).toBe('HALTED_KILL_SWITCH');

      // Authorized /reactivate with blank confirmation -> stays halted
      const blankReactivate = await handleTelegramCommand(deps, {
        chatId: '999001',
        text: '/reactivate   ',
      });
      expect(blankReactivate.authorized).toBe(true);
      if (blankReactivate.authorized) {
        expect(blankReactivate.replyText).toContain('CONFIRMATION_REQUIRED');
      }
      expect(await repository.getBotRiskState()).toBe('HALTED_KILL_SWITCH');

      // Authorized /reactivate with explicit confirmation -> ACTIVE
      const okReactivate = await handleTelegramCommand(deps, {
        chatId: '999001',
        text: '/reactivate Verified fills',
      });
      expect(okReactivate.authorized).toBe(true);
      expect(await repository.getBotRiskState()).toBe('ACTIVE');

      // Authorized /reconcile and /help
      const reconcileRes = await handleTelegramCommand(deps, {
        chatId: '999001',
        text: '/reconcile',
      });
      expect(reconcileRes.authorized).toBe(true);
      if (reconcileRes.authorized) {
        expect(reconcileRes.replyText).toContain('revisadas=0');
      }

      const helpRes = await handleTelegramCommand(deps, {
        chatId: '999001',
        text: '/unknown',
      });
      expect(helpRes.authorized).toBe(true);
      if (helpRes.authorized) {
        expect(helpRes.replyText).toContain('/killswitch');
      }

      expect(sentAlerts).toHaveLength(2);
    } finally {
      dbHandle.close();
    }
  });
});
