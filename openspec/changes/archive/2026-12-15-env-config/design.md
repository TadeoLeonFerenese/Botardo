# Design: Fail-Closed Environment Config & Redacted Logger

## Technical Approach

Implement `parseEnv(rawEnv)` in `src/infrastructure/config/env.ts` using Zod v4 (reusing `EXCHANGE_MODES` and `DEFAULT_EXCHANGE_MODE` from `src/domain/exchangeMode.ts`) returning a frozen discriminated union (`TestnetEnv | LiveEnv`), paired with `createLogger(options, destination?)` in `src/infrastructure/logging/logger.ts` built on Pino with case-aware `redact` paths. No `dotenv` dependency; Node 24 loads `.env` via `--env-file-if-exists=.env`.

## Architecture Decisions

| Topic | Options | Tradeoff | Decision |
|---|---|---|---|
| Env Loading | `dotenv` vs Node 24 native + pure `parseEnv(rawEnv)` | `dotenv` mutates `process.env` on import and adds a dep. Pure `parseEnv` is deterministic in tests and zero-dep. | **Pure `parseEnv(rawEnv = process.env)`** |
| Output Type | Single bag with optional creds vs Discriminated union `TestnetEnv \| LiveEnv` | Union proves at compile time that `LIVE` has `apiBearerToken`, `binanceApiKey`, `binanceApiSecret` without `!` assertions, and fits `exactOptionalPropertyTypes`. | **Discriminated union (`TestnetEnv \| LiveEnv`)** |
| Numeric Parsing | `z.coerce.number()` vs Explicit trimmed string → finite number | `z.coerce.number()` converts `""` and `"  "` to `0`, silently breaking missing-var detection. Explicit transform maps blank strings to `undefined`. | **Explicit blank-safe numeric schema** |
| Error Safety | Raw `ZodError` vs `EnvConfigError` (`field: message`) | Raw Zod/input formatting can leak secrets in crash logs. Custom error outputs only field names + reasons. | **`EnvConfigError` (secret-free)** |
| Pino Redaction | Lowercase paths only vs Case-aware paths + Binance header | Pino's `fast-redact` is strictly case-sensitive; missing `Authorization` or `X-MBX-APIKEY` leaks live credentials. | **Explicit case-aware `REDACT_PATHS` + `'[REDACTED]'`** |

## Data Flow

```
  rawEnv (Record<string, string | undefined>)
     │
     ▼  src/infrastructure/config/env.ts  ──imports──► src/domain/exchangeMode.ts
  blank-to-undefined + Zod v4 schema + cross-field superRefine
     │
     ├── invalid ──► throw EnvConfigError (field + reason only, zero secret values)
     └── valid   ──► Object.freeze(TestnetEnv | LiveEnv)
                         │
                         ▼  src/infrastructure/logging/logger.ts
                     createLogger({ level }, destination?) ──► Pino + fast-redact('[REDACTED]')
```

## File Changes

| File | Action | Description |
|---|---|---|
| `package.json`, `package-lock.json` | Modify | Add runtime deps `zod` (v4) and `pino` |
| `.env.example` | Create | Safe `TESTNET` template with comments, zero secrets |
| `src/infrastructure/config/env.ts` | Create | `parseEnv`, `EnvConfigError`, `AppEnv`, `TestnetEnv`, `LiveEnv`, `DEFAULT_TESTNET_BASE_URL`, `DEFAULT_LIVE_BASE_URL` |
| `src/infrastructure/config/env.test.ts` | Create | Full TDD suite (defaults, `LIVE` fail-fast, invariants, URL guard, secret-safe errors, `.env.example` parse) |
| `src/infrastructure/logging/logger.ts` | Create | `createLogger`, `REDACTED_PATHS`, `REDACT_CENSOR`, `LOG_LEVELS`, `LogLevel` |
| `src/infrastructure/logging/logger.test.ts` | Create | TDD suite with in-memory stream proving redaction across fields/casing/headers + metadata preservation |

## Interfaces / Contracts

```ts
export interface BaseAppEnv {
  readonly exchangeBaseUrl: string;
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly logLevel: LogLevel;
  readonly httpTimeoutMs: number;
  readonly maxCapitalUsd: number;
  readonly maxPositionUsd: number;
  readonly maxDailyLossPct: number;
}

export interface TestnetEnv extends BaseAppEnv {
  readonly exchangeMode: 'TESTNET';
  readonly apiBearerToken?: string;
  readonly binanceApiKey?: string;
  readonly binanceApiSecret?: string;
}

export interface LiveEnv extends BaseAppEnv {
  readonly exchangeMode: 'LIVE';
  readonly apiBearerToken: string;
  readonly binanceApiKey: string;
  readonly binanceApiSecret: string;
}

export type AppEnv = TestnetEnv | LiveEnv;
```

Safe defaults in `TESTNET`: `maxCapitalUsd: 1000`, `maxPositionUsd: 100`, `maxDailyLossPct: 2`, `host: '127.0.0.1'`, `port: 3001`, `httpTimeoutMs: 3000`, `databaseUrl: 'file:./data/bot.db'`, `logLevel: 'info'`.
URL↔mode guard: HTTPS only; `TESTNET` rejects hosts ending with `api.binance.com` (and `api1-4.binance.com`); `LIVE` rejects `testnet.binance.vision`.

`REDACTED_PATHS` in `logger.ts`:
`apiKey`, `apiSecret`, `authorization`, `token`, `*.apiKey`, `*.apiSecret`, `*.authorization`, `*.token`, `req.headers.authorization`, `req.headers.Authorization`, `req.headers["x-mbx-apikey"]`, `req.headers["X-MBX-APIKEY"]`, `headers.authorization`, `headers.Authorization`, `headers["x-mbx-apikey"]`, `headers["X-MBX-APIKEY"]`.

## Testing Strategy

| Layer | What to Test | Approach |
|---|---|---|
| Unit (TDD) | `parseEnv` defaults, `LIVE` fail-fast (each of 6 vars + weak token + whitespace), risk/timeout/port/URL invariants, secret-free errors, `.env.example` compatibility | Vitest pure unit tests against `parseEnv(rawEnv)` |
| Unit (TDD) | `createLogger` level filtering, top-level/nested/header redaction (both casings), preserved trading metadata | Vitest + `Writable` stream capturing raw JSON lines, asserting `!output.includes(secret)` and parsed JSON fields |

## Migration / Rollout

No migration required. Domain layer (`src/domain/**`) remains untouched and pure.

## Open Questions

None.
