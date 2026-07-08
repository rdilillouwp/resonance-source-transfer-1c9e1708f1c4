---
name: vi.mock cannot intercept a raw require() call
description: Why vi.mock/vi.doMock fail to stub a lazy require() inside a TS source file under vitest, and the extraction workaround for testing the guarded branch.
---

## The gap

Some guard/feature-flag checks in this codebase use a lazy, in-function
`require("./relative/path")` (not a static `import`) so the check can be
soft-disabled if the module fails to load. Under vitest, that literal
`require()` call is NOT routed through vite-node's SSR module graph — esbuild
transpiles the surrounding file but does not rewrite bare `require()` calls,
so it falls through to a raw Node module resolution that can't find a
relative `.ts` path (no `.ts` extension in Node's default resolution list).
This makes the call throw "Cannot find module" every time under vitest, even
though it works fine under tsx/production.

**Why this matters:** `vi.mock(...)` / `vi.doMock(...)` (including with
`vi.resetModules()` + dynamic re-import) do NOT intercept this call. They
patch import machinery, not a raw runtime `require()` reference. Confirmed by
direct testing — the mock is silently ignored and the same
"Cannot find module" error fires regardless of any `vi.mock` setup.

## The workaround

Do not try to fix the `require()`/flag-detection mechanism itself just to
make a test pass — doing so can have unacceptably wide blast radius (e.g.
converting the lazy `require()` to `await import()` fixed testability but
silently re-activated a normally-inert guard for ALL vitest runs, breaking
an unrelated, unowned test suite that depended on the guard staying inert
under test).

Instead: extract the logic that lives *inside* the guarded branch (the part
you actually need to test) into its own private method on the class. Call
that private method directly in tests (e.g. `(storage as any).someMethod(...)`)
to exercise the exact behavior, bypassing the untestable `require()`-gated
entry point entirely. This is a pure, behavior-preserving refactor — the
guard's activation logic is untouched, but the guarded logic itself becomes
directly testable.

**How to apply:** whenever a bug fix lives inside a branch gated by a
`require()`-based feature flag that won't activate under vitest, extract the
fix into a small dedicated private method and test that method directly
rather than trying to force the outer guard to fire in tests.
