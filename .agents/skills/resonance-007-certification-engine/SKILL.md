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

## When Not To Invoke
- For finalization gate changes that don't affect certification conditions
- For advisory/withheld-only changes

## Required Reading Before Action
- `.agents/memory/certification-factual-gap.md`
- `.agents/memory/cert-gate-stochasticity.md`
- `.agents/memory/certification-gate-over-triggers.md`
- `.agents/memory/pdfkit-cursor-rules.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/lib/runtime/certificate-generator.ts`
- `server/lib/runtime/finalization-gate.ts` — certification conditions (flat file at runtime root)
- `server/lib/certificate-generator.ts`
- `shared/hardlock-public-contract.ts`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/certificate-generator.ts`, `server/lib/certificate-generator.ts` |
| SAFE TO MODIFY | Certificate HTML template, PDF layout, badge colors |
| READ ONLY | Certification gate conditions in `server/lib/runtime/finalization-gate.ts` (see resonance-006 for ownership) |
| REQUIRES HUMAN APPROVAL | Any change to the proof chain hash algorithm (breaks backward compatibility of existing certificates); any change to what "certified" means in user-facing copy |

## Core Invariants
1. Certification checks 7 internal signals: trust, contradiction, grounding, validator, safety, structure, body quality — NOT external factual accuracy
2. False-premise inputs can receive `certified` if internally coherent — by design
3. LLM-based certification gates (sem_val, ec_rres) were removed due to stochasticity — do not re-add
4. XSS: validator names and `c.category`/`c.source` must be HTML-escaped via `escapeHtml` before interpolation in `renderCertificateHtml`
5. Certificate HTML must use generic "Step N" labels — never expose `phase_1`–`phase_24` names
6. PDFKit: never mix absolute + cursor-relative text; use `heightOfString()` before drawing background rects; always set `pdf.y` explicitly after multi-column blocks

## Downstream Consumers
- **Public `/verify` endpoint** — serves certificate data to verification page
- **Client CertificationBadge component** — renders badge based on certified state
- **PDF download** — PDFKit-generated certificate document
- **Admin report panel** — shows certificate status
- **Proof chain verification** — verifies phase hashes against stored certificate
- **API session response** — includes certificate reference
- **User trust** — certified badge directly affects user perception of output quality

## Required Search Procedure
```bash
# Confirm XSS escaping in certificate generator
grep -n "escapeHtml\|validator.*name\|c\.category\|c\.source" server/lib/runtime/certificate-generator.ts | head -20

# Confirm phase names are not exposed
grep -n "phase_[0-9]\|psych_[0-9]" server/lib/runtime/certificate-generator.ts | head -10

# Confirm certification conditions — no LLM gates
grep -n "sem_val\|ec_rres\|isCertificationForbidden" server/lib/runtime/finalization-gate.ts | head -10
```

## Implementation Rules
- Always HTML-escape validator names and category/source fields in certificate generation
- Use generic "Step N" labels in certificates — never raw phase names
- Certification is an internal governance outcome — never describe it as factual truth guarantee
- PDFKit: use `heightOfString()` before drawing rect backgrounds; set `pdf.y` explicitly after multi-column blocks
- Do not re-add LLM gates to certification conditions

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Certificate generation unit tests → all pass
Level 3 — INTEGRATION TESTS: Full session with certificate → certificate generates correctly
Level 4 — REGRESSION TESTS: Test XSS escaping with special characters; test generic step labels in output
Level 5 — GOLDEN CASES: Run certified fixture golden cases
Level 6 — BENCHMARKS AFFECTED: N/A (certificate format doesn't affect benchmark scores)
Level 7 — DOCUMENTATION: Update copy guidance if certification semantics change
Level 8 — COMPLETION REPORT: Document all certificate changes and XSS escaping verification
```

## Required Documentation Updates
- Any change to certification conditions must be documented in completion report
- Update badge copy if certification semantics change (must still convey governance, not factual truth)

## Common Wrong Fixes

❌ **Unescaped validator names in certificate HTML**
This is a documented XSS vector. Validator names come from LLM output and must be escaped before HTML interpolation. Every interpolated field must go through `escapeHtml`.

❌ **Exposing `phase_1`–`phase_24` labels in certificate**
Phase identifiers are internal protocol details. Public certificates use generic "Step N" labels. Exposing internal labels leaks architecture and creates brittle external dependencies.

❌ **Adding LLM gates back to certification conditions**
These were explicitly removed because their stochastic outputs cause unpredictable certification decisions. "More thorough validation" is not a justification for re-adding them.

❌ **Describing certified as "factually correct" in copy**
Certification is an internal governance outcome. A false-premise input can receive `certified` if it is internally coherent. The copy must always describe certification as governance compliance, not factual accuracy.

❌ **PDFKit: mixing absolute and cursor-relative text positioning**
PDFKit cursor state is mutable. Mixing absolute `.text(x, y, ...)` with cursor-relative `.text(...)` causes layout drift that compounds across pages.

## Forbidden Shortcuts
- Do not use `innerHTML` with unescaped fields in certificate generation
- Do not expose internal phase names in public certificates
- Do not describe certified as "factually correct" in any user-facing copy

## Completion Checklist
- [ ] XSS escaping verified for all certificate fields
- [ ] Generic step labels used (no raw phase names)
- [ ] No LLM gates added to certification conditions
- [ ] PDFKit cursor rules followed
- [ ] Certification copy does not imply factual accuracy

## Completion Report Requirements
Document any changes to certification conditions and confirm XSS escaping is in place.
