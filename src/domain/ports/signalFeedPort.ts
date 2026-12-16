import type { OrderSide } from '../orders/orderStateMachine.ts';
import type { Decimal } from '../risk/decimal.ts';

export interface TradeSignal {
  readonly intentId: string;
  readonly strategyId: string;
  readonly symbol: string;
  readonly side: OrderSide;
  readonly requestedUsd: Decimal;
  readonly timestampMs: number;
}

export type SignalHandler = (signal: TradeSignal) => Promise<void>;

export interface SignalFeedPort {
  subscribe(onSignal: SignalHandler): () => void;
}
