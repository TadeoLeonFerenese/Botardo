# Proposal: Binance Spot REST Adapter (`ExchangePort`) & Flash Outlier Filter

## Intent

`botardo` necesita comunicarse con Binance Spot (`TESTNET` y `LIVE`) sin SDKs de terceros para firmar órdenes, con timeout estricto de 3s, validación Zod de cada respuesta, clasificación segura de errores ambiguos (para reconciliación) y filtro >4σ contra flash outliers.

## Scope

### In Scope
- `src/infrastructure/exchanges/binanceSigner.ts` + `.test.ts`: firma HMAC-SHA256 con `node:crypto` (validada contra el vector oficial de Binance)
- `src/infrastructure/exchanges/flashOutlierFilter.ts` + `.test.ts`: rechazo de anomalías de precio >4σ
- `src/infrastructure/exchanges/binanceSpotAdapter.ts` + `.test.ts`: implementación completa de `ExchangePort` (`placeSpotOrder`, `getOrderByClientOrderId`, `cancelOrder`, `getSymbolRules`, `getAccountBalance`) sobre `fetch` nativo + `AbortSignal.timeout(httpTimeoutMs)` + Zod v4, con `ExchangeTransportError`, `ExchangeApiError` y `ExchangeResponseValidationError` sin filtración de secretos

### Out of Scope
- WebSocket user-data / market-data streams (`ws` → change separado `binance-ws-feed`)
- Casos de uso de aplicación (`src/application/`) y servidor HTTP Fastify

## Capabilities

### New Capabilities
- `binance-spot-adapter`: firma HMAC-SHA256 nativa, ejecución/consulta/cancelación spot vía REST v3 con timeout ≤3s, validación Zod y errores seguros para reconciliación
- `flash-outlier-filter`: rechazo estadístico de precios anómalos (>4σ)

### Modified Capabilities
- None

## Approach

Ver `exploration.md`. Cero dependencias nuevas (`fetch` nativo, `node:crypto`, `zod` ya instalado). `createBinanceSpotAdapter(config)` inyecta `fetchFn` y `nowMs` para tests 100% determinísticos sin red.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `src/infrastructure/exchanges/binanceSigner.ts` + `.test.ts` | New | Firma HMAC-SHA256 sin SDKs |
| `src/infrastructure/exchanges/flashOutlierFilter.ts` + `.test.ts` | New | Filtro de anomalías >4σ |
| `src/infrastructure/exchanges/binanceSpotAdapter.ts` + `.test.ts` | New | Implementación `ExchangePort` |

## Risks

**Risk Level: HIGH** *(toca ejecución de órdenes, firma HMAC y credenciales API — regla de `openspec/config.yaml`)*.

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Firma HMAC incorrecta rechazada por Binance (`-1022`) | Low | Test contra vector oficial de documentación Binance Spot |
| Timeout tratado como rechazo definitivo (duplicación) | Low | `ExchangeTransportError` marca `ambiguousOutcome: true` en timeout/5xx |
| Filtración de `apiKey`/`apiSecret`/`signature` en errores | Low | Errores omiten query/headers sensibles + test de no-filtración |

## Rollback Plan

Revertir el commit de `binance-spot-adapter` (`git revert`). Solo archivos nuevos en `src/infrastructure/exchanges/`.

## Dependencies

- `src/domain/ports/exchangePort.ts`, `src/domain/orders/orderStateMachine.ts`, `src/domain/risk/decimal.ts`, `zod`.

## Success Criteria

- [ ] `signBinanceQuery` coincide exactamente con el vector oficial HMAC-SHA256 de Binance
- [ ] Todas las 5 operaciones de `ExchangePort` validan respuestas con Zod, aplican timeout `<= 3000ms` y mapean `-2013` → `null` en `getOrderByClientOrderId`
- [ ] Ningún error contiene `apiKey`, `apiSecret` ni `signature`
- [ ] `evaluateFlashOutlier` rechaza precios >4σ y acepta precios dentro de 4σ
- [ ] `typecheck`, `lint`, `format:check` y `test:coverage` pasan en verde
