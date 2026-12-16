import { describe, expect, it } from 'vitest';
import { formatDecimal, parseDecimal, ZERO_DECIMAL } from '../risk/decimal.ts';
import {
  calculateShadowEquity,
  createShadowPortfolio,
  type ShadowConfig,
  simulateSpotFill,
} from './shadowCopyEngine.ts';

const DEFAULT_CONFIG: ShadowConfig = {
  initialQuoteBalanceUsd: parseDecimal('1000'),
  feeBps: parseDecimal('10'),
  slippageBps: parseDecimal('5'),
};

describe('shadowCopyEngine', () => {
  describe('createShadowPortfolio', () => {
    it('fails closed on invalid balance, fee, slippage, or quoteAsset', () => {
      expect(
        createShadowPortfolio({ ...DEFAULT_CONFIG, initialQuoteBalanceUsd: ZERO_DECIMAL }),
      ).toEqual({ ok: false, reason: 'INVALID_CONFIG' });
      expect(
        createShadowPortfolio({ ...DEFAULT_CONFIG, initialQuoteBalanceUsd: parseDecimal('-10') }),
      ).toEqual({ ok: false, reason: 'INVALID_CONFIG' });
      expect(createShadowPortfolio({ ...DEFAULT_CONFIG, feeBps: parseDecimal('-1') })).toEqual({
        ok: false,
        reason: 'INVALID_CONFIG',
      });
      expect(createShadowPortfolio({ ...DEFAULT_CONFIG, feeBps: parseDecimal('10000') })).toEqual({
        ok: false,
        reason: 'INVALID_CONFIG',
      });
      expect(createShadowPortfolio({ ...DEFAULT_CONFIG, slippageBps: parseDecimal('-1') })).toEqual(
        { ok: false, reason: 'INVALID_CONFIG' },
      );
      expect(
        createShadowPortfolio({ ...DEFAULT_CONFIG, slippageBps: parseDecimal('10000') }),
      ).toEqual({ ok: false, reason: 'INVALID_CONFIG' });
      expect(createShadowPortfolio({ ...DEFAULT_CONFIG, quoteAsset: '   ' })).toEqual({
        ok: false,
        reason: 'INVALID_CONFIG',
      });
    });

    it('initializes a frozen portfolio with normalized quoteAsset', () => {
      const result = createShadowPortfolio({ ...DEFAULT_CONFIG, quoteAsset: ' usdc ' });
      expect(result.ok).toBe(true);
      if (!result.ok) {
        return;
      }

      expect(result.state.quoteAsset).toBe('USDC');
      expect(result.state.quoteBalanceUsd).toBe(parseDecimal('1000'));
      expect(result.state.realizedPnlUsd).toBe(ZERO_DECIMAL);
      expect(result.state.totalFeesPaidUsd).toBe(ZERO_DECIMAL);
      expect(result.state.tradeCount).toBe(0);
      expect(result.state.fills).toHaveLength(0);
      expect(Object.isFrozen(result.state)).toBe(true);
    });
  });

  describe('simulateSpotFill', () => {
    it('executes BUY and SELL round-trip with adverse slippage, fees, and exact realized PnL', () => {
      const init = createShadowPortfolio(DEFAULT_CONFIG);
      expect(init.ok).toBe(true);
      if (!init.ok) {
        return;
      }

      const buy = simulateSpotFill(init.state, DEFAULT_CONFIG, {
        clientOrderId: 'bot-buy-1',
        symbol: ' btcusdt ',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: parseDecimal('1'),
        referencePrice: parseDecimal('100'),
        executedAtMs: 1_700_000_000_000,
      });

      expect(buy.ok).toBe(true);
      if (!buy.ok) {
        return;
      }

      expect(buy.fill.shadowOrderId).toBe('shadow-bot-buy-1');
      expect(formatDecimal(buy.fill.executionPrice)).toBe('100.05');
      expect(formatDecimal(buy.fill.grossNotionalUsd)).toBe('100.05');
      expect(formatDecimal(buy.fill.feeUsd)).toBe('0.10005');
      expect(formatDecimal(buy.fill.realizedPnlUsd)).toBe('-0.10005');
      expect(formatDecimal(buy.state.quoteBalanceUsd)).toBe('899.84995');
      expect(buy.state.positions['BTCUSDT']?.quantity).toBe(parseDecimal('1'));
      expect(formatDecimal(buy.state.positions['BTCUSDT']?.averageEntryPrice ?? ZERO_DECIMAL)).toBe(
        '100.05',
      );

      const sell = simulateSpotFill(buy.state, DEFAULT_CONFIG, {
        clientOrderId: 'bot-sell-1',
        symbol: 'BTCUSDT',
        side: 'SELL',
        orderType: 'MARKET',
        quantity: parseDecimal('1'),
        referencePrice: parseDecimal('110'),
        executedAtMs: 1_700_000_001_000,
      });

      expect(sell.ok).toBe(true);
      if (!sell.ok) {
        return;
      }

      expect(formatDecimal(sell.fill.executionPrice)).toBe('109.945');
      expect(formatDecimal(sell.fill.feeUsd)).toBe('0.109945');
      expect(formatDecimal(sell.state.realizedPnlUsd)).toBe('9.685005');
      expect(formatDecimal(sell.state.quoteBalanceUsd)).toBe('1009.685005');
      expect(formatDecimal(sell.state.totalFeesPaidUsd)).toBe('0.209995');
      expect(sell.state.tradeCount).toBe(2);
      expect(sell.state.positions['BTCUSDT']).toBeUndefined();
    });

    it('updates weighted average entry price on multiple buys and preserves remaining position on partial sell', () => {
      const zeroFriction: ShadowConfig = {
        initialQuoteBalanceUsd: parseDecimal('1000'),
        feeBps: ZERO_DECIMAL,
        slippageBps: ZERO_DECIMAL,
      };
      const init = createShadowPortfolio(zeroFriction);
      expect(init.ok).toBe(true);
      if (!init.ok) {
        return;
      }

      const buy1 = simulateSpotFill(init.state, zeroFriction, {
        clientOrderId: 'b1',
        symbol: 'ETHUSDT',
        side: 'BUY',
        orderType: 'LIMIT',
        quantity: parseDecimal('1'),
        referencePrice: parseDecimal('100'),
        limitPrice: parseDecimal('100'),
        executedAtMs: 10,
      });
      expect(buy1.ok).toBe(true);
      if (!buy1.ok) {
        return;
      }

      const buy2 = simulateSpotFill(buy1.state, zeroFriction, {
        clientOrderId: 'b2',
        symbol: 'ETHUSDT',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: parseDecimal('3'),
        referencePrice: parseDecimal('200'),
        executedAtMs: 20,
      });
      expect(buy2.ok).toBe(true);
      if (!buy2.ok) {
        return;
      }

      expect(formatDecimal(buy2.state.positions['ETHUSDT']?.quantity ?? ZERO_DECIMAL)).toBe('4');
      expect(
        formatDecimal(buy2.state.positions['ETHUSDT']?.averageEntryPrice ?? ZERO_DECIMAL),
      ).toBe('175');

      const partialSell = simulateSpotFill(buy2.state, zeroFriction, {
        clientOrderId: 's1',
        symbol: 'ETHUSDT',
        side: 'SELL',
        orderType: 'LIMIT',
        quantity: parseDecimal('1'),
        referencePrice: parseDecimal('225'),
        limitPrice: parseDecimal('220'),
        executedAtMs: 30,
      });
      expect(partialSell.ok).toBe(true);
      if (!partialSell.ok) {
        return;
      }

      expect(formatDecimal(partialSell.state.positions['ETHUSDT']?.quantity ?? ZERO_DECIMAL)).toBe(
        '3',
      );
      expect(
        formatDecimal(partialSell.state.positions['ETHUSDT']?.averageEntryPrice ?? ZERO_DECIMAL),
      ).toBe('175');
      expect(formatDecimal(partialSell.state.realizedPnlUsd)).toBe('50');
    });

    it('rejects insufficient quote balance, short selling, and unmet limit prices without mutating state', () => {
      const smallConfig: ShadowConfig = {
        initialQuoteBalanceUsd: parseDecimal('100'),
        feeBps: parseDecimal('10'),
        slippageBps: parseDecimal('5'),
      };
      const init = createShadowPortfolio(smallConfig);
      expect(init.ok).toBe(true);
      if (!init.ok) {
        return;
      }

      expect(
        simulateSpotFill(init.state, smallConfig, {
          clientOrderId: 'buy-too-big',
          symbol: 'BTCUSDT',
          side: 'BUY',
          orderType: 'MARKET',
          quantity: parseDecimal('1'),
          referencePrice: parseDecimal('100'),
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'INSUFFICIENT_QUOTE_BALANCE' });

      expect(
        simulateSpotFill(init.state, smallConfig, {
          clientOrderId: 'short-attempt',
          symbol: 'BTCUSDT',
          side: 'SELL',
          orderType: 'MARKET',
          quantity: parseDecimal('1'),
          referencePrice: parseDecimal('100'),
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'INSUFFICIENT_BASE_BALANCE' });

      expect(
        simulateSpotFill(init.state, smallConfig, {
          clientOrderId: 'limit-buy-miss',
          symbol: 'BTCUSDT',
          side: 'BUY',
          orderType: 'LIMIT',
          quantity: parseDecimal('0.5'),
          referencePrice: parseDecimal('100'),
          limitPrice: parseDecimal('100'),
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'LIMIT_PRICE_NOT_MET' });

      const buyOk = simulateSpotFill(init.state, smallConfig, {
        clientOrderId: 'buy-ok',
        symbol: 'BTCUSDT',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: parseDecimal('0.5'),
        referencePrice: parseDecimal('100'),
        executedAtMs: 2,
      });
      expect(buyOk.ok).toBe(true);
      if (!buyOk.ok) {
        return;
      }

      expect(
        simulateSpotFill(buyOk.state, smallConfig, {
          clientOrderId: 'sell-too-much',
          symbol: 'BTCUSDT',
          side: 'SELL',
          orderType: 'MARKET',
          quantity: parseDecimal('0.6'),
          referencePrice: parseDecimal('100'),
          executedAtMs: 3,
        }),
      ).toEqual({ ok: false, reason: 'INSUFFICIENT_BASE_BALANCE' });

      expect(
        simulateSpotFill(buyOk.state, smallConfig, {
          clientOrderId: 'limit-sell-miss',
          symbol: 'BTCUSDT',
          side: 'SELL',
          orderType: 'LIMIT',
          quantity: parseDecimal('0.5'),
          referencePrice: parseDecimal('100'),
          limitPrice: parseDecimal('100'),
          executedAtMs: 3,
        }),
      ).toEqual({ ok: false, reason: 'LIMIT_PRICE_NOT_MET' });
    });

    it('rejects invalid inputs, invalid prices, and invalid configs fail-closed', () => {
      const init = createShadowPortfolio(DEFAULT_CONFIG);
      expect(init.ok).toBe(true);
      if (!init.ok) {
        return;
      }

      expect(
        simulateSpotFill(
          init.state,
          { ...DEFAULT_CONFIG, feeBps: parseDecimal('-1') },
          {
            clientOrderId: 'c1',
            symbol: 'BTCUSDT',
            side: 'BUY',
            orderType: 'MARKET',
            quantity: parseDecimal('1'),
            referencePrice: parseDecimal('100'),
            executedAtMs: 1,
          },
        ),
      ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

      expect(
        simulateSpotFill(init.state, DEFAULT_CONFIG, {
          clientOrderId: '   ',
          symbol: 'BTCUSDT',
          side: 'BUY',
          orderType: 'MARKET',
          quantity: parseDecimal('1'),
          referencePrice: parseDecimal('100'),
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

      expect(
        simulateSpotFill(init.state, DEFAULT_CONFIG, {
          clientOrderId: 'c1',
          symbol: '  ',
          side: 'BUY',
          orderType: 'MARKET',
          quantity: parseDecimal('1'),
          referencePrice: parseDecimal('100'),
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

      expect(
        simulateSpotFill(init.state, DEFAULT_CONFIG, {
          clientOrderId: 'c1',
          symbol: 'BTCUSDT',
          side: 'BUY',
          orderType: 'MARKET',
          quantity: ZERO_DECIMAL,
          referencePrice: parseDecimal('100'),
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

      expect(
        simulateSpotFill(init.state, DEFAULT_CONFIG, {
          clientOrderId: 'c1',
          symbol: 'BTCUSDT',
          side: 'BUY',
          orderType: 'MARKET',
          quantity: parseDecimal('1'),
          referencePrice: parseDecimal('100'),
          executedAtMs: -1,
        }),
      ).toEqual({ ok: false, reason: 'INVALID_INPUT' });

      expect(
        simulateSpotFill(init.state, DEFAULT_CONFIG, {
          clientOrderId: 'c1',
          symbol: 'BTCUSDT',
          side: 'BUY',
          orderType: 'MARKET',
          quantity: parseDecimal('1'),
          referencePrice: ZERO_DECIMAL,
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'INVALID_PRICE' });

      expect(
        simulateSpotFill(init.state, DEFAULT_CONFIG, {
          clientOrderId: 'c1',
          symbol: 'BTCUSDT',
          side: 'BUY',
          orderType: 'MARKET',
          quantity: parseDecimal('1'),
          referencePrice: parseDecimal('100'),
          limitPrice: parseDecimal('100'),
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'INVALID_PRICE' });

      expect(
        simulateSpotFill(init.state, DEFAULT_CONFIG, {
          clientOrderId: 'c1',
          symbol: 'BTCUSDT',
          side: 'BUY',
          orderType: 'LIMIT',
          quantity: parseDecimal('1'),
          referencePrice: parseDecimal('100'),
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'INVALID_PRICE' });

      // Tiny reference price where adverse slippage rounds up to >= referencePrice
      expect(
        simulateSpotFill(init.state, DEFAULT_CONFIG, {
          clientOrderId: 'c1',
          symbol: 'BTCUSDT',
          side: 'SELL',
          orderType: 'MARKET',
          quantity: parseDecimal('1'),
          referencePrice: parseDecimal('0.00000001'),
          executedAtMs: 1,
        }),
      ).toEqual({ ok: false, reason: 'INVALID_PRICE' });
    });
  });

  describe('calculateShadowEquity', () => {
    it('computes mark-to-market unrealized PnL and fails closed on missing or non-positive mark price', () => {
      const init = createShadowPortfolio(DEFAULT_CONFIG);
      expect(init.ok).toBe(true);
      if (!init.ok) {
        return;
      }

      const emptyEquity = calculateShadowEquity(init.state, {});
      expect(emptyEquity).toEqual({
        ok: true,
        quoteBalanceUsd: parseDecimal('1000'),
        positionsValueUsd: ZERO_DECIMAL,
        totalEquityUsd: parseDecimal('1000'),
        unrealizedPnlUsd: ZERO_DECIMAL,
        realizedPnlUsd: ZERO_DECIMAL,
        totalFeesPaidUsd: ZERO_DECIMAL,
      });

      const buy = simulateSpotFill(init.state, DEFAULT_CONFIG, {
        clientOrderId: 'eq-buy',
        symbol: 'BTCUSDT',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: parseDecimal('1'),
        referencePrice: parseDecimal('100'),
        executedAtMs: 1,
      });
      expect(buy.ok).toBe(true);
      if (!buy.ok) {
        return;
      }

      const equity = calculateShadowEquity(buy.state, { BTCUSDT: parseDecimal('110') });
      expect(equity.ok).toBe(true);
      if (!equity.ok) {
        return;
      }

      expect(formatDecimal(equity.positionsValueUsd)).toBe('110');
      expect(formatDecimal(equity.unrealizedPnlUsd)).toBe('9.95');
      expect(formatDecimal(equity.totalEquityUsd)).toBe('1009.84995');

      expect(calculateShadowEquity(buy.state, {})).toEqual({
        ok: false,
        reason: 'MISSING_MARK_PRICE',
        symbol: 'BTCUSDT',
      });

      expect(calculateShadowEquity(buy.state, { BTCUSDT: ZERO_DECIMAL })).toEqual({
        ok: false,
        reason: 'MISSING_MARK_PRICE',
        symbol: 'BTCUSDT',
      });
    });
  });
});
