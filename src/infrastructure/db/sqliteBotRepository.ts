import { asc, desc, eq, inArray } from 'drizzle-orm';
import { type ExchangeMode, isExchangeMode } from '../../domain/exchangeMode.ts';
import {
  ORDER_SIDES,
  ORDER_STATUSES,
  ORDER_TYPES,
  type OrderSide,
  type OrderStatus,
  type OrderType,
  type SpotOrder,
} from '../../domain/orders/orderStateMachine.ts';
import type {
  AuditEventInput,
  BotRepositoryPort,
  RecordOrderIntentResult,
} from '../../domain/ports/botRepositoryPort.ts';
import { BOT_RISK_STATES, type BotRiskState } from '../../domain/risk/circuitBreaker.ts';
import { formatDecimal, parseDecimal } from '../../domain/risk/decimal.ts';
import type { BotDatabase } from './client.ts';
import { auditEvents, botState, type OrderRow, orders } from './schema.ts';

const BOT_STATE_SINGLETON_ID = 1;

const NON_TERMINAL_ORDER_STATUSES: readonly OrderStatus[] = [
  'PENDING_SUBMIT',
  'UNKNOWN_OUTCOME',
  'SUBMITTED',
  'PARTIALLY_FILLED',
];

export class OrderNotFoundError extends Error {
  readonly clientOrderId: string;

  constructor(clientOrderId: string) {
    super(`Order not found for clientOrderId: ${clientOrderId}`);
    this.name = 'OrderNotFoundError';
    this.clientOrderId = clientOrderId;
  }
}

export class DatabaseIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseIntegrityError';
  }
}

function parseMode(raw: string): ExchangeMode {
  if (!isExchangeMode(raw)) {
    throw new DatabaseIntegrityError(`Invalid persisted ExchangeMode: ${raw}`);
  }
  return raw;
}

function parseOrderSide(raw: string): OrderSide {
  const found = ORDER_SIDES.find((side) => side === raw);
  if (found === undefined) {
    throw new DatabaseIntegrityError(`Invalid persisted OrderSide: ${raw}`);
  }
  return found;
}

function parseOrderType(raw: string): OrderType {
  const found = ORDER_TYPES.find((type) => type === raw);
  if (found === undefined) {
    throw new DatabaseIntegrityError(`Invalid persisted OrderType: ${raw}`);
  }
  return found;
}

function parseOrderStatus(raw: string): OrderStatus {
  const found = ORDER_STATUSES.find((status) => status === raw);
  if (found === undefined) {
    throw new DatabaseIntegrityError(`Invalid persisted OrderStatus: ${raw}`);
  }
  return found;
}

function parseBotRiskState(raw: string): BotRiskState {
  const found = BOT_RISK_STATES.find((state) => state === raw);
  if (found === undefined) {
    throw new DatabaseIntegrityError(`Invalid persisted BotRiskState: ${raw}`);
  }
  return found;
}

function hydrateOrder(row: OrderRow): SpotOrder {
  const order: SpotOrder = {
    clientOrderId: row.clientOrderId,
    mode: parseMode(row.mode),
    symbol: row.symbol,
    side: parseOrderSide(row.side),
    orderType: parseOrderType(row.orderType),
    quantity: parseDecimal(row.quantity),
    filledQuantity: parseDecimal(row.filledQuantity),
    ...(row.limitPrice !== null ? { limitPrice: parseDecimal(row.limitPrice) } : {}),
    ...(row.exchangeOrderId !== null ? { exchangeOrderId: row.exchangeOrderId } : {}),
    status: parseOrderStatus(row.status),
    createdAtMs: row.createdAtMs,
    updatedAtMs: row.updatedAtMs,
  };
  return Object.freeze(order);
}

