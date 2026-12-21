import type { Candle } from '../ports/marketDataPort.ts';
import {
  add,
  type Decimal,
  divFloor,
  mulFloor,
  parseDecimal,
  sub,
  ZERO_DECIMAL,
} from '../risk/decimal.ts';

const ONE = parseDecimal('1');
const TWO = parseDecimal('2');
const FIFTY = parseDecimal('50');
const ONE_HUNDRED = parseDecimal('100');

export type IndicatorErrorReason = 'INVALID_PERIOD' | 'INSUFFICIENT_DATA' | 'INVALID_CANDLE';

export type EmaSeriesResult =
  | {
      readonly ok: true;
      readonly values: readonly Decimal[];
      readonly latest: Decimal;
    }
  | {
      readonly ok: false;
      readonly reason: 'INVALID_PERIOD' | 'INSUFFICIENT_DATA';
    };

export type RsiResult =
  | {
      readonly ok: true;
      readonly latest: Decimal;
    }
  | {
      readonly ok: false;
      readonly reason: 'INVALID_PERIOD' | 'INSUFFICIENT_DATA';
    };

export type AtrResult =
  | {
      readonly ok: true;
      readonly latest: Decimal;
    }
  | {
      readonly ok: false;
      readonly reason: IndicatorErrorReason;
    };

function absDecimal(value: Decimal): Decimal {
  return value < ZERO_DECIMAL ? sub(ZERO_DECIMAL, value) : value;
}

function maxDecimal(a: Decimal, b: Decimal): Decimal {
  return a >= b ? a : b;
}

export function calculateEmaSeries(values: readonly Decimal[], period: number): EmaSeriesResult {
  if (!Number.isInteger(period) || period < 1) {
    return { ok: false, reason: 'INVALID_PERIOD' };
  }

  if (values.length < period) {
    return { ok: false, reason: 'INSUFFICIENT_DATA' };
  }

  const periodDec = parseDecimal(String(period));
  let seedSum = ZERO_DECIMAL;
  for (const val of values.slice(0, period)) {
    seedSum = add(seedSum, val);
  }

  let ema = divFloor(seedSum, periodDec);
  const series: Decimal[] = [ema];
  const multiplier = divFloor(TWO, parseDecimal(String(period + 1)));

  for (const val of values.slice(period)) {
    ema = add(mulFloor(sub(val, ema), multiplier), ema);
    series.push(ema);
  }

  return {
    ok: true,
    values: Object.freeze(series),
    latest: ema,
  };
}

export function calculateRsi(closes: readonly Decimal[], period: number): RsiResult {
  if (!Number.isInteger(period) || period < 2) {
    return { ok: false, reason: 'INVALID_PERIOD' };
  }

  const [firstClose, ...restCloses] = closes;
  if (firstClose === undefined || restCloses.length < period) {
    return { ok: false, reason: 'INSUFFICIENT_DATA' };
  }

  const periodDec = parseDecimal(String(period));
  const prevWeight = parseDecimal(String(period - 1));

  let previous = firstClose;
  let gainSum = ZERO_DECIMAL;
  let lossSum = ZERO_DECIMAL;

  for (const current of restCloses.slice(0, period)) {
    const delta = sub(current, previous);
    if (delta > ZERO_DECIMAL) {
      gainSum = add(gainSum, delta);
    } else if (delta < ZERO_DECIMAL) {
      lossSum = add(lossSum, absDecimal(delta));
    }
    previous = current;
  }

  let avgGain = divFloor(gainSum, periodDec);
  let avgLoss = divFloor(lossSum, periodDec);

  for (const current of restCloses.slice(period)) {
    const delta = sub(current, previous);
    const gain = delta > ZERO_DECIMAL ? delta : ZERO_DECIMAL;
    const loss = delta < ZERO_DECIMAL ? absDecimal(delta) : ZERO_DECIMAL;

    avgGain = divFloor(add(mulFloor(avgGain, prevWeight), gain), periodDec);
    avgLoss = divFloor(add(mulFloor(avgLoss, prevWeight), loss), periodDec);
    previous = current;
  }

  if (avgLoss === ZERO_DECIMAL) {
    return {
      ok: true,
      latest: avgGain === ZERO_DECIMAL ? FIFTY : ONE_HUNDRED,
    };
  }

  const rs = divFloor(avgGain, avgLoss);
  const rsi = sub(ONE_HUNDRED, divFloor(ONE_HUNDRED, add(ONE, rs)));
  return { ok: true, latest: rsi };
}

function computeTrueRange(current: Candle, previousClose: Decimal): Decimal {
  const range = sub(current.high, current.low);
  const highGap = absDecimal(sub(current.high, previousClose));
  const lowGap = absDecimal(sub(current.low, previousClose));
  return maxDecimal(range, maxDecimal(highGap, lowGap));
}

export function calculateAtr(candles: readonly Candle[], period: number): AtrResult {
  if (!Number.isInteger(period) || period < 1) {
    return { ok: false, reason: 'INVALID_PERIOD' };
  }

  const [firstCandle, ...restCandles] = candles;
  if (firstCandle === undefined || restCandles.length < period) {
    return { ok: false, reason: 'INSUFFICIENT_DATA' };
  }

  for (const candle of candles) {
    if (candle.low <= ZERO_DECIMAL || candle.close <= ZERO_DECIMAL || candle.high < candle.low) {
      return { ok: false, reason: 'INVALID_CANDLE' };
    }
  }

  const periodDec = parseDecimal(String(period));
  const prevWeight = parseDecimal(String(period - 1));
  let previous = firstCandle;
  let trSum = ZERO_DECIMAL;

  for (const current of restCandles.slice(0, period)) {
    trSum = add(trSum, computeTrueRange(current, previous.close));
    previous = current;
  }

  let atr = divFloor(trSum, periodDec);

  for (const current of restCandles.slice(period)) {
    const tr = computeTrueRange(current, previous.close);
    atr = divFloor(add(mulFloor(atr, prevWeight), tr), periodDec);
    previous = current;
  }

  return { ok: true, latest: atr };
}
