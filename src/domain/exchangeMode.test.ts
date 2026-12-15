import { describe, expect, it } from 'vitest';
import { DEFAULT_EXCHANGE_MODE, EXCHANGE_MODES, isExchangeMode } from './exchangeMode.ts';

describe('exchangeMode', () => {
  it('defaults to TESTNET (fail-closed)', () => {
    expect(DEFAULT_EXCHANGE_MODE).toBe('TESTNET');
    expect(EXCHANGE_MODES).toEqual(['TESTNET', 'LIVE']);
  });

  it('accepts valid exchange modes', () => {
    expect(isExchangeMode('TESTNET')).toBe(true);
    expect(isExchangeMode('LIVE')).toBe(true);
  });

  it('rejects invalid or non-canonical exchange modes', () => {
    expect(isExchangeMode('')).toBe(false);
    expect(isExchangeMode('testnet')).toBe(false);
    expect(isExchangeMode('FUTURES')).toBe(false);
    expect(isExchangeMode(' TESTNET ')).toBe(false);
  });
});
