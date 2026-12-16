import { describe, expect, it } from 'vitest';
import { formatDecimal, parseDecimal, ZERO_DECIMAL } from '../risk/decimal.ts';
import {
  createSpotOrderIntent,
  isTerminalOrderStatus,
  ORDER_SIDES,
  ORDER_STATUSES,
  ORDER_TYPES,
  type SpotOrder,
  TERMINAL_ORDER_STATUSES,
  transitionOrderState,
} from './orderStateMachine.ts';

const VALID_CLIENT_ORDER_ID = 'bot_t_0123456789abcdef01234567';

function createBaseOrder(): SpotOrder {
  const result = createSpotOrderIntent({
    clientOrderId: VALID_CLIENT_ORDER_ID,
    mode: 'TESTNET',
    symbol: 'btcusdt',
    side: 'BUY',
    orderType: 'MARKET',
    quantity: parseDecimal('1'),
    createdAtMs: 1_700_000_000_000,
  });
  if (!result.ok) {
    throw new Error(`Unexpected intent failure: ${result.reason}`);
  }
  return result.order;
}

describe('orderStateMachine (spot order lifecycle & reconciliation)', () => {
  it('creates valid MARKET and LIMIT spot order intents in PENDING_SUBMIT', () => {
    expect(ORDER_SIDES).toEqual(['BUY', 'SELL']);
    expect(ORDER_TYPES).toEqual(['MARKET', 'LIMIT']);
    expect(ORDER_STATUSES).toHaveLength(9);
    expect(TERMINAL_ORDER_STATUSES).toEqual([
      'FILLED',
      'CANCELED',
      'REJECTED',
      'EXPIRED',
      'FAILED_BEFORE_EXCHANGE',
    ]);

    const market = createSpotOrderIntent({
      clientOrderId: VALID_CLIENT_ORDER_ID,
      mode: 'TESTNET',
      symbol: '  btcusdt ',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: parseDecimal('0.5'),
      createdAtMs: 1_700_000_000_000,
    });
    expect(market.ok).toBe(true);
    if (market.ok) {
      expect(market.order.status).toBe('PENDING_SUBMIT');
      expect(market.order.symbol).toBe('BTCUSDT');
      expect(market.order.filledQuantity).toBe(ZERO_DECIMAL);
      expect('limitPrice' in market.order).toBe(false);
      expect(Object.isFrozen(market.order)).toBe(true);
    }

    const limit = createSpotOrderIntent({
      clientOrderId: VALID_CLIENT_ORDER_ID,
      mode: 'LIVE',
      symbol: 'ETHUSDT',
      side: 'SELL',
      orderType: 'LIMIT',
      quantity: parseDecimal('2'),
      limitPrice: parseDecimal('3500'),
      createdAtMs: 1_700_000_000_000,
    });
    expect(limit.ok).toBe(true);
    if (limit.ok) {
      expect(limit.order.status).toBe('PENDING_SUBMIT');
      expect(limit.order.limitPrice).toBe(parseDecimal('3500'));
    }
  });

  it('rejects invalid intent parameters (bad clientOrderId, blank symbol, quantity<=0, price mismatch, bad timestamp)', () => {
    const base = {
      clientOrderId: VALID_CLIENT_ORDER_ID,
      mode: 'TESTNET' as const,
      symbol: 'BTCUSDT',
      side: 'BUY' as const,
      orderType: 'MARKET' as const,
      quantity: parseDecimal('1'),
      createdAtMs: 1_700_000_000_000,
    };

    expect(createSpotOrderIntent({ ...base, clientOrderId: 'invalid id' })).toEqual({
      ok: false,
      reason: 'INVALID_CLIENT_ORDER_ID',
    });
    expect(createSpotOrderIntent({ ...base, symbol: '   ' })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(createSpotOrderIntent({ ...base, quantity: ZERO_DECIMAL })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(createSpotOrderIntent({ ...base, createdAtMs: -1 })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(createSpotOrderIntent({ ...base, limitPrice: parseDecimal('100') })).toEqual({
      ok: false,
      reason: 'INVALID_PRICE',
    });
    expect(createSpotOrderIntent({ ...base, orderType: 'LIMIT' })).toEqual({
      ok: false,
      reason: 'INVALID_PRICE',
    });
    expect(
      createSpotOrderIntent({ ...base, orderType: 'LIMIT', limitPrice: ZERO_DECIMAL }),
    ).toEqual({
      ok: false,
      reason: 'INVALID_PRICE',
    });
  });

  it('transitions PENDING_SUBMIT -> SUBMITTED -> PARTIALLY_FILLED -> PARTIALLY_FILLED -> FILLED', () => {
    const pending = createBaseOrder();

    const submitted = transitionOrderState(pending, {
      nextStatus: 'SUBMITTED',
      exchangeOrderId: 'bin-1001',
      updatedAtMs: 1_700_000_001_000,
    });
    expect(submitted.ok).toBe(true);
    if (!submitted.ok) return;
    expect(submitted.order.status).toBe('SUBMITTED');
    expect(submitted.order.exchangeOrderId).toBe('bin-1001');

    const partial1 = transitionOrderState(submitted.order, {
      nextStatus: 'PARTIALLY_FILLED',
      filledQuantity: parseDecimal('0.4'),
      updatedAtMs: 1_700_000_002_000,
    });
    expect(partial1.ok).toBe(true);
    if (!partial1.ok) return;
    expect(formatDecimal(partial1.order.filledQuantity)).toBe('0.4');

    const partial2 = transitionOrderState(partial1.order, {
      nextStatus: 'PARTIALLY_FILLED',
      filledQuantity: parseDecimal('0.75'),
      updatedAtMs: 1_700_000_003_000,
    });
    expect(partial2.ok).toBe(true);
    if (!partial2.ok) return;
    expect(formatDecimal(partial2.order.filledQuantity)).toBe('0.75');

    const filled = transitionOrderState(partial2.order, {
      nextStatus: 'FILLED',
      updatedAtMs: 1_700_000_004_000,
    });
    expect(filled.ok).toBe(true);
    if (!filled.ok) return;
    expect(filled.order.status).toBe('FILLED');
    expect(formatDecimal(filled.order.filledQuantity)).toBe('1');
    expect(isTerminalOrderStatus(filled.order.status)).toBe(true);
  });

  it('supports timeout UNKNOWN_OUTCOME and reconciliation to FILLED or FAILED_BEFORE_EXCHANGE', () => {
    const pending = createBaseOrder();

    const unknown = transitionOrderState(pending, {
      nextStatus: 'UNKNOWN_OUTCOME',
      updatedAtMs: 1_700_000_001_000,
    });
    expect(unknown.ok).toBe(true);
    if (!unknown.ok) return;
    expect(isTerminalOrderStatus(unknown.order.status)).toBe(false);

    const reconciledFilled = transitionOrderState(unknown.order, {
      nextStatus: 'FILLED',
      exchangeOrderId: 'bin-2002',
      updatedAtMs: 1_700_000_005_000,
    });
    expect(reconciledFilled.ok).toBe(true);
    if (reconciledFilled.ok) {
      expect(reconciledFilled.order.status).toBe('FILLED');
      expect(reconciledFilled.order.exchangeOrderId).toBe('bin-2002');
      expect(formatDecimal(reconciledFilled.order.filledQuantity)).toBe('1');
    }

    const reconciledFailed = transitionOrderState(unknown.order, {
      nextStatus: 'FAILED_BEFORE_EXCHANGE',
      updatedAtMs: 1_700_000_005_000,
    });
    expect(reconciledFailed.ok).toBe(true);
    if (reconciledFailed.ok) {
      expect(reconciledFailed.order.status).toBe('FAILED_BEFORE_EXCHANGE');
      expect(reconciledFailed.order.filledQuantity).toBe(ZERO_DECIMAL);
    }
  });

  it.each(TERMINAL_ORDER_STATUSES)(
    'rejects any transition out of terminal state %s',
    (terminalStatus) => {
      const pending = createBaseOrder();
      const unknown = transitionOrderState(pending, {
        nextStatus: 'UNKNOWN_OUTCOME',
        updatedAtMs: 1_700_000_001_000,
      });
      expect(unknown.ok).toBe(true);
      if (!unknown.ok) return;

      const terminal = transitionOrderState(unknown.order, {
        nextStatus: terminalStatus,
        updatedAtMs: 1_700_000_002_000,
      });
      expect(terminal.ok).toBe(true);
      if (!terminal.ok) return;

      expect(isTerminalOrderStatus(terminal.order.status)).toBe(true);
      expect(
        transitionOrderState(terminal.order, {
          nextStatus: 'CANCELED',
          updatedAtMs: 1_700_000_003_000,
        }),
      ).toEqual({ ok: false, reason: 'TERMINAL_STATE' });
    },
  );

  it('rejects illegal transitions, missing exchangeOrderId on SUBMITTED, bad timestamps, and invalid fill quantities', () => {
    const pending = createBaseOrder();

    // Missing or blank exchangeOrderId on SUBMITTED
    expect(
      transitionOrderState(pending, {
        nextStatus: 'SUBMITTED',
        updatedAtMs: 1_700_000_001_000,
      }),
    ).toEqual({ ok: false, reason: 'MISSING_EXCHANGE_ORDER_ID' });
    expect(
      transitionOrderState(pending, {
        nextStatus: 'SUBMITTED',
        exchangeOrderId: '   ',
        updatedAtMs: 1_700_000_001_000,
      }),
    ).toEqual({ ok: false, reason: 'MISSING_EXCHANGE_ORDER_ID' });

    // Timestamp moving backwards
    expect(
      transitionOrderState(pending, {
        nextStatus: 'UNKNOWN_OUTCOME',
        updatedAtMs: pending.createdAtMs - 1,
      }),
    ).toEqual({ ok: false, reason: 'INVALID_TIMESTAMP' });

    // Illegal jump PENDING_SUBMIT -> FILLED directly
    expect(
      transitionOrderState(pending, {
        nextStatus: 'FILLED',
        updatedAtMs: 1_700_000_001_000,
      }),
    ).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });

    const submitted = transitionOrderState(pending, {
      nextStatus: 'SUBMITTED',
      exchangeOrderId: 'bin-3003',
      updatedAtMs: 1_700_000_001_000,
    });
    expect(submitted.ok).toBe(true);
    if (!submitted.ok) return;

    // Illegal backwards jump SUBMITTED -> PENDING_SUBMIT
    expect(
      transitionOrderState(submitted.order, {
        nextStatus: 'PENDING_SUBMIT',
        updatedAtMs: 1_700_000_002_000,
      }),
    ).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });

    // PARTIALLY_FILLED without quantity, with 0, or >= order.quantity
    expect(
      transitionOrderState(submitted.order, {
        nextStatus: 'PARTIALLY_FILLED',
        updatedAtMs: 1_700_000_002_000,
      }),
    ).toEqual({ ok: false, reason: 'INVALID_QUANTITY' });
    expect(
      transitionOrderState(submitted.order, {
        nextStatus: 'PARTIALLY_FILLED',
        filledQuantity: ZERO_DECIMAL,
        updatedAtMs: 1_700_000_002_000,
      }),
    ).toEqual({ ok: false, reason: 'INVALID_QUANTITY' });
    expect(
      transitionOrderState(submitted.order, {
        nextStatus: 'PARTIALLY_FILLED',
        filledQuantity: parseDecimal('1'),
        updatedAtMs: 1_700_000_002_000,
      }),
    ).toEqual({ ok: false, reason: 'INVALID_QUANTITY' });

    // Non-monotonic PARTIALLY_FILLED -> PARTIALLY_FILLED
    const partial = transitionOrderState(submitted.order, {
      nextStatus: 'PARTIALLY_FILLED',
      filledQuantity: parseDecimal('0.5'),
      updatedAtMs: 1_700_000_002_000,
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;

    expect(
      transitionOrderState(partial.order, {
        nextStatus: 'PARTIALLY_FILLED',
        filledQuantity: parseDecimal('0.5'),
        updatedAtMs: 1_700_000_003_000,
      }),
    ).toEqual({ ok: false, reason: 'INVALID_QUANTITY' });
  });
});
