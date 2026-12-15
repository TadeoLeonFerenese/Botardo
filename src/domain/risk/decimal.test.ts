import { describe, expect, it } from 'vitest';
import {
  add,
  DECIMAL_SCALE,
  divFloor,
  DomainMathError,
  floorToStep,
  formatDecimal,
  minDecimal,
  mulCeil,
  mulFloor,
  parseDecimal,
  sub,
} from './decimal.ts';

describe('decimal (exact fixed-point 1e8)', () => {
  it('parses and formats exact base-10 decimals without IEEE-754 drift', () => {
    expect(DECIMAL_SCALE).toBe(100_000_000n);
    expect(formatDecimal(add(parseDecimal('0.1'), parseDecimal('0.2')))).toBe('0.3');
    expect(formatDecimal(parseDecimal('0'))).toBe('0');
    expect(formatDecimal(parseDecimal('-0'))).toBe('0');
    expect(formatDecimal(parseDecimal('1000.50000000'))).toBe('1000.5');
    expect(formatDecimal(parseDecimal('-0.00000001'))).toBe('-0.00000001');
    expect(formatDecimal(parseDecimal('-12.3400'))).toBe('-12.34');
    expect(formatDecimal(sub(parseDecimal('1'), parseDecimal('1.25')))).toBe('-0.25');
  });

  it.each(['', '   ', 'abc', '1e-5', '12.345678901', '1.2.3', '+5', '.5', '5.'])(
    'rejects malformed or over-precision input "%s"',
    (invalid) => {
      expect(() => parseDecimal(invalid)).toThrow(DomainMathError);
    },
  );

  it('rounds mulFloor and mulCeil directionally on positive and negative values', () => {
    expect(formatDecimal(mulFloor(parseDecimal('1'), parseDecimal('0.33333333')))).toBe(
      '0.33333333',
    );
    // 0.00000001 * 0.5 = 0.000000005 -> floor = 0, ceil = 0.00000001
    expect(formatDecimal(mulFloor(parseDecimal('0.00000001'), parseDecimal('0.5')))).toBe('0');
    expect(formatDecimal(mulCeil(parseDecimal('0.00000001'), parseDecimal('0.5')))).toBe(
      '0.00000001',
    );
    // Exact product has no rounding change
    expect(formatDecimal(mulCeil(parseDecimal('100'), parseDecimal('0.98')))).toBe('98');
    // Negative fractional product: -0.00000001 * 0.5 = -0.000000005 -> floor = -0.00000001, ceil = 0
    expect(formatDecimal(mulFloor(parseDecimal('-0.00000001'), parseDecimal('0.5')))).toBe(
      '-0.00000001',
    );
    expect(formatDecimal(mulCeil(parseDecimal('-0.00000001'), parseDecimal('0.5')))).toBe('0');
  });

  it('rounds divFloor strictly toward -Infinity and rejects division by zero', () => {
    expect(formatDecimal(divFloor(parseDecimal('100'), parseDecimal('3')))).toBe('33.33333333');
    expect(formatDecimal(divFloor(parseDecimal('-100'), parseDecimal('3')))).toBe('-33.33333334');
    expect(formatDecimal(divFloor(parseDecimal('100'), parseDecimal('-3')))).toBe('-33.33333334');
    expect(formatDecimal(divFloor(parseDecimal('10'), parseDecimal('2')))).toBe('5');
    expect(() => divFloor(parseDecimal('10'), parseDecimal('0'))).toThrow(DomainMathError);
  });

  it('quantizes values down to stepSize and rejects non-positive steps', () => {
    expect(formatDecimal(floorToStep(parseDecimal('0.12349'), parseDecimal('0.001')))).toBe(
      '0.123',
    );
    expect(formatDecimal(floorToStep(parseDecimal('0.00166666'), parseDecimal('0.0001')))).toBe(
      '0.0016',
    );
    expect(() => floorToStep(parseDecimal('1'), parseDecimal('0'))).toThrow(DomainMathError);
    expect(() => floorToStep(parseDecimal('1'), parseDecimal('-0.01'))).toThrow(DomainMathError);
  });

  it('computes minDecimal across two values', () => {
    const a = parseDecimal('100');
    const b = parseDecimal('250');
    expect(minDecimal(a, b)).toBe(a);
    expect(minDecimal(b, a)).toBe(a);
  });
});
