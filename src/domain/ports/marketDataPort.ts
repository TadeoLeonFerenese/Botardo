import type { Decimal } from '../risk/decimal.ts';

export type CandleInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export interface Candle {
  readonly openTimeMs: number;
  readonly closeTimeMs: number;
  readonly open: Decimal;
  readonly high: Decimal;
  readonly low: Decimal;
  readonly close: Decimal;
  readonly volume: Decimal;
  readonly isClosed: boolean;
}

export interface MarketDataPort {
  getClosedCandles(
    symbol: string,
    interval: CandleInterval,
    limit: number,
  ): Promise<readonly Candle[]>;
  getLatestPrice(symbol: string): Promise<Decimal>;
}
