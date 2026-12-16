# Design: Binance Spot REST Adapter & Flash Outlier Filter

## Technical Approach

Implement `ExchangePort` in `src/infrastructure/exchanges/` using native `fetch`, `node:crypto` HMAC-SHA256 (`binanceSigner.ts`), Zod v4 response schemas (`binanceSpotAdapter.ts`), and a pure statistical >4σ filter (`flashOutlierFilter.ts`). Zero third-party exchange SDKs or new npm packages. All I/O dependencies (`fetchFn`, `nowMs`) are injectable for deterministic unit tests.

## Architecture Decisions

| Topic | Options | Tradeoff | Decision |
|---|---|---|---|
| Signing | Third-party Binance SDK vs `node:crypto` `createHmac('sha256')` | SDKs violate AGENT.md and add opaque supply-chain risk in a trading bot. Native `node:crypto` is 20 lines and verified against Binance's official test vector. | **Native `node:crypto` (`binanceSigner.ts`)** |
| Error Taxonomy | Generic `Error` vs `ExchangeTransportError` / `ExchangeApiError` / `ExchangeResponseValidationError` | Application reconciliation MUST distinguish ambiguous outcomes (timeout/5xx → `UNKNOWN_OUTCOME`) from definite rejections (4xx → `REJECTED` or `-2013` → `null`). | **3 typed error classes with `ambiguousOutcome`** |
| Timeout Enforcement | Default `fetch` (no timeout) vs `AbortSignal.timeout(httpTimeoutMs)` + constructor cap `<= 3000ms` | Unbounded HTTP hangs stall the 24/7 loop. Constructor rejects `httpTimeoutMs <= 0 || > 3000`. | **Strict `AbortSignal.timeout(<= 3000)`** |
| Outlier Stddev | Exact `bigint` sqrt vs `number` for z-score only | Z-score is a dimensionless anomaly check (never mutates money/order quantities); `Math.sqrt` on `Number(d) / 1e8` is clean and fast. | **`number` z-score over `Decimal` inputs** |

## Request & Reconciliation Flow

```
  ExchangePort call (placeSpotOrder / getOrder / cancel / rules / balance)
     │
     ├── Signed? -> attach timestamp + recvWindow -> signBinanceQuery(query, apiSecret)
     │              + header X-MBX-APIKEY
     ├── fetchFn(url, { method, headers, signal: AbortSignal.timeout(httpTimeoutMs) })
     │     ├── network/timeout/abort ──► throw ExchangeTransportError (ambiguousOutcome: true)
     │     ├── HTTP >= 500           ──► throw ExchangeTransportError (ambiguousOutcome: true)
     │     ├── HTTP 4xx              ──► parse Binance {code,msg}
     │     │       ├── getOrder & -2013 ──► return null
     │     │       └── otherwise        ──► throw ExchangeApiError (ambiguousOutcome: false)
     │     └── HTTP 2xx              ──► Zod v4 safeParse
     │             ├── invalid ──► throw ExchangeResponseValidationError
     │             └── valid   ──► map to ExchangeOrderSnapshot / SpotSymbolRules / AccountAssetBalance
```

## File Changes

| File | Action | Description |
|---|---|---|
| `src/infrastructure/exchanges/binanceSigner.ts` + `.test.ts` | Create | `signBinanceQuery`, `buildSignedQueryString` (verified against official Binance HMAC vector) |
| `src/infrastructure/exchanges/flashOutlierFilter.ts` + `.test.ts` | Create | `evaluateFlashOutlier`, `DEFAULT_SIGMA_THRESHOLD = 4`, `MIN_REFERENCE_WINDOW = 5` |
| `src/infrastructure/exchanges/binanceSpotAdapter.ts` + `.test.ts` | Create | `createBinanceSpotAdapter`, `ExchangeTransportError`, `ExchangeApiError`, `ExchangeResponseValidationError`, Zod v4 schemas |

## Interfaces / Contracts

```ts
export interface BinanceSpotAdapterConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly apiSecret: string;
  readonly httpTimeoutMs: number;
  readonly recvWindowMs?: number;
  readonly fetchFn?: typeof fetch;
  readonly nowMs?: () => number;
}
```

Binance status → domain `OrderStatus` map:
`NEW | PENDING_NEW | PENDING_CANCEL` → `'SUBMITTED'`, `PARTIALLY_FILLED` → `'PARTIALLY_FILLED'`, `FILLED` → `'FILLED'`, `CANCELED` → `'CANCELED'`, `REJECTED` → `'REJECTED'`, `EXPIRED | EXPIRED_IN_MATCH` → `'EXPIRED'`.

Secret safety invariant: error messages include ONLY `method`, `path` (without query string!), `httpStatus`, and Binance `code`/`msg` — NEVER query parameters (`signature`), `apiKey`, or `apiSecret`.

## Testing Strategy

| Layer | What to Test | Approach |
|---|---|---|
| Unit (Strict TDD) | `binanceSigner` (official Binance vector, empty secret throw), `flashOutlierFilter` (normal, >4σ spike/crash, flat window, <5 samples, invalid input), `binanceSpotAdapter` (all 5 `ExchangePort` methods, timeout/5xx `ambiguousOutcome: true`, 4xx `ExchangeApiError`, `-2013` → `null`, Zod failure, zero secret leakage in errors) | Vitest with injected `fetchFn` & `nowMs` (zero live network calls) |

## Migration / Rollout

No migration or new dependencies required.

## Open Questions

None.
