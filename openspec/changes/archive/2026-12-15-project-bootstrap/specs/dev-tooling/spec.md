# dev-tooling Specification

## Purpose

Defines mandatory, executable quality gates (type checking, linting, formatting, unit testing, coverage) and production compilation readiness for `botardo`.

## Requirements

### Requirement: Strict Type Checking Gate

The project MUST expose a typecheck command that validates all TypeScript source and test files without emitting output, enforcing strict nullability, indexed access safety, exact optional properties, explicit type-only imports, and erasable-only syntax.

#### Scenario: Clean source passes typecheck

- GIVEN all TypeScript files conform to strict compiler rules
- WHEN the typecheck command is executed
- THEN it SHALL exit with code `0` and emit no compiled files

#### Scenario: Unsafe syntax or missing null check fails typecheck

- GIVEN a file uses a non-erasable construct (e.g., `enum`) or indexes an array without narrowing `undefined`
- WHEN the typecheck command is executed
- THEN it SHALL exit with a non-zero code reporting the offending line

### Requirement: Type-Aware Linting Gate

The project MUST expose a lint command backed by full TypeScript type information that fails on unhandled promises, unsafe `any` propagation, and warnings.

#### Scenario: Unawaited promise is rejected

- GIVEN an async function is invoked without `await` or explicit handling
- WHEN the lint command is executed
- THEN it SHALL exit with a non-zero code identifying the floating promise

#### Scenario: Clean code passes with zero warnings

- GIVEN all source and test files obey lint rules
- WHEN the lint command is executed
- THEN it SHALL exit with code `0` and zero warnings

### Requirement: Deterministic Code Formatting Gate

The project MUST expose a format-check command and a format-write command enforcing a single canonical style.

#### Scenario: Unformatted file fails format check

- GIVEN a source file violates formatting rules
- WHEN the format-check command is executed
- THEN it SHALL exit with a non-zero code without modifying the file

### Requirement: Automated Testing and Domain Coverage Gate

The project MUST expose a test runner command and a coverage command that enforces 100% coverage (lines, branches, functions, statements) on `src/domain/**`.

#### Scenario: Domain at 100% coverage passes

- GIVEN all tests pass and every line, branch, function, and statement in `src/domain/**` is exercised
- WHEN the coverage command is executed
- THEN it SHALL exit with code `0`

#### Scenario: Uncovered domain branch fails coverage gate

- GIVEN a branch in `src/domain/**` has no test covering it
- WHEN the coverage command is executed
- THEN it SHALL exit with a non-zero code reporting threshold violation

### Requirement: Pure JavaScript Production Emit

The project MUST provide a dedicated build configuration capable of emitting pure ESM JavaScript (`.js`) from `src/` for 24/7 production execution, without requiring `build` during normal development checks.

#### Scenario: Production config excludes test files

- GIVEN `src/` contains implementation files and `*.test.ts` files
- WHEN production emission is invoked on demand
- THEN emitted output SHALL contain only non-test `.js` modules with valid ESM `.js` relative import specifiers
