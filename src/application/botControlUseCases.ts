import type { AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { BotRepositoryPort } from '../domain/ports/botRepositoryPort.ts';
import { type BotRiskState, reactivateCircuitBreaker } from '../domain/risk/circuitBreaker.ts';

export interface BotControlDependencies {
  readonly repository: Pick<
    BotRepositoryPort,
    'getBotRiskState' | 'setBotRiskState' | 'appendAuditEvent'
  >;
  readonly alerts: AlertNotifierPort;
}

export interface TriggerKillSwitchInput {
  readonly actor: string;
  readonly reason: string;
  readonly nowMs: number;
}

export interface TriggerKillSwitchResult {
  readonly state: 'HALTED_KILL_SWITCH';
}

export interface ReactivateBotInput {
  readonly actor: string;
  readonly confirmation: string;
  readonly nowMs: number;
}

export type ReactivateBotResult =
  | {
      readonly ok: true;
      readonly state: 'ACTIVE';
    }
  | {
      readonly ok: false;
      readonly state: BotRiskState;
      readonly reason: 'CONFIRMATION_REQUIRED';
    };

export async function triggerKillSwitch(
  deps: BotControlDependencies,
  input: TriggerKillSwitchInput,
): Promise<TriggerKillSwitchResult> {
  const actor = input.actor.trim() || 'operator';
  const reason = input.reason.trim() || 'Manual kill switch triggered';

  await deps.repository.setBotRiskState('HALTED_KILL_SWITCH', input.nowMs);
  await deps.repository.appendAuditEvent({
    eventType: 'KILL_SWITCH_TRIGGERED',
    actor,
    reason,
    createdAtMs: input.nowMs,
  });
  await deps.alerts.notify({
    severity: 'CRITICAL',
    code: 'KILL_SWITCH_TRIGGERED',
    message: `Kill switch activated by ${actor}: ${reason}`,
    timestampMs: input.nowMs,
  });

  return { state: 'HALTED_KILL_SWITCH' };
}

export async function reactivateBot(
  deps: BotControlDependencies,
  input: ReactivateBotInput,
): Promise<ReactivateBotResult> {
  const currentState = await deps.repository.getBotRiskState();
  const decision = reactivateCircuitBreaker(currentState, input.confirmation);

  if (!decision.ok) {
    return {
      ok: false,
      state: decision.nextState,
      reason: decision.reason,
    };
  }

  const actor = input.actor.trim() || 'operator';
  await deps.repository.setBotRiskState('ACTIVE', input.nowMs);
  await deps.repository.appendAuditEvent({
    eventType: 'BOT_REACTIVATED',
    actor,
    reason: decision.confirmation,
    metadata: { previousState: currentState },
    createdAtMs: input.nowMs,
  });
  await deps.alerts.notify({
    severity: 'WARN',
    code: 'BOT_REACTIVATED',
    message: `Bot reactivated from ${currentState} by ${actor}: ${decision.confirmation}`,
    timestampMs: input.nowMs,
  });

  return { ok: true, state: 'ACTIVE' };
}
