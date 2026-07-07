---
name: resonance-007-certification-engine
description: Load when modifying certification gate logic, the proof chain, certificate generation, or the meaning of the certified badge.
---

# RESONANCE Certification Engine

## Purpose
Governs all changes to the certification gate, proof chain generation, certificate formatting, and certification semantics.

## When To Invoke
- Modifying what conditions allow or forbid certification
- Changing the proof chain hash computation
- Modifying certificate HTML/PDF generation
- Changing the certified badge display
- Any work touching `isCertificationForbidden` or `shouldForceDegraded`

## When Not To Invoke
- For advisory/withheld-only changes that do not affect the certification gate
- For purely cosmetic label changes with no gate logic involved

---

## AUTHORITATIVE DEFINITION — READ THIS FIRST

**Certified is produced only when a real verification/grounding step ran AND passed.**

Internal consistency alone does not produce certified. A session that is internally coherent, well-structured, and passes all prose checks is NOT certified unless a real grounding/verification step executed and passed. This is non-negotiable. It comes from the authoritative source: `.local/tasks/ri-04-certified-means-checked.md` and `.local/tasks/master-truthful-labels-fix.md` WS2.

The North Star from the master plan: *"If the runtime did not verify → it must not say verified. If it did not ground → it must not imply grounded."*

---

## CURRENT LIVE GATE STATE (verified 2026-07-07)

`isCertificationForbidden` in `server/lib/runtime/phase-classification.ts` currently blocks certification on:

| Signal | Status | Notes |
|--------|--------|-------|
| `unresolved_major_hypothesis_conflict` | ✅ ACTIVE | Correct |
| `adversarial_failure_unrepaired` | ✅ ACTIVE | Correct |
| `epistemic_grounding_passed === false` | ✅ ACTIVE | Fixed by Task #2273 — see reference pattern below |
| `epistemic_grounding_passed === undefined` | ✅ ACTIVE | Fail-closed: grounding never ran = forbidden |
| `route_required_enforcement_skipped` | ✅ ACTIVE (inert) | In gate but code comment says "effectively inert because phase-controller locks terminal state before runFinalizationGate runs" |
| `selection_mode` failures | ✅ ACTIVE | multi_outcome_unresolved, selection_failed |
| `critical_fragile_assumption_present` | ✅ ACTIVE | Correct |

**The following four gates were removed and are now observability-only.** Their signals still exist in `TrustInputs` for telemetry but DO NOT block certification:

| Signal | Where removed | Default when absent | Why this is wrong |
|--------|--------------|--------------------|--------------------|
| `semantic_validation_passed` | Task #1967 Fix H | **Optimistic true** (`semanticValidation ? passed === true : true`) | A session where semantic validation never ran gets treated as if it passed |
| `four_layer_enforcement_failed` | AUDIT-APPROVED Jun 2026 | **Optimistic false** (`fourLayerEnforcement?.allLayersPassed ?? true`) | A session where four-layer enforcement never ran gets treated as if it passed |
| `quality_gate_degraded` | AUDIT-APPROVED Jun 2026 | N/A (downstream of gate) | Quality gate failures no longer block certification |
| `spine_integrity_passed` | AUDIT-APPROVED Jun 2026 | **Optimistic true** (no spine check ran = pass) | Explicitly listed as `observabilityOnlySignals` in finalization-gate.ts line 4553 |

The rationale for removing these was stochastic timing races: LLM results were written to the AI blob at indeterminate times relative to `resolveCanonicalPublication`, causing advisory/certified splits for identical inputs. **The removal was correct as a temporary fix. The permanent fix is to make each signal deterministic — not to leave these gates absent.**

---

## THE REFERENCE PATTERN: HOW TO RESTORE A REMOVED GATE CORRECTLY

Task #2273 fixed `epistemic_grounding_passed` by applying this pattern:

1. **Identify the timing race**: The original signal was read from an async LLM-driven grounding gate whose completion relative to `resolveCanonicalPublication` was not guaranteed.
2. **Replace with a synchronously-written artifact**: The signal now comes from `ai.terminalCertificationContract` — computed in-process, synchronously, as part of the same finalization pass, strictly before `resolveCanonicalPublication` runs. This removes the race entirely.
3. **Use tri-state (true/false/undefined)**: `true` = check ran and passed; `false` = check ran and failed; `undefined` = check never ran. Both `false` and `undefined` forbid certification (fail-closed).
4. **Wire the new deterministic signal back into the gate.**

This is the model for restoring `semantic_validation_passed`, `four_layer_enforcement_failed`, `quality_gate_degraded`, and `spine_integrity_passed`. Each needs a synchronously-written, in-process source for its signal — not the original LLM-timed async write.

