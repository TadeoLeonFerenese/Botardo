import { z } from 'zod';
import type { OrderStatus, SpotOrder } from '../../domain/orders/orderStateMachine.ts';
import type {
  AccountAssetBalance,
  ExchangeOrderSnapshot,
  ExchangePort,
  SpotSymbolRules,
} from '../../domain/ports/exchangePort.ts';
import {
  type Decimal,
  divFloor,
  formatDecimal,
  parseDecimal,
  ZERO_DECIMAL,
} from '../../domain/risk/decimal.ts';
import { buildSignedQueryString, type QueryEntry } from './binanceSigner.ts';

const MAX_HTTP_TIMEOUT_MS = 3000;
const DEFAULT_RECV_WINDOW_MS = 5000;
const BINANCE_ORDER_NOT_FOUND_CODE = -2013;

export interface BinanceSpotAdapterConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly apiSecret: string;
  readonly httpTimeoutMs: number;
  readonly recvWindowMs?: number;
  readonly fetchFn?: typeof fetch;
  readonly nowMs?: () => number;
}

export class ExchangeTransportError extends Error {
  readonly ambiguousOutcome = true as const;
  readonly httpStatus?: number;

  constructor(message: string, httpStatus?: number) {
    super(message);
    this.name = 'ExchangeTransportError';
    if (httpStatus !== undefined) {
      this.httpStatus = httpStatus;
    }
  }
}

export class ExchangeApiError extends Error {
  readonly ambiguousOutcome = false as const;
  readonly code: number;
  readonly httpStatus: number;

