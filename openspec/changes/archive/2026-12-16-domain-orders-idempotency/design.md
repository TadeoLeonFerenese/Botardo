# Design: Domain Orders, Idempotency & Hexagonal Ports

## Technical Approach

Implement pure, zero-dependency order idempotency (`clientOrderId.ts`), a fail-closed spot order state machine with crash-recovery reconciliation (`orderStateMachine.ts`), and 4 hexagonal port contracts (`src/domain/ports/`). All domain modules reuse `ExchangeMode`, `Decimal`, and `BotRiskState`, stay 100% pure under ESLint, and meet 100% Vitest coverage.

## Architecture Decisions

| Topic | Options | Tradeoff | Decision |
|---|---|---|---|
| `clientOrderId` Hashing | `HashPort` (`node:crypto`) vs Pure dual FNV-1a 64-bit (`bigint`) | `node:crypto` is forbidden in `src/domain`; a port adds indirection for a non-cryptographic idempotency key. Dual 64-bit FNV-1a (96 bits = 24 hex) is pure, deterministic, zero-dep, and fits 30 chars (`<= 36` Binance limit). | **Pure dual FNV-1a (`bot_<t\|l>_<24hex>`)** |
| Canonical Input Framing | Delimiter (`\|`) vs Length-prefixed (`len:val`) | Delimiters can collide (`a\|bc` vs `ab\|c`). Length-prefixing eliminates ambiguity cleanly. | **Length-prefixed canonical string** |
| State Transitions | Ad-hoc `if` chains vs Declarative `ALLOWED_TRANSITIONS` table | Table makes legal/terminal transitions auditable at a glance and guarantees zero dead branches. | **Declarative transition table + `Object.freeze`** |
| Hexagonal Ports | Single `ports.ts` vs 4 cohesive files (`*Port.ts`) | 4 files mirror `AGENT.md` (`ExchangePort`, `BotRepositoryPort`, `SignalFeedPort`, `AlertNotifierPort`) and keep adapter imports minimal. | **4 pure interface files in `src/domain/ports/`** |

## Order Lifecycle Flow

```
  createSpotOrderIntent()
          │
          ▼
    PENDING_SUBMIT ──(timeout/crash)──► UNKNOWN_OUTCOME ──(reconcile)──► SUBMITTED / PARTIALLY_FILLED /
          │                                                              FILLED / CANCELED / REJECTED /
          ├──(exchange ack)──► SUBMITTED ──► PARTIALLY_FILLED ──► FILLED EXPIRED / FAILED_BEFORE_EXCHANGE
          ├──(sync reject)───► REJECTED         │   (loop: monotonic)
          └──(pre-send fail)─► FAILED_BEFORE_EXCHANGE
                                                └──► CANCELED / EXPIRED

  Terminal (immutable): FILLED | CANCELED | REJECTED | EXPIRED | FAILED_BEFORE_EXCHANGE
```

## File Changes

| File | Action | Description |
|---|---|---|
| `src/domain/orders/clientOrderId.ts` + `.test.ts` | Create | `generateClientOrderId`, `isValidClientOrderId`, `CLIENT_ORDER_ID_MAX_LENGTH` |
| `src/domain/orders/orderStateMachine.ts` + `.test.ts` | Create | `ORDER_SIDES`, `ORDER_TYPES`, `ORDER_STATUSES`, `TERMINAL_ORDER_STATUSES`, `isTerminalOrderStatus`, `createSpotOrderIntent`, `transitionOrderState` |
| `src/domain/ports/exchangePort.ts` | Create | Spot-only `ExchangePort` (`placeSpotOrder`, `getOrderByClientOrderId`, `cancelOrder`, `getSymbolRules`, `getAccountBalance`) |
| `src/domain/ports/botRepositoryPort.ts` | Create | `BotRepositoryPort` (`recordOrderIntentIfAbsent`, `updateOrder`, `getOrderByClientOrderId`, `listOrdersPendingReconciliation`, `getBotRiskState`, `setBotRiskState`, `appendAuditEvent`) |
| `src/domain/ports/signalFeedPort.ts` | Create | `SignalFeedPort`, `TradeSignal` |
| `src/domain/ports/alertNotifierPort.ts` | Create | `AlertNotifierPort`, `AlertEvent`, `AlertSeverity` |

## Interfaces / Contracts

```ts
export const ORDER_SIDES = ['BUY', 'SELL'] as const;
export type OrderSide = (typeof ORDER_SIDES)[number];

export const ORDER_TYPES = ['MARKET', 'LIMIT'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_STATUSES = [
  'PENDING_SUBMIT',
  'UNKNOWN_OUTCOME',
  'SUBMITTED',
  'PARTIALLY_FILLED',
  'FILLED',
  'CANCELED',
  'REJECTED',
  'EXPIRED',
  'FAILED_BEFORE_EXCHANGE',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface SpotOrder {
  readonly clientOrderId: string;
  readonly mode: ExchangeMode;
  readonly symbol: string;
  readonly side: OrderSide;
  readonly orderType: OrderType;
  readonly quantity: Decimal;
  readonly filledQuantity: Decimal;
  readonly limitPrice?: Decimal;
  readonly exchangeOrderId?: string;
  readonly status: OrderStatus;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}
```

`TransitionOrderInput`:
- `nextStatus: OrderStatus`
- `updatedAtMs: number`
- `exchangeOrderId?: string` (required when transitioning to `SUBMITTED` if order has no `exchangeOrderId` yet)
- `filledQuantity?: Decimal` (required for `PARTIALLY_FILLED`, must satisfy `0 < filledQuantity < order.quantity` and `> order.filledQuantity`; auto-set to `order.quantity` on `FILLED`)

## Testing Strategy

| Layer | What to Test | Approach |
|---|---|---|
| Unit (Strict TDD) | `clientOrderId.ts` (determinism, mode prefix, collision/field sensitivity, blank inputs, Binance regex) and `orderStateMachine.ts` (intent validation, legal transitions, `UNKNOWN_OUTCOME` reconciliation, terminal immutability, monotonic fill quantities) | Vitest RED → GREEN → TRIANGULATE → REFACTOR; **100% coverage** enforced on `src/domain/**/*.ts` |
| Typecheck | All 4 port interfaces in `src/domain/ports/` | `npm run typecheck` + `npm run lint` (domain purity verified) |

## Migration / Rollout

No migration required. Pure domain additions.

## Open Questions

None.
