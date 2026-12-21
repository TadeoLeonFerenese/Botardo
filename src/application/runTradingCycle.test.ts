import { describe, expect, it } from 'vitest';
import type { AlertEvent, AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { SpotSymbolRules } from '../domain/ports/exchangePort.ts';
import type { Candle, MarketDataPort } from '../domain/ports/marketDataPort.ts';
import { parseDecimal, ZERO_DECIMAL } from '../domain/risk/decimal.ts';
import type { SpotStrategyConfig } from '../domain/strategy/spotStrategy.ts';
import { openDatabase } from '../infrastructure/db/client.ts';
import { createSqliteBotRepository } from '../infrastructure/db/sqliteBotRepository.ts';
import { evaluateFlashOutlier } from '../infrastructure/exchanges/flashOutlierFilter.ts';
import { createShadowExchangeAdapter } from '../infrastructure/exchanges/shadowExchangeAdapter.ts';
import { runTradingCycle } from './runTradingCycle.ts';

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

describe('runTradingCycle', () => {
  it('skips execution and emits WARN alert when flash outlier spike is detected (prevents false stop-loss)', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const alertsSent: AlertEvent[] = [];
    const alerts: AlertNotifierPort = {
      notify: (event) => {
        alertsSent.push(event);
        return Promise.resolve();
      },
    };
    const candles = makeClosedCandles([100, 100.5, 99.8, 100.2, 100.1, 100.4, 100.3, 100.2]);
    // Corrupted flash-crash price: 50 when recent candles are ~100 (>4 sigma!)
    const marketData: MarketDataPort = {
      getClosedCandles: () => Promise.resolve(candles),
      getLatestPrice: () => Promise.resolve(parseDecimal('50')),
    };
    const exchange = createShadowExchangeAdapter({
      config: {
        initialQuoteBalanceUsd: parseDecimal('1000'),
        feeBps: ZERO_DECIMAL,
        slippageBps: ZERO_DECIMAL,
      },
      symbolRules: { BTCUSDT: BTC_RULES },
      getReferencePrice: () => Promise.resolve(parseDecimal('50')),
    });

    try {
      const result = await runTradingCycle(
        {
          mode: 'TESTNET',
          marketData,
          exchange,
          repository,
          alerts,
          validatePrice: (candidate, history) => evaluateFlashOutlier(candidate, history),
          nowMs: () => 1_700_000_000_000,
        },
        {
          symbol: 'BTCUSDT',
          interval: '15m',
          candleLimit: 20,
          strategyConfig: STRATEGY_CONFIG,
          openPosition: {
            quantity: parseDecimal('1'),
            entryPrice: parseDecimal('100'),
            stopLossPct: parseDecimal('2'),
          },
          tradeNotionalUsd: parseDecimal('100'),
          maxCapitalUsd: parseDecimal('1000'),
          currentExposureUsd: parseDecimal('100'),
          maxPositionUsd: parseDecimal('500'),
          maxDailyLossPct: parseDecimal('5'),
          dailyPnlUsd: ZERO_DECIMAL,
        },
      );

      expect(result.outcome).toBe('SKIPPED_OUTLIER');
      expect(alertsSent).toHaveLength(1);
      expect(alertsSent[0]?.severity).toBe('WARN');
      expect(exchange.getPortfolioState().tradeCount).toBe(0);
    } finally {
      dbHandle.close();
    }
  });

  it('triggers stop-loss SELL immediately on valid price breach and prevents duplicate BUY per closed candle', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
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
      nowMs: () => 1_700_000_001_000,
    });

    const baseDeps = {
      mode: 'TESTNET' as const,
      marketData,
      exchange,
      repository,
      alerts,
      validatePrice: (candidate: typeof livePrice, history: readonly (typeof livePrice)[]) =>
        evaluateFlashOutlier(candidate, history),
      nowMs: () => 1_700_000_001_000,
    };

    try {
      // 1st cycle flat on bullish closed candle -> executes BUY
      const firstBuy = await runTradingCycle(baseDeps, {
        symbol: 'BTCUSDT',
        interval: '15m',
        candleLimit: 20,
        strategyConfig: STRATEGY_CONFIG,
        tradeNotionalUsd: parseDecimal('105'),
        maxCapitalUsd: parseDecimal('1000'),
        currentExposureUsd: ZERO_DECIMAL,
        maxPositionUsd: parseDecimal('500'),
        maxDailyLossPct: parseDecimal('5'),
        dailyPnlUsd: ZERO_DECIMAL,
      });

      expect(firstBuy.outcome).toBe('SIGNAL_EXECUTED');
      if (firstBuy.outcome === 'SIGNAL_EXECUTED') {
        expect(firstBuy.action).toBe('BUY');
        expect(firstBuy.execution.executed).toBe(true);
      }
      expect(exchange.getPortfolioState().tradeCount).toBe(1);

      // 2nd cycle on the SAME closed candle -> idempotent DUPLICATE_INTENT, zero extra fills
      const duplicateBuy = await runTradingCycle(baseDeps, {
        symbol: 'BTCUSDT',
        interval: '15m',
        candleLimit: 20,
        strategyConfig: STRATEGY_CONFIG,
        tradeNotionalUsd: parseDecimal('105'),
        maxCapitalUsd: parseDecimal('1000'),
        currentExposureUsd: ZERO_DECIMAL,
        maxPositionUsd: parseDecimal('500'),
        maxDailyLossPct: parseDecimal('5'),
        dailyPnlUsd: ZERO_DECIMAL,
      });

      expect(duplicateBuy.outcome).toBe('SIGNAL_EXECUTED');
      if (duplicateBuy.outcome === 'SIGNAL_EXECUTED') {
        expect(duplicateBuy.execution.executed).toBe(false);
        if (!duplicateBuy.execution.executed) {
          expect(duplicateBuy.execution.reason).toBe('DUPLICATE_INTENT');
        }
      }
      expect(exchange.getPortfolioState().tradeCount).toBe(1);

      // 3rd cycle with open position and valid drop breaching 2% stop-loss (105 -> 102) -> STOP_LOSS_EXECUTED SELL
      livePrice = parseDecimal('102');
      const stopLossCycle = await runTradingCycle(baseDeps, {
        symbol: 'BTCUSDT',
        interval: '15m',
        candleLimit: 20,
        strategyConfig: STRATEGY_CONFIG,
        openPosition: {
          quantity: parseDecimal('1'),
          entryPrice: parseDecimal('105'),
          stopLossPct: parseDecimal('2'),
        },
        tradeNotionalUsd: parseDecimal('102'),
        maxCapitalUsd: parseDecimal('1000'),
        currentExposureUsd: parseDecimal('102'),
        maxPositionUsd: parseDecimal('500'),
        maxDailyLossPct: parseDecimal('5'),
        dailyPnlUsd: ZERO_DECIMAL,
      });

      expect(stopLossCycle.outcome).toBe('STOP_LOSS_EXECUTED');
      if (stopLossCycle.outcome === 'STOP_LOSS_EXECUTED') {
        expect(stopLossCycle.execution.executed).toBe(true);
        if (stopLossCycle.execution.executed) {
          expect(stopLossCycle.execution.order.side).toBe('SELL');
          expect(stopLossCycle.execution.order.status).toBe('FILLED');
        }
      }
      expect(exchange.getPortfolioState().tradeCount).toBe(2);
    } finally {
      dbHandle.close();
    }
  });
});
