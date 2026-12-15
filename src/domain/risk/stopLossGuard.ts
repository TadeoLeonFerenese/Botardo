import { type Decimal, divFloor, mulCeil, parseDecimal, sub, ZERO_DECIMAL } from './decimal.ts';

const ONE_HUNDRED = parseDecimal('100');

export interface StopLossInput {
  readonly entryPrice: Decimal;
  readonly currentPrice: Decimal;
  readonly stopLossPct: Decimal;
}

export type StopLossResult =
  | {
      readonly ok: true;
      readonly stopLossPrice: Decimal;
      readonly triggered: boolean;
    }
  | {
      readonly ok: false;
      readonly reason: 'INVALID_INPUT';
    };

export function evaluateStopLoss(input: StopLossInput): StopLossResult {
  if (
    input.entryPrice <= ZERO_DECIMAL ||
    input.currentPrice <= ZERO_DECIMAL ||
    input.stopLossPct <= ZERO_DECIMAL ||
    input.stopLossPct >= ONE_HUNDRED
  ) {
    return { ok: false, reason: 'INVALID_INPUT' };
  }

  const retentionRatio = divFloor(sub(ONE_HUNDRED, input.stopLossPct), ONE_HUNDRED);
  const stopLossPrice = mulCeil(input.entryPrice, retentionRatio);

  return {
    ok: true,
    stopLossPrice,
    triggered: input.currentPrice <= stopLossPrice,
  };
}
