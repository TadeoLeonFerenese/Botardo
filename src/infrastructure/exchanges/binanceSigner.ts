import { createHmac } from 'node:crypto';

export type QueryEntry = readonly [key: string, value: string];

export function signBinanceQuery(queryString: string, apiSecret: string): string {
  if (apiSecret.trim().length === 0) {
    throw new Error('API secret must be non-empty');
  }
  return createHmac('sha256', apiSecret).update(queryString).digest('hex');
}

export function buildSignedQueryString(entries: readonly QueryEntry[], apiSecret: string): string {
  const params = new URLSearchParams();
  for (const [key, value] of entries) {
    params.append(key, value);
  }
  const query = params.toString();
  const signature = signBinanceQuery(query, apiSecret);
  return `${query}&signature=${signature}`;
}