**Do NOT re-add the original stochastic signal.** Do NOT leave the gate absent. Find or create the deterministic source, then restore the gate.

---

## CONSERVATIVE DEFAULTS RULE

A missing or absent gate signal must count as NOT-PASSED, never as PASSED.

The current absent gates all default optimistic (absent = passed). This is wrong. When a check never ran, the system cannot claim the check passed. The correct behavior: missing signal → gate fires → certification forbidden.

This is stated explicitly in the master plan (round 19): *"the missing-signal DEFAULTS in `finalization-gate.ts` `extractTrustInputsFromAI` (`semanticValidationPassed` ~L2681 and `fourLayerAllPassed` ~L2717 default TRUE) must be made CONSERVATIVE — a missing four-layer/semantic/spine/grounding signal must count as NOT-passed for the certified decision, never defaulted to passed."*

---

## FIVE-WORKSTREAM DEPENDENCY CHAIN

Certification gate changes (WS2) depend on earlier workstreams. Do not attempt WS2 work if the earlier foundations are absent:

| Order | Workstream | What it provides |
|-------|-----------|-----------------|
| WS0 | Receipts And Real Proof | Locked per-session record; proof re-check library |
| WS1 | One Official Status | Single write chokepoint; canonical label helper |
| **WS2** | **Certified Means What Was Checked** | **The gate itself — this skill** |
| WS4 | Failed Checks Have Consequences | Fail-closed enforcement for every guarantee-affecting check |
| WS5 | Real Work And Re-Earn | Re-synthesis, no form letters, no cross-session reuse |

Authoritative task files: `.local/tasks/ri-01-receipts-and-proof.md` through `.local/tasks/ri-06-real-work-and-reearn.md`.

---

## COMMON WRONG FIXES — AGENTS HAVE MADE THESE MULTIPLE TIMES

❌ **"Internal coherence is enough for certified."**
It is not. A session that passes all prose checks, has no contradictions, and is structurally complete is NOT certified unless a real grounding/verification step ran and passed. Every agent that has gotten this wrong has read the old version of this skill. The authoritative source is ri-04: *"certified (accuracy-implying) is produced only when a real verification/grounding step ran and passed; otherwise the wording is 'internally consistent / process-complete.'"*

❌ **"The gates were removed for a reason — leave them removed."**
The removal was a temporary workaround for stochastic timing races. The permanent fix is deterministic signal sourcing (see Reference Pattern above). Task #2273 already did this for `epistemic_grounding_passed`. The other four need the same treatment. Do not cite the removal as justification for leaving the gates absent.

❌ **"Do not re-add LLM gates."**
This instruction is correct but dangerously incomplete. The banned thing is re-adding the original stochastic LLM-based signal. The required thing is restoring the gate with a deterministic replacement. These are different. An agent that reads "do not re-add LLM gates" and concludes "therefore leave the gate absent forever" has misread the instruction.

❌ **"The grounding check passes if the grounding timing field exists."**
The old grounding check confirmed only that a timestamp was written. The correct check is: did grounding actually run and produce a passing result? The `terminalCertificationContract.layer_1_grounding` path is the correct deterministic source for this.

❌ **"Fixing stochasticity means deleting the check."**
Stochasticity is a signal-sourcing problem, not a check-existence problem. Delete the stochastic signal source; replace it with a deterministic one; keep the check. Deleting the check is always wrong.

❌ **"Optimistic defaults are fine for absent signals."**
When a check never ran, the certification gate must treat it as not-passed. `?? true` defaults for gate signals are always wrong. Use tri-state or explicit conservative defaults.

---

## FILE OWNERSHIP AND WHAT TO READ

For certification gate changes, the key files are:

| File | Role |
|------|------|
| `server/lib/runtime/phase-classification.ts` | Contains `isCertificationForbidden` and `shouldForceDegraded` — the actual gate logic |
| `server/lib/runtime/finalization-gate.ts` | Contains `extractTrustInputsFromAI` (signal sourcing) and `computeFinalizationGate` (structural degrade path); also the `observabilityOnlySignals` declaration |
| `server/lib/runtime/certificate-generator.ts` | Generates the certificate HTML/PDF |
| `server/lib/certificate-generator.ts` | Ownership certificate generation |
| `server/lib/runtime/decision-certificate-generator.ts` | Decision certificate generation |
| `shared/hardlock-public-contract.ts` | Public contract for certification state |

**`finalization-gate.ts` is NOT read-only for this work.** The signal sourcing in `extractTrustInputsFromAI` is exactly what needs to change when restoring deterministic gate signals. Read and understand it before making any certification gate changes.

