---
name: Forensic Due Diligence Audit Findings
description: Key findings from the complete forensic audit (2026-08-09, SHA a8352762). Commercial data, phase count, crypto gaps, and production state.
---

## Audit Snapshot (2026-08-09, SHA a8352762)
- 3,082 production sessions; 406 certified (13.2%); only 2 decision certificates ever issued
- 3 total accounts; 9 external invite code uses; $0 verified revenue
- 0% certification rate for 10+ weeks (last 414 sessions)
- TypeScript clean; 43/43 audit tests pass

## Phase Count
- 26 distinct phase IDs (not 21): phase_1–15, phase_15b, phase_16–24, phase_9b
- Routes use 7–22 phases; "21-phase" claim is an approximation

## Crypto Gap (Major)
- Certificates use SHA-256 hash chain only — no ECDSA/RSA asymmetric signing
- DB is mutable trust root; an attacker with DB write access can forge certs
- `id` and `generatedAt` fields excluded from hash (mutable without detection)
- HMAC used for decision proof object only (separate from certificate chain)

## Unfixed Production Bugs
- BUG CE-001-B: output-contract-gate false-escalation on withheld sessions (3-line fix in shared/output-contract-gate.ts:289)
- ECRE 60s timeout cascade → deterministic_cognition_degraded → phases 21–24 blocked
- Ghost watchdog false-positive at finalization boundary

## Valuation (evidenced)
- Current defensible range: $150K–$900K
- Strategic acquisition: $500K–$3M (requires specific buyer)
- $40M/$100M/$200M: NOT SUPPORTED by current evidence
- Revenue multiples: NOT APPLICABLE (zero verified revenue)

## Deliverables
13 files in repo root + RESONANCE_DUE_DILIGENCE_AUDIT.zip (79KB)
Key files for evaluator: RESONANCE_EVIDENCE.json, RESONANCE_VALUATION.md, RESONANCE_COMMERCIAL_ASSESSMENT.md
