import { describe, expect, it } from 'vitest';
import { createSpotOrderIntent, type SpotOrder } from '../../domain/orders/orderStateMachine.ts';
import { formatDecimal, parseDecimal, ZERO_DECIMAL } from '../../domain/risk/decimal.ts';
import {
  createBinanceSpotAdapter,
  ExchangeApiError,
  ExchangeResponseValidationError,
  ExchangeTransportError,
} from './binanceSpotAdapter.ts';

const TEST_API_KEY = 'secret-binance-api-key-987654';
const TEST_API_SECRET = 'secret-binance-api-secret-123456';
const BASE_URL = 'https://testnet.binance.vision';
const FIXED_NOW = 1_700_000_000_000;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeOrder(orderType: 'MARKET' | 'LIMIT'): SpotOrder {
  const res = createSpotOrderIntent({
    clientOrderId: 'bot_t_0123456789abcdef01234567',
    mode: 'TESTNET',
    symbol: 'BTCUSDT',
    side: 'BUY',
    orderType,
    quantity: parseDecimal('0.01'),
    ...(orderType === 'LIMIT' ? { limitPrice: parseDecimal('60000') } : {}),
    createdAtMs: FIXED_NOW,
  });
  if (!res.ok) {
    throw new Error('Failed to create test order');
  }
  return res.order;
}

