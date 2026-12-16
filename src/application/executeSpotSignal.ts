import type { ExchangeMode } from '../domain/exchangeMode.ts';
import { generateClientOrderId } from '../domain/orders/clientOrderId.ts';
import {
  createSpotOrderIntent,
  type SpotOrder,
  transitionOrderState,
} from '../domain/orders/orderStateMachine.ts';
import type { AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { BotRepositoryPort } from '../domain/ports/botRepositoryPort.ts';
import type { ExchangePort } from '../domain/ports/exchangePort.ts';
import type { TradeSignal } from '../domain/ports/signalFeedPort.ts';
import { evaluateCircuitBreaker } from '../domain/risk/circuitBreaker.ts';
import type { Decimal } from '../domain/risk/decimal.ts';
import {
  calculateSpotPositionSize,
  type PositionSizeRejectReason,
} from '../domain/risk/positionSizing.ts';
import { advanceOrderToSnapshot } from './orderTransitionHelper.ts';

export interface ExecutionDependencies {
  readonly mode: ExchangeMode;
  readonly exchange: ExchangePort;
  readonly repository: BotRepositoryPort;
  readonly alerts: AlertNotifierPort;
  readonly nowMs?: () => number;
}

export interface ExecuteSpotSignalInput {
  readonly signal: TradeSignal;
  readonly entryPrice: Decimal;
  readonly maxCapitalUsd: Decimal;
  readonly currentExposureUsd: Decimal;
  readonly maxPositionUsd: Decimal;
  readonly maxDailyLossPct: Decimal;
  readonly dailyPnlUsd: Decimal;
}

export type ExecuteSpotSignalResult =
  | { readonly executed: true; readonly order: SpotOrder }
  | { readonly executed: false; readonly reason: 'BOT_HALTED' | 'DAILY_LOSS_HALTED' }
  | {
      readonly executed: false;
      readonly reason: 'SIZING_REJECTED';
      readonly sizingReason: PositionSizeRejectReason;
    }
  | { readonly executed: false; readonly reason: 'INVALID_SIGNAL' }
  | { readonly executed: false; readonly reason: 'DUPLICATE_INTENT'; readonly order: SpotOrder }
  | { readonly executed: false; readonly reason: 'EXCHANGE_REJECTED'; readonly order: SpotOrder }
  | { readonly executed: false; readonly reason: 'OUTCOME_UNKNOWN'; readonly order: SpotOrder };

function isDefiniteExchangeRejection(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'ambiguousOutcome' in error &&
    (error as { readonly ambiguousOutcome?: unknown }).ambiguousOutcome === false
  );
}

