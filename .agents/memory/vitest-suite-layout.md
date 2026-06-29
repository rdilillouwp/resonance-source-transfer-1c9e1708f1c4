---
name: Vitest suite layout
description: Where runtime unit tests actually live and which config runs them
---

Runtime unit tests live at **repo-root `tests/unit/`**, not under `server/`.

- The pre-deploy gate (`vitest.config.ts`) and `vitest.unit.config.ts` both
  include `tests/unit/**/*.test.ts` (repo-root relative). `vitest.shared.ts`
  holds the shared root/setup (`tests/setup-unit.ts`).
- Other suites: `tests/contracts/`, `tests/telemetry/`, `tests/par-gate/`,
  `tests/synthesis/`, `tests/recovery/`, `tests/integration/`,
  `tests/golden-cases/`, `tests/benchmark/` — each with its own config.
- Imports from a `tests/unit/` file reach runtime code via
  `../../server/lib/runtime/<module>`.
- `server/__tests__/` exists (a few files) but is **orphaned** — not matched by
  any include glob, so the gate never runs it. Do NOT add new tests there.

**Why:** placing a new test under `server/__tests__/runtime/` made vitest report
"No test files found" because it is outside every `include`. Wasted a cycle.

**How to apply:** add new runtime unit tests to `tests/unit/`, import via
`../../server/lib/runtime/...`, and run with
`npx vitest run -c vitest.unit.config.ts tests/unit/<file>.test.ts`.
