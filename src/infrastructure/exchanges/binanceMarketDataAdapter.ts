import { z } from 'zod';
import type { Candle, CandleInterval, MarketDataPort } from '../../domain/ports/marketDataPort.ts';
import {
  type Decimal,
  DomainMathError,
  parseDecimal,
  ZERO_DECIMAL,
} from '../../domain/risk/decimal.ts';

const MAX_HTTP_TIMEOUT_MS = 3000;

export class MarketDataError extends Error {
  readonly endpoint: string;

  constructor(endpoint: string, message: string) {
    super(`Market data error on ${endpoint}: ${message}`);
    this.name = 'MarketDataError';
    this.endpoint = endpoint;
  }
}

export interface BinanceMarketDataAdapterConfig {
  readonly baseUrl: string;
  readonly httpTimeoutMs: number;
  readonly fetchFn?: typeof fetch;
  readonly nowMs?: () => number;
}

const klineTupleSchema = z
  .tuple([
    z.number().int().nonnegative(),
    z.string().min(1),
    z.string().min(1),
    z.string().min(1),
    z.string().min(1),
    z.string().min(1),
    z.number().int().nonnegative(),
  ])
  .rest(z.unknown());

const klinesResponseSchema = z.array(klineTupleSchema);

const tickerPriceSchema = z.object({
  symbol: z.string().min(1),
  price: z.string().min(1),
});

function parseStrictPositiveDecimal(raw: string, endpoint: string, field: string): Decimal {
  try {
    const value = parseDecimal(raw);
    if (value <= ZERO_DECIMAL) {
      throw new MarketDataError(endpoint, `${field} must be strictly positive`);
    }
    return value;
  } catch (error) {
    if (error instanceof MarketDataError) {
      throw error;
    }
    if (error instanceof DomainMathError) {
      throw new MarketDataError(endpoint, `Invalid ${field}: ${error.message}`);
    }
    throw new MarketDataError(endpoint, `Invalid ${field}`);
  }
}

function parseNonNegativeDecimal(raw: string, endpoint: string, field: string): Decimal {
  try {
    const value = parseDecimal(raw);
    if (value < ZERO_DECIMAL) {
      throw new MarketDataError(endpoint, `${field} must be non-negative`);
    }
    return value;
  } catch (error) {
    if (error instanceof MarketDataError) {
      throw error;
    }
    throw new MarketDataError(endpoint, `Invalid ${field}`);
  }
}

export function createBinanceMarketDataAdapter(
  config: BinanceMarketDataAdapterConfig,
): MarketDataPort {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const timeoutMs = Math.min(Math.max(config.httpTimeoutMs, 1), MAX_HTTP_TIMEOUT_MS);
  const fetchImpl = config.fetchFn ?? fetch;
  const clock = config.nowMs ?? Date.now;

  async function fetchJson(endpoint: string, query: string): Promise<unknown> {
    const url = `${baseUrl}${endpoint}?${query}`;
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Network failure';
      throw new MarketDataError(endpoint, reason);
    }

    if (!response.ok) {
      throw new MarketDataError(endpoint, `HTTP ${String(response.status)}`);
    }

    try {
      return await response.json();
    } catch {
      throw new MarketDataError(endpoint, 'Invalid JSON response');
    }
  }

  return {
    async getClosedCandles(
      symbol: string,
      interval: CandleInterval,
      limit: number,
    ): Promise<readonly Candle[]> {
      const normalizedSymbol = symbol.trim().toUpperCase();
      if (normalizedSymbol.length === 0 || !Number.isInteger(limit) || limit < 1) {
        throw new MarketDataError('/api/v3/klines', 'Invalid symbol or limit');
      }

      const raw = await fetchJson(
        '/api/v3/klines',
        `symbol=${encodeURIComponent(normalizedSymbol)}&interval=${encodeURIComponent(interval)}&limit=${String(limit)}`,
      );

      const parsed = klinesResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new MarketDataError('/api/v3/klines', 'Unexpected klines payload schema');
      }

      const now = clock();
      const closedCandles: Candle[] = [];

      for (const row of parsed.data) {
        const [openTimeMs, openStr, highStr, lowStr, closeStr, volumeStr, closeTimeMs] = row;
        // Exclude still-forming candles to prevent intra-candle repainting.
        if (closeTimeMs > now) {
          continue;
        }

        closedCandles.push(
          Object.freeze({
            openTimeMs,
            closeTimeMs,
            open: parseStrictPositiveDecimal(openStr, '/api/v3/klines', 'open'),
            high: parseStrictPositiveDecimal(highStr, '/api/v3/klines', 'high'),
            low: parseStrictPositiveDecimal(lowStr, '/api/v3/klines', 'low'),
            close: parseStrictPositiveDecimal(closeStr, '/api/v3/klines', 'close'),
            volume: parseNonNegativeDecimal(volumeStr, '/api/v3/klines', 'volume'),
            isClosed: true,
          }),
        );
      }

      return Object.freeze(closedCandles);
    },

    async getLatestPrice(symbol: string): Promise<Decimal> {
      const normalizedSymbol = symbol.trim().toUpperCase();
      if (normalizedSymbol.length === 0) {
        throw new MarketDataError('/api/v3/ticker/price', 'Invalid symbol');
      }

      const raw = await fetchJson(
        '/api/v3/ticker/price',
        `symbol=${encodeURIComponent(normalizedSymbol)}`,
      );

      const parsed = tickerPriceSchema.safeParse(raw);
      if (!parsed.success) {
        throw new MarketDataError('/api/v3/ticker/price', 'Unexpected ticker payload schema');
      }

      return parseStrictPositiveDecimal(parsed.data.price, '/api/v3/ticker/price', 'price');
    },
  };
}