  constructor(code: number, binanceMessage: string, httpStatus: number, path: string) {
    super(
      `Binance API error on ${path} (HTTP ${String(httpStatus)}, code ${String(code)}): ${binanceMessage}`,
    );
    this.name = 'ExchangeApiError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export class ExchangeResponseValidationError extends Error {
  constructor(path: string, details: string) {
    super(`Invalid Binance response schema on ${path}: ${details}`);
    this.name = 'ExchangeResponseValidationError';
  }
}

const binanceErrorBodySchema = z.object({
  code: z.number().int(),
  msg: z.string(),
});

const binanceStatusSchema = z.enum([
  'NEW',
  'PENDING_NEW',
  'PENDING_CANCEL',
  'PARTIALLY_FILLED',
  'FILLED',
  'CANCELED',
  'REJECTED',
  'EXPIRED',
  'EXPIRED_IN_MATCH',
]);

type BinanceOrderStatus = z.infer<typeof binanceStatusSchema>;

const BINANCE_STATUS_MAP: Readonly<Record<BinanceOrderStatus, OrderStatus>> = {
  NEW: 'SUBMITTED',
  PENDING_NEW: 'SUBMITTED',
  PENDING_CANCEL: 'SUBMITTED',
  PARTIALLY_FILLED: 'PARTIALLY_FILLED',
  FILLED: 'FILLED',
  CANCELED: 'CANCELED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
  EXPIRED_IN_MATCH: 'EXPIRED',
};

const binanceOrderResponseSchema = z.object({
  symbol: z.string().min(1),
  orderId: z.union([z.number().int(), z.string().min(1)]),
  clientOrderId: z.string().min(1).optional(),
  origClientOrderId: z.string().min(1).optional(),
  status: binanceStatusSchema,
  executedQty: z.string().min(1),
  cummulativeQuoteQty: z.string().min(1).optional(),
  transactTime: z.number().int().optional(),
  updateTime: z.number().int().optional(),
});

const binanceExchangeInfoSchema = z.object({
  symbols: z
    .array(
      z.object({
        symbol: z.string().min(1),
        filters: z.array(
          z.object({
            filterType: z.string().min(1),
            stepSize: z.string().optional(),
            tickSize: z.string().optional(),
            minNotional: z.string().optional(),
          }),
        ),
      }),
    )
    .min(1),
});

const binanceAccountSchema = z.object({
  balances: z.array(
    z.object({
      asset: z.string().min(1),
      free: z.string().min(1),
      locked: z.string().min(1),
    }),
  ),
});

function parseBinanceDecimal(raw: string, path: string, field: string): Decimal {
  try {
    return parseDecimal(raw);
  } catch {
    throw new ExchangeResponseValidationError(path, `invalid decimal for ${field}`);
  }
}

function mapOrderSnapshot(
  raw: z.infer<typeof binanceOrderResponseSchema>,
  fallbackClientOrderId: string,
  fallbackNowMs: number,
  path: string,
): ExchangeOrderSnapshot {
  const executedQuantity = parseBinanceDecimal(raw.executedQty, path, 'executedQty');
  const quoteQty =
    raw.cummulativeQuoteQty !== undefined
      ? parseBinanceDecimal(raw.cummulativeQuoteQty, path, 'cummulativeQuoteQty')
      : ZERO_DECIMAL;

  const averagePrice =
    executedQuantity > ZERO_DECIMAL && quoteQty > ZERO_DECIMAL
      ? divFloor(quoteQty, executedQuantity)
      : undefined;

  const clientOrderId = raw.origClientOrderId ?? raw.clientOrderId ?? fallbackClientOrderId;

  return {
    clientOrderId,
    exchangeOrderId: String(raw.orderId),
    status: BINANCE_STATUS_MAP[raw.status],
    executedQuantity,
    ...(averagePrice !== undefined ? { averagePrice } : {}),
    updatedAtMs: raw.transactTime ?? raw.updateTime ?? fallbackNowMs,
  };
}

export function createBinanceSpotAdapter(config: BinanceSpotAdapterConfig): ExchangePort {
  if (
    !Number.isInteger(config.httpTimeoutMs) ||
    config.httpTimeoutMs <= 0 ||
    config.httpTimeoutMs > MAX_HTTP_TIMEOUT_MS
  ) {
    throw new Error(
      `httpTimeoutMs must be an integer between 1 and ${String(MAX_HTTP_TIMEOUT_MS)}`,
    );
  }

  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const recvWindowMs = config.recvWindowMs ?? DEFAULT_RECV_WINDOW_MS;
  const fetchFn = config.fetchFn ?? fetch;
  const nowMs = config.nowMs ?? Date.now;

  async function requestJson(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    entries: readonly QueryEntry[],
    signed: boolean,
  ): Promise<unknown> {
    let queryString: string;
    const headers: Record<string, string> = {};

    if (signed) {
      const signedEntries: QueryEntry[] = [
        ...entries,
        ['recvWindow', String(recvWindowMs)],
        ['timestamp', String(nowMs())],
      ];
      queryString = buildSignedQueryString(signedEntries, config.apiSecret);
      headers['X-MBX-APIKEY'] = config.apiKey;
    } else {
      const params = new URLSearchParams();
      for (const [k, v] of entries) {
        params.append(k, v);
      }
      queryString = params.toString();
    }

    const url = queryString.length > 0 ? `${baseUrl}${path}?${queryString}` : `${baseUrl}${path}`;

    let response: Response;
    try {
      response = await fetchFn(url, {
        method,
        headers,
        signal: AbortSignal.timeout(config.httpTimeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'NetworkError';
      throw new ExchangeTransportError(
        `Exchange transport failure on ${method} ${path}: ${reason}`,
      );
    }

    if (response.status >= 500) {
      throw new ExchangeTransportError(
        `Exchange server error on ${method} ${path} (HTTP ${String(response.status)})`,
        response.status,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new ExchangeResponseValidationError(path, 'non-JSON response body');
    }

    if (!response.ok) {
      const parsedErr = binanceErrorBodySchema.safeParse(payload);
      if (parsedErr.success) {
        throw new ExchangeApiError(parsedErr.data.code, parsedErr.data.msg, response.status, path);
      }
      throw new ExchangeApiError(
        response.status,
        `Unexpected HTTP ${String(response.status)} error`,
        response.status,
        path,
      );
    }

    return payload;
  }

  return {
    async placeSpotOrder(order: SpotOrder): Promise<ExchangeOrderSnapshot> {
      const entries: QueryEntry[] = [
        ['symbol', order.symbol],
        ['side', order.side],
        ['type', order.orderType],
        ['quantity', formatDecimal(order.quantity)],
        ['newClientOrderId', order.clientOrderId],
      ];
      if (order.orderType === 'LIMIT' && order.limitPrice !== undefined) {
        entries.push(['timeInForce', 'GTC'], ['price', formatDecimal(order.limitPrice)]);
      }

      const raw = await requestJson('POST', '/api/v3/order', entries, true);
      const parsed = binanceOrderResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ExchangeResponseValidationError('/api/v3/order', parsed.error.message);
      }
      return mapOrderSnapshot(parsed.data, order.clientOrderId, nowMs(), '/api/v3/order');
    },

    async getOrderByClientOrderId(
      symbol: string,
      clientOrderId: string,
    ): Promise<ExchangeOrderSnapshot | null> {
      try {
        const raw = await requestJson(
          'GET',
          '/api/v3/order',
          [
            ['symbol', symbol.trim().toUpperCase()],
            ['origClientOrderId', clientOrderId],
          ],
          true,
        );
        const parsed = binanceOrderResponseSchema.safeParse(raw);
        if (!parsed.success) {
          throw new ExchangeResponseValidationError('/api/v3/order', parsed.error.message);
        }
        return mapOrderSnapshot(parsed.data, clientOrderId, nowMs(), '/api/v3/order');
      } catch (error) {
        if (error instanceof ExchangeApiError && error.code === BINANCE_ORDER_NOT_FOUND_CODE) {
          return null;
        }
        throw error;
      }
    },

    async cancelOrder(symbol: string, clientOrderId: string): Promise<ExchangeOrderSnapshot> {
      const raw = await requestJson(
        'DELETE',
        '/api/v3/order',
        [
          ['symbol', symbol.trim().toUpperCase()],
          ['origClientOrderId', clientOrderId],
        ],
        true,
      );
      const parsed = binanceOrderResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ExchangeResponseValidationError('/api/v3/order', parsed.error.message);
      }
      return mapOrderSnapshot(parsed.data, clientOrderId, nowMs(), '/api/v3/order');
    },

    async getSymbolRules(symbol: string): Promise<SpotSymbolRules> {
      const normalizedSymbol = symbol.trim().toUpperCase();
      const raw = await requestJson(
        'GET',
        '/api/v3/exchangeInfo',
        [['symbol', normalizedSymbol]],
        false,
      );
      const parsed = binanceExchangeInfoSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ExchangeResponseValidationError('/api/v3/exchangeInfo', parsed.error.message);
      }

      const info = parsed.data.symbols[0];
      if (info === undefined) {
        throw new ExchangeResponseValidationError('/api/v3/exchangeInfo', 'missing symbol entry');
      }

      const lotFilter = info.filters.find((f) => f.filterType === 'LOT_SIZE');
      const priceFilter = info.filters.find((f) => f.filterType === 'PRICE_FILTER');
      const notionalFilter = info.filters.find(
        (f) => f.filterType === 'NOTIONAL' || f.filterType === 'MIN_NOTIONAL',
      );

      if (
        lotFilter?.stepSize === undefined ||
        priceFilter?.tickSize === undefined ||
        notionalFilter?.minNotional === undefined
      ) {
        throw new ExchangeResponseValidationError(
          '/api/v3/exchangeInfo',
          'missing required LOT_SIZE, PRICE_FILTER, or NOTIONAL filter',
        );
      }

      return {
        symbol: info.symbol,
        stepSize: parseBinanceDecimal(lotFilter.stepSize, '/api/v3/exchangeInfo', 'stepSize'),
        tickSize: parseBinanceDecimal(priceFilter.tickSize, '/api/v3/exchangeInfo', 'tickSize'),
        minNotionalUsd: parseBinanceDecimal(
          notionalFilter.minNotional,
          '/api/v3/exchangeInfo',
          'minNotional',
        ),
      };
    },

    async getAccountBalance(asset: string): Promise<AccountAssetBalance> {
      const normalizedAsset = asset.trim().toUpperCase();
      const raw = await requestJson('GET', '/api/v3/account', [], true);
      const parsed = binanceAccountSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ExchangeResponseValidationError('/api/v3/account', parsed.error.message);
      }

      const found = parsed.data.balances.find((b) => b.asset.toUpperCase() === normalizedAsset);
      if (found === undefined) {
        return { asset: normalizedAsset, free: ZERO_DECIMAL, locked: ZERO_DECIMAL };
      }

      return {
        asset: normalizedAsset,
        free: parseBinanceDecimal(found.free, '/api/v3/account', 'free'),
        locked: parseBinanceDecimal(found.locked, '/api/v3/account', 'locked'),
      };
    },
  };
}
