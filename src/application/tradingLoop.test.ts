import { describe, expect, it, vi } from 'vitest';
import type { AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { SpotSymbolRules } from '../domain/ports/exchangePort.ts';
import type { Candle, MarketDataPort } from '../domain/ports/marketDataPort.ts';
import { formatDecimal, parseDecimal, ZERO_DECIMAL } from '../domain/risk/decimal.ts';
import type { SpotStrategyConfig } from '../domain/strategy/spotStrategy.ts';
import { openDatabase } from '../infrastructure/db/client.ts';
import { createSqliteBotRepository } from '../infrastructure/db/sqliteBotRepository.ts';
import { createSqlitePositionLedger } from '../infrastructure/db/sqlitePositionLedger.ts';
import { evaluateFlashOutlier } from '../infrastructure/exchanges/flashOutlierFilter.ts';
import { createShadowExchangeAdapter } from '../infrastructure/exchanges/shadowExchangeAdapter.ts';
import { createAutonomousTradingLoop } from './tradingLoop.ts';

const BTC_RULES: SpotSymbolRules = {
  symbol: 'BTCUSDT',
  stepSize: parseDecimal('0.001'),
  minNotionalUsd: parseDecimal('10'),
  tickSize: parseDecimal('0.01'),
};

const STRATEGY_CONFIG: SpotStrategyConfig = {
  strategyId: 'ema-rsi-spot',
  fastEmaPeriod: 3,
  slowEmaPeriod: 5,
  rsiPeriod: 3,
  rsiBuyMin: parseDecimal('50'),
  rsiBuyMax: parseDecimal('80'),
  rsiOverboughtExit: parseDecimal('90'),
  atrPeriod: 3,
  atrStopMultiplier: parseDecimal('1'),
  minStopLossPct: parseDecimal('1'),
  maxStopLossPct: parseDecimal('5'),
};

function makeClosedCandles(closes: readonly number[], spread = 1): Candle[] {
  return closes.map((close, idx) => ({
    openTimeMs: idx * 60_000,
    closeTimeMs: (idx + 1) * 60_000 - 1,
    open: parseDecimal(String(close)),
    high: parseDecimal(String(close + spread)),
    low: parseDecimal(String(close - spread)),
    close: parseDecimal(String(close)),
    volume: parseDecimal('100'),
    isClosed: true,
  }));
}

describe('createAutonomousTradingLoop', () => {
  it('opens and persists a position on BUY, then closes on stop-loss and records daily PnL', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const ledger = createSqlitePositionLedger(dbHandle.db);
    const alerts: AlertNotifierPort = { notify: () => Promise.resolve() };

    const bullishCandles = makeClosedCandles([100, 102, 99, 101, 100, 103, 102, 105], 1);
    let livePrice = parseDecimal('105');

    const marketData: MarketDataPort = {
      getClosedCandles: () => Promise.resolve(bullishCandles),
      getLatestPrice: () => Promise.resolve(livePrice),
    };
    const exchange = createShadowExchangeAdapter({
      config: {
        initialQuoteBalanceUsd: parseDecimal('1000'),
        feeBps: ZERO_DECIMAL,
        slippageBps: ZERO_DECIMAL,
      },
      symbolRules: { BTCUSDT: BTC_RULES },
      getReferencePrice: () => Promise.resolve(livePrice),
      nowMs: () => Date.UTC(2026, 11, 21, 12, 0, 0),
    });

    const loop = createAutonomousTradingLoop(
      {
        mode: 'TESTNET',
        marketData,
        exchange,
        repository,
        ledger,
        alerts,
        validatePrice: (candidate, history) => evaluateFlashOutlier(candidate, history),
        nowMs: () => Date.UTC(2026, 11, 21, 12, 0, 0),
      },
      {
        symbols: ['BTCUSDT'],
        interval: '15m',
        candleLimit: 20,
        pollMs: 60_000,
        strategyConfig: STRATEGY_CONFIG,
        tradeNotionalUsd: parseDecimal('105'),
        maxCapitalUsd: parseDecimal('1000'),
        maxPositionUsd: parseDecimal('500'),
        maxDailyLossPct: parseDecimal('5'),
      },
    );

    try {
      // Tick 1: flat -> BUY 1 BTC @ 105 -> persisted in ledger
      const tick1 = await loop.runOnce();
      expect(tick1.skipped).toBe(false);
      const opened = await ledger.getOpenPosition('BTCUSDT');
      expect(opened).not.toBeNull();
      expect(formatDecimal(opened?.quantity ?? ZERO_DECIMAL)).toBe('1');
      expect(formatDecimal(opened?.entryPrice ?? ZERO_DECIMAL)).toBe('105');

      // Tick 2: price drops to 100 (breaches stop-loss ~2-3%) -> SELL 1 BTC @ 100 -> deleted from ledger, daily PnL = -5
      livePrice = parseDecimal('100');
      const tick2 = await loop.runOnce();
      expect(tick2.skipped).toBe(false);
      expect(await ledger.getOpenPosition('BTCUSDT')).toBeNull();
      expect(formatDecimal(await ledger.getDailyRealizedPnlUsd('2026-12-21'))).toBe('-5');
    } finally {
      loop.stop();
      dbHandle.close();
    }
  });

  it('prevents overlapping concurrent runOnce calls and isolates symbol errors', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const ledger = createSqlitePositionLedger(dbHandle.db);
    const alerts: AlertNotifierPort = { notify: () => Promise.resolve() };
    const onError = vi.fn();

    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const slowMarketData: MarketDataPort = {
      getClosedCandles: async () => {
        await gate;
        throw new Error('transient binance outage');
      },
      getLatestPrice: () => Promise.resolve(parseDecimal('100')),
    };

    const loop = createAutonomousTradingLoop(
      {
        mode: 'TESTNET',
        marketData: slowMarketData,
        exchange: createShadowExchangeAdapter({
          config: {
            initialQuoteBalanceUsd: parseDecimal('1000'),
            feeBps: ZERO_DECIMAL,
            slippageBps: ZERO_DECIMAL,
          },
          symbolRules: { BTCUSDT: BTC_RULES },
          getReferencePrice: () => Promise.resolve(parseDecimal('100')),
        }),
        repository,
        ledger,
        alerts,
        onError,
      },
      {
        symbols: ['BTCUSDT'],
        interval: '15m',
        candleLimit: 20,
        pollMs: 60_000,
        strategyConfig: STRATEGY_CONFIG,
        tradeNotionalUsd: parseDecimal('50'),
        maxCapitalUsd: parseDecimal('1000'),
        maxPositionUsd: parseDecimal('500'),
        maxDailyLossPct: parseDecimal('5'),
      },
    );

    try {
      const firstPromise = loop.runOnce();
      // Give first call a microtask to enter in-flight state
      await Promise.resolve();
      expect(loop.isRunning()).toBe(true);

      const secondResult = await loop.runOnce();
      expect(secondResult).toEqual({ skipped: true, reason: 'ALREADY_RUNNING' });

      releaseFirst();
      const firstResult = await firstPromise;
      expect(firstResult.skipped).toBe(false);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(loop.isRunning()).toBe(false);
    } finally {
      loop.stop();
      dbHandle.close();
    }
  });
});
