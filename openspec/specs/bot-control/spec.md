# bot-control Specification

## Purpose

Defines audited kill-switch activation (`triggerKillSwitch`) and manual reactivation (`reactivateBot`) in `src/application/`.

## Requirements

### Requirement: Immediate Audited Kill Switch

`triggerKillSwitch` MUST persist `HALTED_KILL_SWITCH` via `setBotRiskState`, record a `KILL_SWITCH_TRIGGERED` audit event with actor and reason, and emit a `CRITICAL` alert.

#### Scenario: Kill switch halts bot, logs audit event, and notifies CRITICAL

- GIVEN a running bot
- WHEN `triggerKillSwitch({ actor: 'operator', reason: 'Manual stop', nowMs })` is called
- THEN `getBotRiskState()` SHALL equal `'HALTED_KILL_SWITCH'`, an audit event SHALL be appended, and a `CRITICAL` alert SHALL be emitted

### Requirement: Manual Confirmation Required for Reactivation

`reactivateBot` MUST delegate confirmation validation to `reactivateCircuitBreaker`. Blank confirmation MUST fail closed (`ok: false`) without mutating state; non-empty confirmation MUST set `'ACTIVE'`, append `BOT_REACTIVATED` audit event, and emit a `WARN` alert.

#### Scenario: Blank confirmation stays halted and valid confirmation restores ACTIVE

- GIVEN a bot in `'HALTED_DAILY_LOSS'`
- WHEN `reactivateBot` is called with `'   '` vs `'Verified fills and reset risk'`
- THEN blank confirmation SHALL return `{ ok: false }` keeping `'HALTED_DAILY_LOSS'`, and valid confirmation SHALL return `{ ok: true, state: 'ACTIVE' }` with audit event and `WARN` alert
