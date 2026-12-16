import type { ExchangeMode } from '../exchangeMode.ts';

export const CLIENT_ORDER_ID_MAX_LENGTH = 36;

const BINANCE_CLIENT_ORDER_ID_RE = /^[.A-Za-z0-9:/_-]{1,36}$/;

const FNV_64_PRIME = 0x100000001b3n;
const FNV_64_MASK = 0xffffffffffffffffn;
const FNV_SEED_PRIMARY = 0xcbf29ce484222325n;
const FNV_SEED_SECONDARY = 0x84222325cbf29ce4n;

export type ClientOrderSide = 'BUY' | 'SELL';

export interface ClientOrderIdInput {
  readonly mode: ExchangeMode;
  readonly strategyId: string;
  readonly symbol: string;
  readonly side: ClientOrderSide;
  readonly intentId: string;
}

export type ClientOrderIdResult =
  | {
      readonly ok: true;
      readonly clientOrderId: string;
    }
  | {
      readonly ok: false;
      readonly reason: 'INVALID_INPUT';
    };

function fnv1a64Hex(input: string, seed: bigint): string {
  let hash = seed;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * FNV_64_PRIME) & FNV_64_MASK;
  }
  return hash.toString(16).padStart(16, '0');
}

function framePart(value: string): string {
  return `${String(value.length)}:${value}`;
}

export function generateClientOrderId(input: ClientOrderIdInput): ClientOrderIdResult {
  const strategyId = input.strategyId.trim();
  const symbol = input.symbol.trim().toUpperCase();
  const intentId = input.intentId.trim();

  if (strategyId.length === 0 || symbol.length === 0 || intentId.length === 0) {
    return { ok: false, reason: 'INVALID_INPUT' };
  }

  const canonical = [
    framePart(input.mode),
    framePart(strategyId),
    framePart(symbol),
    framePart(input.side),
    framePart(intentId),
  ].join('|');

  const h1 = fnv1a64Hex(canonical, FNV_SEED_PRIMARY);
  const h2 = fnv1a64Hex(`v2:${canonical}`, FNV_SEED_SECONDARY);
  const modeTag = input.mode === 'LIVE' ? 'l' : 't';

  return {
    ok: true,
    clientOrderId: `bot_${modeTag}_${h1}${h2.slice(0, 8)}`,
  };
}

export function isValidClientOrderId(value: string): boolean {
  return BINANCE_CLIENT_ORDER_ID_RE.test(value);
}
