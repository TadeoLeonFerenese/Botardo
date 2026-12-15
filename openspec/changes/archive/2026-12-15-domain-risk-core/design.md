# Design: Domain Risk Core

## Technical Approach

Implement zero-dependency, pure fixed-point decimal math (`Decimal = bigint & { __brand: 'Decimal' }`, `SCALE = 100_000_000n` / 8 decimals) and three deterministic spot risk guards (`positionSizing`, `stopLossGuard`, `circuitBreaker`) inside `src/domain/risk/`. Every module obeys hexagonal purity (zero I/O, zero `process.env`, zero external packages) and 100% Vitest coverage across lines, branches, functions, and statements.

## Architecture Decisions

| Topic | Options | Tradeoff | Decision |
|---|---|---|---|
| Exact Math | `decimal.js` vs Zero-dep `bigint` (`1e8`) | `decimal.js` adds runtime dep inside pure domain; Binance spot precision is ≤8 decimals. Native `bigint` is exact, fast, and zero-dep. | **Branded `bigint` (`SCALE = 1e8`)** |
| Rounding Direction | Truncation vs Conservative directional (`floor`/`ceil`) | JS `bigint` `/` truncates toward zero. Using true `floor` for sizing & daily-loss limit and `ceil` for long stop-loss guarantees risk never drifts unfavorably by even 1 satoshi. | **True `floorDiv`/`ceilDiv` helpers** |
| Error Model | Throw everywhere vs Discriminated unions (`ok: true \| false`) | Math domain invariants (malformed string, `/ 0`) throw `DomainMathError`; business risk rejections (`CAPITAL_EXHAUSTED`, `BELOW_MIN_NOTIONAL`) return typed `{ ok: false, reason }` for exhaustive switching. | **Throw on math invariants; union on risk guards** |
| Bot Halt States | Boolean `isHalted` vs Explicit union `BotRiskState` | Boolean hides *why* the bot halted (`HALTED_DAILY_LOSS` vs `HALTED_KILL_SWITCH`). Union enforces explicit handling and prevents auto-resume. | **`'ACTIVE' \| 'HALTED_DAILY_LOSS' \| 'HALTED_KILL_SWITCH'`** |

## Data Flow

```
  Decimal strings ─► parseDecimal() ─► Decimal (bigint 1e8)
                                           │
         ┌─────────────────────────────────┼──────────────────────────────────┐
         ▼                                 ▼                                  ▼
  calculateSpotPositionSize()       evaluateStopLoss()            evaluateCircuitBreaker()
  (clamp + divFloor + floorToStep)  (ceil stopLossPrice + <=)     (floor limit + <= -limit)
         │                                 │                                  │
         ▼                                 ▼                                  ▼
  PositionSizeResult                StopLossResult                 CircuitBreakerDecision
  (ok:true qty/notional | reason)   (ok:true triggered | reason)   (nextState, halted, reason)
```

## File Changes

| File | Action | Description |
|---|---|---|
| `src/domain/risk/decimal.ts` | Create | `Decimal`, `DECIMAL_SCALE`, `DomainMathError`, `parseDecimal`, `formatDecimal`, `add`, `sub`, `mulFloor`, `mulCeil`, `divFloor`, `floorToStep`, `minDecimal` |
| `src/domain/risk/decimal.test.ts` | Create | TDD unit tests (0.1+0.2=0.3, negatives, rounding boundaries, malformed/9-decimal/div-by-zero errors) |
| `src/domain/risk/positionSizing.ts` | Create | `calculateSpotPositionSize`, `PositionSizeInput`, `PositionSizeResult`, `PositionSizeRejectReason` |
| `src/domain/risk/positionSizing.test.ts` | Create | TDD unit tests (clamps, step quantization, capital exhausted, zero qty, below minNotional, invalid inputs) |
| `src/domain/risk/stopLossGuard.ts` | Create | `evaluateStopLoss`, `StopLossInput`, `StopLossResult` |
| `src/domain/risk/stopLossGuard.test.ts` | Create | TDD unit tests (exact trigger, below trigger, above trigger, conservative ceil rounding, invalid inputs) |
| `src/domain/risk/circuitBreaker.ts` | Create | `BOT_RISK_STATES`, `BotRiskState`, `evaluateCircuitBreaker`, `reactivateCircuitBreaker` |
| `src/domain/risk/circuitBreaker.test.ts` | Create | TDD unit tests (active within limit, exact limit halt, stay halted on recovery, kill-switch persistence, manual reactivation) |

## Interfaces / Contracts

Exact division helpers (avoid JS truncation-toward-zero bug on negative numerators):
```ts
function floorDivBigInt(numerator: bigint, denominator: bigint): bigint {
  const q = numerator / denominator;
  const r = numerator % denominator;
  return r < 0n ? q - 1n : q;
}

function ceilDivBigInt(numerator: bigint, denominator: bigint): bigint {
  const q = numerator / denominator;
  const r = numerator % denominator;
  return r > 0n ? q + 1n : q;
}
```

Key exported types:
```ts
export const BOT_RISK_STATES = ['ACTIVE', 'HALTED_DAILY_LOSS', 'HALTED_KILL_SWITCH'] as const;
export type BotRiskState = (typeof BOT_RISK_STATES)[number];
```

## Testing Strategy

| Layer | What to Test | Approach |
|---|---|---|
| Unit (Strict TDD) | All 4 modules (`decimal`, `positionSizing`, `stopLossGuard`, `circuitBreaker`) | Vitest RED → GREEN → TRIANGULATE → REFACTOR; **100% lines/branches/functions/statements** enforced by `vitest.config.ts` |

## Migration / Rollout

No migration required. Pure domain additions inside `src/domain/risk/`.

## Open Questions

None.
