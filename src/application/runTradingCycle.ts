import type { ExchangeMode } from '../domain/exchangeMode.ts';
import type { AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { BotRepositoryPort } from '../domain/ports/botRepositoryPort.ts';
import type { ExchangePort } from '../domain/ports/exchangePort.ts';
import type { CandleInterval, MarketDataPort } from '../domain/ports/marketDataPort.ts';
import { type Decimal, mulFloor, ZERO_DECIMAL } from '../domain/risk/decimal.ts';
import { evaluateStopLoss } from '../domain/risk/stopLossGuard.ts';
import {
  evaluateSpotStrategy,
  type SpotStrategyConfig,
  type SpotStrategyDecision,
  type StrategyIndicatorsSnapshot,
} from '../domain/strategy/spotStrategy.ts';
import { executeSpotSignal, type ExecuteSpotSignalResult } from './executeSpotSignal.ts';

export interface PriceValidationResult {
  readonly accepted: boolean;
  readonly reason?: string;
}

export type PriceValidator = (
  candidatePrice: Decimal,
  referencePrices: readonly Decimal[],
) => PriceValidationResult;

export interface OpenSpotPosition {
  readonly quantity: Decimal;
  readonly entryPrice: Decimal;
  readonly stopLossPct: Decimal;
}

export interface TradingCycleDependencies {
  readonly mode: ExchangeMode;
  readonly marketData: MarketDataPort;
  readonly exchange: ExchangePort;
  readonly repository: BotRepositoryPort;
  readonly alerts: AlertNotifierPort;
  readonly validatePrice?: PriceValidator;
  readonly nowMs?: () => number;
}

export interface TradingCycleInput {
  readonly symbol: string;
  readonly interval: CandleInterval;
  readonly candleLimit: number;
  readonly strategyConfig: SpotStrategyConfig;
  readonly openPosition?: OpenSpotPosition;
  readonly tradeNotionalUsd: Decimal;
  readonly maxCapitalUsd: Decimal;
  readonly currentExposureUsd: Decimal;
  readonly maxPositionUsd: Decimal;
  readonly maxDailyLossPct: Decimal;
  readonly dailyPnlUsd: Decimal;
}

export type TradingCycleResult =
  | { readonly outcome: 'SKIPPED_OUTLIER'; readonly reason: string; readonly latestPrice: Decimal }
  | {
      readonly outcome: 'STOP_LOSS_EXECUTED';
      readonly latestPrice: Decimal;
      readonly executionPrice: Decimal;
      readonly execution: ExecuteSpotSignalResult;
    }
  | {
      readonly outcome: 'HOLD';
      readonly reason: string;
      readonly latestPrice: Decimal;
      readonly indicators?: StrategyIndicatorsSnapshot;
    }
  | {
      readonly outcome: 'SIGNAL_EXECUTED';
      readonly action: 'BUY' | 'SELL';
      readonly latestPrice: Decimal;
      readonly executionPrice: Decimal;
      readonly decision: SpotStrategyDecision;
      readonly execution: ExecuteSpotSignalResult;
    };

export async function runTradingCycle(
  deps: TradingCycleDependencies,
  input: TradingCycleInput,
): Promise<TradingCycleResult> {
  const now = (deps.nowMs ?? Date.now)();
  const normalizedSymbol = input.symbol.trim().toUpperCase();

  const [candles, latestPrice] = await Promise.all([
    deps.marketData.getClosedCandles(normalizedSymbol, input.interval, input.candleLimit),
    deps.marketData.getLatestPrice(normalizedSymbol),
  ]);

  const closedCandles = candles.filter((candle) => candle.isClosed);
  const recentCloses = closedCandles.map((candle) => candle.close);

  if (deps.validatePrice !== undefined && recentCloses.length > 0) {
    const check = deps.validatePrice(latestPrice, recentCloses);
    if (!check.accepted) {
      const reason = check.reason ?? 'PRICE_REJECTED';
      await deps.alerts.notify({
        severity: 'WARN',
        code: 'MARKET_PRICE_OUTLIER',
        message: `Skipped trading cycle for ${normalizedSymbol}: ${reason}`,
        timestampMs: now,
      });
      return { outcome: 'SKIPPED_OUTLIER', reason, latestPrice };
    }
  }

  const lastClosedCandle = closedCandles[closedCandles.length - 1];
  const candleAnchorMs = lastClosedCandle?.closeTimeMs ?? now;

  if (input.openPosition !== undefined) {
    const stopLoss = evaluateStopLoss({
      entryPrice: input.openPosition.entryPrice,
      currentPrice: latestPrice,
      stopLossPct: input.openPosition.stopLossPct,
    });

    if (stopLoss.ok && stopLoss.triggered) {
      const exitNotionalUsd = mulFloor(input.openPosition.quantity, latestPrice);
      const execution = await executeSpotSignal(
        {
          mode: deps.mode,
          exchange: deps.exchange,
          repository: deps.repository,
          alerts: deps.alerts,
          ...(deps.nowMs !== undefined ? { nowMs: deps.nowMs } : {}),
        },
        {
          signal: {
            intentId: `sl-${normalizedSymbol}-${String(candleAnchorMs)}`,
            strategyId: input.strategyConfig.strategyId,
            symbol: normalizedSymbol,
            side: 'SELL',
            requestedUsd: exitNotionalUsd,
            timestampMs: now,
          },
          entryPrice: latestPrice,
          maxCapitalUsd: input.maxCapitalUsd,
          currentExposureUsd: ZERO_DECIMAL,
          maxPositionUsd: input.maxPositionUsd,
          maxDailyLossPct: input.maxDailyLossPct,
          dailyPnlUsd: input.dailyPnlUsd,
        },
      );

      return {
        outcome: 'STOP_LOSS_EXECUTED',
        latestPrice,
        executionPrice: latestPrice,
        execution,
      };
    }
  }

  const decision = evaluateSpotStrategy({
    candles: closedCandles,
    hasOpenPosition: input.openPosition !== undefined,
    config: input.strategyConfig,
  });

  if (decision.action === 'HOLD') {
    return {
      outcome: 'HOLD',
      reason: decision.reason,
      latestPrice,
      ...(decision.indicators !== undefined ? { indicators: decision.indicators } : {}),
    };
  }

  const requestedUsd =
    decision.action === 'SELL' && input.openPosition !== undefined
      ? mulFloor(input.openPosition.quantity, latestPrice)
      : input.tradeNotionalUsd;

  const execution = await executeSpotSignal(
    {
      mode: deps.mode,
      exchange: deps.exchange,
      repository: deps.repository,
      alerts: deps.alerts,
      ...(deps.nowMs !== undefined ? { nowMs: deps.nowMs } : {}),
    },
    {
      signal: {
        intentId: `${decision.action.toLowerCase()}-${normalizedSymbol}-${input.interval}-${String(candleAnchorMs)}`,
        strategyId: input.strategyConfig.strategyId,
        symbol: normalizedSymbol,
        side: decision.action,
        requestedUsd,
        timestampMs: now,
      },
      entryPrice: latestPrice,
      maxCapitalUsd: input.maxCapitalUsd,
      currentExposureUsd: decision.action === 'SELL' ? ZERO_DECIMAL : input.currentExposureUsd,
      maxPositionUsd: input.maxPositionUsd,
      maxDailyLossPct: input.maxDailyLossPct,
      dailyPnlUsd: input.dailyPnlUsd,
    },
  );

  return {
    outcome: 'SIGNAL_EXECUTED',
    action: decision.action,
    latestPrice,
    executionPrice: latestPrice,
    decision,
    execution,
  };
}
