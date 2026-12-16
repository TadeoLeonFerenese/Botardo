# Tasks: Binance Spot REST Adapter & Flash Outlier Filter

## Phase 1: Native HMAC-SHA256 Signer (`src/infrastructure/exchanges/binanceSigner.ts`) — Strict TDD

- [x] 1.1 [RED] Create `src/infrastructure/exchanges/binanceSigner.test.ts` testing `signBinanceQuery` against Binance's official documentation vector (`c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71`), `buildSignedQueryString` parameter serialization + `signature` append, and rejection of empty/blank `apiSecret`; confirm test fails
- [x] 1.2 [GREEN] Create `src/infrastructure/exchanges/binanceSigner.ts` using `node:crypto` `createHmac('sha256')`; confirm `binanceSigner.test.ts` passes
- [x] 1.3 [REFACTOR] Verify zero external deps and clean strict typing

## Phase 2: >4σ Flash Outlier Filter (`src/infrastructure/exchanges/flashOutlierFilter.ts`) — Strict TDD

- [x] 2.1 [RED] Create `src/infrastructure/exchanges/flashOutlierFilter.test.ts` covering: normal tick within 4σ accepted, spike & crash beyond 4σ rejected (`FLASH_OUTLIER`), flat zero-variance window (equal accepted, deviating rejected), `< 5` samples rejected (`INSUFFICIENT_HISTORY`), and non-positive candidate/reference/threshold rejected (`INVALID_INPUT`); confirm test fails
- [x] 2.2 [GREEN] Create `src/infrastructure/exchanges/flashOutlierFilter.ts` implementing `evaluateFlashOutlier`; confirm `flashOutlierFilter.test.ts` passes
- [x] 2.3 [REFACTOR] Verify clean numeric conversion and zero lint warnings

## Phase 3: Binance Spot REST Adapter (`src/infrastructure/exchanges/binanceSpotAdapter.ts`) — Strict TDD

- [x] 3.1 [RED] Create `src/infrastructure/exchanges/binanceSpotAdapter.test.ts` covering: constructor rejection of `httpTimeoutMs > 3000` or `<= 0`; `placeSpotOrder` (`MARKET` & `LIMIT` with `X-MBX-APIKEY`, `newClientOrderId`, `signature`, status & `Decimal` mapping + `averagePrice`); `getOrderByClientOrderId` (found & `-2013` → `null`); `cancelOrder`; `getSymbolRules` (unsigned public `/api/v3/exchangeInfo`, `NOTIONAL` & `MIN_NOTIONAL`, missing filter throws `ExchangeResponseValidationError`); `getAccountBalance` (found & missing asset → `0`); timeout/network/5xx throws `ExchangeTransportError` (`ambiguousOutcome: true`); 4xx throws `ExchangeApiError` (`ambiguousOutcome: false`); malformed JSON/schema throws `ExchangeResponseValidationError`; NO error message contains `apiKey`, `apiSecret`, or `signature`; confirm test fails
- [x] 3.2 [GREEN] Create `src/infrastructure/exchanges/binanceSpotAdapter.ts` implementing `createBinanceSpotAdapter` (`ExchangePort`) with Zod v4 schemas and `AbortSignal.timeout`; confirm `binanceSpotAdapter.test.ts` passes
- [x] 3.3 [REFACTOR] Ensure zero `as` casts where avoidable, strict `exactOptionalPropertyTypes` cleanliness, and secret-free errors

## Phase 4: Full Quality Gates

- [x] 4.1 Run `npm run typecheck`, `npx tsc -p tsconfig.build.json --noEmit`, `npm run lint`, `npm run format:check`, and `npm run test:coverage` (100% on `src/domain/**` + full green suite)
