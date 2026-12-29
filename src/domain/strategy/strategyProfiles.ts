import { parseDecimal } from '../risk/decimal.ts';
import type { SpotStrategyConfig } from './spotStrategy.ts';

export const STRATEGY_PROFILES = ['CONSERVATIVE', 'BALANCED', 'AGGRESSIVE'] as const;

export type StrategyProfile = (typeof STRATEGY_PROFILES)[number];

export const DEFAULT_STRATEGY_PROFILE: StrategyProfile = 'BALANCED';

const PROFILES: Readonly<Record<StrategyProfile, SpotStrategyConfig>> = Object.freeze({
  CONSERVATIVE: Object.freeze({
    strategyId: 'ema-rsi-conservative-v1',
    fastEmaPeriod: 12,
    slowEmaPeriod: 26,
    rsiPeriod: 14,
    rsiBuyMin: parseDecimal('52'),
    rsiBuyMax: parseDecimal('65'),
    rsiOverboughtExit: parseDecimal('76'),
    atrPeriod: 14,
    atrStopMultiplier: parseDecimal('2.5'),
    minStopLossPct: parseDecimal('1.5'),
    maxStopLossPct: parseDecimal('5'),
  }),
  BALANCED: Object.freeze({
    strategyId: 'ema-rsi-spot-v1',
    fastEmaPeriod: 9,
    slowEmaPeriod: 21,
    rsiPeriod: 14,
    rsiBuyMin: parseDecimal('50'),
    rsiBuyMax: parseDecimal('70'),
    rsiOverboughtExit: parseDecimal('78'),
    atrPeriod: 14,
    atrStopMultiplier: parseDecimal('2'),
    minStopLossPct: parseDecimal('1'),
    maxStopLossPct: parseDecimal('5'),
  }),
  AGGRESSIVE: Object.freeze({
    strategyId: 'ema-rsi-aggressive-v1',
    fastEmaPeriod: 5,
    slowEmaPeriod: 13,
    rsiPeriod: 10,
    rsiBuyMin: parseDecimal('45'),
    rsiBuyMax: parseDecimal('72'),
    rsiOverboughtExit: parseDecimal('75'),
    atrPeriod: 10,
    atrStopMultiplier: parseDecimal('1.5'),
    minStopLossPct: parseDecimal('0.8'),
    maxStopLossPct: parseDecimal('3.5'),
  }),
});

export function getSpotStrategyConfig(profile: StrategyProfile): SpotStrategyConfig {
  return PROFILES[profile];
}
