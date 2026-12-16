import { describe, expect, it } from 'vitest';
import type { SpotOrder } from '../domain/orders/orderStateMachine.ts';
import type { AlertEvent, AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { AuditEventInput, BotRepositoryPort } from '../domain/ports/botRepositoryPort.ts';
import type { ExchangeOrderSnapshot, ExchangePort } from '../domain/ports/exchangePort.ts';
import type { TradeSignal } from '../domain/ports/signalFeedPort.ts';
import type { BotRiskState } from '../domain/risk/circuitBreaker.ts';
import { formatDecimal, parseDecimal, ZERO_DECIMAL } from '../domain/risk/decimal.ts';
import { openDatabase } from '../infrastructure/db/client.ts';
import { createSqliteBotRepository } from '../infrastructure/db/sqliteBotRepository.ts';
import { executeSpotSignal } from './executeSpotSignal.ts';

const FIXED_NOW = 1_700_000_000_000;

function makeSignal(intentId = 'sig-100'): TradeSignal {
  return {
    intentId,
    strategyId: 'shadow-v1',
    symbol: 'BTCUSDT',
    side: 'BUY',
    requestedUsd: parseDecimal('250'),
    timestampMs: FIXED_NOW,
  };
}

function createHarness(
  options: {
    readonly initialRiskState?: BotRiskState;
    readonly placeOrderImpl?: (order: SpotOrder) => Promise<ExchangeOrderSnapshot>;
  } = {},
) {
  let riskState: BotRiskState = options.initialRiskState ?? 'ACTIVE';
  const orders = new Map<string, SpotOrder>();
  const audits: AuditEventInput[] = [];
  const alerts: AlertEvent[] = [];
  const callOrder: string[] = [];
  let exchangePlaceCount = 0;

  const repository: BotRepositoryPort = {
    recordOrderIntentIfAbsent(order) {
      callOrder.push('recordOrderIntentIfAbsent');
      const existing = orders.get(order.clientOrderId);
      if (existing !== undefined) {
        return Promise.resolve({ created: false, existingOrder: existing });
      }
      orders.set(order.clientOrderId, order);
      return Promise.resolve({ created: true, order });
    },
    updateOrder(order) {
      callOrder.push(`updateOrder:${order.status}`);
      orders.set(order.clientOrderId, order);
      return Promise.resolve();
    },
    getOrderByClientOrderId(clientOrderId) {
      return Promise.resolve(orders.get(clientOrderId) ?? null);
    },
    listOrdersPendingReconciliation() {
      return Promise.resolve([...orders.values()]);
    },
    getBotRiskState() {
      return Promise.resolve(riskState);
    },
    setBotRiskState(next) {
      riskState = next;
      return Promise.resolve();
    },
    appendAuditEvent(event) {
      audits.push(event);
      return Promise.resolve();
    },
  };

  const exchange: ExchangePort = {
    placeSpotOrder(order) {
      callOrder.push('placeSpotOrder');
      exchangePlaceCount += 1;
      if (options.placeOrderImpl !== undefined) {
        return options.placeOrderImpl(order);
      }
      return Promise.resolve({
        clientOrderId: order.clientOrderId,
        exchangeOrderId: 'bin-5001',
        status: 'FILLED',
        executedQuantity: order.quantity,
        updatedAtMs: FIXED_NOW + 100,
      });
    },
    getOrderByClientOrderId: () => Promise.resolve(null),
    cancelOrder: () => Promise.reject(new Error('Not used')),
    getSymbolRules: () =>
      Promise.resolve({
        symbol: 'BTCUSDT',
        stepSize: parseDecimal('0.0001'),
        minNotionalUsd: parseDecimal('10'),
        tickSize: parseDecimal('0.01'),
      }),
    getAccountBalance: () =>
      Promise.resolve({ asset: 'USDT', free: parseDecimal('1000'), locked: ZERO_DECIMAL }),
  };

  const alertNotifier: AlertNotifierPort = {
    notify(alert) {
      alerts.push(alert);
      return Promise.resolve();
    },
  };

  const baseInput = {
    signal: makeSignal(),
    entryPrice: parseDecimal('60000'),
    maxCapitalUsd: parseDecimal('1000'),
    currentExposureUsd: ZERO_DECIMAL,
    maxPositionUsd: parseDecimal('100'),
    maxDailyLossPct: parseDecimal('2'),
    dailyPnlUsd: ZERO_DECIMAL,
  };

  return {
    deps: {
      mode: 'TESTNET' as const,
      exchange,
      repository,
      alerts: alertNotifier,
      nowMs: () => FIXED_NOW,
    },
    baseInput,
    callOrder,
    audits,
    alerts,
    orders,
    getRiskState: () => riskState,
    getExchangePlaceCount: () => exchangePlaceCount,
  };
}

describe('executeSpotSignal (persist-before-HTTP orchestration)', () => {
  it('persists intent BEFORE calling placeSpotOrder, transitions MARKET FILLED cleanly, and short-circuits duplicates', async () => {
    const h = createHarness();

    const first = await executeSpotSignal(h.deps, h.baseInput);
    expect(first.executed).toBe(true);
    if (first.executed) {
      expect(first.order.status).toBe('FILLED');
      expect(first.order.exchangeOrderId).toBe('bin-5001');
      expect(formatDecimal(first.order.quantity)).toBe('0.0016');
      expect(formatDecimal(first.order.filledQuantity)).toBe('0.0016');
    }
    expect(h.callOrder).toEqual([
      'recordOrderIntentIfAbsent',
      'placeSpotOrder',
      'updateOrder:FILLED',
    ]);
    expect(h.getExchangePlaceCount()).toBe(1);

    // Duplicate signal MUST NOT re-dispatch to exchange
    const duplicate = await executeSpotSignal(h.deps, h.baseInput);
    expect(duplicate.executed).toBe(false);
    if (!duplicate.executed) {
      expect(duplicate.reason).toBe('DUPLICATE_INTENT');
    }
    expect(h.getExchangePlaceCount()).toBe(1);
  });

  it('halts bot and blocks exchange dispatch when daily loss breaches MAX_DAILY_LOSS_PCT or bot is already halted', async () => {
    const h1 = createHarness();
    const breached = await executeSpotSignal(h1.deps, {
      ...h1.baseInput,
      dailyPnlUsd: parseDecimal('-20'),
    });
    expect(breached).toEqual({ executed: false, reason: 'DAILY_LOSS_HALTED' });
    expect(h1.getRiskState()).toBe('HALTED_DAILY_LOSS');
    expect(h1.getExchangePlaceCount()).toBe(0);
    expect(h1.audits).toHaveLength(1);
    expect(h1.alerts[0]?.severity).toBe('CRITICAL');

    const h2 = createHarness({ initialRiskState: 'HALTED_KILL_SWITCH' });
    const halted = await executeSpotSignal(h2.deps, h2.baseInput);
    expect(halted).toEqual({ executed: false, reason: 'BOT_HALTED' });
    expect(h2.getExchangePlaceCount()).toBe(0);
  });

  it('aborts without persisting or calling exchange when position sizing rejects', async () => {
    const h = createHarness();
    const result = await executeSpotSignal(h.deps, {
      ...h.baseInput,
      currentExposureUsd: parseDecimal('1000'),
    });

    expect(result).toEqual({
      executed: false,
      reason: 'SIZING_REJECTED',
      sizingReason: 'CAPITAL_EXHAUSTED',
    });
    expect(h.orders.size).toBe(0);
    expect(h.getExchangePlaceCount()).toBe(0);
  });

  it('transitions to REJECTED on definite exchange rejection (ambiguousOutcome: false)', async () => {
    const h = createHarness({
      placeOrderImpl: () => {
        const err = Object.assign(new Error('Insufficient balance'), { ambiguousOutcome: false });
        return Promise.reject(err);
      },
    });

    const result = await executeSpotSignal(h.deps, h.baseInput);
    expect(result.executed).toBe(false);
    if (!result.executed && result.reason === 'EXCHANGE_REJECTED') {
      expect(result.order.status).toBe('REJECTED');
    } else {
      expect.unreachable('Expected EXCHANGE_REJECTED');
    }
    expect(h.audits).toHaveLength(1);
    expect(h.alerts).toHaveLength(0);
  });

  it('fails closed to UNKNOWN_OUTCOME + CRITICAL alert on ambiguous/timeout/unknown exchange errors', async () => {
    const h = createHarness({
      placeOrderImpl: () => {
        const err = Object.assign(new Error('TimeoutError'), { ambiguousOutcome: true });
        return Promise.reject(err);
      },
    });

    const result = await executeSpotSignal(h.deps, h.baseInput);
    expect(result.executed).toBe(false);
    if (!result.executed && result.reason === 'OUTCOME_UNKNOWN') {
      expect(result.order.status).toBe('UNKNOWN_OUTCOME');
    } else {
      expect.unreachable('Expected OUTCOME_UNKNOWN');
    }
    expect(h.audits).toHaveLength(1);
    expect(h.alerts).toHaveLength(1);
    expect(h.alerts[0]?.severity).toBe('CRITICAL');
    expect(h.alerts[0]?.code).toBe('ORDER_OUTCOME_UNKNOWN');
  });

  it('integrates end-to-end with real :memory: sqliteBotRepository for persist-before-HTTP idempotency', async () => {
    const handle = await openDatabase(':memory:');
    try {
      const repo = createSqliteBotRepository(handle.db);
      const h = createHarness();
      const deps = { ...h.deps, repository: repo };

      const first = await executeSpotSignal(deps, h.baseInput);
      expect(first.executed).toBe(true);

      const second = await executeSpotSignal(deps, h.baseInput);
      expect(second.executed).toBe(false);
      if (!second.executed) {
        expect(second.reason).toBe('DUPLICATE_INTENT');
      }
      expect(h.getExchangePlaceCount()).toBe(1);
    } finally {
      handle.close();
    }
  });
});
