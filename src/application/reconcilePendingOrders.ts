import { transitionOrderState } from '../domain/orders/orderStateMachine.ts';
import type { AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { BotRepositoryPort } from '../domain/ports/botRepositoryPort.ts';
import type { ExchangePort } from '../domain/ports/exchangePort.ts';
import { advanceOrderToSnapshot } from './orderTransitionHelper.ts';

export interface ReconcileDependencies {
  readonly repository: Pick<
    BotRepositoryPort,
    'listOrdersPendingReconciliation' | 'updateOrder' | 'appendAuditEvent'
  >;
  readonly exchange: Pick<ExchangePort, 'getOrderByClientOrderId'>;
  readonly alerts: AlertNotifierPort;
}

export interface ReconciliationError {
  readonly clientOrderId: string;
  readonly message: string;
}

export interface ReconciliationSummary {
  readonly checked: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly unresolved: readonly string[];
  readonly errors: readonly ReconciliationError[];
}

export async function reconcilePendingOrders(
  deps: ReconcileDependencies,
  nowMs: number = Date.now(),
): Promise<ReconciliationSummary> {
  const pending = await deps.repository.listOrdersPendingReconciliation();

  let updated = 0;
  let unchanged = 0;
  const unresolved: string[] = [];
  const errors: ReconciliationError[] = [];

  for (const order of pending) {
    try {
      const snapshot = await deps.exchange.getOrderByClientOrderId(
        order.symbol,
        order.clientOrderId,
      );

      if (snapshot === null) {
        if (order.status === 'PENDING_SUBMIT' || order.status === 'UNKNOWN_OUTCOME') {
          const safeTs = Math.max(nowMs, order.updatedAtMs);
          const failed = transitionOrderState(order, {
            nextStatus: 'FAILED_BEFORE_EXCHANGE',
            updatedAtMs: safeTs,
          });
          if (failed.ok) {
            await deps.repository.updateOrder(failed.order);
            await deps.repository.appendAuditEvent({
              eventType: 'ORDER_RECONCILED_ABSENT',
              actor: 'reconciler',
              reason: 'Order not found on exchange (-2013); marked FAILED_BEFORE_EXCHANGE',
              metadata: { clientOrderId: order.clientOrderId, previousStatus: order.status },
              createdAtMs: safeTs,
            });
            updated += 1;
            continue;
          }
        }

        await deps.alerts.notify({
          severity: 'CRITICAL',
          code: 'RECONCILIATION_MISSING_ORDER',
          message: `Order ${order.clientOrderId} (${order.status}) not found on exchange during reconciliation`,
          timestampMs: nowMs,
        });
        unresolved.push(order.clientOrderId);
        continue;
      }

      const sameStatus = snapshot.status === order.status;
      const sameFill = snapshot.executedQuantity === order.filledQuantity;
      if (sameStatus && sameFill) {
        unchanged += 1;
        continue;
      }

      const transitioned = advanceOrderToSnapshot(order, snapshot);
      if (!transitioned.ok) {
        await deps.alerts.notify({
          severity: 'CRITICAL',
          code: 'RECONCILIATION_INVALID_TRANSITION',
          message: `Cannot transition order ${order.clientOrderId} from ${order.status} to ${snapshot.status}: ${transitioned.reason}`,
          timestampMs: nowMs,
        });
        unresolved.push(order.clientOrderId);
        continue;
      }

      await deps.repository.updateOrder(transitioned.order);
      await deps.repository.appendAuditEvent({
        eventType: 'ORDER_RECONCILED',
        actor: 'reconciler',
        reason: `Reconciled order from ${order.status} to ${transitioned.order.status}`,
        metadata: {
          clientOrderId: order.clientOrderId,
          previousStatus: order.status,
          nextStatus: transitioned.order.status,
        },
        createdAtMs: transitioned.order.updatedAtMs,
      });
      updated += 1;
    } catch (error) {
      errors.push({
        clientOrderId: order.clientOrderId,
        message: error instanceof Error ? error.message : 'Unknown reconciliation error',
      });
    }
  }

  return {
    checked: pending.length,
    updated,
    unchanged,
    unresolved,
    errors,
  };
}
