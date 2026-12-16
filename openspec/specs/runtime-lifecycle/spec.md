# runtime-lifecycle Specification

## Purpose

Defines idempotent graceful shutdown (`src/infrastructure/runtime/lifecycle.ts`) and composition-root startup ordering (`src/main.ts`).

## Requirements

### Requirement: Idempotent Graceful Shutdown on SIGTERM and SIGINT

`registerGracefulShutdown` MUST listen to `SIGTERM` and `SIGINT`, execute `closeServer()` and `closeDatabase()` at most once even if multiple signals arrive concurrently, log shutdown events, and invoke `onExit(0)` on clean shutdown or `onExit(1)` if cleanup throws.

#### Scenario: Repeated SIGTERM signals trigger cleanup exactly once and exit cleanly

- GIVEN `registerGracefulShutdown` registered with mock `closeServer`, `closeDatabase`, and `onExit`
- WHEN `SIGTERM` is triggered twice in rapid succession
- THEN `closeServer` and `closeDatabase` SHALL each be called exactly once and `onExit` SHALL be called once with `0`
