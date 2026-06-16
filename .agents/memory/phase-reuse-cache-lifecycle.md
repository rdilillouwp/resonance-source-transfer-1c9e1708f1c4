---
name: Phase reuse cache TTL and LRU eviction
description: MAX_ENTRIES_PER_SESSION=50 caps per-session entries; CACHE_ENTRY_TTL_MS=4h rejects stale entries on read; evictOldestIfAtCapacity() called before every write
---

## Rule

The phase reuse cache in `server/lib/runtime/phase-reuse-cache.ts` uses two lifecycle mechanisms that MUST both be present:

1. **LRU cap:** `MAX_ENTRIES_PER_SESSION = 50` — before every `recordPhaseResult` write, `evictOldestIfAtCapacity()` is called to keep the per-session entry count bounded.
2. **TTL:** `CACHE_ENTRY_TTL_MS = 4 * 60 * 60 * 1000` (4 hours) — on every `getCachedPhaseResult` read, entries older than 4h are rejected and not returned.

**Why:** Without LRU eviction, long-running benchmark sessions (which process 45+ sessions with many phases each) accumulate unlimited Map entries, causing OOM. Without TTL, stale cache entries from a previous benchmark run can be returned for a new run with different inputs if the hash collides (pathological but possible over thousands of sessions).

**How to apply:**
- When adding new cache storage Maps to the runtime, always add both an LRU cap and a TTL read-rejection guard.
- `evictOldestIfAtCapacity()` must be called BEFORE the write (not after), so the cap is enforced before the new entry is inserted.
- The TTL check must be on every read (not a background sweep) so expired entries are never served even if the sweep hasn't run.
- Do NOT raise `MAX_ENTRIES_PER_SESSION` above 50 without memory-profiling a 45-session benchmark run first.
