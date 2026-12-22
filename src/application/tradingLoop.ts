import type { ExchangeMode } from '../domain/exchangeMode.ts';
import type { AlertNotifierPort } from '../domain/ports/alertNotifierPort.ts';
import type { BotRepositoryPort } from '../domain/ports/botRepositoryPort.ts';
import type { ExchangePort } from '../domain/ports/exchangePort.ts';
import type { CandleInterval, MarketDataPort } from '../domain/ports/marketDataPort.ts';
import type {
  PersistedSpotPosition,
  PositionLedgerPort,
} from '../domain/ports/positionLedgerPort.ts';
import {
  add,
  type Decimal,
  formatDecimal,
  mulFloor,
  sub,
  ZERO_DECIMAL,
} from '../domain/risk/decimal.ts';
import type { SpotStrategyConfig } from '../domain/strategy/spotStrategy.ts';
import { reconcilePendingOrders } from './reconcilePendingOrders.ts';
import {
  type PriceValidator,
  runTradingCycle,
  type TradingCycleResult,
} from './runTradingCycle.ts';

export interface TradingLoopDependencies {
  readonly mode: ExchangeMode;
  readonly marketData: MarketDataPort;
  readonly exchange: ExchangePort;
  readonly repository: BotRepositoryPort;
  readonly ledger: PositionLedgerPort;
  readonly alerts: AlertNotifierPort;
  readonly validatePrice?: PriceValidator;
  readonly nowMs?: () => number;
  readonly onCycleResult?: (symbol: string, result: TradingCycleResult) => void;
  readonly onError?: (context: string, error: unknown) => void;
}

export interface TradingLoopConfig {
  readonly symbols: readonly string[];
  readonly interval: CandleInterval;
  readonly candleLimit: number;
  readonly pollMs: number;
  readonly strategyConfig: SpotStrategyConfig;
  readonly tradeNotionalUsd: Decimal;
  readonly maxCapitalUsd: Decimal;
  readonly maxPositionUsd: Decimal;
  readonly maxDailyLossPct: Decimal;
}

export type TradingLoopTickResult =
  | { readonly skipped: true; readonly reason: 'ALREADY_RUNNING' }
  | { readonly skipped: false; readonly processedSymbols: number };

export interface AutonomousTradingLoop {
  runOnce(): Promise<TradingLoopTickResult>;
  start(): void;
  stop(): void;
  isRunning(): boolean;
}

