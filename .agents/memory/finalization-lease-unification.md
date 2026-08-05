---
name: Finalization lease timeout unification
description: resolveFinalizationLeaseTimeoutMs() is the single source of truth for the finalization stale-claim TTL; both watchdog and routes.ts must use it.
---

## Rule

The finalization stale-claim timeout must always be read from `resolveFinalizationLeaseTimeoutMs()` in `server/lib/runtime/terminal-outcome/finalization-lease.ts`. Never hardcode a local IIFE or `parseInt(process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS || "600000")` directly — that produced the D-3 defect (routes.ts defaulted to 10 min, watchdog defaulted to 5 min).

**Why:** D-3 defect — routes.ts and finalization-watchdog.ts had inconsistent defaults (600 000ms vs 300 000ms). A session's finalization claim could expire in watchdog after 5 min while routes.ts still believed the TTL was 10 min, causing re-triggering to be skipped.

**How to apply:**
- `resolveFinalizationLeaseTimeoutMs()` defaults to `300_000` (5 min) when env var is absent/invalid/non-positive.
- The `FINALIZATION_STALE_CLAIM_TIMEOUT_MS` env var is the single config knob.
- `refreshFinalizationLease()` (also in finalization-lease.ts) exists but is not yet wired into call sites — it should be called after claim acquisition and at key finalization stages (future work).

## Files

- `server/lib/runtime/terminal-outcome/finalization-lease.ts` — resolver + `refreshFinalizationLease` interface
- `server/lib/runtime/terminal-outcome/finalization-watchdog.ts` — replaced local IIFE
- `server/routes.ts` (~L4487) — replaced local IIFE
