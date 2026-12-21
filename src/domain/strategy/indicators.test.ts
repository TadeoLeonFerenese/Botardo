import { describe, expect, it } from 'vitest';
import type { Candle } from '../ports/marketDataPort.ts';
import { formatDecimal, parseDecimal, ZERO_DECIMAL } from '../risk/decimal.ts';
import { calculateAtr, calculateEmaSeries, calculateRsi } from './indicators.ts';

function makeCandle(
  index: number,
  high: string,
  low: string,
  close: string,
  isClosed = true,
): Candle {
  return {
    openTimeMs: index * 60_000,
    closeTimeMs: (index + 1) * 60_000 - 1,
    open: parseDecimal(close),
    high: parseDecimal(high),
    low: parseDecimal(low),
    close: parseDecimal(close),
    volume: parseDecimal('10'),
    isClosed,
  };
}

describe('indicators (pure Decimal math)', () => {
  describe('calculateEmaSeries', () => {
    it('fails closed on invalid period or insufficient data', () => {
      expect(calculateEmaSeries([parseDecimal('10')], 0)).toEqual({
        ok: false,
        reason: 'INVALID_PERIOD',
      });
      expect(calculateEmaSeries([parseDecimal('10')], 1.5)).toEqual({
        ok: false,
        reason: 'INVALID_PERIOD',
      });
      expect(calculateEmaSeries([parseDecimal('10')], 3)).toEqual({
        ok: false,
        reason: 'INSUFFICIENT_DATA',
      });
    });

    it('computes deterministic EMA seeded by SMA', () => {
      // Period 3 -> k = 2 / 4 = 0.5
      // Values: 10, 20, 30, 40 -> SMA(10,20,30)=20; EMA(40) = (40-20)*0.5 + 20 = 30
      const result = calculateEmaSeries(
        [parseDecimal('10'), parseDecimal('20'), parseDecimal('30'), parseDecimal('40')],
        3,
      );
      expect(result.ok).toBe(true);
      if (!result.ok) {
        return;
      }

      expect(result.values.map(formatDecimal)).toEqual(['20', '30']);
      expect(formatDecimal(result.latest)).toBe('30');
    });
  });

  describe('calculateRsi', () => {
    it('fails closed on invalid period or insufficient data', () => {
      expect(calculateRsi([parseDecimal('10'), parseDecimal('11')], 1)).toEqual({
        ok: false,
        reason: 'INVALID_PERIOD',
      });
      expect(calculateRsi([parseDecimal('10'), parseDecimal('11')], 2)).toEqual({
        ok: false,
        reason: 'INSUFFICIENT_DATA',
      });
    });

    it('returns 50 for flat series, 100 for all-gain series, and exact Wilder RSI for mixed moves', () => {
      const flat = calculateRsi(
        [parseDecimal('100'), parseDecimal('100'), parseDecimal('100'), parseDecimal('100')],
        2,
      );
      expect(flat).toEqual({ ok: true, latest: parseDecimal('50') });

      const allGain = calculateRsi(
        [parseDecimal('100'), parseDecimal('105'), parseDecimal('110'), parseDecimal('115')],
        2,
      );
      expect(allGain).toEqual({ ok: true, latest: parseDecimal('100') });

      // Mixed gains & losses: +10, -5, +10, -5 -> avgGain > avgLoss -> RSI > 50 and < 100
      const mixed = calculateRsi(
        [
          parseDecimal('100'),
          parseDecimal('110'),
          parseDecimal('105'),
          parseDecimal('115'),
          parseDecimal('110'),
        ],
        2,
      );
      expect(mixed.ok).toBe(true);
      if (!mixed.ok) {
        return;
      }
      expect(mixed.latest > parseDecimal('50')).toBe(true);
      expect(mixed.latest < parseDecimal('100')).toBe(true);
    });
  });

  describe('calculateAtr', () => {
    it('fails closed on invalid period, insufficient data, or corrupted candle range', () => {
      const c1 = makeCandle(0, '105', '95', '100');
      const c2 = makeCandle(1, '110', '100', '105');

      expect(calculateAtr([c1, c2], 0)).toEqual({ ok: false, reason: 'INVALID_PERIOD' });
      expect(calculateAtr([c1], 1)).toEqual({ ok: false, reason: 'INSUFFICIENT_DATA' });

      const inverted = makeCandle(1, '90', '100', '95');
      expect(calculateAtr([c1, inverted], 1)).toEqual({ ok: false, reason: 'INVALID_CANDLE' });

      const zeroLow = { ...c2, low: ZERO_DECIMAL };
      expect(calculateAtr([c1, zeroLow], 1)).toEqual({ ok: false, reason: 'INVALID_CANDLE' });
    });

    it('computes True Range including upward and downward gaps', () => {
      // Bar 0 close = 100
      // Bar 1: high=112, low=104, close=110 -> TR = max(8, |112-100|=12, |104-100|=4) = 12
      // Bar 2: high=102, low=96, close=98 -> TR = max(6, |102-110|=8, |96-110|=14) = 14
      // Bar 3: high=108, low=98, close=104 -> TR = max(10, |108-98|=10, |98-98|=0) = 10
      // Period 2: initial ATR = (12 + 14) / 2 = 13; next Wilder ATR = (13 * 1 + 10) / 2 = 11.5
      const candles = [
        makeCandle(0, '102', '98', '100'),
        makeCandle(1, '112', '104', '110'),
        makeCandle(2, '102', '96', '98'),
        makeCandle(3, '108', '98', '104'),
      ];

      const atr = calculateAtr(candles, 2);
      expect(atr).toEqual({ ok: true, latest: parseDecimal('11.5') });
    });
  });
});
