export const EXCHANGE_MODES = ['TESTNET', 'LIVE'] as const;

export type ExchangeMode = (typeof EXCHANGE_MODES)[number];

export const DEFAULT_EXCHANGE_MODE: ExchangeMode = 'TESTNET';

export function isExchangeMode(value: string): value is ExchangeMode {
  return value === 'TESTNET' || value === 'LIVE';
}
