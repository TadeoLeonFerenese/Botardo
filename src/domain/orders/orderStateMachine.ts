import type { ExchangeMode } from '../exchangeMode.ts';
import { type Decimal, ZERO_DECIMAL } from '../risk/decimal.ts';
import { isValidClientOrderId } from './clientOrderId.ts';

export const ORDER_SIDES = ['BUY', 'SELL'] as const;
export type OrderSide = (typeof ORDER_SIDES)[number];

export const ORDER_TYPES = ['MARKET', 'LIMIT'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_STATUSES = [
  'PENDING_SUBMIT',
  'UNKNOWN_OUTCOME',
  'SUBMITTED',
  'PARTIALLY_FILLED',
  'FILLED',
  'CANCELED',
  'REJECTED',
  'EXPIRED',
  'FAILED_BEFORE_EXCHANGE',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const TERMINAL_ORDER_STATUSES = [
  'FILLED',
  'CANCELED',
  'REJECTED',
  'EXPIRED',
  'FAILED_BEFORE_EXCHANGE',
] as const;
export type TerminalOrderStatus = (typeof TERMINAL_ORDER_STATUSES)[number];

const TERMINAL_STATUS_SET: ReadonlySet<OrderStatus> = new Set(TERMINAL_ORDER_STATUSES);

const ALLOWED_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING_SUBMIT: ['SUBMITTED', 'UNKNOWN_OUTCOME', 'REJECTED', 'FAILED_BEFORE_EXCHANGE'],
  UNKNOWN_OUTCOME: [
    'SUBMITTED',
    'PARTIALLY_FILLED',
    'FILLED',
    'CANCELED',
    'REJECTED',
    'EXPIRED',
    'FAILED_BEFORE_EXCHANGE',
  ],
  SUBMITTED: ['PARTIALLY_FILLED', 'FILLED', 'CANCELED', 'REJECTED', 'EXPIRED'],
  PARTIALLY_FILLED: ['PARTIALLY_FILLED', 'FILLED', 'CANCELED', 'EXPIRED'],
  FILLED: [],
  CANCELED: [],
  REJECTED: [],
  EXPIRED: [],
  FAILED_BEFORE_EXCHANGE: [],
};

export interface SpotOrder {
  readonly clientOrderId: string;
  readonly mode: ExchangeMode;
  readonly symbol: string;
  readonly side: OrderSide;
  readonly orderType: OrderType;
  readonly quantity: Decimal;
  readonly filledQuantity: Decimal;
  readonly limitPrice?: Decimal;
  readonly exchangeOrderId?: string;
  readonly status: OrderStatus;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CreateSpotOrderIntentInput {
  readonly clientOrderId: string;
  readonly mode: ExchangeMode;
  readonly symbol: string;
  readonly side: OrderSide;
  readonly orderType: OrderType;
  readonly quantity: Decimal;
  readonly limitPrice?: Decimal;
  readonly createdAtMs: number;
}

export type CreateSpotOrderIntentRejectReason =
  'INVALID_CLIENT_ORDER_ID' | 'INVALID_INPUT' | 'INVALID_PRICE';

export type CreateSpotOrderIntentResult =
  | {
      readonly ok: true;
      readonly order: SpotOrder;
    }
  | {
      readonly ok: false;
      readonly reason: CreateSpotOrderIntentRejectReason;
    };

export interface TransitionOrderInput {
  readonly nextStatus: OrderStatus;
  readonly updatedAtMs: number;
  readonly exchangeOrderId?: string;
  readonly filledQuantity?: Decimal;
}

export type TransitionOrderRejectReason =
  | 'TERMINAL_STATE'
  | 'INVALID_TRANSITION'
  | 'INVALID_TIMESTAMP'
  | 'MISSING_EXCHANGE_ORDER_ID'
  | 'INVALID_QUANTITY';

export type TransitionOrderResult =
  | {
      readonly ok: true;
      readonly order: SpotOrder;
    }
  | {
      readonly ok: false;
      readonly reason: TransitionOrderRejectReason;
    };

export function isTerminalOrderStatus(status: OrderStatus): status is TerminalOrderStatus {
  return TERMINAL_STATUS_SET.has(status);
}

export function createSpotOrderIntent(
  input: CreateSpotOrderIntentInput,
): CreateSpotOrderIntentResult {
  if (!isValidClientOrderId(input.clientOrderId)) {
    return { ok: false, reason: 'INVALID_CLIENT_ORDER_ID' };
  }

  const symbol = input.symbol.trim().toUpperCase();
  if (
    symbol.length === 0 ||
    input.quantity <= ZERO_DECIMAL ||
    !Number.isInteger(input.createdAtMs) ||
    input.createdAtMs < 0
  ) {
    return { ok: false, reason: 'INVALID_INPUT' };
  }

  if (input.orderType === 'MARKET' && input.limitPrice !== undefined) {
    return { ok: false, reason: 'INVALID_PRICE' };
  }
  if (
    input.orderType === 'LIMIT' &&
    (input.limitPrice === undefined || input.limitPrice <= ZERO_DECIMAL)
  ) {
    return { ok: false, reason: 'INVALID_PRICE' };
  }

  const order: SpotOrder = {
    clientOrderId: input.clientOrderId,
    mode: input.mode,
    symbol,
    side: input.side,
    orderType: input.orderType,
    quantity: input.quantity,
    filledQuantity: ZERO_DECIMAL,
    ...(input.limitPrice !== undefined ? { limitPrice: input.limitPrice } : {}),
    status: 'PENDING_SUBMIT',
    createdAtMs: input.createdAtMs,
    updatedAtMs: input.createdAtMs,
  };

  return { ok: true, order: Object.freeze(order) };
}

export function transitionOrderState(
  order: SpotOrder,
  input: TransitionOrderInput,
): TransitionOrderResult {
  if (isTerminalOrderStatus(order.status)) {
    return { ok: false, reason: 'TERMINAL_STATE' };
  }

  if (!Number.isInteger(input.updatedAtMs) || input.updatedAtMs < order.updatedAtMs) {
    return { ok: false, reason: 'INVALID_TIMESTAMP' };
  }

  if (!ALLOWED_TRANSITIONS[order.status].includes(input.nextStatus)) {
    return { ok: false, reason: 'INVALID_TRANSITION' };
  }

  const incomingExchangeId = input.exchangeOrderId?.trim();
  const resolvedExchangeId =
    incomingExchangeId !== undefined && incomingExchangeId.length > 0
      ? incomingExchangeId
      : order.exchangeOrderId;

  if (input.nextStatus === 'SUBMITTED' && resolvedExchangeId === undefined) {
    return { ok: false, reason: 'MISSING_EXCHANGE_ORDER_ID' };
  }

  let nextFilledQuantity = order.filledQuantity;
  if (input.nextStatus === 'PARTIALLY_FILLED') {
    if (
      input.filledQuantity === undefined ||
      input.filledQuantity <= ZERO_DECIMAL ||
      input.filledQuantity >= order.quantity ||
      input.filledQuantity <= order.filledQuantity
    ) {
      return { ok: false, reason: 'INVALID_QUANTITY' };
    }
    nextFilledQuantity = input.filledQuantity;
  } else if (input.nextStatus === 'FILLED') {
    nextFilledQuantity = order.quantity;
  }

  const nextOrder: SpotOrder = {
    ...order,
    status: input.nextStatus,
    filledQuantity: nextFilledQuantity,
    ...(resolvedExchangeId !== undefined ? { exchangeOrderId: resolvedExchangeId } : {}),
    updatedAtMs: input.updatedAtMs,
  };

  return { ok: true, order: Object.freeze(nextOrder) };
}
