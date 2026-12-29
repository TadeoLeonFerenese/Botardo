import { describe, expect, it } from 'vitest';
import type { Candle } from '../ports/marketDataPort.ts';
import { parseDecimal } from '../risk/decimal.ts';
import { evaluateSpotStrategy } from './spotStrategy.ts';
import {
  DEFAULT_STRATEGY_PROFILE,
  getSpotStrategyConfig,
  STRATEGY_PROFILES,
} from './strategyProfiles.ts';

function buildCandles(count: number): Candle[] {
  return Array.from({ length: count }, (_, idx) => {
    const close = 100 + idx;
    return {
      openTimeMs: idx * 60_000,
      closeTimeMs: (idx + 1) * 60_000 - 1,
      open: parseDecimal(String(close)),
      high: parseDecimal(String(close + 1)),
      low: parseDecimal(String(close - 1)),
      close: parseDecimal(String(close)),
      volume: parseDecimal('100'),
      isClosed: true,
    };
  });
}

describe('strategyProfiles', () => {
  it('exposes valid SpotStrategyConfig presets accepted by evaluateSpotStrategy', () => {
    expect(DEFAULT_STRATEGY_PROFILE).toBe('BALANCED');
    const candles = buildCandles(35);

    for (const profile of STRATEGY_PROFILES) {
      const config = getSpotStrategyConfig(profile);
      const decision = evaluateSpotStrategy({
        candles,
        hasOpenPosition: false,
        config,
      });
      if (decision.action === 'HOLD') {
        expect(decision.reason).not.toBe('INVALID_CONFIG');
      }
    }

    const balanced = getSpotStrategyConfig('BALANCED');
    const aggressive = getSpotStrategyConfig('AGGRESSIVE');
    expect(aggressive.fastEmaPeriod).toBeLessThan(balanced.fastEmaPeriod);
    expect(aggressive.slowEmaPeriod).toBeLessThan(balanced.slowEmaPeriod);
    expect(aggressive.rsiBuyMin < balanced.rsiBuyMin).toBe(true);
  });
});
