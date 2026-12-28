import { asc, eq } from 'drizzle-orm';
import type {
  PersistedSpotPosition,
  PositionLedgerPort,
} from '../../domain/ports/positionLedgerPort.ts';
import {
  add,
  type Decimal,
  formatDecimal,
  parseDecimal,
  ZERO_DECIMAL,
} from '../../domain/risk/decimal.ts';
import type { BotDatabase } from './client.ts';
import { dailyPnl, type OpenPositionRow, openPositions } from './schema.ts';

function hydratePosition(row: OpenPositionRow): PersistedSpotPosition {
  return Object.freeze({
    symbol: row.symbol,
    quantity: parseDecimal(row.quantity),
    entryPrice: parseDecimal(row.entryPrice),
    stopLossPct: parseDecimal(row.stopLossPct),
    openedAtMs: row.openedAtMs,
    updatedAtMs: row.updatedAtMs,
  });
}

export function createSqlitePositionLedger(db: BotDatabase): PositionLedgerPort {
  return {
    async getOpenPosition(symbol: string): Promise<PersistedSpotPosition | null> {
      const normalized = symbol.trim().toUpperCase();
      const rows = await db
        .select()
        .from(openPositions)
        .where(eq(openPositions.symbol, normalized))
        .limit(1);
      const row = rows[0];
      return row !== undefined ? hydratePosition(row) : null;
    },

    async listOpenPositions(): Promise<readonly PersistedSpotPosition[]> {
      const rows = await db.select().from(openPositions).orderBy(asc(openPositions.openedAtMs));
      return Object.freeze(rows.map(hydratePosition));
    },

    async upsertOpenPosition(position: PersistedSpotPosition): Promise<void> {
      const normalized = position.symbol.trim().toUpperCase();
      await db
        .insert(openPositions)
        .values({
          symbol: normalized,
          quantity: formatDecimal(position.quantity),
          entryPrice: formatDecimal(position.entryPrice),
          stopLossPct: formatDecimal(position.stopLossPct),
          openedAtMs: position.openedAtMs,
          updatedAtMs: position.updatedAtMs,
        })
        .onConflictDoUpdate({
          target: openPositions.symbol,
          set: {
            quantity: formatDecimal(position.quantity),
            entryPrice: formatDecimal(position.entryPrice),
            stopLossPct: formatDecimal(position.stopLossPct),
            updatedAtMs: position.updatedAtMs,
          },
        });
    },

    async deleteOpenPosition(symbol: string): Promise<void> {
      const normalized = symbol.trim().toUpperCase();
      await db.delete(openPositions).where(eq(openPositions.symbol, normalized));
    },

    async getDailyRealizedPnlUsd(utcDay: string): Promise<Decimal> {
      const rows = await db.select().from(dailyPnl).where(eq(dailyPnl.utcDay, utcDay)).limit(1);
      const row = rows[0];
      return row !== undefined ? parseDecimal(row.realizedPnlUsd) : ZERO_DECIMAL;
    },

    async getTotalRealizedPnlUsd(): Promise<Decimal> {
      const rows = await db.select().from(dailyPnl);
      let total = ZERO_DECIMAL;
      for (const row of rows) {
        total = add(total, parseDecimal(row.realizedPnlUsd));
      }
      return total;
    },

    async addDailyRealizedPnlUsd(
      utcDay: string,
      deltaUsd: Decimal,
      updatedAtMs: number,
    ): Promise<Decimal> {
      const current = await this.getDailyRealizedPnlUsd(utcDay);
      const next = add(current, deltaUsd);

      await db
        .insert(dailyPnl)
        .values({
          utcDay,
          realizedPnlUsd: formatDecimal(next),
          updatedAtMs,
        })
        .onConflictDoUpdate({
          target: dailyPnl.utcDay,
          set: {
            realizedPnlUsd: formatDecimal(next),
            updatedAtMs,
          },
        });

      return next;
    },
  };
}
