# env-config Specification

## Purpose

Defines fail-closed startup environment parsing, risk ceiling validation, and environment template hygiene for `botardo`.

## Requirements

### Requirement: Safe Default Mode (`TESTNET`)

When `EXCHANGE_MODE` is omitted or empty, configuration parsing MUST default to `TESTNET`, base URL `https://testnet.binance.vision`, bind host `127.0.0.1`, port `3001`, HTTP timeout `3000` ms, SQLite URL `file:./data/bot.db`, log level `info`, and conservative positive risk ceilings. Any non-empty unrecognized `EXCHANGE_MODE` MUST fail fast.

#### Scenario: Empty environment resolves safe TESTNET defaults

- GIVEN an empty environment input `{}`
- WHEN environment configuration is parsed
- THEN `exchangeMode` SHALL be `'TESTNET'`, `exchangeBaseUrl` SHALL be `'https://testnet.binance.vision'`, `host` SHALL be `'127.0.0.1'`, and `httpTimeoutMs` SHALL be `3000`

#### Scenario: Invalid or lowercase EXCHANGE_MODE fails fast

- GIVEN `EXCHANGE_MODE` is `'live'`, `'PROD'`, or `'FUTURES'`
- WHEN environment configuration is parsed
- THEN parsing MUST throw a configuration error naming `EXCHANGE_MODE`

### Requirement: Fail-Closed `LIVE` Activation

When `EXCHANGE_MODE` is `'LIVE'`, parsing MUST require `MAX_CAPITAL_USD`, `MAX_POSITION_USD`, `MAX_DAILY_LOSS_PCT`, `API_BEARER_TOKEN` (minimum 32 characters), `BINANCE_API_KEY`, and `BINANCE_API_SECRET`, and default `exchangeBaseUrl` to `'https://api.binance.com'`.

#### Scenario: Valid LIVE configuration succeeds

- GIVEN `EXCHANGE_MODE='LIVE'` and valid values for all 6 required variables
- WHEN environment configuration is parsed
- THEN parsing SHALL return a typed `LIVE` config with `exchangeBaseUrl='https://api.binance.com'` and all credentials populated

#### Scenario: Missing any required LIVE variable or weak bearer token fails fast

- GIVEN `EXCHANGE_MODE='LIVE'` with any of the 6 required variables missing, whitespace-only, or `API_BEARER_TOKEN` shorter than 32 characters
- WHEN environment configuration is parsed
- THEN parsing MUST throw a configuration error naming each offending variable

### Requirement: Risk Ceiling and Transport Invariants

In BOTH `TESTNET` and `LIVE` modes, parsing MUST enforce: `MAX_CAPITAL_USD > 0`, `0 < MAX_POSITION_USD <= MAX_CAPITAL_USD`, `0 < MAX_DAILY_LOSS_PCT <= 100`, `500 <= HTTP_TIMEOUT_MS <= 3000`, `1 <= PORT <= 65535`, and HTTPS-only `EXCHANGE_BASE_URL` without cross-environment mismatch (`TESTNET` MUST NOT target `api.binance.com`; `LIVE` MUST NOT target `testnet.binance.vision`).

#### Scenario: Position ceiling exceeding capital fails fast

- GIVEN `MAX_CAPITAL_USD='500'` and `MAX_POSITION_USD='600'`
- WHEN environment configuration is parsed
- THEN parsing MUST throw a configuration error identifying `MAX_POSITION_USD`

#### Scenario: Cross-environment base URL or timeout above 3000ms fails fast

- GIVEN `EXCHANGE_MODE='TESTNET'` with `EXCHANGE_BASE_URL='https://api.binance.com'`, OR `HTTP_TIMEOUT_MS='5000'`
- WHEN environment configuration is parsed
- THEN parsing MUST throw a configuration error

### Requirement: Secret-Safe Startup Errors

Configuration validation errors MUST NOT include raw values of `API_BEARER_TOKEN`, `BINANCE_API_KEY`, or `BINANCE_API_SECRET` in error messages or structured error details.

#### Scenario: Failing LIVE validation never echoes secret values

- GIVEN `EXCHANGE_MODE='LIVE'` with a short `API_BEARER_TOKEN='short-secret-123'` and missing `MAX_CAPITAL_USD`
- WHEN environment configuration fails
- THEN the thrown error message SHALL name `API_BEARER_TOKEN` and `MAX_CAPITAL_USD` and MUST NOT contain `'short-secret-123'`

### Requirement: Documented Safe Environment Template

The repository root MUST contain `.env.example` documenting all supported variables with `EXCHANGE_MODE=TESTNET` and zero real credentials.

#### Scenario: Example file uses safe defaults

- GIVEN `.env.example` at repository root
- WHEN inspected and parsed as environment input
- THEN it SHALL default to `TESTNET`, contain no real API secrets, and pass `parseEnv` without error
