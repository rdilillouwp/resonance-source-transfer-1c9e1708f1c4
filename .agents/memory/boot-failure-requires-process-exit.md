---
name: Boot-time "fail startup" checks must call process.exit(), not throw
description: Read when adding any new production boot-time safety/validation check that is supposed to abort startup.
---

`server/index.ts`'s top-level boot IIFE has no trailing `.catch()`, and the
global `process.on("unhandledRejection", ...)` handler explicitly does NOT
call `process.exit()` (it only logs, by design, to avoid crashing on
transient rejections elsewhere in the app). This means a rejected/thrown
error from deep inside the boot sequence (e.g. from a function called during
route registration, like an admin-seeding routine) does **not** reliably
abort the process — it can be swallowed as an unhandled rejection while the
server limps forward in a partially-initialized state.

**Why:** discovered while implementing a "refuse to boot in production
without X" check. A plain `throw new Error(...)` inside a helper invoked
during `registerRoutes()`/`registerAuthRoutes()` would not exit the process;
only the existing `console.error(...); process.exit(1);` pattern (used
throughout `server/index.ts` for schema-health, migrations, required
secrets, etc.) actually halts startup.

**How to apply:** any new "fail boot in production" check must call
`process.exit(1)` directly (after a clear `console.error`), not just throw.
For unit-testability, spy/mock `process.exit` (e.g.
`vi.spyOn(process, "exit").mockImplementation((code) => { throw new
Error(\`PROCESS_EXIT_${code}\`); })`) so the mocked exit still halts
execution in the test via a thrown error, without killing the test runner.
