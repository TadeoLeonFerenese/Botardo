# binance-spot-adapter Specification

## Purpose

Defines the zero-SDK Binance Spot REST v3 adapter implementing `ExchangePort` using native `fetch`, `node:crypto` HMAC-SHA256 signing, strict `<= 3000ms` timeouts, Zod v4 response validation, and reconciliation-safe error classification.

## Requirements

### Requirement: Native HMAC-SHA256 Signing

`signBinanceQuery` MUST compute lowercase hex HMAC-SHA256 using `node:crypto` over the exact serialized query string and MUST reject empty secrets.

#### Scenario: Signature matches official Binance Spot documentation vector

- GIVEN the official Binance query string and test secret
- WHEN `signBinanceQuery` is called
- THEN the returned hex signature SHALL match `c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71`

### Requirement: Spot-Only Signed Order Execution, Lookup, and Cancellation

`placeSpotOrder`, `getOrderByClientOrderId`, `cancelOrder`, and `getAccountBalance` MUST attach `timestamp`, `recvWindow`, `signature`, and `X-MBX-APIKEY` header, send `newClientOrderId` / `origClientOrderId`, validate responses with Zod, and map Binance statuses and exact `Decimal` quantities.

#### Scenario: MARKET and LIMIT spot orders are signed and mapped cleanly

- GIVEN a valid `SpotOrder` (`MARKET` or `LIMIT`)
- WHEN `placeSpotOrder` succeeds with a valid Binance v3 JSON response
- THEN the request SHALL hit `POST /api/v3/order` with `X-MBX-APIKEY`, `newClientOrderId`, and `signature`, and return an `ExchangeOrderSnapshot` with exact `Decimal` `executedQuantity`

#### Scenario: Missing order on reconciliation lookup (`-2013`) returns null

- GIVEN Binance responds HTTP 400 with `{ code: -2013, msg: "Order does not exist." }`
- WHEN `getOrderByClientOrderId` is called
- THEN it SHALL return `null` instead of throwing

### Requirement: Public Symbol Rules Lookup

`getSymbolRules` MUST call unsigned `GET /api/v3/exchangeInfo?symbol=...` (without `X-MBX-APIKEY`), validate with Zod, and extract `stepSize`, `tickSize`, and `minNotionalUsd` as exact `Decimal` values.

#### Scenario: Exchange filters map to SpotSymbolRules or fail closed when missing

- GIVEN a valid `/api/v3/exchangeInfo` payload with `LOT_SIZE`, `PRICE_FILTER`, and `NOTIONAL`
- WHEN `getSymbolRules` is called
- THEN it SHALL return exact `Decimal` rules; if any required filter is absent, it MUST throw `ExchangeResponseValidationError`

### Requirement: Strict 3s Timeout, Reconciliation-Safe Errors, and Secret Protection

Every HTTP call MUST enforce `httpTimeoutMs <= 3000` via `AbortSignal.timeout`. Timeouts, aborts, network failures, and HTTP 5xx responses MUST throw `ExchangeTransportError` (`ambiguousOutcome: true`). Binance 4xx API errors MUST throw `ExchangeApiError` (`ambiguousOutcome: false`). Malformed payloads MUST throw `ExchangeResponseValidationError`. NO error message SHALL contain `apiKey`, `apiSecret`, or `signature`.

#### Scenario: Timeout or 5xx raises ambiguous ExchangeTransportError without leaking secrets

- GIVEN `fetch` rejects with `TimeoutError` or returns HTTP 503
- WHEN `placeSpotOrder` is called
- THEN it MUST throw `ExchangeTransportError` with `ambiguousOutcome: true` and its message MUST NOT contain `apiKey`, `apiSecret`, or `signature`
