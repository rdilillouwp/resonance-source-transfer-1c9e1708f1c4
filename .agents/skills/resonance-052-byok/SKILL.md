---
name: resonance-052-byok
description: Load when modifying BYOK (Bring Your Own Key) sidecar logic, user-supplied provider key handling, or BYOK-specific session execution paths.
---

# RESONANCE BYOK Sidecar and User-Supplied Provider Keys

## Purpose
Governs changes to the BYOK execution path: how user-supplied API keys are loaded, validated, isolated, and used in a BYOK session — and what trust boundaries differ from standard sessions.

## When To Invoke
- Modifying `byok-sidecar.ts`
- Adding or changing BYOK-specific provider selection logic
- Changing how user-supplied keys are loaded from session metadata
- Evaluating whether a change applies to BYOK sessions differently than standard sessions

## When Not To Invoke
- For standard provider changes that apply equally to all sessions (see resonance-011)
- For Anthropic failover changes that don't involve BYOK

## Required Reading Before Action
- `.agents/memory/anthropic-failover-policy.md` — BYOK-Anthropic is one of two conditions for Anthropic failover
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/lib/runtime/byok-sidecar.ts` — BYOK sidecar: loads, validates, and proxies user-supplied keys
- `server/lib/runtime/providers/anthropic.ts` — Anthropic provider (BYOK-Anthropic path uses this)
- `server/lib/runtime/providers/param-normalizer.ts` — parameter normalization applies to BYOK calls equally

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/byok-sidecar.ts` |
| SAFE TO MODIFY | BYOK key validation logic, BYOK provider selection |
| READ ONLY | `server/lib/runtime/providers/anthropic.ts` (shared — coordinate with resonance-011) |
| REQUIRES HUMAN APPROVAL | Any change to how BYOK keys are stored or transmitted; any change that affects whether BYOK sessions can reach Anthropic; any change to the trust boundary between user-supplied and platform-supplied keys |

## Core Invariants
1. BYOK keys must never be logged — not in audit logs, not in behavioral events, not in error messages
2. BYOK keys must never be stored in session state beyond the active request lifecycle
3. A BYOK session using Anthropic keys is the legitimate path for Anthropic provider access — this is NOT a failover scenario, it is intended behavior
4. Standard (non-BYOK) transient OpenAI errors must NOT trigger Anthropic — only BYOK-Anthropic or credits-exhausted triggers Anthropic failover (see `anthropic-failover-policy.md`)
5. BYOK key validation must fail-closed — an invalid key must produce a clear error, not a silent fallback to the platform key
6. `param-normalizer.ts` applies to BYOK calls — BYOK does not bypass parameter normalization

## Downstream Consumers
- **Session execution** — BYOK path produces the same publication states as standard sessions
- **Anthropic failover logic** — BYOK-Anthropic is one of two authoritative trigger conditions
- **Billing** — BYOK sessions may have different billing treatment
- **Audit logs** — BYOK session start/end must be auditable without leaking key material

## Required Search Procedure
```bash
# Confirm BYOK sidecar exists
ls server/lib/runtime/byok-sidecar.ts

# Confirm no key material in logs
grep -rn "byok\|BYOK\|userApiKey\|user_api_key" server/lib/runtime/ | grep -i "log\|audit\|console" | head -10

# Confirm BYOK Anthropic path
grep -rn "BYOK\|byok" server/lib/runtime/providers/anthropic.ts | head -10

# Confirm param-normalizer applied to BYOK calls
grep -rn "normalizeParams\|paramNormalizer\|normalizeOpenAI\|normalizeAnthropic" server/lib/runtime/byok-sidecar.ts | head -10
```

## Implementation Rules
- Never log a user-supplied API key at any severity level
- BYOK validation failure must produce a user-readable error without leaking the key value
- The BYOK path must apply `param-normalizer.ts` — it is not exempt from provider parameter requirements
- Any new provider added to the BYOK path requires human approval

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: BYOK sidecar unit tests → all pass
Level 3 — INTEGRATION TESTS: BYOK session with valid key → completes; with invalid key → clear error
Level 4 — REGRESSION TESTS: Confirm key not present in any log or audit event
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: Note if BYOK path affects provider call patterns
Level 7 — DOCUMENTATION: Update this skill if new providers added to BYOK path
Level 8 — COMPLETION REPORT: Document all BYOK path changes and trust boundary impacts
```

## Common Wrong Fixes

❌ **Logging the BYOK key for debugging**
A user-supplied API key is a secret. Log the key type (e.g. "anthropic") and the first 4 characters at most, never the full key.

❌ **Treating BYOK-Anthropic as a fallback triggered by OpenAI errors**
BYOK-Anthropic is an intentional user-configured path, not an error fallback. The two failover conditions are: (1) credits exhausted, (2) BYOK-Anthropic session. Transient OpenAI errors do not trigger it.

❌ **Skipping param-normalizer for BYOK calls**
`param-normalizer.ts` is required for all provider calls. BYOK does not bypass model-specific parameter requirements.

## Forbidden Shortcuts
- Do not log user-supplied API keys at any log level
- Do not add Anthropic as a fallback for transient errors in BYOK sessions

## Completion Checklist
- [ ] No key material in any log or audit event
- [ ] BYOK validation fails-closed on invalid key
- [ ] `param-normalizer.ts` applied
- [ ] Anthropic failover policy unchanged
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document all changes to the BYOK execution path and confirm key material does not appear in any log output.
