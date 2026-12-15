import { type Decimal, divFloor, mulFloor, parseDecimal, sub, ZERO_DECIMAL } from './decimal.ts';

const ONE_HUNDRED = parseDecimal('100');

export const BOT_RISK_STATES = ['ACTIVE', 'HALTED_DAILY_LOSS', 'HALTED_KILL_SWITCH'] as const;

export type BotRiskState = (typeof BOT_RISK_STATES)[number];

export interface CircuitBreakerInput {
  readonly currentState: BotRiskState;
  readonly maxCapitalUsd: Decimal;
  readonly maxDailyLossPct: Decimal;
  readonly dailyPnlUsd: Decimal;
}

export type CircuitBreakerReason = 'WITHIN_LIMIT' | 'DAILY_LOSS_LIMIT_EXCEEDED' | 'ALREADY_HALTED';

export type CircuitBreakerDecision =
  | {
      readonly ok: true;
      readonly nextState: BotRiskState;
      readonly halted: boolean;
      readonly reason: CircuitBreakerReason;
      readonly dailyLossLimitUsd: Decimal;
    }
  | {
      readonly ok: false;
      readonly reason: 'INVALID_INPUT';
    };

export type ReactivationResult =
  | {
      readonly ok: true;
      readonly nextState: 'ACTIVE';
      readonly confirmation: string;
    }
  | {
      readonly ok: false;
      readonly nextState: BotRiskState;
      readonly reason: 'CONFIRMATION_REQUIRED';
    };

export function evaluateCircuitBreaker(input: CircuitBreakerInput): CircuitBreakerDecision {
  if (
    input.maxCapitalUsd <= ZERO_DECIMAL ||
    input.maxDailyLossPct <= ZERO_DECIMAL ||
    input.maxDailyLossPct > ONE_HUNDRED
  ) {
    return { ok: false, reason: 'INVALID_INPUT' };
  }

  const lossRatio = divFloor(input.maxDailyLossPct, ONE_HUNDRED);
  const dailyLossLimitUsd = mulFloor(input.maxCapitalUsd, lossRatio);

  if (input.currentState !== 'ACTIVE') {
    return {
      ok: true,
      nextState: input.currentState,
      halted: true,
      reason: 'ALREADY_HALTED',
      dailyLossLimitUsd,
    };
  }

  const negativeLimit = sub(ZERO_DECIMAL, dailyLossLimitUsd);
  if (input.dailyPnlUsd <= negativeLimit) {
    return {
      ok: true,
      nextState: 'HALTED_DAILY_LOSS',
      halted: true,
      reason: 'DAILY_LOSS_LIMIT_EXCEEDED',
      dailyLossLimitUsd,
    };
  }

  return {
    ok: true,
    nextState: 'ACTIVE',
    halted: false,
    reason: 'WITHIN_LIMIT',
    dailyLossLimitUsd,
  };
}

export function reactivateCircuitBreaker(
  currentState: BotRiskState,
  operatorConfirmation: string,
): ReactivationResult {
  const confirmation = operatorConfirmation.trim();
  if (confirmation.length === 0) {
    return {
      ok: false,
      nextState: currentState,
      reason: 'CONFIRMATION_REQUIRED',
    };
  }

  return {
    ok: true,
    nextState: 'ACTIVE',
    confirmation,
  };
}
