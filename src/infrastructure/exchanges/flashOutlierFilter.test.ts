import { describe, expect, it } from 'vitest';
import { parseDecimal } from '../../domain/risk/decimal.ts';
import {
  DEFAULT_SIGMA_THRESHOLD,
  evaluateFlashOutlier,
  MIN_REFERENCE_WINDOW,
} from './flashOutlierFilter.ts';

describe('evaluateFlashOutlier (>4σ price anomaly filter)', () => {
  const windowPrices = ['100', '101', '99', '100.5', '99.5'].map(parseDecimal);

  it('accepts normal market ticks within 4σ', () => {
    expect(DEFAULT_SIGMA_THRESHOLD).toBe(4);
    expect(MIN_REFERENCE_WINDOW).toBe(5);

    const result = evaluateFlashOutlier(parseDecimal('102'), windowPrices);
    expect(result.accepted).toBe(true);
    if (result.accepted) {
      expect(result.zScore).toBeGreaterThan(0);
      expect(result.zScore).toBeLessThanOrEqual(4);
    }
  });

  it('rejects flash spikes and flash crashes exceeding 4σ', () => {
    const spike = evaluateFlashOutlier(parseDecimal('120'), windowPrices);
    expect(spike.accepted).toBe(false);
    if (!spike.accepted && spike.reason === 'FLASH_OUTLIER') {
      expect(spike.zScore).toBeGreaterThan(4);
    } else {
      expect.unreachable('Expected FLASH_OUTLIER for spike');
    }

    const crash = evaluateFlashOutlier(parseDecimal('80'), windowPrices);
    expect(crash.accepted).toBe(false);
    if (!crash.accepted && crash.reason === 'FLASH_OUTLIER') {
      expect(crash.zScore).toBeGreaterThan(4);
    } else {
      expect.unreachable('Expected FLASH_OUTLIER for crash');
    }
  });

  it('handles zero-variance flat windows by accepting exact match and rejecting deviations', () => {
    const flatWindow = ['100', '100', '100', '100', '100'].map(parseDecimal);

    expect(evaluateFlashOutlier(parseDecimal('100'), flatWindow)).toEqual({
      accepted: true,
      zScore: 0,
    });
    expect(evaluateFlashOutlier(parseDecimal('100.01'), flatWindow)).toEqual({
      accepted: false,
      reason: 'FLASH_OUTLIER',
      zScore: Number.POSITIVE_INFINITY,
    });
  });

  it('rejects insufficient history or invalid inputs', () => {
    const shortWindow = ['100', '101', '99', '100'].map(parseDecimal);
    expect(evaluateFlashOutlier(parseDecimal('100'), shortWindow)).toEqual({
      accepted: false,
      reason: 'INSUFFICIENT_HISTORY',
    });

    expect(evaluateFlashOutlier(parseDecimal('0'), windowPrices)).toEqual({
      accepted: false,
      reason: 'INVALID_INPUT',
    });
    expect(evaluateFlashOutlier(parseDecimal('100'), windowPrices, 0)).toEqual({
      accepted: false,
      reason: 'INVALID_INPUT',
    });
    expect(
      evaluateFlashOutlier(parseDecimal('100'), [...windowPrices.slice(0, 4), parseDecimal('-1')]),
    ).toEqual({
      accepted: false,
      reason: 'INVALID_INPUT',
    });
  });
});
