import type { Decimal } from '../risk/decimal.ts';

export interface PersistedSpotPosition {
  readonly symbol: string;
  readonly quantity: Decimal;
  readonly entryPrice: Decimal;
  readonly stopLossPct: Decimal;
  readonly openedAtMs: number;
  readonly updatedAtMs: number;
}

export interface PositionLedgerPort {
  getOpenPosition(symbol: string): Promise<PersistedSpotPosition | null>;
  listOpenPositions(): Promise<readonly PersistedSpotPosition[]>;
  upsertOpenPosition(position: PersistedSpotPosition): Promise<void>;
  deleteOpenPosition(symbol: string): Promise<void>;
  getDailyRealizedPnlUsd(utcDay: string): Promise<Decimal>;
  getTotalRealizedPnlUsd(): Promise<Decimal>;
  addDailyRealizedPnlUsd(utcDay: string, deltaUsd: Decimal, updatedAtMs: number): Promise<Decimal>;
}
