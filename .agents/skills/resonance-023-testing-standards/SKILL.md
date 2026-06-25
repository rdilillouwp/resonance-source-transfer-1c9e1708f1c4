---
name: resonance-023-testing-standards
description: Load when writing tests, modifying test infrastructure, or reviewing test coverage adequacy.
---

# RESONANCE Testing Standards

## Purpose
Governs all test writing: regression test requirements, assertion rules, integration test isolation, and golden case standards.

## When To Invoke
- Writing regression tests for a bug fix
- Modifying test infrastructure
- Reviewing whether test coverage is adequate
- Setting up integration test isolation

## When Not To Invoke
- For benchmark operations (see resonance-020)
- For golden case authoring (see resonance-024)

## Required Reading Before Action
- `resonance-engineering-os/08_TESTING_AND_BENCHMARKING_MANUAL.md`
- `.agents/memory/integration-test-cleanup-guard.md`

## Relevant Files To Inspect
- `vitest.config.ts` — main test config
- `vitest.unit.config.ts` — unit tests
- `vitest.integration.config.ts` — integration tests
- `vitest.golden-cases.config.ts` — golden cases
- `vitest.contracts.config.ts` — contract tests
- `tests/` — test files

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | New test files under the task-owned test path |
| SAFE TO MODIFY | Test assertions for changed behavior |
| READ ONLY | Shared test fixtures and test utilities (shared across test suites) |
| REQUIRES HUMAN APPROVAL | Deleting existing tests; disabling a test suite; changing integration test cleanup logic |

## Core Invariants
1. Every bug fix requires a regression test that simulates the old failure mode
2. Do not assert on exact prose strings — assert on behavior
3. Integration test crash-recovery cleanup must filter `AND s.status != 'in_progress'`
4. Mock `research-data-service` in `full-protocol-suite.test.ts` — real HTTP calls cause FK violations
5. Do not special-case known fixture strings in runtime test assertions
6. Use `.includes()` not `.startsWith()` when checking hypothesis line prefixes

## Downstream Consumers
- **CI pipeline** — all tests run before merge
- **Quality gate assessments** — test pass/fail is a required DOD item
- **Regression detection** — test suite is the primary regression signal within a task
- **Integration test DB** — shares a dev database that must be left clean after each test

## Required Search Procedure
```bash
# Run unit tests
npx vitest run --config vitest.unit.config.ts 2>&1 | tail -20

# Run integration tests
npx vitest run --config vitest.integration.config.ts 2>&1 | tail -20

# Type check
npx tsc --noEmit 2>&1 | head -20
```

## Implementation Rules
- Regression test must: (1) simulate old failure, (2) assert new invariant holds, (3) assert no new forbidden behavior
- Prefer `expect(result).toContain(...)` over `expect(result).toBe('exact string...')`
- Integration tests need DB isolation — don't share state between tests
- Mock external services in integration tests

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — UNIT TESTS: npx vitest run --config vitest.unit.config.ts → all pass
Level 3 — INTEGRATION TESTS: npx vitest run --config vitest.integration.config.ts → all pass
Level 4 — NEW REGRESSION TEST: Simulates old failure mode → must pass
Level 5 — GOLDEN CASES: npx vitest run --config vitest.golden-cases.config.ts → no new failures
Level 6 — CONTRACT TESTS: npx vitest run --config vitest.contracts.config.ts → all pass
Level 7 — DOCUMENTATION: Note new test file in completion report
Level 8 — COMPLETION REPORT: List every test file, failure mode simulated, and exit code
```

## Required Documentation Updates
- If new test suite is added, document its vitest config name

## Common Wrong Fixes

❌ **Asserting on exact LLM output strings**
LLM output is stochastic. Asserting `expect(output).toBe('The answer is...')` makes the test brittle. Assert on behavioral invariants: output contains a required section header, output does not contain a forbidden pattern, output has a minimum length.

❌ **Integration test cleanup that touches `in_progress` sessions**
`in_progress` sessions are live. A cleanup query without `AND s.status != 'in_progress'` violates FK constraints on live session data and can corrupt running sessions.

❌ **Deleting failing tests to make CI pass**
A failing test is evidence of a bug. Deleting it removes the evidence without fixing the bug. The test must either be fixed or explicitly marked as a known failure with a documented reason.

❌ **Not mocking `research-data-service` in full-protocol-suite**
Real HTTP calls to external data services from integration tests cause FK violations when the returned data references IDs not in the test database.

❌ **Writing a test that only covers the happy path**
A regression test must simulate the old failure mode. Happy-path-only tests prove the feature works — they don't prove the bug is gone.

## Forbidden Shortcuts
- Do not delete failing tests to make CI pass
- Do not add `// @ts-ignore` to make tests compile

## Completion Checklist
- [ ] Regression test simulates old failure mode
- [ ] Assertions are behavioral (not exact string)
- [ ] Integration cleanup excludes `in_progress` sessions
- [ ] External services mocked in integration tests
- [ ] All tests pass after rebase

## Completion Report Requirements
List every new test file, the failure mode being simulated, and test exit code.
