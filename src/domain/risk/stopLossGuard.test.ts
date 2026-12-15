import { describe, expect, it } from 'vitest';
import { formatDecimal, parseDecimal } from './decimal.ts';
import { evaluateStopLoss } from './stopLossGuard.ts';

describe('evaluateStopLoss (hard spot-long stop-loss guard)', () => {
  it('triggers when currentPrice equals or drops below stopLossPrice', () => {
    const exact = evaluateStopLoss({
      entryPrice: parseDecimal('100'),
      currentPrice: parseDecimal('98'),
      stopLossPct: parseDecimal('2'),
    });
    expect(exact.ok).toBe(true);
    if (exact.ok) {
      expect(exact.triggered).toBe(true);
      expect(formatDecimal(exact.stopLossPrice)).toBe('98');
    }

    const below = evaluateStopLoss({
      entryPrice: parseDecimal('100'),
      currentPrice: parseDecimal('97.5'),
      stopLossPct: parseDecimal('2'),
    });
    expect(below.ok).toBe(true);
    if (below.ok) {
      expect(below.triggered).toBe(true);
      expect(formatDecimal(below.stopLossPrice)).toBe('98');
    }
  });

  it('does not trigger when currentPrice is strictly above stopLossPrice', () => {
    const result = evaluateStopLoss({
      entryPrice: parseDecimal('100'),
      currentPrice: parseDecimal('98.01'),
      stopLossPct: parseDecimal('2'),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.triggered).toBe(false);
      expect(formatDecimal(result.stopLossPrice)).toBe('98');
    }
  });

  it('rounds stopLossPrice conservatively UP (ceil) on sub-satoshi fractions', () => {
    // 0.00000001 * (1 - 0.50) = 0.000000005 -> ceil = 0.00000001
    const result = evaluateStopLoss({
      entryPrice: parseDecimal('0.00000001'),
      currentPrice: parseDecimal('0.00000001'),
      stopLossPct: parseDecimal('50'),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(formatDecimal(result.stopLossPrice)).toBe('0.00000001');
      expect(result.triggered).toBe(true);
    }
  });

  it('rejects non-positive prices or out-of-range stopLossPct', () => {
    expect(
      evaluateStopLoss({
        entryPrice: parseDecimal('0'),
        currentPrice: parseDecimal('100'),
        stopLossPct: parseDecimal('2'),
      }),
    ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

    expect(
      evaluateStopLoss({
        entryPrice: parseDecimal('100'),
        currentPrice: parseDecimal('0'),
        stopLossPct: parseDecimal('2'),
      }),
    ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

    expect(
      evaluateStopLoss({
        entryPrice: parseDecimal('100'),
        currentPrice: parseDecimal('99'),
        stopLossPct: parseDecimal('0'),
      }),
    ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

    expect(
      evaluateStopLoss({
        entryPrice: parseDecimal('100'),
        currentPrice: parseDecimal('99'),
        stopLossPct: parseDecimal('100'),
      }),
    ).toEqual({ ok: false, reason: 'INVALID_INPUT' });
  });
});