export async function executeSpotSignal(
  deps: ExecutionDependencies,
  input: ExecuteSpotSignalInput,
): Promise<ExecuteSpotSignalResult> {
  const now = (deps.nowMs ?? Date.now)();

  const currentRiskState = await deps.repository.getBotRiskState();
  const breaker = evaluateCircuitBreaker({
    currentState: currentRiskState,
    maxCapitalUsd: input.maxCapitalUsd,
    maxDailyLossPct: input.maxDailyLossPct,
    dailyPnlUsd: input.dailyPnlUsd,
  });

  if (!breaker.ok) {
    return { executed: false, reason: 'INVALID_SIGNAL' };
  }

  if (breaker.halted) {
    if (breaker.reason === 'DAILY_LOSS_LIMIT_EXCEEDED') {
      await deps.repository.setBotRiskState('HALTED_DAILY_LOSS', now);
      await deps.repository.appendAuditEvent({
        eventType: 'DAILY_LOSS_HALT',
        actor: 'circuit-breaker',
        reason: 'Daily loss reached MAX_DAILY_LOSS_PCT limit',
        createdAtMs: now,
      });
      await deps.alerts.notify({
        severity: 'CRITICAL',
        code: 'DAILY_LOSS_HALT',
        message: 'Bot halted: daily loss limit exceeded',
        timestampMs: now,
      });
      return { executed: false, reason: 'DAILY_LOSS_HALTED' };
    }
    return { executed: false, reason: 'BOT_HALTED' };
  }

  const rules = await deps.exchange.getSymbolRules(input.signal.symbol);
  const sizing = calculateSpotPositionSize({
    maxCapitalUsd: input.maxCapitalUsd,
    currentExposureUsd: input.currentExposureUsd,
    maxPositionUsd: input.maxPositionUsd,
    requestedUsd: input.signal.requestedUsd,
    entryPrice: input.entryPrice,
    stepSize: rules.stepSize,
    minNotionalUsd: rules.minNotionalUsd,
  });

  if (!sizing.ok) {
    return { executed: false, reason: 'SIZING_REJECTED', sizingReason: sizing.reason };
  }

  const idResult = generateClientOrderId({
    mode: deps.mode,
    strategyId: input.signal.strategyId,
    symbol: input.signal.symbol,
    side: input.signal.side,
    intentId: input.signal.intentId,
  });
  if (!idResult.ok) {
    return { executed: false, reason: 'INVALID_SIGNAL' };
  }

  const intentResult = createSpotOrderIntent({
    clientOrderId: idResult.clientOrderId,
    mode: deps.mode,
    symbol: input.signal.symbol,
    side: input.signal.side,
    orderType: 'MARKET',
    quantity: sizing.quantity,
    createdAtMs: now,
  });
  if (!intentResult.ok) {
    return { executed: false, reason: 'INVALID_SIGNAL' };
  }

  // PERSIST BEFORE HTTP: guarantee idempotency across retries and crashes
  const recorded = await deps.repository.recordOrderIntentIfAbsent(intentResult.order);
  if (!recorded.created) {
    return { executed: false, reason: 'DUPLICATE_INTENT', order: recorded.existingOrder };
  }

  try {
    const snapshot = await deps.exchange.placeSpotOrder(recorded.order);
    const transitioned = advanceOrderToSnapshot(recorded.order, snapshot);
    const finalOrder = transitioned.ok ? transitioned.order : recorded.order;
    await deps.repository.updateOrder(finalOrder);
    return { executed: true, order: finalOrder };
  } catch (error) {
    const errTs = Math.max((deps.nowMs ?? Date.now)(), recorded.order.updatedAtMs);

    if (isDefiniteExchangeRejection(error)) {
      const rejected = transitionOrderState(recorded.order, {
        nextStatus: 'REJECTED',
        updatedAtMs: errTs,
      });
      const finalOrder = rejected.ok ? rejected.order : recorded.order;
      await deps.repository.updateOrder(finalOrder);
      await deps.repository.appendAuditEvent({
        eventType: 'ORDER_REJECTED',
        actor: 'exchange',
        reason: error instanceof Error ? error.message : 'Exchange rejected order',
        metadata: { clientOrderId: finalOrder.clientOrderId, symbol: finalOrder.symbol },
        createdAtMs: errTs,
      });
      return { executed: false, reason: 'EXCHANGE_REJECTED', order: finalOrder };
    }

    const unknown = transitionOrderState(recorded.order, {
      nextStatus: 'UNKNOWN_OUTCOME',
      updatedAtMs: errTs,
    });
    const finalOrder = unknown.ok ? unknown.order : recorded.order;
    await deps.repository.updateOrder(finalOrder);
    await deps.repository.appendAuditEvent({
      eventType: 'ORDER_OUTCOME_UNKNOWN',
      actor: 'execution-engine',
      reason: error instanceof Error ? error.message : 'Ambiguous exchange error',
      metadata: { clientOrderId: finalOrder.clientOrderId, symbol: finalOrder.symbol },
      createdAtMs: errTs,
    });
    await deps.alerts.notify({
      severity: 'CRITICAL',
      code: 'ORDER_OUTCOME_UNKNOWN',
      message: `Ambiguous outcome for order ${finalOrder.clientOrderId}; reconciliation required`,
      timestampMs: errTs,
    });
    return { executed: false, reason: 'OUTCOME_UNKNOWN', order: finalOrder };
  }
}
