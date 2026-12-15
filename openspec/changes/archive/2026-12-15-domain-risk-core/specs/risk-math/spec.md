# risk-math Specification

## Purpose

Defines exact fixed-point decimal arithmetic (`bigint`, scale `1e8`) for `src/domain/risk/`, eliminating IEEE-754 floating-point drift in prices, quantities, notional values, and PnL.

## Requirements

### Requirement: Exact Decimal Parsing and Formatting

`parseDecimal` MUST convert canonical base-10 decimal strings (optional leading `-`, up to 8 fractional digits) into exact scaled `bigint` values without float conversion, and MUST throw on malformed inputs, empty strings, scientific notation, or more than 8 fractional digits. `formatDecimal` MUST format scaled `bigint` values into canonical trimmed decimal strings.

#### Scenario: Exact representation avoids IEEE-754 drift

- GIVEN `'0.1'` and `'0.2'` parsed via `parseDecimal`
- WHEN added and formatted via `formatDecimal`
- THEN the result SHALL equal `'0.3'` exactly

#### Scenario: Malformed or over-precision input is rejected

- GIVEN `''`, `'1e-5'`, `'12.345678901'` (9 decimals), or `'abc'`
- WHEN passed to `parseDecimal`
- THEN it MUST throw a domain validation error

### Requirement: Conservative Fixed-Point Operations

Arithmetic operations (`add`, `sub`, `mulFloor`, `divFloor`, `mulCeil`, `floorToStep`) MUST preserve exact scale, reject division by zero and non-positive step sizes, and apply explicit rounding direction (`floor` toward $-\infty$, `ceil` toward $+\infty$).

#### Scenario: Floor rounding never rounds up sizing quotients

- GIVEN `100` divided by `3` via `divFloor`
- WHEN formatted
- THEN the result SHALL be `'33.33333333'` (never `'33.33333334'`)

#### Scenario: Step quantization floors quantity to exchange lot size

- GIVEN quantity `'0.12349'` and `stepSize` `'0.001'`
- WHEN quantized via `floorToStep`
- THEN the result SHALL be `'0.123'`

#### Scenario: Division by zero or non-positive step throws

- GIVEN divisor `'0'` or `stepSize` `'0'` / `'-0.01'`
- WHEN invoking `divFloor` or `floorToStep`
- THEN it MUST throw a domain error
