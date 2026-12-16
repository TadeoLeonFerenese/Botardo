## Exploration: binance-spot-adapter

### Current State
- `ExchangePort` is defined in `src/domain/ports/exchangePort.ts` with 5 spot-only methods: `placeSpotOrder`, `getOrderByClientOrderId`, `cancelOrder`, `getSymbolRules`, `getAccountBalance`.
- `src/infrastructure/exchanges/` contains only `.gitkeep`.
- `src/infrastructure/config/env.ts` already provides `exchangeBaseUrl`, `httpTimeoutMs` (max 3000ms), `binanceApiKey`, `binanceApiSecret`.
- `zod` (^4.6.7) is already installed; `fetch` and `node:crypto` are native in Node 24 LTS.

### Affected Areas
- `src/infrastructure/exchanges/binanceSigner.ts` + `.test.ts` — pure HMAC-SHA256 query signing via `node:crypto` (zero third-party SDKs)
- `src/infrastructure/exchanges/flashOutlierFilter.ts` + `.test.ts` — >4σ price anomaly rejection filter (population/sample stddev over sliding reference window)
- `src/infrastructure/exchanges/binanceSpotAdapter.ts` + `.test.ts` — `ExchangePort` implementation using native `fetch`, `AbortSignal.timeout(httpTimeoutMs)`, Zod response schemas, typed `ExchangeTransportError` (`ambiguousOutcome: true`) vs `ExchangeApiError` (`-2013` → `null` on lookup)

### Approaches

**Decisión 1 — Firma HMAC-SHA256 y envío HTTP**
1. **`node:crypto` `createHmac('sha256')` + `fetch` nativo + `AbortSignal.timeout`**
   - Pros: obligatorio por AGENT.md (prohibido SDKs de terceros para firmar), cero dependencias nuevas, inyectable (`fetchFn`, `nowMs`) para tests 100% determinísticos sin red.
   - Cons: mantenemos los schemas Zod de Binance v3 nosotros (chicos y auditables).
   - Effort: Low

**Decisión 2 — Distinción de errores para reconciliación segura**
- **Timeout / Abort / 5xx / fallo de red** → `ExchangeTransportError` con `ambiguousOutcome: true`: el llamador DEBE pasar la orden a `UNKNOWN_OUTCOME` y reconciliar, NUNCA asumir que no se ejecutó.
- **4xx de Binance (`{ code, msg }`)** → `ExchangeApiError` con `ambiguousOutcome: false` (y en `getOrderByClientOrderId`, código `-2013` "Order does not exist" devuelve `null` explícitamente).
- **Payload malformado** → `ExchangeResponseValidationError` (Zod fail-closed).
- Ningún error incluye `apiKey`, `apiSecret` ni `signature` en su mensaje.

**Decisión 3 — Filtro >4σ (`flashOutlierFilter.ts`)**
- Dada una ventana de precios recientes (`>= 5` muestras) y un precio entrante, calcula media y desvío estándar (`σ`). Si `σ > 0` y `|price - mean| > 4 * σ`, rechaza con `{ accepted: false, reason: 'FLASH_OUTLIER', zScore }`. Si `σ === 0` (precios planos) y `price !== mean`, también evalúa desviación relativa o trata flat window con cuidado (spec explícita).

### Recommendation
Zero-dep `binanceSigner.ts` + `flashOutlierFilter.ts` + `binanceSpotAdapter.ts` implementando `ExchangePort` con Zod v4, timeout estricto `<= 3000ms`, y tests unitarios determinísticos con `fetchFn` inyectado (incluyendo vectores oficiales HMAC de Binance).

### Risks
- **HIGH RISK** (toca ejecución de órdenes, firma HMAC y credenciales API): un error en el orden de parámetros firmados o en `newClientOrderId` falla en Binance; un error en manejo de timeout podría provocar reintento ciego y orden duplicada; un error en mensajes podría filtrar `apiSecret` o `signature`.
- Mitigación: vector oficial de firma de Binance en tests, `ambiguousOutcome: true` en timeouts/5xx, tests de no-filtración de secretos en errores.

### Ready for Proposal
Sí.
