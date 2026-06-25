---
name: resonance-053-rate-limiting-retry
description: Load when modifying retry manager behavior, concurrency throttle, 429 handling, or provider rate-limit recovery.
---

# RESONANCE Rate Limiting, Retry Manager, and Concurrency Throttle

## Purpose
Governs all changes to provider retry behavior, 429 recovery, concurrency limits, and the interaction between retry policy and Anthropic failover.

## When To Invoke
- Modifying `retry-manager.ts` or `concurrency-throttle.ts`
- Changing how 429 (rate limit) responses are handled
- Changing retry delays, backoff strategies, or max-retry counts
- Adding or changing provider-specific retry behavior
- Investigating session stalls caused by rate-limit saturation

## When Not To Invoke
- For provider parameter changes unrelated to retry behavior (see resonance-011)
- For BYOK changes that don't involve retry (see resonance-052)

## Required Reading Before Action
- `.agents/memory/anthropic-failover-policy.md` — retry exhaustion is one trigger path that must NOT fall through to Anthropic
- `.agents/memory/t2a-concurrency-constraint.md` — concurrency saturation caused all sessions to fail at queue depth 15
- `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md` — provider philosophy

## Relevant Files To Inspect
- `server/lib/runtime/retry-manager.ts` — manages retry loops, backoff, and failover decisions
- `server/lib/runtime/concurrency-throttle.ts` — limits simultaneous provider calls to prevent queue saturation

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/retry-manager.ts`, `server/lib/runtime/concurrency-throttle.ts` |
| SAFE TO MODIFY | Retry delay values, backoff multipliers, max retry counts (with review) |
| READ ONLY | Provider files in `server/lib/runtime/providers/` |
| REQUIRES HUMAN APPROVAL | Any change to when Anthropic failover is triggered from retry manager; any change to concurrency limit that could affect queue throughput under load |

## Core Invariants
1. Transient OpenAI errors (timeout, 5xx, network, 429) must NOT trigger Anthropic failover — only credits-exhausted or BYOK-Anthropic
2. Retry manager must have a maximum retry count — no infinite loops
3. Backoff must be capped — unbounded backoff can cause sessions to stall indefinitely
4. Concurrency throttle must have a hard maximum — see `t2a-concurrency-constraint.md` for why unbounded concurrency causes total failure
5. 429 responses must be retried with exponential backoff before any escalation decision
6. Retry exhaustion on OpenAI must produce a hard error, not a silent fallback to a different provider

## Downstream Consumers
- **Session success rate** — retry behavior directly determines whether provider failures are transient or session-fatal
- **Anthropic failover** — retry manager is one of the two choke-points for Anthropic activation
- **Session latency** — backoff strategy sets the floor for session completion time
- **Benchmark collection** — concurrency throttle limits parallel session count in benchmarks
- **Queue saturation detection** — concurrency throttle prevents the total failure mode seen in T2A at concurrency=15

## Required Search Procedure
```bash
# Confirm retry manager exists
ls server/lib/runtime/retry-manager.ts server/lib/runtime/concurrency-throttle.ts

# Confirm Anthropic failover not triggered on transient errors
grep -rn "anthropic\|failover\|BYOK" server/lib/runtime/retry-manager.ts | head -20

# Confirm max retry count is bounded
grep -rn "maxRetries\|MAX_RETRIES\|maxAttempts\|MAX_ATTEMPTS" server/lib/runtime/retry-manager.ts | head -10

# Confirm concurrency limit is set
grep -rn "maxConcurrent\|MAX_CONCURRENT\|semaphore\|throttle" server/lib/runtime/concurrency-throttle.ts | head -10
```

## Implementation Rules
- Anthropic is not a retry destination — it is a failover destination triggered only by exhausted credits or BYOK
- Any change to retry behavior must be accompanied by a latency impact estimate
- Backoff must have a ceiling — `Math.min(delay, MAX_BACKOFF_MS)` pattern required
- Concurrency limit changes require load testing reasoning; do not increase without explicit justification

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Retry manager unit tests → all pass
Level 3 — INTEGRATION TESTS: Session with simulated 429 → retries and succeeds
Level 4 — REGRESSION TESTS: Verify Anthropic not triggered by transient OpenAI error; verify max retry bounded
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: Concurrency changes affect benchmark collection throughput
Level 7 — DOCUMENTATION: Update this skill if new retry strategy added
Level 8 — COMPLETION REPORT: Document retry count changes, backoff changes, and failover impact
```

## Common Wrong Fixes

❌ **Adding Anthropic as a retry destination for 429s**
429 from OpenAI is a rate limit — not an indication that Anthropic should be used. Anthropic is not a backup for OpenAI rate limits; it is reserved for credits exhaustion and BYOK.

❌ **Removing the concurrency cap**
T2A benchmark demonstrated that concurrency=15 saturated the 8-slot queue, causing all sessions to fail. The concurrency cap exists because unconstrained parallelism causes queue-level failure, not just slowdown.

❌ **Unbounded backoff**
A retry with uncapped backoff can turn a transient 429 into a session that stalls for hours. Always cap backoff with `Math.min(delay, MAX_BACKOFF_MS)`.

❌ **Retry exhaustion falling through to advisory**
Retry exhaustion is a hard failure. It must produce a clear error, not silently downgrade to advisory. The quality gate must still run on any content produced before the exhaustion.

## Forbidden Shortcuts
- Do not route 429 errors to Anthropic
- Do not remove the concurrency ceiling without explicit load-testing justification

## Completion Checklist
- [ ] Anthropic not triggered by transient OpenAI errors
- [ ] Max retry count bounded
- [ ] Backoff capped
- [ ] Concurrency limit retained
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document retry count changes, backoff ceiling, and confirm Anthropic failover policy unchanged.