function toUtcDay(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

function sumExposureUsd(positions: readonly PersistedSpotPosition[]): Decimal {
  let total = ZERO_DECIMAL;
  for (const pos of positions) {
    total = add(total, mulFloor(pos.quantity, pos.entryPrice));
  }
  return total;
}

export function createAutonomousTradingLoop(
  deps: TradingLoopDependencies,
  config: TradingLoopConfig,
): AutonomousTradingLoop {
  let inFlight = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const clock = deps.nowMs ?? Date.now;

  async function runOnce(): Promise<TradingLoopTickResult> {
    if (inFlight) {
      return { skipped: true, reason: 'ALREADY_RUNNING' };
    }

    inFlight = true;
    let processedSymbols = 0;

    try {
      const now = clock();
      const utcDay = toUtcDay(now);

      try {
        await reconcilePendingOrders(
          {
            exchange: deps.exchange,
            repository: deps.repository,
            alerts: deps.alerts,
          },
          now,
        );
      } catch (error) {
        deps.onError?.('reconcilePendingOrders', error);
      }

      for (const rawSymbol of config.symbols) {
        const symbol = rawSymbol.trim().toUpperCase();
        if (symbol.length === 0) {
          continue;
        }

        try {
          const [openPositions, dailyPnlUsd] = await Promise.all([
            deps.ledger.listOpenPositions(),
            deps.ledger.getDailyRealizedPnlUsd(utcDay),
          ]);
          const openPosition = openPositions.find((pos) => pos.symbol === symbol);
          const currentExposureUsd = sumExposureUsd(openPositions);

          const result = await runTradingCycle(
            {
              mode: deps.mode,
              marketData: deps.marketData,
              exchange: deps.exchange,
              repository: deps.repository,
              alerts: deps.alerts,
              ...(deps.validatePrice !== undefined ? { validatePrice: deps.validatePrice } : {}),
              ...(deps.nowMs !== undefined ? { nowMs: deps.nowMs } : {}),
            },
            {
              symbol,
              interval: config.interval,
              candleLimit: config.candleLimit,
              strategyConfig: config.strategyConfig,
              ...(openPosition !== undefined
                ? {
                    openPosition: {
                      quantity: openPosition.quantity,
                      entryPrice: openPosition.entryPrice,
                      stopLossPct: openPosition.stopLossPct,
                    },
                  }
                : {}),
              tradeNotionalUsd: config.tradeNotionalUsd,
              maxCapitalUsd: config.maxCapitalUsd,
              currentExposureUsd,
              maxPositionUsd: config.maxPositionUsd,
              maxDailyLossPct: config.maxDailyLossPct,
              dailyPnlUsd,
            },
          );

          if (
            result.outcome === 'SIGNAL_EXECUTED' &&
            result.action === 'BUY' &&
            result.decision.action === 'BUY' &&
            result.execution.executed &&
            result.execution.order.status === 'FILLED'
          ) {
            await deps.ledger.upsertOpenPosition({
              symbol,
              quantity: result.execution.order.filledQuantity,
              entryPrice: result.executionPrice,
              stopLossPct: result.decision.suggestedStopLossPct,
              openedAtMs: now,
              updatedAtMs: now,
            });
            await deps.alerts.notify({
              severity: 'INFO',
              code: 'TRADE_BUY',
              message: [
                `Par: ${symbol}`,
                `Cantidad: ${formatDecimal(result.execution.order.filledQuantity)}`,
                `Precio entrada: $${formatDecimal(result.executionPrice)}`,
                `Stop-Loss: ${formatDecimal(result.decision.suggestedStopLossPct)}%`,
              ].join('\n'),
              timestampMs: now,
            });
          } else if (
            openPosition !== undefined &&
            ((result.outcome === 'STOP_LOSS_EXECUTED' &&
              result.execution.executed &&
              result.execution.order.status === 'FILLED') ||
              (result.outcome === 'SIGNAL_EXECUTED' &&
                result.action === 'SELL' &&
                result.execution.executed &&
                result.execution.order.status === 'FILLED'))
          ) {
            const soldQuantity = result.execution.order.filledQuantity;
            const realizedDelta = mulFloor(
              sub(result.executionPrice, openPosition.entryPrice),
              soldQuantity,
            );
            const updatedDailyPnl = await deps.ledger.addDailyRealizedPnlUsd(
              utcDay,
              realizedDelta,
              now,
            );
            await deps.ledger.deleteOpenPosition(symbol);
            const sign = realizedDelta >= ZERO_DECIMAL ? '+' : '';
            const daySign = updatedDailyPnl >= ZERO_DECIMAL ? '+' : '';
            await deps.alerts.notify({
              severity: 'INFO',
              code: result.outcome === 'STOP_LOSS_EXECUTED' ? 'STOP_LOSS_EXECUTED' : 'TRADE_SELL',
              message: [
                `Par: ${symbol}`,
                `Cantidad: ${formatDecimal(soldQuantity)}`,
                `Entrada: $${formatDecimal(openPosition.entryPrice)} -> Salida: $${formatDecimal(result.executionPrice)}`,
                `Resultado: ${sign}${formatDecimal(realizedDelta)} USD`,
                `PnL acumulado hoy: ${daySign}${formatDecimal(updatedDailyPnl)} USD`,
              ].join('\n'),
              timestampMs: now,
            });
          }

          deps.onCycleResult?.(symbol, result);
          processedSymbols += 1;
        } catch (error) {
          deps.onError?.(`tradingCycle:${symbol}`, error);
        }
      }

      return { skipped: false, processedSymbols };
    } finally {
      inFlight = false;
    }
  }

  return {
    runOnce,

    start(): void {
      if (timer !== null) {
        return;
      }
      void runOnce();
      timer = setInterval(() => {
        void runOnce();
      }, config.pollMs);
    },

    stop(): void {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },

    isRunning(): boolean {
      return inFlight;
    },
  };
}
