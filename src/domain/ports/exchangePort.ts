import type { OrderStatus, SpotOrder } from '../orders/orderStateMachine.ts';
import type { Decimal } from '../risk/decimal.ts';

export interface SpotSymbolRules {
  readonly symbol: string;
  readonly stepSize: Decimal;
  readonly minNotionalUsd: Decimal;
  readonly tickSize: Decimal;
}

export interface ExchangeOrderSnapshot {
  readonly clientOrderId: string;
  readonly exchangeOrderId: string;
  readonly status: OrderStatus;
  readonly executedQuantity: Decimal;
  readonly averagePrice?: Decimal;
  readonly updatedAtMs: number;
}

export interface AccountAssetBalance {
  readonly asset: string;
  readonly free: Decimal;
  readonly locked: Decimal;
}

export interface ExchangePort {
  placeSpotOrder(order: SpotOrder): Promise<ExchangeOrderSnapshot>;
  getOrderByClientOrderId(
    symbol: string,
    clientOrderId: string,
  ): Promise<ExchangeOrderSnapshot | null>;
  cancelOrder(symbol: string, clientOrderId: string): Promise<ExchangeOrderSnapshot>;
  getSymbolRules(symbol: string): Promise<SpotSymbolRules>;
  getAccountBalance(asset: string): Promise<AccountAssetBalance>;
}
