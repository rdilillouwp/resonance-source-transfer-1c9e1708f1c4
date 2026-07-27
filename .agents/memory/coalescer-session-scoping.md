---
name: Provider coalescer session scoping — FIXED (Task #2231)
description: FIXED — coalescer key is s:{sessionId}|{fingerprint.hash}; unscoped calls fail closed; never add sessionId to the fingerprint itself.
---

## The rule
The provider in-flight coalescer is process-global. Even though entries are "in-flight only" (evicted on settle), **concurrent** byte-identical requests from two different sessions would join the same upstream execution — that IS cross-session result reuse. "Entries don't persist" is NOT a valid audit conclusion for isolation requirements; concurrency is the reuse window.

**Why:** a task requiring "no cross-session reuse" was initially completed with an audit-only claim that the coalescer was safe because entries are in-flight-only; code review rejected it as a blocking gap.

## How to apply
- The coalescer key is `s:{sessionScope}|{fingerprint.hash}` under `featureFlags.realWorkReearnV1` (kill switch `REAL_WORK_REEARN_V1=0` restores legacy fingerprint-only keying).
- `sessionScope` is threaded as the third arg to `coalesceInFlight` from its ONLY call site (providers/index.ts, `options.sessionId`).
- Missing session scope FAILS CLOSED: the call bypasses coalescing entirely (`unscopedBypassed` metric) — never pool unknown-identity calls into a shared anonymous bucket.
- The request fingerprint itself (request-fingerprint.ts) deliberately does NOT include sessionId — its semantic is "materially identical upstream request"; scoping belongs to the coalescer key, not the fingerprint. Don't "fix" this by adding sessionId to the fingerprint (other consumers rely on fingerprint semantics).
- Any coalescing test that expects joining must pin a shared session scope; cross-scope tests must assert independent executions.
