import { describe, expect, it } from 'vitest';
import { executeSpotSignal } from '../../application/executeSpotSignal.ts';
import type { SpotOrder } from '../../domain/orders/orderStateMachine.ts';
import type { AlertEvent, AlertNotifierPort } from '../../domain/ports/alertNotifierPort.ts';
import type { SpotSymbolRules } from '../../domain/ports/exchangePort.ts';
import { formatDecimal, parseDecimal, ZERO_DECIMAL } from '../../domain/risk/decimal.ts';
import { openDatabase } from '../db/client.ts';
import { createSqliteBotRepository } from '../db/sqliteBotRepository.ts';
import { createShadowExchangeAdapter, ShadowExchangeError } from './shadowExchangeAdapter.ts';

const BTC_RULES: SpotSymbolRules = {
  symbol: 'BTCUSDT',
  stepSize: parseDecimal('0.001'),
  minNotionalUsd: parseDecimal('10'),
  tickSize: parseDecimal('0.01'),
};

function makeOrder(overrides: Partial<SpotOrder> = {}): SpotOrder {
  return {
    clientOrderId: 'shadow-ord-1',
    mode: 'TESTNET',
    symbol: 'BTCUSDT',
    side: 'BUY',
    orderType: 'MARKET',
    quantity: parseDecimal('1'),
    filledQuantity: ZERO_DECIMAL,
    status: 'PENDING_SUBMIT',
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

describe('shadowExchangeAdapter', () => {
  it('throws ShadowExchangeError with ambiguousOutcome=false on invalid initial config', () => {
    expect(() =>
      createShadowExchangeAdapter({
        config: {
          initialQuoteBalanceUsd: ZERO_DECIMAL,
          feeBps: parseDecimal('10'),
          slippageBps: parseDecimal('5'),
        },
        symbolRules: { BTCUSDT: BTC_RULES },
        getReferencePrice: () => Promise.resolve(parseDecimal('100')),
      }),
    ).toThrow(ShadowExchangeError);
  });

  it('fills once, updates quote/base balances, supports lookup, and is idempotent on retry', async () => {
    const adapter = createShadowExchangeAdapter({
      config: {
        initialQuoteBalanceUsd: parseDecimal('1000'),
        feeBps: parseDecimal('10'),
        slippageBps: parseDecimal('5'),
      },
      symbolRules: { BTCUSDT: BTC_RULES },
      getReferencePrice: () => Promise.resolve(parseDecimal('100')),
      nowMs: () => 1_700_000_000_500,
    });

    const order = makeOrder();
    const first = await adapter.placeSpotOrder(order);
    const second = await adapter.placeSpotOrder(order);

    expect(first).toEqual({
      clientOrderId: 'shadow-ord-1',
      exchangeOrderId: 'shadow-shadow-ord-1',
      status: 'FILLED',
      executedQuantity: parseDecimal('1'),
      averagePrice: parseDecimal('100.05'),
      updatedAtMs: 1_700_000_000_500,
    });
    expect(second).toEqual(first);
    expect(adapter.getPortfolioState().tradeCount).toBe(1);

    const usdtBalance = await adapter.getAccountBalance('USDT');
    expect(formatDecimal(usdtBalance.free)).toBe('899.84995');
    expect(usdtBalance.locked).toBe(ZERO_DECIMAL);

    const btcBalance = await adapter.getAccountBalance('BTC');
    expect(formatDecimal(btcBalance.free)).toBe('1');

    const ethBalance = await adapter.getAccountBalance('ETH');
    expect(ethBalance.free).toBe(ZERO_DECIMAL);

    expect(await adapter.getOrderByClientOrderId('BTCUSDT', 'shadow-ord-1')).toEqual(first);
    expect(await adapter.getOrderByClientOrderId('ETHUSDT', 'shadow-ord-1')).toBeNull();
    expect(await adapter.getOrderByClientOrderId('BTCUSDT', 'missing')).toBeNull();
  });

  it('throws non-ambiguous ShadowExchangeError for unknown symbol and cancelOrder', async () => {
    const adapter = createShadowExchangeAdapter({
      config: {
        initialQuoteBalanceUsd: parseDecimal('1000'),
        feeBps: ZERO_DECIMAL,
        slippageBps: ZERO_DECIMAL,
      },
      symbolRules: { BTCUSDT: BTC_RULES },
      getReferencePrice: () => Promise.resolve(parseDecimal('100')),
    });

    expect(await adapter.getSymbolRules('BTCUSDT')).toEqual(BTC_RULES);

    await expect(adapter.getSymbolRules('SOLUSDT')).rejects.toMatchObject({
      name: 'ShadowExchangeError',
      code: 'UNKNOWN_SYMBOL',
      ambiguousOutcome: false,
    });

    await expect(adapter.cancelOrder('BTCUSDT', 'missing')).rejects.toMatchObject({
      name: 'ShadowExchangeError',
      code: 'ORDER_NOT_FOUND',
      ambiguousOutcome: false,
    });

    await adapter.placeSpotOrder(makeOrder({ clientOrderId: 'filled-1' }));
    await expect(adapter.cancelOrder('BTCUSDT', 'filled-1')).rejects.toMatchObject({
      name: 'ShadowExchangeError',
      code: 'ORDER_NOT_CANCELABLE',
      ambiguousOutcome: false,
    });
  });

  it('integrates end-to-end with executeSpotSignal and in-memory SQLite (FILLED then REJECTED)', async () => {
    const handle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(handle.db);
    const alertsSent: AlertEvent[] = [];
    const alerts: AlertNotifierPort = {
      notify: (event) => {
        alertsSent.push(event);
        return Promise.resolve();
      },
    };

    const adapter = createShadowExchangeAdapter({
      config: {
        initialQuoteBalanceUsd: parseDecimal('150'),
        feeBps: parseDecimal('10'),
        slippageBps: parseDecimal('5'),
      },
      symbolRules: { BTCUSDT: BTC_RULES },
      getReferencePrice: () => Promise.resolve(parseDecimal('100')),
      nowMs: () => 1_700_000_001_000,
    });

    try {
      const firstResult = await executeSpotSignal(
        {
          mode: 'TESTNET',
          exchange: adapter,
          repository,
          alerts,
          nowMs: () => 1_700_000_001_000,
        },
        {
          signal: {
            intentId: 'sig-shadow-1',
            strategyId: 'momentum',
            symbol: 'BTCUSDT',
            side: 'BUY',
            requestedUsd: parseDecimal('100'),
            timestampMs: 1_700_000_001_000,
          },
          entryPrice: parseDecimal('100'),
          maxCapitalUsd: parseDecimal('1000'),
          currentExposureUsd: ZERO_DECIMAL,
          maxPositionUsd: parseDecimal('500'),
          maxDailyLossPct: parseDecimal('5'),
          dailyPnlUsd: ZERO_DECIMAL,
        },
      );

      expect(firstResult.executed).toBe(true);
      if (firstResult.executed) {
        expect(firstResult.order.status).toBe('FILLED');
        const persisted = await repository.getOrderByClientOrderId(firstResult.order.clientOrderId);
        expect(persisted?.status).toBe('FILLED');
      }

      // Remaining virtual balance is ~49.84995 USDT; requesting 100 USDT must be classified as REJECTED
      const secondResult = await executeSpotSignal(
        {
          mode: 'TESTNET',
          exchange: adapter,
          repository,
          alerts,
          nowMs: () => 1_700_000_002_000,
        },
        {
          signal: {
            intentId: 'sig-shadow-2',
            strategyId: 'momentum',
            symbol: 'BTCUSDT',
            side: 'BUY',
            requestedUsd: parseDecimal('100'),
            timestampMs: 1_700_000_002_000,
          },
          entryPrice: parseDecimal('100'),
          maxCapitalUsd: parseDecimal('1000'),
          currentExposureUsd: parseDecimal('100'),
          maxPositionUsd: parseDecimal('500'),
          maxDailyLossPct: parseDecimal('5'),
          dailyPnlUsd: ZERO_DECIMAL,
        },
      );

      expect(secondResult.executed).toBe(false);
      if (!secondResult.executed && secondResult.reason === 'EXCHANGE_REJECTED') {
        expect(secondResult.order.status).toBe('REJECTED');
        const persisted = await repository.getOrderByClientOrderId(
          secondResult.order.clientOrderId,
        );
        expect(persisted?.status).toBe('REJECTED');
      } else {
        expect.unreachable('Expected EXCHANGE_REJECTED result');
      }

      expect(adapter.getPortfolioState().tradeCount).toBe(1);
      expect(alertsSent).toHaveLength(0);
    } finally {
      handle.close();
    }
  });
});
