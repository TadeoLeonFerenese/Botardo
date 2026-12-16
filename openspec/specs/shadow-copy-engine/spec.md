# shadow-copy-engine Specification

## Purpose

Defines the pure, deterministic Paper Trading / Shadow Copy domain engine (`src/domain/copy/shadowCopyEngine.ts`) using exact `Decimal` arithmetic with conservative rounding and spot-only balance invariants.

## Requirements

### Requirement: Fail-Closed Shadow Portfolio Initialization

`createShadowPortfolio` MUST validate that `initialQuoteBalanceUsd > 0`, `0 <= feeBps < 10000`, `0 <= slippageBps < 10000`, and `quoteAsset` (default `'USDT'`) is non-empty. Invalid configurations MUST return `{ ok: false, reason: 'INVALID_CONFIG' }`. Valid configurations MUST return a frozen initial `ShadowPortfolioState` with empty `positions`, empty `fills`, `realizedPnlUsd = 0`, `totalFeesPaidUsd = 0`, and `tradeCount = 0`.

#### Scenario: Invalid config fails closed and valid config initializes frozen portfolio

- GIVEN a config with `initialQuoteBalanceUsd <= 0` or negative `feeBps` vs a valid config (`10000` USDT, `10` bps fee, `5` bps slippage)
- WHEN `createShadowPortfolio` is called
- THEN invalid configs SHALL return `{ ok: false, reason: 'INVALID_CONFIG' }` and the valid config SHALL return `{ ok: true, state }` with `quoteBalanceUsd === 10000` and `tradeCount === 0`

### Requirement: Conservative Slippage, Fee Accounting, and Spot-Only Fill Simulation

`simulateSpotFill` MUST apply adverse slippage (`BUY` price rounded up via `mulCeil`, `SELL` price rounded down via `mulFloor`), reject `LIMIT` orders when `limitPrice` does not cross the slipped execution price (`LIMIT_PRICE_NOT_MET`), reject `BUY` orders exceeding available `quoteBalanceUsd` (`INSUFFICIENT_QUOTE_BALANCE`), reject `SELL` orders exceeding open position quantity (`INSUFFICIENT_BASE_BALANCE` — no shorting), compute fees via `mulCeil`, update weighted-average entry price on buys, clear closed positions when quantity reaches `0`, and maintain the accounting invariant `realizedPnlUsd` inclusive of fees paid.

#### Scenario: BUY and SELL round-trip applies adverse slippage, fees, and exact realized PnL

- GIVEN a shadow portfolio with `1000` USDT, `10` bps fee (`0.1%`), and `5` bps slippage (`0.05%`)
- WHEN `simulateSpotFill` executes a `MARKET BUY` of `1` BTCUSDT at reference `100` followed by a `MARKET SELL` of `1` BTCUSDT at reference `110`
- THEN BUY SHALL execute at `100.05`, charge `0.10005` fee, deduct `100.15005` USDT, and SELL SHALL execute at `109.945`, charge `0.109945` fee, close the position completely, and yield exact `realizedPnlUsd === 9.685005`

#### Scenario: Spot-only guards reject insufficient quote balance, short selling, and unmet limit prices

- GIVEN a shadow portfolio with `100` USDT and no open BTCUSDT position
- WHEN `simulateSpotFill` receives a `BUY` costing `> 100` USDT, a `SELL` for `1` BTCUSDT, or a `LIMIT BUY` with `limitPrice` below slipped execution price
- THEN each SHALL return `{ ok: false, reason }` with `'INSUFFICIENT_QUOTE_BALANCE'`, `'INSUFFICIENT_BASE_BALANCE'`, and `'LIMIT_PRICE_NOT_MET'` respectively without mutating prior state

### Requirement: Fail-Closed Mark-to-Market Equity Calculation

`calculateShadowEquity` MUST compute `positionsValueUsd`, `unrealizedPnlUsd`, and `totalEquityUsd = quoteBalanceUsd + positionsValueUsd` across all open positions. If any open position lacks a strictly positive mark price in `markPrices`, it MUST fail closed with `{ ok: false, reason: 'MISSING_MARK_PRICE', symbol }`.

#### Scenario: Mark-to-market equity computes unrealized PnL and fails closed on missing mark price

- GIVEN a portfolio holding `1` BTCUSDT bought at `100.05` with `899.84995` USDT remaining
- WHEN `calculateShadowEquity` is called with `{ BTCUSDT: 110 }` vs `{}`
- THEN `{ BTCUSDT: 110 }` SHALL return `{ ok: true, positionsValueUsd: 110, unrealizedPnlUsd: 9.95, totalEquityUsd: 1009.84995 }` and `{}` SHALL return `{ ok: false, reason: 'MISSING_MARK_PRICE', symbol: 'BTCUSDT' }`
