---
name: Decision-route direction-lock population gap — fixed
description: dominantConstraint (CSE) is now the primary anchor for finalDecision; regex extraction is fallback only.
---

## The Rule

`dominantConstraint` from the Constraint Selection Engine (CSE) is the **primary** source for
`finalDecision` in decision-route sessions. Regex header extraction (DECISION, FINAL DECISION,
RECOMMENDATION sections) is a **fallback** only, and a warning-level log fires when it is used.

**Why:** Phases do not reliably emit `## DECISION:` / `## FINAL DECISION:` / `## RECOMMENDATION:`
headers in their text output. The CSE emits `dominantConstraint` deterministically via structured
output for virtually all decision-route sessions. Using regex as primary meant the direction-lock
anchor was often null, causing inconsistent outputs across retries.

## How it was fixed

**Site 1 — `extractDecisionStateFromSynthesis`** (decision-state.ts):
- `state.constraintSelection?.dominant` is read first.
- Regex extraction of the DECISION section fires only when CSE dominant is null.
- A `[DECISION-LOCK]` console.warn fires when the regex fallback is needed, making it visible in
  logs without requiring audit archaeology.

**Site 2 — `extractStateDeltaFromPhaseOutput`** (decision-state.ts):
- DOMINANT CONSTRAINT section is extracted first from the phase output.
- DECISION / FINAL DECISION / RECOMMENDATION headers are fallbacks only.

**Earlier partial fix (still in place):**
- `buildSynthesisDirectionLock`'s `hasDecision` gate also accepts `governing.dominantConstraint`
  as a valid anchor (distinct from the explicit-decision wording). This gives the lock a real signal
  even when `finalDecision` is null.

## How to apply

- When diagnosing direction-lock failures, check `[DECISION-LOCK]` warns in logs first.
  If they're present, CSE has no dominant — likely a phase routing or CSE availability problem.
- If you add a new path that populates `finalDecision`, follow the same priority:
  CSE dominant → reliable-header extraction → regex fallback with warn.
- `governing.dominantConstraint` in `buildSynthesisDirectionLock` remains the pre-synthesis
  anchor; `finalDecision` is the synthesis-state signal. Both are needed.

## Pre-existing unrelated bug (not fixed, out of scope)

`buildAuthoritativeGoverningBlock` reads `ass.evidence.compositionHighTensions` unconditionally
— any ASS mock lacking an `evidence` field throws. Pre-exists on main;
visible in `tests/unit/prompt-composition-manifest-1769.test.ts` (6 failing cases).
