import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { formatDecimal, parseDecimal, ZERO_DECIMAL } from '../../domain/risk/decimal.ts';
import { openDatabase } from './client.ts';
import { createSqlitePositionLedger } from './sqlitePositionLedger.ts';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      try {
        await rm(dir, { recursive: true, force: true });
      } catch {
        // Windows libsql WAL handle may remain locked until process exit.
      }
    }
  }
});

describe('sqlitePositionLedger', () => {
  it('persists open positions and cumulative UTC daily PnL across database restarts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'botardo-ledger-'));
    tempDirs.push(dir);
    const dbUrl = pathToFileURL(join(dir, 'bot.db')).href;

    const firstHandle = await openDatabase(dbUrl);
    const firstLedger = createSqlitePositionLedger(firstHandle.db);

    expect(await firstLedger.getOpenPosition('BTCUSDT')).toBeNull();
    expect(await firstLedger.getDailyRealizedPnlUsd('2026-12-21')).toBe(ZERO_DECIMAL);

    await firstLedger.upsertOpenPosition({
      symbol: ' btcusdt ',
      quantity: parseDecimal('0.5'),
      entryPrice: parseDecimal('100'),
      stopLossPct: parseDecimal('2.5'),
      openedAtMs: 1_700_000_000_000,
      updatedAtMs: 1_700_000_000_000,
    });

    const firstTotal = await firstLedger.addDailyRealizedPnlUsd(
      '2026-12-21',
      parseDecimal('12.5'),
      1_700_000_001_000,
    );
    expect(formatDecimal(firstTotal)).toBe('12.5');

    const secondTotal = await firstLedger.addDailyRealizedPnlUsd(
      '2026-12-21',
      parseDecimal('-2.25'),
      1_700_000_002_000,
    );
    expect(formatDecimal(secondTotal)).toBe('10.25');

    firstHandle.close();

    // Reopen to prove restart survival
    const secondHandle = await openDatabase(dbUrl);
    try {
      const secondLedger = createSqlitePositionLedger(secondHandle.db);

      const persisted = await secondLedger.getOpenPosition('BTCUSDT');
      expect(persisted).toEqual({
        symbol: 'BTCUSDT',
        quantity: parseDecimal('0.5'),
        entryPrice: parseDecimal('100'),
        stopLossPct: parseDecimal('2.5'),
        openedAtMs: 1_700_000_000_000,
        updatedAtMs: 1_700_000_000_000,
      });

      const list = await secondLedger.listOpenPositions();
      expect(list).toHaveLength(1);

      expect(formatDecimal(await secondLedger.getDailyRealizedPnlUsd('2026-12-21'))).toBe('10.25');
      expect(formatDecimal(await secondLedger.getTotalRealizedPnlUsd())).toBe('10.25');

      await secondLedger.deleteOpenPosition('BTCUSDT');
      expect(await secondLedger.getOpenPosition('BTCUSDT')).toBeNull();
      expect(await secondLedger.listOpenPositions()).toHaveLength(0);
    } finally {
      secondHandle.close();
    }
  });
});