describe('createBinanceSpotAdapter (ExchangePort)', () => {
  it('rejects invalid httpTimeoutMs (> 3000ms or <= 0)', () => {
    expect(() =>
      createBinanceSpotAdapter({
        baseUrl: BASE_URL,
        apiKey: TEST_API_KEY,
        apiSecret: TEST_API_SECRET,
        httpTimeoutMs: 3001,
      }),
    ).toThrow('httpTimeoutMs');

    expect(() =>
      createBinanceSpotAdapter({
        baseUrl: BASE_URL,
        apiKey: TEST_API_KEY,
        apiSecret: TEST_API_SECRET,
        httpTimeoutMs: 0,
      }),
    ).toThrow('httpTimeoutMs');
  });

  it('signs and submits MARKET and LIMIT spot orders and maps Binance response to ExchangeOrderSnapshot', async () => {
    const captured: { url: string; init: RequestInit | undefined }[] = [];
    const fetchFn: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      captured.push({ url, init });
      return Promise.resolve(
        jsonResponse({
          symbol: 'BTCUSDT',
          orderId: 555001,
          clientOrderId: 'bot_t_0123456789abcdef01234567',
          transactTime: FIXED_NOW + 100,
          executedQty: '0.01000000',
          cummulativeQuoteQty: '600.00000000',
          status: 'FILLED',
        }),
      );
    };

    const adapter = createBinanceSpotAdapter({
      baseUrl: BASE_URL,
      apiKey: TEST_API_KEY,
      apiSecret: TEST_API_SECRET,
      httpTimeoutMs: 3000,
      fetchFn,
      nowMs: () => FIXED_NOW,
    });

    const marketSnap = await adapter.placeSpotOrder(makeOrder('MARKET'));
    expect(marketSnap).toEqual({
      clientOrderId: 'bot_t_0123456789abcdef01234567',
      exchangeOrderId: '555001',
      status: 'FILLED',
      executedQuantity: parseDecimal('0.01'),
      averagePrice: parseDecimal('60000'),
      updatedAtMs: FIXED_NOW + 100,
    });

    const firstReq = captured[0];
    expect(firstReq?.init?.method).toBe('POST');
    expect(firstReq?.init?.signal).toBeDefined();
    expect(new Headers(firstReq?.init?.headers).get('X-MBX-APIKEY')).toBe(TEST_API_KEY);
    expect(firstReq?.url).toContain('/api/v3/order?');
    expect(firstReq?.url).toContain('newClientOrderId=bot_t_0123456789abcdef01234567');
    expect(firstReq?.url).toContain('signature=');
    expect(firstReq?.url).not.toContain('timeInForce=');

    await adapter.placeSpotOrder(makeOrder('LIMIT'));
    expect(captured[1]?.url).toContain('type=LIMIT');
    expect(captured[1]?.url).toContain('timeInForce=GTC');
    expect(captured[1]?.url).toContain('price=60000');
  });

  it('looks up orders by clientOrderId, maps -2013 to null, and cancels orders', async () => {
    let callIndex = 0;
    const fetchFn: typeof fetch = () => {
      callIndex += 1;
      if (callIndex === 1) {
        return Promise.resolve(
          jsonResponse({
            symbol: 'BTCUSDT',
            orderId: 777,
            clientOrderId: 'bot_t_0123456789abcdef01234567',
            status: 'NEW',
            executedQty: '0.00000000',
            cummulativeQuoteQty: '0.00000000',
            updateTime: FIXED_NOW + 50,
          }),
        );
      }
      if (callIndex === 2) {
        return Promise.resolve(jsonResponse({ code: -2013, msg: 'Order does not exist.' }, 400));
      }
      return Promise.resolve(
        jsonResponse({
          symbol: 'BTCUSDT',
          orderId: 777,
          origClientOrderId: 'bot_t_0123456789abcdef01234567',
          status: 'CANCELED',
          executedQty: '0.00000000',
          cummulativeQuoteQty: '0.00000000',
        }),
      );
    };

    const adapter = createBinanceSpotAdapter({
      baseUrl: BASE_URL,
      apiKey: TEST_API_KEY,
      apiSecret: TEST_API_SECRET,
      httpTimeoutMs: 3000,
      fetchFn,
      nowMs: () => FIXED_NOW,
    });

    const found = await adapter.getOrderByClientOrderId(
      'BTCUSDT',
      'bot_t_0123456789abcdef01234567',
    );
    expect(found?.status).toBe('SUBMITTED');
    expect(found?.exchangeOrderId).toBe('777');
    expect(found !== null && 'averagePrice' in found).toBe(false);

    const missing = await adapter.getOrderByClientOrderId(
      'BTCUSDT',
      'bot_t_000000000000000000000000',
    );
    expect(missing).toBeNull();

    const canceled = await adapter.cancelOrder('BTCUSDT', 'bot_t_0123456789abcdef01234567');
    expect(canceled.status).toBe('CANCELED');
    expect(canceled.clientOrderId).toBe('bot_t_0123456789abcdef01234567');
  });

  it('fetches public unsigned symbol rules and fails closed when a required filter is missing', async () => {
    let sawApiKeyHeader = false;
    let returnIncomplete = false;
    const fetchFn: typeof fetch = (_input, init) => {
      sawApiKeyHeader = new Headers(init?.headers).has('X-MBX-APIKEY');
      return Promise.resolve(
        jsonResponse({
          symbols: [
            {
              symbol: 'BTCUSDT',
              filters: returnIncomplete
                ? [{ filterType: 'LOT_SIZE', stepSize: '0.00010000' }]
                : [
                    { filterType: 'PRICE_FILTER', tickSize: '0.01000000' },
                    { filterType: 'LOT_SIZE', stepSize: '0.00010000' },
                    { filterType: 'NOTIONAL', minNotional: '10.00000000' },
                  ],
            },
          ],
        }),
      );
    };

    const adapter = createBinanceSpotAdapter({
      baseUrl: BASE_URL,
      apiKey: TEST_API_KEY,
      apiSecret: TEST_API_SECRET,
      httpTimeoutMs: 3000,
      fetchFn,
    });

    const rules = await adapter.getSymbolRules('btcusdt');
    expect(sawApiKeyHeader).toBe(false);
    expect(rules.symbol).toBe('BTCUSDT');
    expect(formatDecimal(rules.stepSize)).toBe('0.0001');
    expect(formatDecimal(rules.tickSize)).toBe('0.01');
    expect(formatDecimal(rules.minNotionalUsd)).toBe('10');

    returnIncomplete = true;
    await expect(adapter.getSymbolRules('BTCUSDT')).rejects.toBeInstanceOf(
      ExchangeResponseValidationError,
    );
  });

  it('fetches signed account balance and defaults absent asset to zero', async () => {
    const fetchFn: typeof fetch = () =>
      Promise.resolve(
        jsonResponse({
          balances: [{ asset: 'USDT', free: '1250.50000000', locked: '100.00000000' }],
        }),
      );

    const adapter = createBinanceSpotAdapter({
      baseUrl: BASE_URL,
      apiKey: TEST_API_KEY,
      apiSecret: TEST_API_SECRET,
      httpTimeoutMs: 3000,
      fetchFn,
      nowMs: () => FIXED_NOW,
    });

    const usdt = await adapter.getAccountBalance('usdt');
    expect(usdt).toEqual({
      asset: 'USDT',
      free: parseDecimal('1250.5'),
      locked: parseDecimal('100'),
    });

    const btc = await adapter.getAccountBalance('BTC');
    expect(btc).toEqual({ asset: 'BTC', free: ZERO_DECIMAL, locked: ZERO_DECIMAL });
  });

  it('classifies timeout/5xx as ambiguous ExchangeTransportError, 4xx as ExchangeApiError, bad JSON as ValidationError, and never leaks secrets', async () => {
    const order = makeOrder('MARKET');

    // 1. Timeout rejection
    const timeoutAdapter = createBinanceSpotAdapter({
      baseUrl: BASE_URL,
      apiKey: TEST_API_KEY,
      apiSecret: TEST_API_SECRET,
      httpTimeoutMs: 3000,
      fetchFn: () => Promise.reject(new DOMException('The operation timed out', 'TimeoutError')),
      nowMs: () => FIXED_NOW,
    });

    let caughtTimeout: unknown;
    try {
      await timeoutAdapter.placeSpotOrder(order);
    } catch (err) {
      caughtTimeout = err;
    }
    expect(caughtTimeout).toBeInstanceOf(ExchangeTransportError);
    expect((caughtTimeout as ExchangeTransportError).ambiguousOutcome).toBe(true);
    expect((caughtTimeout as Error).message).not.toContain(TEST_API_KEY);
    expect((caughtTimeout as Error).message).not.toContain(TEST_API_SECRET);
    expect((caughtTimeout as Error).message).not.toContain('signature=');

    // 2. HTTP 503
    const serverErrAdapter = createBinanceSpotAdapter({
      baseUrl: BASE_URL,
      apiKey: TEST_API_KEY,
      apiSecret: TEST_API_SECRET,
      httpTimeoutMs: 3000,
      fetchFn: () => Promise.resolve(new Response('Service Unavailable', { status: 503 })),
      nowMs: () => FIXED_NOW,
    });
    await expect(serverErrAdapter.placeSpotOrder(order)).rejects.toMatchObject({
      name: 'ExchangeTransportError',
      ambiguousOutcome: true,
    });

    // 3. HTTP 400 Binance API error (-2010 insufficient balance)
    const apiErrAdapter = createBinanceSpotAdapter({
      baseUrl: BASE_URL,
      apiKey: TEST_API_KEY,
      apiSecret: TEST_API_SECRET,
      httpTimeoutMs: 3000,
      fetchFn: () =>
        Promise.resolve(
          jsonResponse({ code: -2010, msg: 'Account has insufficient balance.' }, 400),
        ),
      nowMs: () => FIXED_NOW,
    });
    await expect(apiErrAdapter.placeSpotOrder(order)).rejects.toMatchObject({
      name: 'ExchangeApiError',
      code: -2010,
      ambiguousOutcome: false,
    });
    await expect(apiErrAdapter.placeSpotOrder(order)).rejects.toBeInstanceOf(ExchangeApiError);

    // 4. Malformed 200 payload
    const badJsonAdapter = createBinanceSpotAdapter({
      baseUrl: BASE_URL,
      apiKey: TEST_API_KEY,
      apiSecret: TEST_API_SECRET,
      httpTimeoutMs: 3000,
      fetchFn: () => Promise.resolve(jsonResponse({ unexpected: true }, 200)),
      nowMs: () => FIXED_NOW,
    });
    await expect(badJsonAdapter.placeSpotOrder(order)).rejects.toBeInstanceOf(
      ExchangeResponseValidationError,
    );
  });
});
