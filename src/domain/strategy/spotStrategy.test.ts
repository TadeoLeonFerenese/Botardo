import { describe, expect, it } from 'vitest';
import type { Candle } from '../ports/marketDataPort.ts';
import { parseDecimal } from '../risk/decimal.ts';
import { evaluateSpotStrategy, type SpotStrategyConfig } from './spotStrategy.ts';

const CONFIG: SpotStrategyConfig = {
  strategyId: 'ema-rsi-spot',
  fastEmaPeriod: 3,
  slowEmaPeriod: 5,
  rsiPeriod: 3,
  rsiBuyMin: parseDecimal('50'),
  rsiBuyMax: parseDecimal('80'),
  rsiOverboughtExit: parseDecimal('90'),
  atrPeriod: 3,
  atrStopMultiplier: parseDecimal('2'),
  minStopLossPct: parseDecimal('1'),
  maxStopLossPct: parseDecimal('5'),
};

function buildCandles(closes: readonly number[], spread = 1, closedAll = true): Candle[] {
  return closes.map((close, idx) => ({
    openTimeMs: idx * 60_000,
    closeTimeMs: (idx + 1) * 60_000 - 1,
    open: parseDecimal(String(close)),
    high: parseDecimal(String(close + spread)),
    low: parseDecimal(String(close - spread)),
    close: parseDecimal(String(close)),
    volume: parseDecimal('100'),
    isClosed: closedAll ? true : idx < closes.length - 1,
  }));
}

describe('spotStrategy', () => {
  it('fails closed on invalid configuration, non-monotonic timestamps, or insufficient closed candles', () => {
    const candles = buildCandles([100, 101, 102, 103, 104, 105]);

    expect(
      evaluateSpotStrategy({
        candles,
        hasOpenPosition: false,
        config: { ...CONFIG, fastEmaPeriod: 5, slowEmaPeriod: 5 },
      }),
    ).toEqual({ action: 'HOLD', reason: 'INVALID_CONFIG' });

    expect(
      evaluateSpotStrategy({
        candles,
        hasOpenPosition: false,
        config: { ...CONFIG, strategyId: '   ' },
      }),
    ).toEqual({ action: 'HOLD', reason: 'INVALID_CONFIG' });

    expect(
      evaluateSpotStrategy({
        candles: buildCandles([100, 101, 102, 103, 104], 1, false),
        hasOpenPosition: false,
        config: CONFIG,
      }),
    ).toEqual({ action: 'HOLD', reason: 'INSUFFICIENT_CLOSED_CANDLES' });

    const outOfOrder = buildCandles([100, 101, 102, 103, 104, 105]);
    const [c0, c1, c2, ...rest] = outOfOrder;
    if (c0 !== undefined && c1 !== undefined && c2 !== undefined) {
      expect(
        evaluateSpotStrategy({
          candles: [c0, c2, c1, ...rest],
          hasOpenPosition: false,
          config: CONFIG,
        }),
      ).toEqual({ action: 'HOLD', reason: 'INVALID_CANDLE_DATA' });
    }

    const badRange = buildCandles([100, 101, 102, 103, 104, 105]);
    const last = badRange[5];
    if (last !== undefined) {
      badRange[5] = { ...last, high: parseDecimal('90'), low: parseDecimal('105') };
    }
    expect(
      evaluateSpotStrategy({
        candles: badRange,
        hasOpenPosition: false,
        config: CONFIG,
      }),
    ).toEqual({ action: 'HOLD', reason: 'INVALID_CANDLE_DATA' });
  });

  it('emits BUY with clamped ATR stop-loss when flat on bullish momentum and HOLD when already in position', () => {
    // Mixed pullback then climb so fastEma > slowEma, lastClose > fastEma, and RSI in [50, 80]
    const bullishCandles = buildCandles([100, 102, 99, 101, 100, 103, 102, 105], 1);

    const buyDecision = evaluateSpotStrategy({
      candles: bullishCandles,
      hasOpenPosition: false,
      config: { ...CONFIG, atrStopMultiplier: parseDecimal('1') },
    });

    expect(buyDecision.action).toBe('BUY');
    if (buyDecision.action === 'BUY') {
      expect(buyDecision.reason).toBe('BULLISH_EMA_MOMENTUM');
      expect(buyDecision.referencePrice).toBe(parseDecimal('105'));
      expect(buyDecision.suggestedStopLossPct > CONFIG.minStopLossPct).toBe(true);
      expect(buyDecision.suggestedStopLossPct < CONFIG.maxStopLossPct).toBe(true);
    }

    // Same bullish candles when already holding must HOLD (ALREADY_IN_POSITION)
    const holdInPosition = evaluateSpotStrategy({
      candles: bullishCandles,
      hasOpenPosition: true,
      config: CONFIG,
    });
    expect(holdInPosition.action).toBe('HOLD');
    if (holdInPosition.action === 'HOLD') {
      expect(holdInPosition.reason).toBe('ALREADY_IN_POSITION');
    }

    // Clamping test: ultra-tight spread clamps up to minStopLossPct (1%), huge spread clamps down to maxStopLossPct (5%)
    const tightStop = evaluateSpotStrategy({
      candles: buildCandles([100, 102, 99, 101, 100, 103, 102, 105], 0.01),
      hasOpenPosition: false,
      config: { ...CONFIG, atrStopMultiplier: parseDecimal('0.1') },
    });
    expect(tightStop.action).toBe('BUY');
    if (tightStop.action === 'BUY') {
      expect(tightStop.suggestedStopLossPct).toBe(CONFIG.minStopLossPct);
    }

    const wideStop = evaluateSpotStrategy({
      candles: buildCandles([100, 102, 99, 101, 100, 103, 102, 105], 10),
      hasOpenPosition: false,
      config: { ...CONFIG, atrStopMultiplier: parseDecimal('5') },
    });
    expect(wideStop.action).toBe('BUY');
    if (wideStop.action === 'BUY') {
      expect(wideStop.suggestedStopLossPct).toBe(CONFIG.maxStopLossPct);
    }
  });

  it('emits SELL on bearish EMA crossover or RSI overbought exit, and HOLD when flat or neutral', () => {
    const bearishCandles = buildCandles([110, 109, 108, 106, 104, 101, 98, 95]);

    const sellBearish = evaluateSpotStrategy({
      candles: bearishCandles,
      hasOpenPosition: true,
      config: CONFIG,
    });
    expect(sellBearish.action).toBe('SELL');
    if (sellBearish.action === 'SELL') {
      expect(sellBearish.reason).toBe('BEARISH_EMA_CROSSOVER');
    }

    // Flat on bearish candles -> HOLD (NO_POSITION_TO_SELL or NO_SIGNAL)
    const flatBearish = evaluateSpotStrategy({
      candles: bearishCandles,
      hasOpenPosition: false,
      config: CONFIG,
    });
    expect(flatBearish.action).toBe('HOLD');
    if (flatBearish.action === 'HOLD') {
      expect(flatBearish.reason).toBe('NO_SIGNAL');
    }

    // Pure vertical rally -> RSI = 100 >= rsiOverboughtExit (90) -> SELL when in position
    const overboughtCandles = buildCandles([100, 105, 110, 115, 120, 125, 130, 135]);
    const sellOverbought = evaluateSpotStrategy({
      candles: overboughtCandles,
      hasOpenPosition: true,
      config: CONFIG,
    });
    expect(sellOverbought.action).toBe('SELL');
    if (sellOverbought.action === 'SELL') {
      expect(sellOverbought.reason).toBe('RSI_OVERBOUGHT_EXIT');
    }
  });
});
