---
name: resonance-030-performance-safety
description: Load when evaluating performance changes, memory safety, or anything that could affect server resource consumption under load.
---

# RESONANCE Performance Safety

## Purpose
Governs performance and memory safety: cache sizing, concurrency limits, timeout management, and resource consumption patterns.

## When To Invoke
- Adding new in-memory caches
- Modifying concurrency limits
- Adding new polling loops or background tasks
- Reviewing memory consumption patterns

## When Not To Invoke
- For pure logic changes with no performance impact
- For frontend-only performance changes (separate concern)

## Required Reading Before Action
- `.agents/memory/exhaustive-audit-fixes.md` — unbounded cache patterns
- `threat_model.md` — Denial of Service threat category

## Relevant Files To Inspect
- `server/lib/runtime/concurrency-throttle.ts` — session concurrency limiting
- `server/lib/runtime/` — phase reuse cache implementation
- IP lookup cache, research-data-service cache — known unbounded cache issues fixed

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | New cache modules, concurrency throttle modifications |
| SAFE TO MODIFY | Cache size constants, TTL values |
| READ ONLY | `server/lib/runtime/concurrency-throttle.ts` (modify only when concurrency task explicitly in scope) |
| REQUIRES HUMAN APPROVAL | Changing session concurrency limits; changing phase reuse cache `MAX_ENTRIES_PER_SESSION`; adding background polling loops |

## Core Invariants
1. Every module-level `Map` used as a cache MUST have a maximum size cap and/or TTL eviction
2. Phase reuse cache: `MAX_ENTRIES_PER_SESSION=50`, `CACHE_ENTRY_TTL_MS=4h`, LRU eviction before every write
3. `setTimeout` in `Promise.race` must be cleared via `.finally(() => clearTimeout(timerId))`
4. `RegExp` global flag sharing `lastIndex`: create fresh `new RegExp(pattern.source, pattern.flags)` per call — do not share global-flagged RegExp across calls
5. Float comparison for currency forbidden — use `Math.round(parseFloat(x) * 100)`
6. Rate limiting required on public and auth-adjacent endpoints

## Downstream Consumers
- **Server stability** — unbounded caches cause OOM on long-running processes
- **Session throughput** — concurrency limits affect how many sessions can run simultaneously
- **Timer accuracy** — setTimeout leaks degrade timer accuracy over time
- **RegExp correctness** — shared global RegExp `lastIndex` state corrupts match results
- **Currency precision** — float comparison causes incorrect billing at edge amounts
- **DoS surface** — unrate-limited public endpoints are exploitable

## Required Search Procedure
```bash
# Find potentially unbounded caches
grep -rn "new Map\(\)" server/lib/ | head -20

# Find setTimeout in Promise.race without clear
grep -rn "Promise\.race\|setTimeout" server/lib/runtime/ | head -20

# Find global RegExp sharing
grep -rn "new RegExp.*'g'\|\/.*\/g" server/lib/runtime/ | head -10

# Find float currency comparison
grep -rn "parseFloat.*===\|parseFloat.*==\|=== parseFloat" server/ | head -10
```

## Implementation Rules
- Add `cachePut()` helper that evicts before inserting for any new cache Map
- Clear all timers via `.finally()` in `Promise.race` patterns
- Never share a global-flagged `RegExp` across calls — create per-call
- Use integer arithmetic for currency (cents, not dollars)

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Cache unit tests → confirm eviction behavior
Level 3 — INTEGRATION TESTS: Load test scenario (if performance-sensitive path changed)
Level 4 — REGRESSION TESTS: Test cache does not grow unbounded; test timer cleared
Level 5 — N/A
Level 6 — BENCHMARKS AFFECTED: Note if concurrency limit changes affect benchmark collection
Level 7 — DOCUMENTATION: Document new cache name, eviction policy, max size
Level 8 — COMPLETION REPORT: Document all new caches and their eviction policies
```

## Required Documentation Updates
- Document any new cache: name, eviction policy, maximum size in completion report

## Common Wrong Fixes

❌ **New `Map()` without eviction (OOM on long-running process)**
Module-level Maps accumulate entries indefinitely without eviction. Under unique-session load, this causes OOM errors that crash the server. Every cache Map needs a size cap.

❌ **`setTimeout` leak in `Promise.race`**
When `Promise.race` resolves on the non-timer branch, the `setTimeout` callback continues accumulating in the event loop. Use `.finally(() => clearTimeout(timerId))` on every `Promise.race` with a timer.

❌ **Global RegExp `lastIndex` contamination**
A global-flagged RegExp instance has mutable `lastIndex` state. Sharing it across calls means the second call starts matching from where the first left off — producing incorrect results. Create a fresh `new RegExp` per call.

❌ **Float currency comparison**
`0.1 + 0.2 === 0.3` is false in JavaScript. Credit balance comparisons using floats can fail at edge amounts (e.g., $9.999... vs $10.00). Use integer cents arithmetic.

❌ **Removing rate limiting "to improve latency"**
Rate limiting is a DoS defense. Removing it for performance is trading security for latency. Add caching or optimized handlers instead.

## Forbidden Shortcuts
- Do not add a cache without a size cap
- Do not use `==` or `===` for float currency comparison

## Completion Checklist
- [ ] All new Maps have size cap and/or TTL
- [ ] All `Promise.race` timers cleared via `.finally()`
- [ ] No shared global-flagged RegExp
- [ ] Currency uses integer math

## Completion Report Requirements
Document any new caches added, their eviction policy, and their maximum size.
