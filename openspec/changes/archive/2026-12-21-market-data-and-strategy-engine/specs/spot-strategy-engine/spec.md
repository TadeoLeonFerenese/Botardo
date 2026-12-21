# spot-strategy-engine Specification

## Purpose

Defines pure exact-`Decimal` technical indicators (`src/domain/strategy/indicators.ts`) and the closed-candle Spot trading strategy (`src/domain/strategy/spotStrategy.ts`).

## Requirements

### Requirement: Exact Decimal Technical Indicators (EMA, RSI, ATR)

`calculateEmaSeries`, `calculateRsi`, and `calculateAtr` MUST operate solely on branded `Decimal` values with zero external dependencies and fail closed on invalid periods, insufficient data, or non-positive/inverted candle ranges (`high < low` or `low <= 0`).

#### Scenario: Indicators compute deterministic EMA, RSI, and ATR and fail closed on invalid inputs

- GIVEN valid price/candle series vs insufficient history or invalid period (`0`)
- WHEN `calculateEmaSeries`, `calculateRsi`, and `calculateAtr` are called
- THEN valid series SHALL return deterministic `Decimal` results (including `RSI = 100` on all-gain series and `RSI = 50` on flat series), and invalid/short inputs SHALL return `{ ok: false, reason }`

### Requirement: Closed-Candle Spot Strategy With ATR Stop-Loss

`evaluateSpotStrategy` MUST filter to closed candles (`isClosed === true`), validate strictly increasing `closeTimeMs`, and fail closed (`HOLD`) on invalid config, invalid candles, or insufficient closed history. When flat (`hasOpenPosition === false`), it MUST emit `BUY` only when `fastEma > slowEma`, `lastClose > fastEma`, and `rsiBuyMin <= rsi <= rsiBuyMax`, returning a clamped ATR-based `suggestedStopLossPct`. When in position (`hasOpenPosition === true`), it MUST emit `SELL` on `fastEma < slowEma` (`BEARISH_EMA_CROSSOVER`) or `rsi >= rsiOverboughtExit` (`RSI_OVERBOUGHT_EXIT`).

#### Scenario: Bullish closed candles emit BUY with clamped ATR stop-loss and bearish crossover emits SELL

- GIVEN a rising closed-candle series with `fastEma > slowEma` and RSI inside `[50, 70]` followed by a falling series with `fastEma < slowEma`
- WHEN `evaluateSpotStrategy` is called flat vs holding an open position
- THEN flat bullish candles SHALL return `{ action: 'BUY', reason: 'BULLISH_EMA_MOMENTUM' }` with `suggestedStopLossPct` clamped to `[minStopLossPct, maxStopLossPct]`, and bearish candles while in position SHALL return `{ action: 'SELL', reason: 'BEARISH_EMA_CROSSOVER' }`

#### Scenario: Unclosed candles are ignored and insufficient closed candles hold safely

- GIVEN a candle array containing unclosed candles (`isClosed: false`) leaving fewer closed candles than required
- WHEN `evaluateSpotStrategy` runs
- THEN it SHALL return `{ action: 'HOLD', reason: 'INSUFFICIENT_CLOSED_CANDLES' }`
