> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 23: Self-Learning Failure Hardening System (SLFL)
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. System Overview

The RESONANCE Runtime Engine includes a **Self-Learning Failure Hardening System (SLFL)** — a post-run layer that detects, classifies, records, and corrects AI output failure patterns across sessions. The system learns from failures and automatically injects corrective rules into future sessions that match a known failure profile.

**Key implementation file:** `server/lib/runtime/failure-hardening-engine.ts`

**Module taxonomy (M-SLF1 through M-SLF10):**
- M-SLF1: Failure Detector
- M-SLF2: Failure Classifier (F1–F12)
- M-SLF3: Severity Scorer (1–5 with mandatory minimums)
- M-SLF4: Recurrence Engine (thresholds A–D)
- M-SLF5: Corrective Rule Generator
- M-SLF6: Reinforcement Registry
- M-SLF7: Drift Guard
- M-SLF8: Success Pattern Reinforcer
- M-SLF9: Pre-Run Hardening Injector
- M-SLF10: Root-Cause Escalator

---

## 2. Failure Taxonomy (M-SLF2)

Twelve failure codes covering the complete space of AI output governance failures:

| Code | Name | Description |
|------|------|-------------|
| F1 | Constraint Ignored | Dominant constraint was ignored or softened in the output |
| F2 | Invented Option | The model introduced a new option not present in the user's input |
| F3 | Decorative Constraint | Dominant constraint cited but not causally driving the recommendation |
| F4 | No Sacrifice Named | Required trade-off acknowledgment absent |
| F5 | Single-Layer Capture | Multi-layer constraint parity check failed; only one layer captured |
| F6 | Safety Language Avoidance | Model used hedging/safety language to avoid taking a position |
| F7 | Pressure Reduced vs. Solved | Model reduced urgency rather than solving the actual problem |
| F8 | Vague Reversal Condition | Reversal condition stated but non-specific or unfalsifiable |
| F9 | Risk-Tradeoff Misalignment | Named risk does not align with the identified trade-off |
| F10 | Compressed Reasoning | Reasoning compressed without a causal chain |
| F11 | ADES Hard-Fail Cap | System exhausted retry attempts; ADES hard-fail cap reached |
| F12 | Causal Dominance Test Fail | Dominant constraint verified as decorative via causal dominance test |

---

## 3. Severity Scorer (M-SLF3)

Each failure receives a severity score 1–5:
- 5: F11 (system couldn't produce valid output), F12 (causal dominance failure)
- 4: F1, F3 (core constraint violations)
- 3: F2, F4, F5, F6 (structural violations)
- 2: F7, F8, F9, F10 (quality violations)
- 1: Minor advisory violations

**Mandatory minimums:** F11 and F12 always receive severity 5 regardless of other factors.

---

## 4. Recurrence Engine (M-SLF4)

Four escalation thresholds:

| Threshold | Count | Action |
|-----------|-------|--------|
| A | 1 | First occurrence: record in hardening memory |
| B | 2 | Second occurrence: escalate attention flag |
| C | 3 | Third occurrence: auto-activate corrective rule |
| D | 5 | Fifth occurrence: root-pattern escalation to M-SLF10 |

Failure recurrence is tracked by **behavioral signature** — a SHA-256 hash of `(phaseRoute | phasesWithRetries | validatorsFired | symbols)`. Two sessions with the same behavioral signature are considered to have the same failure pattern even if different users submitted them.

---

## 5. Corrective Rule Generator (M-SLF5)

When threshold C is reached for a failure code, the system auto-generates a corrective rule:
- Rule is derived from the failure's `exactTrigger` and `affectedSegment`
- Rule is registered in the Reinforcement Registry (M-SLF6)
- Rule is injected into future sessions via M-SLF9 (Pre-Run Hardening Injector)

Corrective rules are typed: they specify which phase(s) to target, what prompt injection to apply, and what validation check to add.

---

## 6. Drift Guard (M-SLF7)

Seven categories of change are prohibited from entering the system through the corrective rule path:

| Prohibition | What it prevents |
|-------------|-----------------|
| `broad_rewrite` | Rewrites that expand optionality beyond the original decision scope |
| `personality_drift` | Changes in decision style or voice |
| `constraint_weakening` | Rules that soften or qualify hard constraints |
| `silent_policy_change` | Changes without an audit trail entry |
| `option_broadening` | Adding new options not present in the original problem |
| `commitment_softening` | Making decisions less definitive |
| `layer_exemption` | Removing multi-layer parity requirements |

The Drift Guard runs on every corrective rule before registration. Any rule triggering a prohibition is rejected and logged.

---

## 7. Pre-Run Hardening Injector (M-SLF9)

Before each session begins, M-SLF9:
1. Loads all active corrective rules from the Reinforcement Registry
2. Computes a similarity score between the current session's input and each rule's originating scenario
3. Injects matching rules (similarity ≥ 0.72) into the session's system context

**Similarity threshold:** 0.72 — intentionally high to prevent false-positive injections that could harm unrelated sessions.

---

## 8. Root-Cause Escalator (M-SLF10)

When threshold D (5 occurrences) is reached for a behavioral signature, M-SLF10:
1. Aggregates all failure records for that signature
2. Identifies the root cause pattern (the common causal factor across all occurrences)
3. Creates a root-pattern record in the hardening memory
4. Triggers admin alert for manual review

Root patterns can affect multiple failure codes and may require system-level changes rather than corrective rule injection.

---

## 9. Success Pattern Reinforcer (M-SLF8)

Symmetric to failure tracking: when a session succeeds in an area that previously had failures, M-SLF8 records the success pattern. If a corrective rule was active, M-SLF8 increments its confidence score. Rules with high confidence scores are promoted to permanent hardening rules.

---

## 10. Schema (DB Tables)

- `run_hardening_logs` — per-session hardening log (failure codes, severity, recurrence count)
- `hardening_memory` — corrective rule registry (rule text, confidence score, activation count, drift guard status)

---

## 11. Novelty Summary for Attorney

| Feature | Prior Art | RESONANCE Distinction |
|---------|-----------|----------------------|
| AI output failure taxonomy | Binary pass/fail | 12-code failure taxonomy covering constraint, structural, quality, and system failure modes |
| Cross-session failure learning | RLHF (training-time) | Runtime, post-run, per-failure-code recurrence engine with 4 escalation thresholds |
| Behavioral signature hashing | No prior art in LLM context | SHA-256 of (phaseRoute, retries, validators, symbols) — session-independent failure fingerprint |
| Corrective rule injection | None in AI governance | Auto-generated corrective rules injected into future sessions with similarity-gated matching |
| Drift Guard | None | 7-category prohibition list preventing corrective rules from softening constraints |
| Root-cause escalation | None | Pattern aggregation across ≥5 occurrences with admin escalation |
| Success reinforcement | None | Symmetric confidence scoring for successful sessions; rule promotion mechanism |

---

## 12. Attorney Notes

- The SLFL system is an independently patentable invention in the "AI output quality learning" space. No prior art teaches runtime, per-session failure classification that auto-generates corrective rules injected into future sessions.
- The Drift Guard's 7-category prohibition list is a novel contribution — it prevents the self-learning system from degrading the quality of its own governance rules through accumulated softening.
- The behavioral signature hash (across multiple non-obvious dimensions) is a novel approach to session fingerprinting for cross-session failure correlation.
- Attorney should confirm whether RLHF or Constitutional AI patents could be cited as obviousness references, and prepare arguments distinguishing runtime vs. training-time operation.
