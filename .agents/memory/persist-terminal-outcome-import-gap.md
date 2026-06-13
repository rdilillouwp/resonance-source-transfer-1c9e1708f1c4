---
name: persist-terminal-outcome dynamic import must use relative path
description: Dynamic import of mutation-tracer in persist-terminal-outcome.ts must use a relative path — the @/ alias is not available in the tsx server context at that file's depth.
---

## Rule

In `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts`, any dynamic `await import(...)` of a file within the `server/lib/runtime/` tree must use a **relative path**, not the `@/` alias.

**Why:** The `@/` path alias is configured for Vite's client-side build and for top-level server entry points. It is NOT available inside deep server-side files when running under `tsx` in the Replit environment. The dynamic import silently fails (the `catch {}` block swallows the error), leaving no trace that the import failed — making it an invisible instrumentation gap.

**Correct import:**
```typescript
const { recordMutationTrace, diffSectionHeaders } = await import("../mutation-tracer");
```

**Wrong (fails silently):**
```typescript
const { recordMutationTrace, diffSectionHeaders } = await import("@/lib/runtime/mutation-tracer");
```

**How to apply:** Before adding any dynamic import in `persist-terminal-outcome.ts` or any other file under `server/lib/runtime/terminal-outcome/`, verify the alias resolves by using a relative path. The mutation-tracer.ts is at `server/lib/runtime/mutation-tracer.ts`, so from `terminal-outcome/` the relative path is `../mutation-tracer`.
