import {
  type SpotOrder,
  transitionOrderState,
  type TransitionOrderResult,
} from '../domain/orders/orderStateMachine.ts';
import type { ExchangeOrderSnapshot } from '../domain/ports/exchangePort.ts';

export function advanceOrderToSnapshot(
  order: SpotOrder,
  snapshot: ExchangeOrderSnapshot,
): TransitionOrderResult {
  const safeUpdatedAtMs = Math.max(snapshot.updatedAtMs, order.updatedAtMs);

  let current = order;

  // If exchange immediately filled/partially-filled/canceled a PENDING_SUBMIT order,
  // step through SUBMITTED first so exchangeOrderId and state-machine invariants remain intact.
  if (
    current.status === 'PENDING_SUBMIT' &&
    snapshot.status !== 'SUBMITTED' &&
    snapshot.status !== 'REJECTED' &&
    snapshot.status !== 'UNKNOWN_OUTCOME' &&
    snapshot.status !== 'FAILED_BEFORE_EXCHANGE'
  ) {
    const submitted = transitionOrderState(current, {
      nextStatus: 'SUBMITTED',
      exchangeOrderId: snapshot.exchangeOrderId,
      updatedAtMs: safeUpdatedAtMs,
    });
    if (!submitted.ok) {
      return submitted;
    }
    current = submitted.order;
  }

  return transitionOrderState(current, {
    nextStatus: snapshot.status,
    exchangeOrderId: snapshot.exchangeOrderId,
    ...(snapshot.status === 'PARTIALLY_FILLED'
      ? { filledQuantity: snapshot.executedQuantity }
      : {}),
    updatedAtMs: safeUpdatedAtMs,
  });
}
