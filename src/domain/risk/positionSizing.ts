import {
  type Decimal,
  divFloor,
  floorToStep,
  minDecimal,
  mulFloor,
  sub,
  ZERO_DECIMAL,
} from './decimal.ts';

export interface PositionSizeInput {
  readonly maxCapitalUsd: Decimal;
  readonly currentExposureUsd: Decimal;
  readonly maxPositionUsd: Decimal;
  readonly requestedUsd: Decimal;
  readonly entryPrice: Decimal;
  readonly stepSize: Decimal;
  readonly minNotionalUsd: Decimal;
}

export type PositionSizeRejectReason =
  'INVALID_INPUT' | 'CAPITAL_EXHAUSTED' | 'ZERO_QUANTITY' | 'BELOW_MIN_NOTIONAL';

export type PositionSizeResult =
  | {
      readonly ok: true;
      readonly cappedBudgetUsd: Decimal;
      readonly quantity: Decimal;
      readonly notionalUsd: Decimal;
    }
  | {
      readonly ok: false;
      readonly reason: PositionSizeRejectReason;
    };

export function calculateSpotPositionSize(input: PositionSizeInput): PositionSizeResult {
  if (
    input.maxCapitalUsd <= ZERO_DECIMAL ||
    input.currentExposureUsd < ZERO_DECIMAL ||
    input.maxPositionUsd <= ZERO_DECIMAL ||
    input.requestedUsd <= ZERO_DECIMAL ||
    input.entryPrice <= ZERO_DECIMAL ||
    input.stepSize <= ZERO_DECIMAL ||
    input.minNotionalUsd < ZERO_DECIMAL
  ) {
    return { ok: false, reason: 'INVALID_INPUT' };
  }

  const remainingCapitalUsd = sub(input.maxCapitalUsd, input.currentExposureUsd);
  if (remainingCapitalUsd <= ZERO_DECIMAL) {
    return { ok: false, reason: 'CAPITAL_EXHAUSTED' };
  }

  const cappedBudgetUsd = minDecimal(
    minDecimal(input.requestedUsd, input.maxPositionUsd),
    remainingCapitalUsd,
  );

  const rawQuantity = divFloor(cappedBudgetUsd, input.entryPrice);
  const quantity = floorToStep(rawQuantity, input.stepSize);
  if (quantity <= ZERO_DECIMAL) {
    return { ok: false, reason: 'ZERO_QUANTITY' };
  }

  const notionalUsd = mulFloor(quantity, input.entryPrice);
  if (notionalUsd < input.minNotionalUsd) {
    return { ok: false, reason: 'BELOW_MIN_NOTIONAL' };
  }

  return {
    ok: true,
    cappedBudgetUsd,
    quantity,
    notionalUsd,
  };
}
