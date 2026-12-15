import { describe, expect, it } from 'vitest';
import { formatDecimal, parseDecimal } from './decimal.ts';
import {
  BOT_RISK_STATES,
  evaluateCircuitBreaker,
  reactivateCircuitBreaker,
} from './circuitBreaker.ts';

describe('circuitBreaker (daily loss limit & manual reactivation)', () => {
  it('stays ACTIVE when daily loss is strictly within limit', () => {
    expect(BOT_RISK_STATES).toEqual(['ACTIVE', 'HALTED_DAILY_LOSS', 'HALTED_KILL_SWITCH']);

    const decision = evaluateCircuitBreaker({
      currentState: 'ACTIVE',
      maxCapitalUsd: parseDecimal('1000'),
      maxDailyLossPct: parseDecimal('2'),
      dailyPnlUsd: parseDecimal('-19.99'),
    });

    expect(decision.ok).toBe(true);
    if (decision.ok) {
      expect(decision.nextState).toBe('ACTIVE');
      expect(decision.halted).toBe(false);
      expect(decision.reason).toBe('WITHIN_LIMIT');
      expect(formatDecimal(decision.dailyLossLimitUsd)).toBe('20');
    }
  });

  it('transitions ACTIVE -> HALTED_DAILY_LOSS when loss reaches or exceeds limit', () => {
    const exact = evaluateCircuitBreaker({
      currentState: 'ACTIVE',
      maxCapitalUsd: parseDecimal('1000'),
      maxDailyLossPct: parseDecimal('2'),
      dailyPnlUsd: parseDecimal('-20'),
    });
    expect(exact.ok).toBe(true);
    if (exact.ok) {
      expect(exact.nextState).toBe('HALTED_DAILY_LOSS');
      expect(exact.halted).toBe(true);
      expect(exact.reason).toBe('DAILY_LOSS_LIMIT_EXCEEDED');
    }

    const deeper = evaluateCircuitBreaker({
      currentState: 'ACTIVE',
      maxCapitalUsd: parseDecimal('1000'),
      maxDailyLossPct: parseDecimal('2'),
      dailyPnlUsd: parseDecimal('-35'),
    });
    expect(deeper.ok).toBe(true);
    if (deeper.ok) {
      expect(deeper.nextState).toBe('HALTED_DAILY_LOSS');
      expect(deeper.halted).toBe(true);
    }
  });

  it('never auto-reactivates HALTED_DAILY_LOSS or HALTED_KILL_SWITCH even on positive PnL', () => {
    const dailyHalted = evaluateCircuitBreaker({
      currentState: 'HALTED_DAILY_LOSS',
      maxCapitalUsd: parseDecimal('1000'),
      maxDailyLossPct: parseDecimal('2'),
      dailyPnlUsd: parseDecimal('50'),
    });
    expect(dailyHalted.ok).toBe(true);
    if (dailyHalted.ok) {
      expect(dailyHalted.nextState).toBe('HALTED_DAILY_LOSS');
      expect(dailyHalted.halted).toBe(true);
      expect(dailyHalted.reason).toBe('ALREADY_HALTED');
    }

    const killHalted = evaluateCircuitBreaker({
      currentState: 'HALTED_KILL_SWITCH',
      maxCapitalUsd: parseDecimal('1000'),
      maxDailyLossPct: parseDecimal('2'),
      dailyPnlUsd: parseDecimal('50'),
    });
    expect(killHalted.ok).toBe(true);
    if (killHalted.ok) {
      expect(killHalted.nextState).toBe('HALTED_KILL_SWITCH');
      expect(killHalted.halted).toBe(true);
      expect(killHalted.reason).toBe('ALREADY_HALTED');
    }
  });

  it('rejects invalid capital or daily loss percentage inputs', () => {
    expect(
      evaluateCircuitBreaker({
        currentState: 'ACTIVE',
        maxCapitalUsd: parseDecimal('0'),
        maxDailyLossPct: parseDecimal('2'),
        dailyPnlUsd: parseDecimal('0'),
      }),
    ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

    expect(
      evaluateCircuitBreaker({
        currentState: 'ACTIVE',
        maxCapitalUsd: parseDecimal('1000'),
        maxDailyLossPct: parseDecimal('0'),
        dailyPnlUsd: parseDecimal('0'),
      }),
    ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

    expect(
      evaluateCircuitBreaker({
        currentState: 'ACTIVE',
        maxCapitalUsd: parseDecimal('1000'),
        maxDailyLossPct: parseDecimal('100.01'),
        dailyPnlUsd: parseDecimal('0'),
      }),
    ).toEqual({ ok: false, reason: 'INVALID_INPUT' });
  });

  it('requires non-empty manual confirmation to reactivate a halted bot', () => {
    expect(reactivateCircuitBreaker('HALTED_DAILY_LOSS', '')).toEqual({
      ok: false,
      nextState: 'HALTED_DAILY_LOSS',
      reason: 'CONFIRMATION_REQUIRED',
    });
    expect(reactivateCircuitBreaker('HALTED_KILL_SWITCH', '   ')).toEqual({
      ok: false,
      nextState: 'HALTED_KILL_SWITCH',
      reason: 'CONFIRMATION_REQUIRED',
    });
    expect(
      reactivateCircuitBreaker('HALTED_DAILY_LOSS', '  Reviewed logs and reset daily risk  '),
    ).toEqual({
      ok: true,
      nextState: 'ACTIVE',
      confirmation: 'Reviewed logs and reset daily risk',
    });
  });
});
