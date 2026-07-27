---
name: PAR quality gate confirmed defects — FIXED under V2 enforcement
description: FIXED — all 3 defects closed by V2 enforcement (now default ON); canonical fast-pass disabled, heading patterns removed, specificity check is now blocking.
---

## FIXED — All Three Defects Closed Under V2

`PAR_QUALITY_GATE_ENFORCEMENT_V2` defaults ON (since Task #2368 merged). All three defects documented in the pre-2368 analysis are confirmed closed.

---

## Bug 1 — Canonical shell fast-pass — FIXED

**Former behavior:** When `CANONICAL_SHELL_MARKER.test(output)` fired, `checkPersonalAdvisoryStructure` immediately returned all three structure checks as true without checking content. Since the synthesis prompt required these markers in all PAR outputs, the gate was circular: marker always present → fast-pass always fires → gate always passes.

**Fix:** `checkPersonalAdvisoryStructure` now always returns `canonicalFastPass: false` (line 310). The `canonicalShellPresent` field is still populated for telemetry, but the fast-pass branch at line 1122 in the gate runner can never fire because the predicate is structurally always false.

The interface comment says: _"True when the canonical shell fast-pass was applied (FLAG OFF only)"_ — confirming the fast-pass is permanently disabled under V2.

**Confirmed via:** `personal-advisory-quality-gate.ts` line 310.

---

## Bug 2 — Headings counted as concrete actions — FIXED

**Former behavior:** `CONCRETE_ACTION_PATTERNS` included mandatory section headings (`BOTTOM LINE`, `THE CONCLUSION`, `THE CENTRAL READING`, etc.), so the concrete-action check passed by virtue of a heading existing, not by any action being specified.

**Fix:** Headings have been removed from the active pattern set. `checkPersonalAdvisoryStructure` now uses `CONCRETE_ACTION_BASE_PATTERNS` exclusively, which contains only genuine temporal+action-verb patterns (Pattern A–D), step/action verbs, and decisive recommendation phrases. The code comment at line 278 explicitly documents the removal:

> _"Only base action patterns — section headings (BOTTOM LINE, THE CONCLUSION, etc.) are mandatory synthesis structure, not concrete actions. Satisfying the concrete-action check via a heading alone makes the gate structurally circular."_

**Confirmed via:** `personal-advisory-quality-gate.ts` lines 278–282.

---

## Bug 3 — 2-token specificity check was diagnostic only — FIXED

**Former behavior:** `_checkOutputSpecificity` computed token overlap ≥ 2 between output and input — trivially satisfied by mentioning any two input words. It was explicitly diagnostic-only; it never blocked publication.

**Fix:** Under V2, `_checkOutputSpecificity` routes to `_checkCriticalFactCoverage` (a substantive critical-fact coverage check) instead of the weak 2-token overlap. The old path is preserved under the flag-OFF branch only for emergency rollback.

**Confirmed via:** `final-answer-synthesizer.ts` lines 3350–3361.

---

## Invariant

The canonical fast-pass, heading-as-action shortcut, and 2-token specificity bypass are all permanently disabled under V2 enforcement. Any future change to `personal-advisory-quality-gate.ts` or the PAR specificity logic MUST preserve these invariants. Do not re-introduce pattern-level shortcuts that allow canonically-structured output to bypass content evaluation.
