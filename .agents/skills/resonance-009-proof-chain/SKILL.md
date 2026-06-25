---
name: resonance-009-proof-chain
description: Load when modifying proof chain generation, phase hash computation, verification endpoints, or the public verification page.
---

# RESONANCE Proof Chain

## Purpose
Governs all changes to proof chain hash computation, verification endpoints, and public verification page content.

## When To Invoke
- Modifying proof chain hash generation
- Changing public verification page data
- Modifying `/verify/:id` endpoint
- Adding or removing phase hashes from the proof chain

## When Not To Invoke
- For pure synthesis changes without proof chain impact
- For certificate generation changes not involving hashes

## Required Reading Before Action
- `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md`
- `threat_model.md` — repudiation threat category
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/routers/verify.ts` — public verification endpoint
- `server/lib/runtime/certificate-generator.ts` — proof chain generation
- `client/src/pages/public/` — public verification page

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/routers/verify.ts`, proof chain generation logic in `certificate-generator.ts` |
| SAFE TO MODIFY | Verification page layout, step label text |
| READ ONLY | Phase hash storage (DB columns — schema is READ ONLY) |
| REQUIRES HUMAN APPROVAL | Any change to the hash algorithm (breaks backward compatibility of all existing certificates); any expansion of what the public verify endpoint returns |

## Core Invariants
1. Phase IDs must not be exposed on public `/verify` endpoint — use generic "Step N" labels
2. Proof chain hashes are computed per-phase and immutable once stored
3. Public verification page must only expose deliberately sanitized fields
4. Webhook and proof objects must be cryptographically verified before trust is granted

## Downstream Consumers
- **Public `/verify/:id` page** — primary user-facing verification surface
- **Certificate HTML and PDF** — displays proof chain to the requesting user
- **API verification endpoint** — machine-readable proof chain data
- **Third-party integrations** — may consume public verification data
- **Audit investigations** — proof chain used to verify session integrity
- **Patent claims** — proof chain is a patent-critical architectural element

## Required Search Procedure
```bash
# Confirm phase ID sanitization in verify endpoint
grep -n "phase_[0-9]\|psych_[0-9]\|Step " server/routers/verify.ts | head -20

# Confirm proof chain hash computation
grep -n "hash\|proof\|chain" server/lib/runtime/certificate-generator.ts | head -20

# Confirm no internal structure leaks in public verification
grep -n "phase_output\|internal\|protocol" server/routers/verify.ts | head -10
```

## Implementation Rules
- Never expose `phase_1`–`phase_24` or `psych_1`–`psych_10` on public endpoints
- Use generic step labels in all public-facing proof chain displays
- Proof chain hashes are tamper-resistant — do not provide a regeneration mechanism without a new session

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Proof chain generation tests → all pass
Level 3 — INTEGRATION TESTS: Full session with verification page → verify endpoint returns correct data
Level 4 — REGRESSION TESTS: Test that generic step labels appear; test that phase_N is absent from response
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: N/A
Level 7 — DOCUMENTATION: Note if hash algorithm changed (backward incompatible)
Level 8 — COMPLETION REPORT: Document verification endpoint field changes
```

## Required Documentation Updates
- If hash algorithm changes, document the backward incompatibility clearly

## Common Wrong Fixes

❌ **Exposing `phase_1`–`phase_24` identifiers on the public verification endpoint**
These are internal protocol labels. A security-conscious user reading the verification page should see "Step 1", "Step 2" — not internal pipeline identifiers that expose architecture.

❌ **Adding a proof chain regeneration endpoint**
If a user can request proof chain regeneration, the chain is not tamper-resistant. The proof chain must be read-only after session finalization.

❌ **Changing the hash algorithm without noting backward incompatibility**
All existing certificates use the current hash algorithm. A hash algorithm change makes old certificates unverifiable against the new algorithm.

❌ **Expanding what the public verify endpoint returns to include internal fields**
The verify endpoint is public and unauthenticated. It must only return sanitized fields. Adding convenience fields that include internal state is a trust boundary violation.

## Forbidden Shortcuts
- Do not expose internal phase names on any public endpoint
- Do not provide a proof chain regeneration mechanism

## Completion Checklist
- [ ] Generic step labels used in public verification
- [ ] No internal phase names exposed
- [ ] Hash computation unchanged (or explicitly documented change)
- [ ] Sanitized fields verified in public endpoint response

## Completion Report Requirements
Document any changes to proof chain data or verification endpoint fields.
