import type { Candle } from '../ports/marketDataPort.ts';
import { type Decimal, divFloor, mulCeil, parseDecimal, ZERO_DECIMAL } from '../risk/decimal.ts';
import { calculateAtr, calculateEmaSeries, calculateRsi } from './indicators.ts';

const ONE_HUNDRED = parseDecimal('100');

export interface SpotStrategyConfig {
  readonly strategyId: string;
  readonly fastEmaPeriod: number;
  readonly slowEmaPeriod: number;
  readonly rsiPeriod: number;
  readonly rsiBuyMin: Decimal;
  readonly rsiBuyMax: Decimal;
  readonly rsiOverboughtExit: Decimal;
  readonly atrPeriod: number;
  readonly atrStopMultiplier: Decimal;
  readonly minStopLossPct: Decimal;
  readonly maxStopLossPct: Decimal;
}

export interface SpotStrategyInput {
  readonly candles: readonly Candle[];
  readonly hasOpenPosition: boolean;
  readonly config: SpotStrategyConfig;
}

export interface StrategyIndicatorsSnapshot {
  readonly fastEma: Decimal;
  readonly slowEma: Decimal;
  readonly rsi: Decimal;
  readonly atr: Decimal;
}

export type SpotStrategyDecision =
  | {
      readonly action: 'BUY';
      readonly reason: 'BULLISH_EMA_MOMENTUM';
      readonly referencePrice: Decimal;
      readonly suggestedStopLossPct: Decimal;
      readonly indicators: StrategyIndicatorsSnapshot;
    }
  | {
      readonly action: 'SELL';
      readonly reason: 'BEARISH_EMA_CROSSOVER' | 'RSI_OVERBOUGHT_EXIT';
      readonly referencePrice: Decimal;
      readonly indicators: StrategyIndicatorsSnapshot;
    }
  | {
      readonly action: 'HOLD';
      readonly reason:
        | 'INVALID_CONFIG'
        | 'INSUFFICIENT_CLOSED_CANDLES'
        | 'INVALID_CANDLE_DATA'
        | 'ALREADY_IN_POSITION'
        | 'NO_SIGNAL';
      readonly indicators?: StrategyIndicatorsSnapshot;
    };

function isValidConfig(config: SpotStrategyConfig): boolean {
  return (
    config.strategyId.trim().length > 0 &&
    Number.isInteger(config.fastEmaPeriod) &&
    Number.isInteger(config.slowEmaPeriod) &&
    Number.isInteger(config.rsiPeriod) &&
    Number.isInteger(config.atrPeriod) &&
    config.fastEmaPeriod >= 2 &&
    config.slowEmaPeriod > config.fastEmaPeriod &&
    config.rsiPeriod >= 2 &&
    config.atrPeriod >= 1 &&
    config.rsiBuyMin > ZERO_DECIMAL &&
    config.rsiBuyMin < config.rsiBuyMax &&
    config.rsiBuyMax < config.rsiOverboughtExit &&
    config.rsiOverboughtExit <= ONE_HUNDRED &&
    config.atrStopMultiplier > ZERO_DECIMAL &&
    config.minStopLossPct > ZERO_DECIMAL &&
    config.minStopLossPct <= config.maxStopLossPct &&
    config.maxStopLossPct < ONE_HUNDRED
  );
}

function hasMonotonicCloseTimes(candles: readonly Candle[]): boolean {
  let previousCloseTime = -1;
  for (const candle of candles) {
    if (!Number.isInteger(candle.closeTimeMs) || candle.closeTimeMs <= previousCloseTime) {
      return false;
    }
    previousCloseTime = candle.closeTimeMs;
  }
  return true;
}

function clampDecimal(value: Decimal, min: Decimal, max: Decimal): Decimal {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

export function evaluateSpotStrategy(input: SpotStrategyInput): SpotStrategyDecision {
  const { config, hasOpenPosition } = input;
  if (!isValidConfig(config)) {
    return { action: 'HOLD', reason: 'INVALID_CONFIG' };
  }

  const closedCandles = input.candles.filter((candle) => candle.isClosed);
  const closes = closedCandles.map((candle) => candle.close);
  const fastEmaResult = calculateEmaSeries(closes, config.fastEmaPeriod);
  const slowEmaResult = calculateEmaSeries(closes, config.slowEmaPeriod);
  const rsiResult = calculateRsi(closes, config.rsiPeriod);
  const atrResult = calculateAtr(closedCandles, config.atrPeriod);

  if (!fastEmaResult.ok || !slowEmaResult.ok || !rsiResult.ok || !atrResult.ok) {
    const isInvalidCandle = !atrResult.ok && atrResult.reason === 'INVALID_CANDLE';
    return {
      action: 'HOLD',
      reason: isInvalidCandle ? 'INVALID_CANDLE_DATA' : 'INSUFFICIENT_CLOSED_CANDLES',
    };
  }

  if (!hasMonotonicCloseTimes(closedCandles)) {
    return { action: 'HOLD', reason: 'INVALID_CANDLE_DATA' };
  }

  const indicators: StrategyIndicatorsSnapshot = Object.freeze({
    fastEma: fastEmaResult.latest,
    slowEma: slowEmaResult.latest,
    rsi: rsiResult.latest,
    atr: atrResult.latest,
  });

  // Non-empty guaranteed by successful indicator calculations above.
  const lastClose = closes.reduce((_acc, val) => val, ZERO_DECIMAL);

  if (hasOpenPosition) {
    if (indicators.fastEma < indicators.slowEma) {
      return {
        action: 'SELL',
        reason: 'BEARISH_EMA_CROSSOVER',
        referencePrice: lastClose,
        indicators,
      };
    }

    if (indicators.rsi >= config.rsiOverboughtExit) {
      return {
        action: 'SELL',
        reason: 'RSI_OVERBOUGHT_EXIT',
        referencePrice: lastClose,
        indicators,
      };
    }

    return { action: 'HOLD', reason: 'ALREADY_IN_POSITION', indicators };
  }

  const bullishTrend = indicators.fastEma > indicators.slowEma && lastClose > indicators.fastEma;
  const healthyMomentum = indicators.rsi >= config.rsiBuyMin && indicators.rsi <= config.rsiBuyMax;

  if (bullishTrend && healthyMomentum) {
    const atrDistance = mulCeil(indicators.atr, config.atrStopMultiplier);
    const rawStopLossPct = mulCeil(divFloor(atrDistance, lastClose), ONE_HUNDRED);
    const suggestedStopLossPct = clampDecimal(
      rawStopLossPct,
      config.minStopLossPct,
      config.maxStopLossPct,
    );

    return {
      action: 'BUY',
      reason: 'BULLISH_EMA_MOMENTUM',
      referencePrice: lastClose,
      suggestedStopLossPct,
      indicators,
    };
  }

  return { action: 'HOLD', reason: 'NO_SIGNAL', indicators };
}
