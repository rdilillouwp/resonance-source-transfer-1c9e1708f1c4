---
name: resonance-054-retrieval
description: Load when modifying retrieval, claim verification, evidence grounding, or web search integration in the runtime.
---

# RESONANCE Retrieval and Claim Verification

## Purpose
Governs all changes to claim verification, web-based evidence retrieval, and evidence grounding — the subsystem that grounds RESONANCE analysis in external sources.

## When To Invoke
- Modifying `claim-verification-service.ts` or `exa-retrieval.ts`
- Changing how retrieved evidence is scored or filtered
- Modifying `evidence-grounding.ts`
- Adding a new retrieval source
- Investigating why retrieval results are not being incorporated into phase outputs

## When Not To Invoke
- For ECPE pipeline changes (see resonance-008) — ECPE evaluates credibility of collected evidence; retrieval collects it
- For web grounding that produces `grounded_certified` (see resonance-056 — web grounding is a post-finalization promotion)

## Required Reading Before Action
- `.agents/memory/ecpe-exception-surfacing.md` — retrieval feeds ECPE; pipeline exceptions must surface
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/lib/runtime/retrieval/claim-verification-service.ts` — orchestrates claim verification against external sources
- `server/lib/runtime/retrieval/exa-retrieval.ts` — Exa search integration for web evidence retrieval
- `server/lib/runtime/evidence-grounding.ts` — grounds retrieved evidence against phase claims

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/retrieval/claim-verification-service.ts`, `server/lib/runtime/retrieval/exa-retrieval.ts`, `server/lib/runtime/evidence-grounding.ts` |
| SAFE TO MODIFY | Retrieval query construction, result scoring thresholds (with review) |
| READ ONLY | `server/lib/runtime/ecpe/pipeline-hook.ts` (downstream consumer — do not modify from this task) |
| REQUIRES HUMAN APPROVAL | Adding a new external retrieval source; changing the trust score given to retrieved evidence; any change that affects whether sessions qualify for `grounded_certified` |

## Core Invariants
1. Retrieval calls must be timeout-wrapped — external retrieval cannot block session indefinitely
2. Retrieval failure must be non-fatal to the session — the session continues without retrieved evidence, not with an error
3. Retrieved content must be treated as untrusted — it goes through evidence grounding before being incorporated
4. `exa-retrieval.ts` is a network call to an external service — it must respect the PayPal `cert_url` class of SSRF rules: never allow user-controlled URLs to be fetched
5. Retrieved evidence must not be included verbatim in public output — it informs the analysis; it is not a direct quotation service

## Downstream Consumers
- **ECPE pipeline** — retrieved evidence is scored by the credibility engine
- **Phase outputs** — claim verification affects phase grounding scores
- **grounded_certified** — web grounding (resonance-056) reads from the evidence grounding layer
- **Certification gate** — evidence grounding scores can affect trust extraction inputs

## Required Search Procedure
```bash
# Confirm retrieval files exist
ls server/lib/runtime/retrieval/

# Confirm timeout on retrieval calls
grep -rn "timeout\|AbortSignal\|Promise.race" server/lib/runtime/retrieval/ | head -10

# Confirm retrieval failure is non-fatal
grep -rn "catch\|try" server/lib/runtime/retrieval/claim-verification-service.ts | head -20

# Confirm no user-controlled URLs
grep -rn "fetch\|axios\|http\|https" server/lib/runtime/retrieval/exa-retrieval.ts | head -10
```

## Implementation Rules
- All external retrieval calls must be wrapped in `Promise.race` with a timeout or use `AbortSignal`
- Retrieval failure catch blocks must: log the failure + return an empty/neutral result (not throw)
- No user-supplied URL may be passed directly to the retrieval service without validation
- Retrieved evidence goes through `evidence-grounding.ts` before being treated as trusted

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Retrieval unit tests → all pass
Level 3 — INTEGRATION TESTS: Session with retrieval enabled → retrieval completes and evidence incorporated
Level 4 — REGRESSION TESTS: Retrieval timeout → session continues non-fatally; SSRF validation test
Level 5 — GOLDEN CASES: N/A (retrieval is non-deterministic — do not add retrieval-dependent golden cases)
Level 6 — BENCHMARKS AFFECTED: Retrieval changes affect evidence quality scores
Level 7 — DOCUMENTATION: Update this skill if new retrieval source added
Level 8 — COMPLETION REPORT: Document retrieval source changes, timeout configuration, SSRF mitigations
```

## Common Wrong Fixes

❌ **Retrieval failure throwing and killing the session**
External retrieval is best-effort. A timeout or API error from the retrieval service must not terminate the session. Return empty evidence and continue.

❌ **Passing user-supplied search query as a URL to the retrieval service**
The query is user input. The URL used for retrieval must be constructed by the service, not passed from user input. SSRF risk.

❌ **Including retrieved text verbatim in public output**
Retrieval informs analysis — it does not generate user-visible quotes. Retrieved content is evidence, not output.

❌ **Removing the retrieval timeout to "avoid race conditions"**
The timeout exists because external services can be slow. Removing it allows retrieval to stall the entire session.

## Forbidden Shortcuts
- Do not allow user-supplied URLs to reach the retrieval service
- Do not let retrieval failure be session-fatal
- Do not include retrieved text verbatim in synthesized output

## Completion Checklist
- [ ] Retrieval calls are timeout-wrapped
- [ ] Retrieval failure is non-fatal (catch → empty result)
- [ ] No user-controlled URLs in retrieval calls
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document all retrieval source changes, timeout values, and SSRF mitigations applied.
