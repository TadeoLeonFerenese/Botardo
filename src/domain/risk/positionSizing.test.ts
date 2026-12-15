import { describe, expect, it } from 'vitest';
import { formatDecimal, parseDecimal } from './decimal.ts';
import { calculateSpotPositionSize } from './positionSizing.ts';

describe('calculateSpotPositionSize', () => {
  it('clamps requested USD by MAX_POSITION_USD and quantizes quantity down to stepSize', () => {
    const result = calculateSpotPositionSize({
      maxCapitalUsd: parseDecimal('1000'),
      currentExposureUsd: parseDecimal('0'),
      maxPositionUsd: parseDecimal('100'),
      requestedUsd: parseDecimal('250'),
      entryPrice: parseDecimal('60000'),
      stepSize: parseDecimal('0.0001'),
      minNotionalUsd: parseDecimal('10'),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(formatDecimal(result.quantity)).toBe('0.0016');
      expect(formatDecimal(result.notionalUsd)).toBe('96');
      expect(formatDecimal(result.cappedBudgetUsd)).toBe('100');
    }
  });

  it('clamps requested USD by remaining capital when exposure reduces available budget', () => {
    const result = calculateSpotPositionSize({
      maxCapitalUsd: parseDecimal('1000'),
      currentExposureUsd: parseDecimal('960'),
      maxPositionUsd: parseDecimal('100'),
      requestedUsd: parseDecimal('80'),
      entryPrice: parseDecimal('20'),
      stepSize: parseDecimal('0.5'),
      minNotionalUsd: parseDecimal('10'),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(formatDecimal(result.cappedBudgetUsd)).toBe('40');
      expect(formatDecimal(result.quantity)).toBe('2');
      expect(formatDecimal(result.notionalUsd)).toBe('40');
    }
  });

  it('rejects when remaining capital is exhausted', () => {
    const result = calculateSpotPositionSize({
      maxCapitalUsd: parseDecimal('1000'),
      currentExposureUsd: parseDecimal('1000'),
      maxPositionUsd: parseDecimal('100'),
      requestedUsd: parseDecimal('50'),
      entryPrice: parseDecimal('100'),
      stepSize: parseDecimal('0.01'),
      minNotionalUsd: parseDecimal('10'),
    });

    expect(result).toEqual({ ok: false, reason: 'CAPITAL_EXHAUSTED' });
  });

  it('rejects when quantized quantity rounds down to zero', () => {
    const result = calculateSpotPositionSize({
      maxCapitalUsd: parseDecimal('1000'),
      currentExposureUsd: parseDecimal('0'),
      maxPositionUsd: parseDecimal('100'),
      requestedUsd: parseDecimal('5'),
      entryPrice: parseDecimal('100000'),
      stepSize: parseDecimal('0.001'),
      minNotionalUsd: parseDecimal('1'),
    });

    expect(result).toEqual({ ok: false, reason: 'ZERO_QUANTITY' });
  });

  it('rejects when final notional is below minNotionalUsd', () => {
    const result = calculateSpotPositionSize({
      maxCapitalUsd: parseDecimal('1000'),
      currentExposureUsd: parseDecimal('0'),
      maxPositionUsd: parseDecimal('100'),
      requestedUsd: parseDecimal('12'),
      entryPrice: parseDecimal('5'),
      stepSize: parseDecimal('1'),
      minNotionalUsd: parseDecimal('11'),
    });

    // floor(12 / 5) = 2 -> notional = 10 < 11
    expect(result).toEqual({ ok: false, reason: 'BELOW_MIN_NOTIONAL' });
  });

  it('rejects non-positive limits, price, stepSize, or negative exposure/minNotional', () => {
    const base = {
      maxCapitalUsd: parseDecimal('1000'),
      currentExposureUsd: parseDecimal('0'),
      maxPositionUsd: parseDecimal('100'),
      requestedUsd: parseDecimal('50'),
      entryPrice: parseDecimal('100'),
      stepSize: parseDecimal('0.01'),
      minNotionalUsd: parseDecimal('10'),
    };

    expect(calculateSpotPositionSize({ ...base, maxCapitalUsd: parseDecimal('0') })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(calculateSpotPositionSize({ ...base, currentExposureUsd: parseDecimal('-1') })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(calculateSpotPositionSize({ ...base, maxPositionUsd: parseDecimal('0') })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(calculateSpotPositionSize({ ...base, requestedUsd: parseDecimal('0') })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(calculateSpotPositionSize({ ...base, entryPrice: parseDecimal('0') })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(calculateSpotPositionSize({ ...base, stepSize: parseDecimal('0') })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(calculateSpotPositionSize({ ...base, minNotionalUsd: parseDecimal('-0.01') })).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
  });
});
