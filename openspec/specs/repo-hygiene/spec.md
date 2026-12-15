# repo-hygiene Specification

## Purpose

Defines repository safety boundaries preventing secret/data leakage and mechanically enforcing Hexagonal Architecture purity on `src/domain/**`.

## Requirements

### Requirement: Secret and Runtime Data Exclusion

The repository MUST be initialized under Git and MUST ignore environment secret files, local SQLite databases, runtime data directories, build outputs, and coverage artifacts, while allowing documented template files (`.env.example`).

#### Scenario: Secrets and local databases are untracked

- GIVEN `.env`, `.env.local`, `data/bot.db`, `dist/`, and `coverage/` exist locally
- WHEN Git status is inspected
- THEN none of those paths SHALL appear as untracked or staged files

#### Scenario: Example environment template is trackable

- GIVEN `.env.example` exists in the repository root
- WHEN Git check-ignore is run on `.env.example`
- THEN it SHALL NOT be ignored

### Requirement: Hexagonal Domain Purity Guardrail

The lint gate MUST reject any import of infrastructure, network, database, or secret/environment access inside `src/domain/**`.

#### Scenario: Domain importing infrastructure or I/O fails lint

- GIVEN a file under `src/domain/**` imports `fastify`, `drizzle-orm`, `@libsql/*`, `ws`, `node:fs`, `node:http`, `node:https`, `node:net`, or any module from `src/infrastructure/**` or `src/application/**`
- WHEN the lint command is executed
- THEN it SHALL exit with a non-zero code reporting a restricted import

#### Scenario: Domain reading process.env fails lint

- GIVEN a file under `src/domain/**` accesses `process.env`
- WHEN the lint command is executed
- THEN it SHALL exit with a non-zero code reporting restricted property access

#### Scenario: Domain importing pure domain modules passes lint

- GIVEN a file under `src/domain/**` imports only relative modules within `src/domain/**`
- WHEN the lint command is executed
- THEN it SHALL pass the domain purity rules with zero errors

### Requirement: Hexagonal Directory Skeleton

The repository MUST establish top-level hexagonal directories (`src/domain/`, `src/application/`, `src/infrastructure/`) and declare Node 24 LTS as the minimum supported runtime.

#### Scenario: Engine requirement is explicitly declared

- GIVEN `package.json` and `.nvmrc` exist at repository root
- WHEN inspecting runtime constraints
- THEN `engines.node` MUST require Node `>=24.0.0` and `.nvmrc` MUST pin Node 24