export function createSqliteBotRepository(db: BotDatabase): BotRepositoryPort {
  return {
    async recordOrderIntentIfAbsent(order: SpotOrder): Promise<RecordOrderIntentResult> {
      const inserted = await db
        .insert(orders)
        .values({
          clientOrderId: order.clientOrderId,
          mode: order.mode,
          symbol: order.symbol,
          side: order.side,
          orderType: order.orderType,
          quantity: formatDecimal(order.quantity),
          filledQuantity: formatDecimal(order.filledQuantity),
          limitPrice: order.limitPrice !== undefined ? formatDecimal(order.limitPrice) : null,
          exchangeOrderId: order.exchangeOrderId ?? null,
          status: order.status,
          createdAtMs: order.createdAtMs,
          updatedAtMs: order.updatedAtMs,
        })
        .onConflictDoNothing({ target: orders.clientOrderId })
        .returning();

      const insertedRow = inserted[0];
      if (insertedRow !== undefined) {
        return { created: true, order: hydrateOrder(insertedRow) };
      }

      const existingRows = await db
        .select()
        .from(orders)
        .where(eq(orders.clientOrderId, order.clientOrderId))
        .limit(1);

      const existingRow = existingRows[0];
      if (existingRow === undefined) {
        throw new DatabaseIntegrityError(
          `Order conflict without existing row for clientOrderId: ${order.clientOrderId}`,
        );
      }

      return { created: false, existingOrder: hydrateOrder(existingRow) };
    },

    async updateOrder(order: SpotOrder): Promise<void> {
      const updated = await db
        .update(orders)
        .set({
          status: order.status,
          filledQuantity: formatDecimal(order.filledQuantity),
          exchangeOrderId: order.exchangeOrderId ?? null,
          updatedAtMs: order.updatedAtMs,
        })
        .where(eq(orders.clientOrderId, order.clientOrderId))
        .returning({ clientOrderId: orders.clientOrderId });

      if (updated.length === 0) {
        throw new OrderNotFoundError(order.clientOrderId);
      }
    },

    async getOrderByClientOrderId(clientOrderId: string): Promise<SpotOrder | null> {
      const rows = await db
        .select()
        .from(orders)
        .where(eq(orders.clientOrderId, clientOrderId))
        .limit(1);

      const row = rows[0];
      return row !== undefined ? hydrateOrder(row) : null;
    },

    async listOrdersPendingReconciliation(): Promise<readonly SpotOrder[]> {
      const rows = await db
        .select()
        .from(orders)
        .where(inArray(orders.status, [...NON_TERMINAL_ORDER_STATUSES]))
        .orderBy(asc(orders.createdAtMs));

      return rows.map(hydrateOrder);
    },

    async getBotRiskState(): Promise<BotRiskState> {
      const rows = await db
        .select()
        .from(botState)
        .where(eq(botState.id, BOT_STATE_SINGLETON_ID))
        .limit(1);

      const row = rows[0];
      return row !== undefined ? parseBotRiskState(row.riskState) : 'ACTIVE';
    },

    async setBotRiskState(state: BotRiskState, updatedAtMs: number): Promise<void> {
      await db
        .insert(botState)
        .values({
          id: BOT_STATE_SINGLETON_ID,
          riskState: state,
          updatedAtMs,
        })
        .onConflictDoUpdate({
          target: botState.id,
          set: {
            riskState: state,
            updatedAtMs,
          },
        });
    },

    async appendAuditEvent(event: AuditEventInput): Promise<void> {
      await db.insert(auditEvents).values({
        eventType: event.eventType,
        actor: event.actor,
        reason: event.reason,
        metadataJson: event.metadata !== undefined ? JSON.stringify(event.metadata) : null,
        createdAtMs: event.createdAtMs,
      });
    },
  };
}

export interface StoredAuditEvent {
  readonly id: number;
  readonly eventType: string;
  readonly actor: string;
  readonly reason: string;
  readonly createdAtMs: number;
}

export interface DashboardReader {
  listRecentOrders(limit: number): Promise<readonly SpotOrder[]>;
  listRecentAuditEvents(limit: number): Promise<readonly StoredAuditEvent[]>;
}

export function createSqliteDashboardReader(db: BotDatabase): DashboardReader {
  return {
    async listRecentOrders(limit: number): Promise<readonly SpotOrder[]> {
      const rows = await db
        .select()
        .from(orders)
        .orderBy(desc(orders.updatedAtMs))
        .limit(Math.max(1, Math.min(limit, 50)));
      return Object.freeze(rows.map(hydrateOrder));
    },

    async listRecentAuditEvents(limit: number): Promise<readonly StoredAuditEvent[]> {
      const rows = await db
        .select()
        .from(auditEvents)
        .orderBy(desc(auditEvents.createdAtMs))
        .limit(Math.max(1, Math.min(limit, 50)));
      return Object.freeze(
        rows.map((row) =>
          Object.freeze({
            id: row.id,
            eventType: row.eventType,
            actor: row.actor,
            reason: row.reason,
            createdAtMs: row.createdAtMs,
          }),
        ),
      );
    },
  };
}
