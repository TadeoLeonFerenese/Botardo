import { describe, expect, it } from 'vitest';
import {
  createSpotOrderIntent,
  type SpotOrder,
  transitionOrderState,
} from '../domain/orders/orderStateMachine.ts';
import type { AlertEvent, AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { AuditEventInput, BotRepositoryPort } from '../domain/ports/botRepositoryPort.ts';
import type { ExchangeOrderSnapshot, ExchangePort } from '../domain/ports/exchangePort.ts';
import { formatDecimal, parseDecimal, ZERO_DECIMAL } from '../domain/risk/decimal.ts';
import { reconcilePendingOrders } from './reconcilePendingOrders.ts';

const FIXED_NOW = 1_700_000_010_000;

function makeOrder(idSuffix: string): SpotOrder {
  const intent = createSpotOrderIntent({
    clientOrderId: `bot_t_${idSuffix.padEnd(24, '0')}`,
    mode: 'TESTNET',
    symbol: 'BTCUSDT',
    side: 'BUY',
    orderType: 'MARKET',
    quantity: parseDecimal('1'),
    createdAtMs: 1_700_000_000_000,
  });
  if (!intent.ok) {
    throw new Error('Failed to create test order');
  }
  return intent.order;
}

function createReconcileHarness(
  initialOrders: readonly SpotOrder[],
  lookupImpl: (symbol: string, clientOrderId: string) => Promise<ExchangeOrderSnapshot | null>,
) {
  const store = new Map<string, SpotOrder>(initialOrders.map((o) => [o.clientOrderId, o]));
  const audits: AuditEventInput[] = [];
  const alerts: AlertEvent[] = [];

  const repository: Pick<
    BotRepositoryPort,
    'listOrdersPendingReconciliation' | 'updateOrder' | 'appendAuditEvent'
  > = {
    listOrdersPendingReconciliation: () => Promise.resolve([...store.values()]),
    updateOrder: (order) => {
      store.set(order.clientOrderId, order);
      return Promise.resolve();
    },
    appendAuditEvent: (event) => {
      audits.push(event);
      return Promise.resolve();
    },
  };

  const exchange: Pick<ExchangePort, 'getOrderByClientOrderId'> = {
    getOrderByClientOrderId: lookupImpl,
  };

  const alertNotifier: AlertNotifierPort = {
    notify: (alert) => {
      alerts.push(alert);
      return Promise.resolve();
    },
  };

  return {
    deps: { repository, exchange, alerts: alertNotifier },
    store,
    audits,
    alerts,
  };
}

describe('reconcilePendingOrders (startup & crash recovery)', () => {
  it('resolves absent PENDING_SUBMIT and UNKNOWN_OUTCOME orders to FAILED_BEFORE_EXCHANGE', async () => {
    const pending = makeOrder('1111');
    const unkBase = makeOrder('2222');
    const unkRes = transitionOrderState(unkBase, {
      nextStatus: 'UNKNOWN_OUTCOME',
      updatedAtMs: 1_700_000_001_000,
    });
    if (!unkRes.ok) throw new Error('setup failed');

    const h = createReconcileHarness([pending, unkRes.order], () => Promise.resolve(null));
    const summary = await reconcilePendingOrders(h.deps, FIXED_NOW);

    expect(summary).toEqual({
      checked: 2,
      updated: 2,
      unchanged: 0,
      unresolved: [],
      errors: [],
    });
    expect(h.store.get(pending.clientOrderId)?.status).toBe('FAILED_BEFORE_EXCHANGE');
    expect(h.store.get(unkRes.order.clientOrderId)?.status).toBe('FAILED_BEFORE_EXCHANGE');
    expect(h.audits).toHaveLength(2);
  });

  it('advances UNKNOWN_OUTCOME to FILLED and counts unchanged SUBMITTED orders', async () => {
    const unkBase = makeOrder('3333');
    const unkRes = transitionOrderState(unkBase, {
      nextStatus: 'UNKNOWN_OUTCOME',
      updatedAtMs: 1_700_000_001_000,
    });
    const subBase = makeOrder('4444');
    const subRes = transitionOrderState(subBase, {
      nextStatus: 'SUBMITTED',
      exchangeOrderId: 'bin-4444',
      updatedAtMs: 1_700_000_001_000,
    });
    if (!unkRes.ok || !subRes.ok) throw new Error('setup failed');

    const h = createReconcileHarness([unkRes.order, subRes.order], (_sym, id) => {
      if (id === unkRes.order.clientOrderId) {
        return Promise.resolve({
          clientOrderId: id,
          exchangeOrderId: 'bin-3333',
          status: 'FILLED',
          executedQuantity: parseDecimal('1'),
          updatedAtMs: FIXED_NOW,
        });
      }
      return Promise.resolve({
        clientOrderId: id,
        exchangeOrderId: 'bin-4444',
        status: 'SUBMITTED',
        executedQuantity: ZERO_DECIMAL,
        updatedAtMs: FIXED_NOW,
      });
    });

    const summary = await reconcilePendingOrders(h.deps, FIXED_NOW);
    expect(summary).toEqual({
      checked: 2,
      updated: 1,
      unchanged: 1,
      unresolved: [],
      errors: [],
    });
    const filledOrder = h.store.get(unkRes.order.clientOrderId);
    expect(filledOrder?.status).toBe('FILLED');
    expect(formatDecimal(filledOrder?.filledQuantity ?? ZERO_DECIMAL)).toBe('1');
  });

  it('emits CRITICAL alert and marks unresolved when a SUBMITTED order is missing on exchange', async () => {
    const subBase = makeOrder('5555');
    const subRes = transitionOrderState(subBase, {
      nextStatus: 'SUBMITTED',
      exchangeOrderId: 'bin-5555',
      updatedAtMs: 1_700_000_001_000,
    });
    if (!subRes.ok) throw new Error('setup failed');

    const h = createReconcileHarness([subRes.order], () => Promise.resolve(null));
    const summary = await reconcilePendingOrders(h.deps, FIXED_NOW);

    expect(summary.unresolved).toEqual([subRes.order.clientOrderId]);
    expect(summary.updated).toBe(0);
    expect(h.store.get(subRes.order.clientOrderId)?.status).toBe('SUBMITTED');
    expect(h.alerts).toHaveLength(1);
    expect(h.alerts[0]?.severity).toBe('CRITICAL');
    expect(h.alerts[0]?.code).toBe('RECONCILIATION_MISSING_ORDER');
  });

  it('isolates per-order transport failures and still reconciles subsequent orders', async () => {
    const failingOrder = makeOrder('6666');
    const healthyBase = makeOrder('7777');
    const healthyOrder = transitionOrderState(healthyBase, {
      nextStatus: 'UNKNOWN_OUTCOME',
      updatedAtMs: 1_700_000_001_000,
    });
    if (!healthyOrder.ok) throw new Error('setup failed');

    const h = createReconcileHarness([failingOrder, healthyOrder.order], (_sym, id) => {
      if (id === failingOrder.clientOrderId) {
        return Promise.reject(new Error('Network timeout'));
      }
      return Promise.resolve({
        clientOrderId: id,
        exchangeOrderId: 'bin-7777',
        status: 'FILLED',
        executedQuantity: parseDecimal('1'),
        updatedAtMs: FIXED_NOW,
      });
    });

    const summary = await reconcilePendingOrders(h.deps, FIXED_NOW);
    expect(summary.checked).toBe(2);
    expect(summary.updated).toBe(1);
    expect(summary.errors).toEqual([
      { clientOrderId: failingOrder.clientOrderId, message: 'Network timeout' },
    ]);
    expect(h.store.get(healthyOrder.order.clientOrderId)?.status).toBe('FILLED');
  });
});
