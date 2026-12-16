import {
  createShadowPortfolio,
  type ShadowConfig,
  type ShadowPortfolioState,
  simulateSpotFill,
} from '../../domain/copy/shadowCopyEngine.ts';
import type { SpotOrder } from '../../domain/orders/orderStateMachine.ts';
import type {
  AccountAssetBalance,
  ExchangeOrderSnapshot,
  ExchangePort,
  SpotSymbolRules,
} from '../../domain/ports/exchangePort.ts';
import { type Decimal, ZERO_DECIMAL } from '../../domain/risk/decimal.ts';

export class ShadowExchangeError extends Error {
  readonly code: string;
  readonly ambiguousOutcome = false as const;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ShadowExchangeError';
    this.code = code;
  }
}

export interface ShadowExchangeAdapterOptions {
  readonly config: ShadowConfig;
  readonly symbolRules: Readonly<Record<string, SpotSymbolRules>>;
  readonly getReferencePrice: (symbol: string) => Promise<Decimal>;
  readonly nowMs?: () => number;
}

export interface ShadowExchangeAdapter extends ExchangePort {
  getPortfolioState(): ShadowPortfolioState;
}

interface StoredShadowOrder {
  readonly symbol: string;
  readonly snapshot: ExchangeOrderSnapshot;
}

export function createShadowExchangeAdapter(
  options: ShadowExchangeAdapterOptions,
): ShadowExchangeAdapter {
  const initial = createShadowPortfolio(options.config);
  if (!initial.ok) {
    throw new ShadowExchangeError('INVALID_CONFIG', 'Invalid shadow portfolio configuration');
  }

  let portfolioState: ShadowPortfolioState = initial.state;
  const ordersByClientOrderId = new Map<string, StoredShadowOrder>();
  const normalizedRules = new Map<string, SpotSymbolRules>();
  for (const [key, rules] of Object.entries(options.symbolRules)) {
    normalizedRules.set(key.trim().toUpperCase(), rules);
  }
  const clock = options.nowMs ?? Date.now;

  return {
    getPortfolioState(): ShadowPortfolioState {
      return portfolioState;
    },

    async placeSpotOrder(order: SpotOrder): Promise<ExchangeOrderSnapshot> {
      const existing = ordersByClientOrderId.get(order.clientOrderId);
      if (existing !== undefined) {
        return existing.snapshot;
      }

      const symbol = order.symbol.trim().toUpperCase();
      if (!normalizedRules.has(symbol)) {
        throw new ShadowExchangeError('UNKNOWN_SYMBOL', `Unknown shadow symbol: ${symbol}`);
      }

      const referencePrice = await options.getReferencePrice(symbol);
      const executedAtMs = clock();

      const fillResult = simulateSpotFill(portfolioState, options.config, {
        clientOrderId: order.clientOrderId,
        symbol,
        side: order.side,
        orderType: order.orderType,
        quantity: order.quantity,
        referencePrice,
        ...(order.limitPrice !== undefined ? { limitPrice: order.limitPrice } : {}),
        executedAtMs,
      });

      if (!fillResult.ok) {
        throw new ShadowExchangeError(
          fillResult.reason,
          `Shadow order rejected (${fillResult.reason}) for ${symbol}`,
        );
      }

      portfolioState = fillResult.state;

      const snapshot: ExchangeOrderSnapshot = Object.freeze({
        clientOrderId: order.clientOrderId,
        exchangeOrderId: fillResult.fill.shadowOrderId,
        status: 'FILLED',
        executedQuantity: fillResult.fill.quantity,
        averagePrice: fillResult.fill.executionPrice,
        updatedAtMs: executedAtMs,
      });

      ordersByClientOrderId.set(order.clientOrderId, { symbol, snapshot });
      return snapshot;
    },

    getOrderByClientOrderId(
      symbol: string,
      clientOrderId: string,
    ): Promise<ExchangeOrderSnapshot | null> {
      const stored = ordersByClientOrderId.get(clientOrderId);
      const normalizedSymbol = symbol.trim().toUpperCase();
      if (stored?.symbol !== normalizedSymbol) {
        return Promise.resolve(null);
      }
      return Promise.resolve(stored.snapshot);
    },

    cancelOrder(symbol: string, clientOrderId: string): Promise<ExchangeOrderSnapshot> {
      const stored = ordersByClientOrderId.get(clientOrderId);
      const normalizedSymbol = symbol.trim().toUpperCase();
      if (stored?.symbol !== normalizedSymbol) {
        return Promise.reject(
          new ShadowExchangeError(
            'ORDER_NOT_FOUND',
            `Shadow order not found: ${clientOrderId} (${normalizedSymbol})`,
          ),
        );
      }
      return Promise.reject(
        new ShadowExchangeError(
          'ORDER_NOT_CANCELABLE',
          `Shadow order ${clientOrderId} is already ${stored.snapshot.status}`,
        ),
      );
    },

    getSymbolRules(symbol: string): Promise<SpotSymbolRules> {
      const normalizedSymbol = symbol.trim().toUpperCase();
      const rules = normalizedRules.get(normalizedSymbol);
      if (rules === undefined) {
        return Promise.reject(
          new ShadowExchangeError('UNKNOWN_SYMBOL', `Unknown shadow symbol: ${normalizedSymbol}`),
        );
      }
      return Promise.resolve(rules);
    },

    getAccountBalance(asset: string): Promise<AccountAssetBalance> {
      const normalizedAsset = asset.trim().toUpperCase();
      if (normalizedAsset === portfolioState.quoteAsset) {
        return Promise.resolve({
          asset: normalizedAsset,
          free: portfolioState.quoteBalanceUsd,
          locked: ZERO_DECIMAL,
        });
      }

      const candidateSymbol = `${normalizedAsset}${portfolioState.quoteAsset}`;
      const position = portfolioState.positions[candidateSymbol];
      return Promise.resolve({
        asset: normalizedAsset,
        free: position?.quantity ?? ZERO_DECIMAL,
        locked: ZERO_DECIMAL,
      });
    },
  };
}
