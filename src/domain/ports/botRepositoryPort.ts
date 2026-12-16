import type { SpotOrder } from '../orders/orderStateMachine.ts';
import type { BotRiskState } from '../risk/circuitBreaker.ts';

export type RecordOrderIntentResult =
  | {
      readonly created: true;
      readonly order: SpotOrder;
    }
  | {
      readonly created: false;
      readonly existingOrder: SpotOrder;
    };

export interface AuditEventInput {
  readonly eventType: string;
  readonly actor: string;
  readonly reason: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
  readonly createdAtMs: number;
}

export interface BotRepositoryPort {
  recordOrderIntentIfAbsent(order: SpotOrder): Promise<RecordOrderIntentResult>;
  updateOrder(order: SpotOrder): Promise<void>;
  getOrderByClientOrderId(clientOrderId: string): Promise<SpotOrder | null>;
  listOrdersPendingReconciliation(): Promise<readonly SpotOrder[]>;
  getBotRiskState(): Promise<BotRiskState>;
  setBotRiskState(state: BotRiskState, updatedAtMs: number): Promise<void>;
  appendAuditEvent(event: AuditEventInput): Promise<void>;
}
