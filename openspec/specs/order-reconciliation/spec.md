# order-reconciliation Specification

## Purpose

Defines startup and periodic reconciliation (`reconcilePendingOrders`) resolving non-terminal persisted orders against exchange truth.

## Requirements

### Requirement: Chronological Non-Terminal Reconciliation

`reconcilePendingOrders` MUST iterate over `listOrdersPendingReconciliation()` and query `exchange.getOrderByClientOrderId(symbol, clientOrderId)` for each order.

#### Scenario: Missing order on exchange resolves PENDING_SUBMIT / UNKNOWN_OUTCOME to FAILED_BEFORE_EXCHANGE

- GIVEN an order in `'PENDING_SUBMIT'` or `'UNKNOWN_OUTCOME'` and `getOrderByClientOrderId` returns `null`
- WHEN `reconcilePendingOrders` runs
- THEN the order SHALL transition to `'FAILED_BEFORE_EXCHANGE'`, persist via `updateOrder`, and append an audit event

#### Scenario: Exchange snapshot advances order state cleanly

- GIVEN an order in `'UNKNOWN_OUTCOME'` and `getOrderByClientOrderId` returns status `'FILLED'`
- WHEN `reconcilePendingOrders` runs
- THEN the order SHALL transition to `'FILLED'` with `filledQuantity === order.quantity` and persist via `updateOrder`

#### Scenario: Missing order already SUBMITTED/PARTIALLY_FILLED alerts CRITICAL without corrupting state

- GIVEN an order in `'SUBMITTED'` and `getOrderByClientOrderId` returns `null`
- WHEN `reconcilePendingOrders` runs
- THEN it SHALL emit a `CRITICAL` alert, leave the order unmodified, and report it in `unresolved`

#### Scenario: Individual lookup transport failure does not abort remaining orders

- GIVEN two pending orders where the first lookup throws a network error and the second resolves to `'FILLED'`
- WHEN `reconcilePendingOrders` runs
- THEN the first SHALL be reported in `errors` and the second SHALL still be reconciled to `'FILLED'`
