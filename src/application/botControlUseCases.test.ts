import { describe, expect, it } from 'vitest';
import type { AlertEvent, AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { AuditEventInput, BotRepositoryPort } from '../domain/ports/botRepositoryPort.ts';
import type { BotRiskState } from '../domain/risk/circuitBreaker.ts';
import { reactivateBot, triggerKillSwitch } from './botControlUseCases.ts';

function createControlTestDeps(initialState: BotRiskState = 'ACTIVE') {
  let riskState: BotRiskState = initialState;
  const audits: AuditEventInput[] = [];
  const alerts: AlertEvent[] = [];

  const repository: Pick<
    BotRepositoryPort,
    'getBotRiskState' | 'setBotRiskState' | 'appendAuditEvent'
  > = {
    getBotRiskState: () => Promise.resolve(riskState),
    setBotRiskState: (next) => {
      riskState = next;
      return Promise.resolve();
    },
    appendAuditEvent: (event) => {
      audits.push(event);
      return Promise.resolve();
    },
  };

  const alertNotifier: AlertNotifierPort = {
    notify: (alert) => {
      alerts.push(alert);
      return Promise.resolve();
    },
  };

  return {
    deps: { repository, alerts: alertNotifier },
    getRiskState: () => riskState,
    audits,
    alerts,
  };
}

describe('botControlUseCases (kill switch & manual reactivation)', () => {
  it('halts bot with HALTED_KILL_SWITCH, records audit event, and emits CRITICAL alert', async () => {
    const ctx = createControlTestDeps('ACTIVE');

    const result = await triggerKillSwitch(ctx.deps, {
      actor: 'operator',
      reason: 'Manual emergency stop',
      nowMs: 1_700_000_000_000,
    });

    expect(result).toEqual({ state: 'HALTED_KILL_SWITCH' });
    expect(ctx.getRiskState()).toBe('HALTED_KILL_SWITCH');
    expect(ctx.audits).toEqual([
      {
        eventType: 'KILL_SWITCH_TRIGGERED',
        actor: 'operator',
        reason: 'Manual emergency stop',
        createdAtMs: 1_700_000_000_000,
      },
    ]);
    expect(ctx.alerts).toHaveLength(1);
    expect(ctx.alerts[0]?.severity).toBe('CRITICAL');
    expect(ctx.alerts[0]?.code).toBe('KILL_SWITCH_TRIGGERED');
  });

  it('rejects blank reactivation confirmation without mutating state and reactivates on valid confirmation', async () => {
    const ctx = createControlTestDeps('HALTED_DAILY_LOSS');

    const rejected = await reactivateBot(ctx.deps, {
      actor: 'operator',
      confirmation: '   ',
      nowMs: 1_700_000_001_000,
    });
    expect(rejected).toEqual({
      ok: false,
      state: 'HALTED_DAILY_LOSS',
      reason: 'CONFIRMATION_REQUIRED',
    });
    expect(ctx.getRiskState()).toBe('HALTED_DAILY_LOSS');
    expect(ctx.audits).toHaveLength(0);
    expect(ctx.alerts).toHaveLength(0);

    const accepted = await reactivateBot(ctx.deps, {
      actor: 'operator',
      confirmation: '  Verified fills and reset risk  ',
      nowMs: 1_700_000_002_000,
    });
    expect(accepted).toEqual({ ok: true, state: 'ACTIVE' });
    expect(ctx.getRiskState()).toBe('ACTIVE');
    expect(ctx.audits).toEqual([
      {
        eventType: 'BOT_REACTIVATED',
        actor: 'operator',
        reason: 'Verified fills and reset risk',
        metadata: { previousState: 'HALTED_DAILY_LOSS' },
        createdAtMs: 1_700_000_002_000,
      },
    ]);
    expect(ctx.alerts).toHaveLength(1);
    expect(ctx.alerts[0]?.severity).toBe('WARN');
    expect(ctx.alerts[0]?.code).toBe('BOT_REACTIVATED');
  });
});
