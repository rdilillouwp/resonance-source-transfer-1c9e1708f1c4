---
name: persistTerminalOutcome storage mock — createAuditLog required
description: Any test that calls persistTerminalOutcome must have createAuditLog on the storage mock or it will crash at runtime after persistTerminalTruthAtomic returns.
---

## Rule
Every `fakeStorage` / inline storage mock object OR `vi.mock("../../server/storage", ...)` factory used in a test that exercises `persistTerminalOutcome` must include `createAuditLog: vi.fn(async () => {})` (or `async () => {}`).

**Why:** Fix 4 (synthesis_terminal_written event) emits `void storage.createAuditLog(...)` immediately after `persistTerminalTruthAtomic` returns. Even though it's fire-and-forget, Node.js still evaluates `storage.createAuditLog` synchronously — if the property is absent, `TypeError: storage.createAuditLog is not a function` is thrown, crashing the test.

**How to apply:** When writing or reviewing any test that imports `persistTerminalOutcome` or constructs a storage mock for it, grep the mock for `createAuditLog` before landing the test. Affected files at time of writing: finalization-claim-gate, assert-pipeline-invariants, block-marker-persist-gate, v1-v2-writer-parity, personal-advisory-fallback, output-contract-gate-repair-routing.
