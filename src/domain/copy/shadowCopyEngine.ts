import type { OrderSide, OrderType } from '../orders/orderStateMachine.ts';
import {
  add,
  type Decimal,
  divFloor,
  mulCeil,
  mulFloor,
  parseDecimal,
  sub,
  ZERO_DECIMAL,
} from '../risk/decimal.ts';

const BPS_DENOMINATOR = parseDecimal('10000');
const DEFAULT_QUOTE_ASSET = 'USDT';

export interface ShadowConfig {
  readonly initialQuoteBalanceUsd: Decimal;
  readonly feeBps: Decimal;
  readonly slippageBps: Decimal;
  readonly quoteAsset?: string;
}

export interface ShadowPosition {
  readonly symbol: string;
  readonly quantity: Decimal;
  readonly averageEntryPrice: Decimal;
  readonly realizedPnlUsd: Decimal;
  readonly totalFeesPaidUsd: Decimal;
}

export interface ShadowFill {
  readonly clientOrderId: string;
  readonly shadowOrderId: string;
  readonly symbol: string;
  readonly side: OrderSide;
  readonly orderType: OrderType;
  readonly quantity: Decimal;
  readonly referencePrice: Decimal;
  readonly executionPrice: Decimal;
  readonly grossNotionalUsd: Decimal;
  readonly feeUsd: Decimal;
  readonly realizedPnlUsd: Decimal;
  readonly executedAtMs: number;
}

export interface ShadowPortfolioState {
  readonly quoteAsset: string;
  readonly quoteBalanceUsd: Decimal;
  readonly positions: Readonly<Record<string, ShadowPosition>>;
  readonly realizedPnlUsd: Decimal;
  readonly totalFeesPaidUsd: Decimal;
  readonly tradeCount: number;
  readonly fills: readonly ShadowFill[];
}

export type CreateShadowPortfolioResult =
  | { readonly ok: true; readonly state: ShadowPortfolioState }
  | { readonly ok: false; readonly reason: 'INVALID_CONFIG' };

export interface SimulateSpotFillInput {
  readonly clientOrderId: string;
  readonly symbol: string;
  readonly side: OrderSide;
  readonly orderType: OrderType;
  readonly quantity: Decimal;
  readonly referencePrice: Decimal;
  readonly limitPrice?: Decimal;
  readonly executedAtMs: number;
}

export type SimulateSpotFillRejectReason =
  | 'INVALID_INPUT'
  | 'INVALID_PRICE'
  | 'LIMIT_PRICE_NOT_MET'
  | 'INSUFFICIENT_QUOTE_BALANCE'
  | 'INSUFFICIENT_BASE_BALANCE';

export type SimulateSpotFillResult =
  | {
      readonly ok: true;
      readonly state: ShadowPortfolioState;
      readonly fill: ShadowFill;
    }
  | {
      readonly ok: false;
      readonly reason: SimulateSpotFillRejectReason;
    };

export type ShadowEquityResult =
  | {
      readonly ok: true;
      readonly quoteBalanceUsd: Decimal;
      readonly positionsValueUsd: Decimal;
      readonly totalEquityUsd: Decimal;
      readonly unrealizedPnlUsd: Decimal;
      readonly realizedPnlUsd: Decimal;
      readonly totalFeesPaidUsd: Decimal;
    }
  | {
      readonly ok: false;
      readonly reason: 'MISSING_MARK_PRICE';
      readonly symbol: string;
    };

function normalizeQuoteAsset(raw?: string): string {
  return (raw ?? DEFAULT_QUOTE_ASSET).trim().toUpperCase();
}

function isValidConfig(config: ShadowConfig): boolean {
  const quoteAsset = normalizeQuoteAsset(config.quoteAsset);
  return (
    config.initialQuoteBalanceUsd > ZERO_DECIMAL &&
    config.feeBps >= ZERO_DECIMAL &&
    config.feeBps < BPS_DENOMINATOR &&
    config.slippageBps >= ZERO_DECIMAL &&
    config.slippageBps < BPS_DENOMINATOR &&
    quoteAsset.length > 0
  );
}

