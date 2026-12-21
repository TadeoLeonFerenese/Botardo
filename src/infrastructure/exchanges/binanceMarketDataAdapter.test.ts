import { describe, expect, it, vi } from 'vitest';
import { formatDecimal, parseDecimal } from '../../domain/risk/decimal.ts';
import { createBinanceMarketDataAdapter, MarketDataError } from './binanceMarketDataAdapter.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('binanceMarketDataAdapter', () => {
  it('fetches and parses closed klines while excluding still-forming candles', async () => {
    const now = 1_700_000_120_000;
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        jsonResponse([
          [1_700_000_000_000, '100.0', '105.0', '99.5', '104.25', '12.5', 1_700_000_059_999],
          [1_700_000_060_000, '104.25', '106.0', '103.0', '105.5', '8.25', 1_700_000_119_999],
          // Still-forming candle (closeTimeMs > now) MUST be excluded
          [1_700_000_120_000, '105.5', '107.0', '105.0', '106.5', '1.0', 1_700_000_179_999],
        ]),
      ),
    );

    const adapter = createBinanceMarketDataAdapter({
      baseUrl: 'https://testnet.binance.vision',
      httpTimeoutMs: 2500,
      fetchFn: fetchMock,
      nowMs: () => now,
    });

    const candles = await adapter.getClosedCandles(' btcusdt ', '1m', 3);
    expect(candles).toHaveLength(2);
    expect(candles[0]).toEqual({
      openTimeMs: 1_700_000_000_000,
      closeTimeMs: 1_700_000_059_999,
      open: parseDecimal('100'),
      high: parseDecimal('105'),
      low: parseDecimal('99.5'),
      close: parseDecimal('104.25'),
      volume: parseDecimal('12.5'),
      isClosed: true,
    });
    expect(candles[1]?.isClosed).toBe(true);
    expect(formatDecimal(candles[1]?.close ?? parseDecimal('0'))).toBe('105.5');

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://testnet.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=3',
    );
  });

  it('fetches and parses latest ticker price cleanly', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(jsonResponse({ symbol: 'BTCUSDT', price: '65432.12345678' })),
    );

    const adapter = createBinanceMarketDataAdapter({
      baseUrl: 'https://api.binance.com/',
      httpTimeoutMs: 3000,
      fetchFn: fetchMock,
    });

    const price = await adapter.getLatestPrice('BTCUSDT');
    expect(formatDecimal(price)).toBe('65432.12345678');
  });

  it('throws MarketDataError on HTTP failure, malformed schema, invalid price, or network error', async () => {
    const http500 = createBinanceMarketDataAdapter({
      baseUrl: 'https://testnet.binance.vision',
      httpTimeoutMs: 2000,
      fetchFn: () => Promise.resolve(jsonResponse({ msg: 'internal' }, 500)),
    });
    await expect(http500.getLatestPrice('BTCUSDT')).rejects.toThrow(MarketDataError);

    const badPrice = createBinanceMarketDataAdapter({
      baseUrl: 'https://testnet.binance.vision',
      httpTimeoutMs: 2000,
      fetchFn: () => Promise.resolve(jsonResponse({ symbol: 'BTCUSDT', price: 'NaN' })),
    });
    await expect(badPrice.getLatestPrice('BTCUSDT')).rejects.toThrow(MarketDataError);

    const badKline = createBinanceMarketDataAdapter({
      baseUrl: 'https://testnet.binance.vision',
      httpTimeoutMs: 2000,
      fetchFn: () => Promise.resolve(jsonResponse([['bad']])),
    });
    await expect(badKline.getClosedCandles('BTCUSDT', '15m', 10)).rejects.toThrow(MarketDataError);

    const networkFail = createBinanceMarketDataAdapter({
      baseUrl: 'https://testnet.binance.vision',
      httpTimeoutMs: 2000,
      fetchFn: () => Promise.reject(new Error('timeout')),
    });
    await expect(networkFail.getLatestPrice('BTCUSDT')).rejects.toThrow(MarketDataError);
  });
});
