# redacted-logging Specification

## Purpose

Defines structured JSON logging with guaranteed, case-aware redaction of credentials, tokens, and authentication headers.

## Requirements

### Requirement: Structured JSON Logger Factory

The system MUST provide a logger factory accepting log level and an optional output stream destination, emitting structured JSON records filtered by level.

#### Scenario: Log messages respect configured level

- GIVEN a logger created with `level: 'warn'` and an in-memory destination stream
- WHEN `info` and `warn` records are emitted
- THEN only the `warn` JSON record SHALL be written to the stream

### Requirement: Mandatory Secret Redaction

The logger MUST redact sensitive fields (`apiKey`, `apiSecret`, `authorization`, `token` at top-level and 1-level nested paths) and authentication headers (`authorization`, `Authorization`, `x-mbx-apikey`, `X-MBX-APIKEY` under `req.headers` and `headers`) with `'[REDACTED]'`.

#### Scenario: Top-level and nested secrets are censored

- GIVEN a logger emitting a payload containing `apiKey`, `apiSecret`, `authorization`, `token`, and nested `exchange.apiSecret`
- WHEN serialized output is inspected
- THEN NONE of the raw secret values SHALL appear anywhere in the output and each field SHALL equal `'[REDACTED]'`

#### Scenario: Case-sensitive HTTP and Binance headers are censored

- GIVEN a logger emitting `req.headers.authorization`, `req.headers.Authorization`, `headers['x-mbx-apikey']`, and `headers['X-MBX-APIKEY']`
- WHEN serialized output is inspected
- THEN NONE of the raw header values SHALL appear anywhere in the output and each SHALL equal `'[REDACTED]'`

### Requirement: Operational Metadata Preservation

Redaction MUST preserve non-sensitive operational fields required for trading auditability (`mode`, `symbol`, `clientOrderId`, `msg`).

#### Scenario: Trading metadata remains readable alongside redacted secrets

- GIVEN a log entry containing both `apiSecret` and `{ mode: 'TESTNET', symbol: 'BTCUSDT', clientOrderId: 'ord-001' }`
- WHEN serialized output is parsed as JSON
- THEN `apiSecret` SHALL be `'[REDACTED]'` while `mode`, `symbol`, and `clientOrderId` SHALL match their original values
