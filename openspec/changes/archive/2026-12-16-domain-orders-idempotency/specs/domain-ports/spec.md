# domain-ports Specification

## Purpose

Defines pure hexagonal port interfaces in `src/domain/ports/` decoupling core domain and application logic from exchange, database, signal feed, and alert infrastructure.

## Requirements

### Requirement: Pure Hexagonal Port Contracts

`src/domain/ports/` MUST export `ExchangePort`, `BotRepositoryPort`, `SignalFeedPort`, and `AlertNotifierPort` using only domain types (`Decimal`, `ExchangeMode`, `BotRiskState`, `SpotOrder`, `OrderStatus`), with zero infrastructure or runtime I/O imports.

#### Scenario: BotRepositoryPort enforces persist-before-HTTP idempotency contract

- GIVEN `BotRepositoryPort`
- WHEN inspected by TypeScript
- THEN it MUST expose `recordOrderIntentIfAbsent(order)` returning a discriminated `{ created: true; order } | { created: false; existingOrder }`, `updateOrder`, `getOrderByClientOrderId`, `listOrdersPendingReconciliation`, `getBotRiskState`, `setBotRiskState`, and `appendAuditEvent`

#### Scenario: ExchangePort exposes spot-only operations

- GIVEN `ExchangePort`
- WHEN inspected by TypeScript
- THEN it MUST expose `placeSpotOrder`, `getOrderByClientOrderId`, `cancelOrder`, `getSymbolRules`, and `getAccountBalance` using `Decimal` values and zero futures/leverage parameters
