# Tasks: Domain Risk Core

## Phase 1: Exact Fixed-Point Math (`src/domain/risk/decimal.ts`) — Strict TDD

- [x] 1.1 [RED] Create `src/domain/risk/decimal.test.ts` covering `parseDecimal`/`formatDecimal` (`0.1 + 0.2 = 0.3`, negatives, `0`, trailing zeros, errors on `''`, `'1e-5'`, 9-decimal `'12.345678901'`, `'abc'`), `add`, `sub`, `mulFloor`, `mulCeil`, `divFloor` (including negative numerators/denominators and `/ 0` throw), `floorToStep` (positive & non-positive step throw), `minDecimal`; confirm `npx vitest run src/domain/risk/decimal.test.ts` fails
- [x] 1.2 [GREEN] Create `src/domain/risk/decimal.ts` implementing branded `Decimal` (`SCALE = 100_000_000n`), `DomainMathError`, and all exact operations with zero external imports; confirm `decimal.test.ts` passes
- [x] 1.3 [REFACTOR] Verify zero unreachable branches and 100% coverage on `decimal.ts`

## Phase 2: Spot Position Sizing (`src/domain/risk/positionSizing.ts`) — Strict TDD

- [x] 2.1 [RED] Create `src/domain/risk/positionSizing.test.ts` covering: clamping by `maxPositionUsd`, clamping by remaining capital (`maxCapitalUsd - currentExposureUsd`), `stepSize` floor quantization (`quantity='0.0016'`, `notionalUsd='96'`), `CAPITAL_EXHAUSTED`, `BELOW_MIN_NOTIONAL`, `ZERO_QUANTITY`, and `INVALID_INPUT` (non-positive price/limits/step or negative exposure); confirm test fails
- [x] 2.2 [GREEN] Create `src/domain/risk/positionSizing.ts` implementing `calculateSpotPositionSize` using `decimal.ts`; confirm `positionSizing.test.ts` passes
- [x] 2.3 [REFACTOR] Verify clean discriminated return types and 100% coverage on `positionSizing.ts`

## Phase 3: Hard Stop-Loss Guard (`src/domain/risk/stopLossGuard.ts`) — Strict TDD

- [x] 3.1 [RED] Create `src/domain/risk/stopLossGuard.test.ts` covering: exact trigger (`currentPrice === stopLossPrice`), below trigger, above trigger, conservative `ceil` stop-loss price rounding on fractional tick, and `INVALID_INPUT` (`entryPrice <= 0`, `currentPrice <= 0`, `stopLossPct <= 0` or `>= 100`); confirm test fails
- [x] 3.2 [GREEN] Create `src/domain/risk/stopLossGuard.ts` implementing `evaluateStopLoss` using `mulCeil`; confirm `stopLossGuard.test.ts` passes
- [x] 3.3 [REFACTOR] Verify 100% coverage on `stopLossGuard.ts`

## Phase 4: Daily Loss Circuit Breaker (`src/domain/risk/circuitBreaker.ts`) — Strict TDD

- [x] 4.1 [RED] Create `src/domain/risk/circuitBreaker.test.ts` covering: `ACTIVE` within limit stays `ACTIVE`, exact daily loss `<= -lossLimitUsd` transitions to `HALTED_DAILY_LOSS`, `HALTED_DAILY_LOSS` and `HALTED_KILL_SWITCH` stay halted even on positive PnL, invalid limits fail closed, and `reactivateCircuitBreaker` rejects blank confirmation and succeeds on non-empty confirmation; confirm test fails
- [x] 4.2 [GREEN] Create `src/domain/risk/circuitBreaker.ts` implementing `BOT_RISK_STATES`, `evaluateCircuitBreaker`, and `reactivateCircuitBreaker`; confirm `circuitBreaker.test.ts` passes
- [x] 4.3 [REFACTOR] Verify 100% coverage on `circuitBreaker.ts`

## Phase 5: Full Quality Gates

- [x] 5.1 Run `npm run typecheck`, `npx tsc -p tsconfig.build.json --noEmit`, `npm run lint`, `npm run format:check`, and `npm run test:coverage` confirming **100% lines/branches/functions/statements** across `src/domain/**`
