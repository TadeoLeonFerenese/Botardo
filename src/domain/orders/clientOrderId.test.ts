import { describe, expect, it } from 'vitest';
import {
  CLIENT_ORDER_ID_MAX_LENGTH,
  generateClientOrderId,
  isValidClientOrderId,
} from './clientOrderId.ts';

describe('clientOrderId (deterministic Binance-Spot-safe idempotency key)', () => {
  const baseInput = {
    mode: 'TESTNET' as const,
    strategyId: 'shadow-v1',
    symbol: 'BTCUSDT',
    side: 'BUY' as const,
    intentId: 'sig-42',
  };

  it('produces identical 30-char TESTNET IDs for identical inputs', () => {
    expect(CLIENT_ORDER_ID_MAX_LENGTH).toBe(36);

    const first = generateClientOrderId(baseInput);
    const second = generateClientOrderId(baseInput);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.clientOrderId).toBe(second.clientOrderId);
      expect(first.clientOrderId).toMatch(/^bot_t_[0-9a-f]{24}$/);
      expect(first.clientOrderId).toHaveLength(30);
      expect(isValidClientOrderId(first.clientOrderId)).toBe(true);
    }
  });

  it('produces distinct IDs when mode, strategyId, symbol, side, or intentId changes', () => {
    const base = generateClientOrderId(baseInput);
    const live = generateClientOrderId({ ...baseInput, mode: 'LIVE' });
    const diffStrategy = generateClientOrderId({ ...baseInput, strategyId: 'shadow-v2' });
    const diffSymbol = generateClientOrderId({ ...baseInput, symbol: 'ETHUSDT' });
    const diffSide = generateClientOrderId({ ...baseInput, side: 'SELL' });
    const diffIntent = generateClientOrderId({ ...baseInput, intentId: 'sig-43' });

    expect(
      base.ok && live.ok && diffStrategy.ok && diffSymbol.ok && diffSide.ok && diffIntent.ok,
    ).toBe(true);
    if (base.ok && live.ok && diffStrategy.ok && diffSymbol.ok && diffSide.ok && diffIntent.ok) {
      expect(live.clientOrderId).toMatch(/^bot_l_[0-9a-f]{24}$/);
      const ids = new Set([
        base.clientOrderId,
        live.clientOrderId,
        diffStrategy.clientOrderId,
        diffSymbol.clientOrderId,
        diffSide.clientOrderId,
        diffIntent.clientOrderId,
      ]);
      expect(ids.size).toBe(6);
    }
  });

  it('avoids delimiter collisions via length-prefixed framing and normalizes symbol case/whitespace', () => {
    const a = generateClientOrderId({ ...baseInput, strategyId: 'ab', intentId: 'c' });
    const b = generateClientOrderId({ ...baseInput, strategyId: 'a', intentId: 'bc' });
    const lowerSymbol = generateClientOrderId({ ...baseInput, symbol: '  btcusdt  ' });
    const upperSymbol = generateClientOrderId(baseInput);

    expect(a.ok && b.ok && lowerSymbol.ok && upperSymbol.ok).toBe(true);
    if (a.ok && b.ok && lowerSymbol.ok && upperSymbol.ok) {
      expect(a.clientOrderId).not.toBe(b.clientOrderId);
      expect(lowerSymbol.clientOrderId).toBe(upperSymbol.clientOrderId);
    }
  });

  it('rejects blank strategyId, symbol, or intentId', () => {
    expect(generateClientOrderId({ ...baseInput, strategyId: '   ' })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(generateClientOrderId({ ...baseInput, symbol: '' })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(generateClientOrderId({ ...baseInput, intentId: '  ' })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
  });

  it('validates Binance Spot newClientOrderId length and character set', () => {
    expect(isValidClientOrderId('bot_t_0123456789abcdef01234567')).toBe(true);
    expect(isValidClientOrderId('a'.repeat(36))).toBe(true);
    expect(isValidClientOrderId('a'.repeat(37))).toBe(false);
    expect(isValidClientOrderId('')).toBe(false);
    expect(isValidClientOrderId('has space')).toBe(false);
    expect(isValidClientOrderId('bad$char')).toBe(false);
  });
});
