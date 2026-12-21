import { formatDecimal } from '../domain/risk/decimal.ts';
import type { StrategyIndicatorsSnapshot } from '../domain/strategy/spotStrategy.ts';
import type { TradingCycleResult } from './runTradingCycle.ts';

const MAX_RECENT_TICKS = 25;

export interface SerializedIndicators {
  readonly fastEma: string;
  readonly slowEma: string;
  readonly rsi: string;
  readonly atr: string;
}

export interface SymbolTelemetry {
  readonly symbol: string;
  readonly latestPrice: string;
  readonly outcome: TradingCycleResult['outcome'];
  readonly detail: string;
  readonly indicators?: SerializedIndicators;
  readonly updatedAtMs: number;
}

export interface TelemetryTick {
  readonly symbol: string;
  readonly latestPrice: string;
  readonly outcome: TradingCycleResult['outcome'];
  readonly detail: string;
  readonly timestampMs: number;
}

export interface TelemetrySnapshot {
  readonly symbols: readonly SymbolTelemetry[];
  readonly recentTicks: readonly TelemetryTick[];
}

export interface TelemetryStore {
  recordCycle(symbol: string, result: TradingCycleResult, timestampMs?: number): void;
  getSnapshot(): TelemetrySnapshot;
}

function serializeIndicators(indicators: StrategyIndicatorsSnapshot): SerializedIndicators {
  return {
    fastEma: formatDecimal(indicators.fastEma),
    slowEma: formatDecimal(indicators.slowEma),
    rsi: formatDecimal(indicators.rsi),
    atr: formatDecimal(indicators.atr),
  };
}

function extractDetails(result: TradingCycleResult): {
  readonly detail: string;
  readonly indicators?: SerializedIndicators;
} {
  if (result.outcome === 'HOLD') {
    return {
      detail: result.reason,
      ...(result.indicators !== undefined
        ? { indicators: serializeIndicators(result.indicators) }
        : {}),
    };
  }
  if (result.outcome === 'SKIPPED_OUTLIER') {
    return { detail: result.reason };
  }
  if (result.outcome === 'STOP_LOSS_EXECUTED') {
    return {
      detail: result.execution.executed
        ? `STOP_LOSS ${result.execution.order.status}`
        : `STOP_LOSS ${result.execution.reason}`,
    };
  }
  const decisionIndicators =
    result.decision.action !== 'HOLD' ? serializeIndicators(result.decision.indicators) : undefined;
  return {
    detail: result.execution.executed
      ? `${result.action} ${result.execution.order.status}`
      : `${result.action} ${result.execution.reason}`,
    ...(decisionIndicators !== undefined ? { indicators: decisionIndicators } : {}),
  };
}

export function createTelemetryStore(): TelemetryStore {
  const bySymbol = new Map<string, SymbolTelemetry>();
  const ticks: TelemetryTick[] = [];

  return {
    recordCycle(symbol: string, result: TradingCycleResult, timestampMs = Date.now()): void {
      const normalized = symbol.trim().toUpperCase();
      const latestPrice = formatDecimal(result.latestPrice);
      const { detail, indicators } = extractDetails(result);

      bySymbol.set(normalized, {
        symbol: normalized,
        latestPrice,
        outcome: result.outcome,
        detail,
        ...(indicators !== undefined ? { indicators } : {}),
        updatedAtMs: timestampMs,
      });

      ticks.unshift({
        symbol: normalized,
        latestPrice,
        outcome: result.outcome,
        detail,
        timestampMs,
      });

      if (ticks.length > MAX_RECENT_TICKS) {
        ticks.length = MAX_RECENT_TICKS;
      }
    },

    getSnapshot(): TelemetrySnapshot {
      return {
        symbols: [...bySymbol.values()],
        recentTicks: [...ticks],
      };
    },
  };
}
