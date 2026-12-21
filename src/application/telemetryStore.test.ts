import { describe, expect, it } from 'vitest';
import { parseDecimal } from '../domain/risk/decimal.ts';
import { createTelemetryStore } from './telemetryStore.ts';

describe('telemetryStore', () => {
  it('records latest per-symbol metrics with formatted indicators and bounds tick history', () => {
    const store = createTelemetryStore();

    store.recordCycle(
      'BTCUSDT',
      {
        outcome: 'HOLD',
        reason: 'NO_SIGNAL',
        latestPrice: parseDecimal('65432.5'),
        indicators: {
          fastEma: parseDecimal('65400'),
          slowEma: parseDecimal('65300'),
          rsi: parseDecimal('58.25'),
          atr: parseDecimal('120.5'),
        },
      },
      1_700_000_000_000,
    );

    const snapshot = store.getSnapshot();
    expect(snapshot.symbols).toHaveLength(1);
    expect(snapshot.symbols[0]).toEqual({
      symbol: 'BTCUSDT',
      latestPrice: '65432.5',
      outcome: 'HOLD',
      detail: 'NO_SIGNAL',
      indicators: {
        fastEma: '65400',
        slowEma: '65300',
        rsi: '58.25',
        atr: '120.5',
      },
      updatedAtMs: 1_700_000_000_000,
    });
    expect(snapshot.recentTicks).toHaveLength(1);
  });
});
