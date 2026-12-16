import { describe, expect, it } from 'vitest';
import { buildSignedQueryString, signBinanceQuery } from './binanceSigner.ts';

describe('binanceSigner (native node:crypto HMAC-SHA256)', () => {
  const OFFICIAL_SECRET = 'NhqPtmdSJYdKjVHjA7PZj4Mge3R5YNiP1e3UZjInClVN65XAbvqqM6A7H5fATj0j';
  const OFFICIAL_QUERY =
    'symbol=LTCBTC&side=BUY&type=LIMIT&timeInForce=GTC&quantity=1&price=0.1&recvWindow=5000&timestamp=1499827319559';
  const OFFICIAL_SIGNATURE = 'c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71';

  it('matches the official Binance Spot API HMAC-SHA256 test vector', () => {
    expect(signBinanceQuery(OFFICIAL_QUERY, OFFICIAL_SECRET)).toBe(OFFICIAL_SIGNATURE);
  });

  it('serializes ordered params and appends the exact HMAC-SHA256 signature', () => {
    const signed = buildSignedQueryString(
      [
        ['symbol', 'LTCBTC'],
        ['side', 'BUY'],
        ['type', 'LIMIT'],
        ['timeInForce', 'GTC'],
        ['quantity', '1'],
        ['price', '0.1'],
        ['recvWindow', '5000'],
        ['timestamp', '1499827319559'],
      ],
      OFFICIAL_SECRET,
    );

    expect(signed).toBe(`${OFFICIAL_QUERY}&signature=${OFFICIAL_SIGNATURE}`);
  });

  it('rejects empty or whitespace-only API secret', () => {
    expect(() => signBinanceQuery(OFFICIAL_QUERY, '')).toThrow('API secret must be non-empty');
    expect(() => signBinanceQuery(OFFICIAL_QUERY, '   ')).toThrow('API secret must be non-empty');
  });
});