---

## REQUIRED READING BEFORE MAKING ANY CHANGES

1. `.local/tasks/master-truthful-labels-fix.md` — WS2 section and rounds 11, 19 (the authoritative definition and round-19 conservative-defaults mandate)
2. `.local/tasks/ri-04-certified-means-checked.md` — the certification workstream definition
3. `.agents/memory/cert-gate-stochasticity.md` — updated record of what was removed and why
4. `.agents/memory/certification-factual-gap.md` — updated record of the current gate state
5. `server/lib/runtime/phase-classification.ts:681-810` — the live `isCertificationForbidden` function
6. `server/lib/runtime/finalization-gate.ts:2587-2830` — `extractTrustInputsFromAI` signal sourcing

---

## STILL-VALID IMPLEMENTATION RULES

These rules remain correct and must be followed:

- **XSS**: validator names and `c.category`/`c.source` must be HTML-escaped via `escapeHtml` before interpolation in `renderCertificateHtml`. Validator names come from LLM output.
- **Phase labels**: Certificate HTML must use generic "Step N" labels — never expose `phase_1`–`phase_24` names in public certificates.
- **PDFKit**: Never mix absolute `.text(x, y, ...)` with cursor-relative `.text(...)`. Use `heightOfString()` before drawing background rects. Always set `pdf.y` explicitly after multi-column blocks.
- **Proof chain**: Never trust a client-supplied hash. Recompute from stored phase data server-side. Fail closed (no placeholder hash) when content is missing.
- **Copy**: The badge copy must describe what was actually checked — it must never claim external factual accuracy that the runtime did not verify. The distinction: "certified" means real grounding ran and passed, not that the output is true against the world.

---

## REQUIRED SEARCH PROCEDURE

```bash
# Confirm current state of isCertificationForbidden
grep -n "isCertificationForbidden\|semantic_validation\|four_layer\|quality_gate_degraded\|spine_integrity\|epistemic_grounding" \
  server/lib/runtime/phase-classification.ts | head -40

# Confirm observabilityOnlySignals
grep -n "observabilityOnlySignals\|spine_integrity_passed" \
  server/lib/runtime/finalization-gate.ts | head -10

# Confirm optimistic defaults in extractTrustInputsFromAI
grep -n "?? true\|semanticValidation.*true\|fourLayer.*true\|spineIntegrity.*true" \
  server/lib/runtime/finalization-gate.ts | head -20

# Confirm XSS escaping in certificate generator
grep -n "escapeHtml\|validator.*name\|c\.category\|c\.source" \
  server/lib/runtime/certificate-generator.ts | head -20
```

---

## DOWNSTREAM CONSUMERS

- **Public `/verify` endpoint** — serves certificate data to verification page
- **Client CertificationBadge component** — renders badge based on certified state
- **PDF download** — PDFKit-generated certificate document
- **Admin report panel** — shows certificate status
- **Proof chain verification** — verifies phase hashes against stored certificate
- **API session response** — includes certificate reference
- **User trust** — certified badge directly affects user perception of output quality

Note: if certified becomes rarer (the correct direction), the certificate generator needs null-safety for non-certified sessions (emit an Advisory report instead of null/throw). The admin certified-rate metric will drop — this is correct, not a regression.

---

## VERIFICATION HIERARCHY

```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — UNIT TESTS: Certificate generation unit tests → all pass
Level 3 — INTEGRATION TESTS: Full session with certificate → certificate generates correctly
Level 4 — REGRESSION: XSS escaping with special characters; generic step labels in output
Level 5 — GATE BEHAVIOR: Session where grounding never ran must not certify
Level 6 — GATE BEHAVIOR: Session where grounding ran and passed may certify (if other gates clear)
Level 7 — COMPLETION REPORT: Document all gate changes, signal sourcing changes, and confirm XSS escaping
```

---

## COMPLETION CHECKLIST

- [ ] Live code state confirmed before any changes (isCertificationForbidden, observabilityOnlySignals, optimistic defaults)
- [ ] All authoritative sources read before writing
- [ ] Gate changes restore deterministic signals, not stochastic LLM signals
- [ ] Conservative defaults: absent signal → NOT-passed
- [ ] XSS escaping verified for all certificate fields
- [ ] Generic step labels used (no raw phase names)
- [ ] No LLM-timed async signals re-added to gate
- [ ] PDFKit cursor rules followed
- [ ] `npx tsc --noEmit` exits 0
- [ ] Completion report documents signal sourcing approach and confirms gate is now deterministic
