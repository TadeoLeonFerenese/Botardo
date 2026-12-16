import { type Decimal, DECIMAL_SCALE, ZERO_DECIMAL } from '../../domain/risk/decimal.ts';

export const DEFAULT_SIGMA_THRESHOLD = 4;
export const MIN_REFERENCE_WINDOW = 5;

const SCALE_NUMBER = Number(DECIMAL_SCALE);

export type FlashOutlierDecision =
  | {
      readonly accepted: true;
      readonly zScore: number;
    }
  | {
      readonly accepted: false;
      readonly reason: 'INVALID_INPUT' | 'INSUFFICIENT_HISTORY';
    }
  | {
      readonly accepted: false;
      readonly reason: 'FLASH_OUTLIER';
      readonly zScore: number;
    };

function decimalToFloat(value: Decimal): number {
  const raw: bigint = value;
  return Number(raw) / SCALE_NUMBER;
}

export function evaluateFlashOutlier(
  candidatePrice: Decimal,
  referencePrices: readonly Decimal[],
  sigmaThreshold: number = DEFAULT_SIGMA_THRESHOLD,
): FlashOutlierDecision {
  if (candidatePrice <= ZERO_DECIMAL || !Number.isFinite(sigmaThreshold) || sigmaThreshold <= 0) {
    return { accepted: false, reason: 'INVALID_INPUT' };
  }

  if (referencePrices.length < MIN_REFERENCE_WINDOW) {
    return { accepted: false, reason: 'INSUFFICIENT_HISTORY' };
  }

  const samples: number[] = [];
  for (const price of referencePrices) {
    if (price <= ZERO_DECIMAL) {
      return { accepted: false, reason: 'INVALID_INPUT' };
    }
    samples.push(decimalToFloat(price));
  }

  const mean = samples.reduce((acc, val) => acc + val, 0) / samples.length;
  const variance =
    samples.reduce((acc, val) => {
      const diff = val - mean;
      return acc + diff * diff;
    }, 0) / samples.length;
  const stdDev = Math.sqrt(variance);
  const candidate = decimalToFloat(candidatePrice);

  if (stdDev === 0) {
    if (candidate === mean) {
      return { accepted: true, zScore: 0 };
    }
    return { accepted: false, reason: 'FLASH_OUTLIER', zScore: Number.POSITIVE_INFINITY };
  }

  const zScore = Math.abs(candidate - mean) / stdDev;
  if (zScore > sigmaThreshold) {
    return { accepted: false, reason: 'FLASH_OUTLIER', zScore };
  }

  return { accepted: true, zScore };
}