export function createShadowPortfolio(config: ShadowConfig): CreateShadowPortfolioResult {
  if (!isValidConfig(config)) {
    return { ok: false, reason: 'INVALID_CONFIG' };
  }

  const state: ShadowPortfolioState = {
    quoteAsset: normalizeQuoteAsset(config.quoteAsset),
    quoteBalanceUsd: config.initialQuoteBalanceUsd,
    positions: Object.freeze({}),
    realizedPnlUsd: ZERO_DECIMAL,
    totalFeesPaidUsd: ZERO_DECIMAL,
    tradeCount: 0,
    fills: Object.freeze([]),
  };

  return { ok: true, state: Object.freeze(state) };
}

function computeExecutionPrice(
  referencePrice: Decimal,
  side: OrderSide,
  slippageBps: Decimal,
): Decimal {
  const slippageRate = divFloor(slippageBps, BPS_DENOMINATOR);
  const slippageAmount = mulCeil(referencePrice, slippageRate);
  return side === 'BUY' ? add(referencePrice, slippageAmount) : sub(referencePrice, slippageAmount);
}

export function simulateSpotFill(
  state: ShadowPortfolioState,
  config: ShadowConfig,
  input: SimulateSpotFillInput,
): SimulateSpotFillResult {
  const clientOrderId = input.clientOrderId.trim();
  const symbol = input.symbol.trim().toUpperCase();

  if (
    !isValidConfig(config) ||
    clientOrderId.length === 0 ||
    symbol.length === 0 ||
    input.quantity <= ZERO_DECIMAL ||
    !Number.isInteger(input.executedAtMs) ||
    input.executedAtMs < 0
  ) {
    return { ok: false, reason: 'INVALID_INPUT' };
  }

  if (input.referencePrice <= ZERO_DECIMAL) {
    return { ok: false, reason: 'INVALID_PRICE' };
  }
  if (input.orderType === 'MARKET' && input.limitPrice !== undefined) {
    return { ok: false, reason: 'INVALID_PRICE' };
  }
  if (
    input.orderType === 'LIMIT' &&
    (input.limitPrice === undefined || input.limitPrice <= ZERO_DECIMAL)
  ) {
    return { ok: false, reason: 'INVALID_PRICE' };
  }

  const executionPrice = computeExecutionPrice(
    input.referencePrice,
    input.side,
    config.slippageBps,
  );
  if (executionPrice <= ZERO_DECIMAL) {
    return { ok: false, reason: 'INVALID_PRICE' };
  }

  if (input.orderType === 'LIMIT' && input.limitPrice !== undefined) {
    const crossed =
      input.side === 'BUY'
        ? input.limitPrice >= executionPrice
        : input.limitPrice <= executionPrice;
    if (!crossed) {
      return { ok: false, reason: 'LIMIT_PRICE_NOT_MET' };
    }
  }

  const feeRate = divFloor(config.feeBps, BPS_DENOMINATOR);
  const existingPosition = state.positions[symbol];

  if (input.side === 'BUY') {
    const grossNotionalUsd = mulCeil(input.quantity, executionPrice);
    const feeUsd = mulCeil(grossNotionalUsd, feeRate);
    const totalCostUsd = add(grossNotionalUsd, feeUsd);

    if (totalCostUsd > state.quoteBalanceUsd) {
      return { ok: false, reason: 'INSUFFICIENT_QUOTE_BALANCE' };
    }

    const nextQuantity = existingPosition
      ? add(existingPosition.quantity, input.quantity)
      : input.quantity;
    const nextAverageEntryPrice = existingPosition
      ? divFloor(
          add(
            mulFloor(existingPosition.quantity, existingPosition.averageEntryPrice),
            grossNotionalUsd,
          ),
          nextQuantity,
        )
      : executionPrice;

    const realizedPnlDelta = sub(ZERO_DECIMAL, feeUsd);
    const nextPosition: ShadowPosition = Object.freeze({
      symbol,
      quantity: nextQuantity,
      averageEntryPrice: nextAverageEntryPrice,
      realizedPnlUsd: existingPosition
        ? add(existingPosition.realizedPnlUsd, realizedPnlDelta)
        : realizedPnlDelta,
      totalFeesPaidUsd: existingPosition ? add(existingPosition.totalFeesPaidUsd, feeUsd) : feeUsd,
    });

    const fill: ShadowFill = Object.freeze({
      clientOrderId,
      shadowOrderId: `shadow-${clientOrderId}`,
      symbol,
      side: input.side,
      orderType: input.orderType,
      quantity: input.quantity,
      referencePrice: input.referencePrice,
      executionPrice,
      grossNotionalUsd,
      feeUsd,
      realizedPnlUsd: realizedPnlDelta,
      executedAtMs: input.executedAtMs,
    });

    const nextState: ShadowPortfolioState = Object.freeze({
      quoteAsset: state.quoteAsset,
      quoteBalanceUsd: sub(state.quoteBalanceUsd, totalCostUsd),
      positions: Object.freeze({ ...state.positions, [symbol]: nextPosition }),
      realizedPnlUsd: add(state.realizedPnlUsd, realizedPnlDelta),
      totalFeesPaidUsd: add(state.totalFeesPaidUsd, feeUsd),
      tradeCount: state.tradeCount + 1,
      fills: Object.freeze([...state.fills, fill]),
    });

    return { ok: true, state: nextState, fill };
  }

  if (existingPosition === undefined || existingPosition.quantity < input.quantity) {
    return { ok: false, reason: 'INSUFFICIENT_BASE_BALANCE' };
  }

  const grossProceedsUsd = mulFloor(input.quantity, executionPrice);
  const feeUsd = mulCeil(grossProceedsUsd, feeRate);
  const netProceedsUsd = sub(grossProceedsUsd, feeUsd);
  const costBasisUsd = mulFloor(input.quantity, existingPosition.averageEntryPrice);
  const realizedPnlDelta = sub(netProceedsUsd, costBasisUsd);
  const remainingQuantity = sub(existingPosition.quantity, input.quantity);

  const updatedPositions: Readonly<Record<string, ShadowPosition>> =
    remainingQuantity === ZERO_DECIMAL
      ? Object.freeze(
          Object.fromEntries(Object.entries(state.positions).filter(([key]) => key !== symbol)),
        )
      : Object.freeze({
          ...state.positions,
          [symbol]: Object.freeze({
            symbol,
            quantity: remainingQuantity,
            averageEntryPrice: existingPosition.averageEntryPrice,
            realizedPnlUsd: add(existingPosition.realizedPnlUsd, realizedPnlDelta),
            totalFeesPaidUsd: add(existingPosition.totalFeesPaidUsd, feeUsd),
          }),
        });

  const fill: ShadowFill = Object.freeze({
    clientOrderId,
    shadowOrderId: `shadow-${clientOrderId}`,
    symbol,
    side: input.side,
    orderType: input.orderType,
    quantity: input.quantity,
    referencePrice: input.referencePrice,
    executionPrice,
    grossNotionalUsd: grossProceedsUsd,
    feeUsd,
    realizedPnlUsd: realizedPnlDelta,
    executedAtMs: input.executedAtMs,
  });

  const nextState: ShadowPortfolioState = Object.freeze({
    quoteAsset: state.quoteAsset,
    quoteBalanceUsd: add(state.quoteBalanceUsd, netProceedsUsd),
    positions: updatedPositions,
    realizedPnlUsd: add(state.realizedPnlUsd, realizedPnlDelta),
    totalFeesPaidUsd: add(state.totalFeesPaidUsd, feeUsd),
    tradeCount: state.tradeCount + 1,
    fills: Object.freeze([...state.fills, fill]),
  });

  return { ok: true, state: nextState, fill };
}

export function calculateShadowEquity(
  state: ShadowPortfolioState,
  markPrices: Readonly<Record<string, Decimal>>,
): ShadowEquityResult {
  let positionsValueUsd = ZERO_DECIMAL;
  let totalCostBasisUsd = ZERO_DECIMAL;

  for (const position of Object.values(state.positions)) {
    const markPrice = markPrices[position.symbol];
    if (markPrice === undefined || markPrice <= ZERO_DECIMAL) {
      return { ok: false, reason: 'MISSING_MARK_PRICE', symbol: position.symbol };
    }

    positionsValueUsd = add(positionsValueUsd, mulFloor(position.quantity, markPrice));
    totalCostBasisUsd = add(
      totalCostBasisUsd,
      mulFloor(position.quantity, position.averageEntryPrice),
    );
  }

  return {
    ok: true,
    quoteBalanceUsd: state.quoteBalanceUsd,
    positionsValueUsd,
    totalEquityUsd: add(state.quoteBalanceUsd, positionsValueUsd),
    unrealizedPnlUsd: sub(positionsValueUsd, totalCostBasisUsd),
    realizedPnlUsd: state.realizedPnlUsd,
    totalFeesPaidUsd: state.totalFeesPaidUsd,
  };
}
