---
  name: PAR gate 7-perspective pre-implementation risk audit
  description: Seven risk perspectives across call-graph, runtime paths, test breakage, edge cases, state integrity, cross-system, and deployment sequencing for tasks #2366/#2367/#2368.
  ---

  ## Key findings that changed the task plans

  **1. repairNakedEstimates runs in TWO locations** — public-response-assembler.ts:151 (scrubString Stage 3) AND public-response-for-session.ts:388 (validatorOptions). Both need the provenance-aware fix. Task #2366 originally only covered one. Also: FOQG repair in persist-terminal-outcome.ts runs repairNakedEstimates BEFORE the atomic write — must be threaded through.

  **2. Expansion output loop risk** — checkPersonalAdvisoryStructure is called in isExpansionOutputAcceptable (line 606). After removing canonical fast-pass, expansion outputs (which contain canonical markers) will also fail the structure check, causing: gate fails → expansion fires → expansion produces canonical output → gate fails again. Fix: update EXPANSION_SYSTEM_PROMPT to produce substantive content not just markers.

  **3. Five confirmed test files break:**
  - tests/par-gate/par-gate.test.ts (canonical fast-pass assertion)
  - tests/unit/personal-advisory-quality-gate-2010.test.ts (heading-as-action)
  - tests/unit/non-decision-advisory-recovery.test.ts (heading patterns)
  - tests/unit/source-precedence.test.ts (repairNakedEstimates)
  - tests/unit/output-defect-fixes-2331.test.ts (strip labels)

  **4. Failsafe permissive mode MUST be preserved** — attemptFailsafeSynthesis (line 5821) intentionally accepts soft failures in permissive mode. Only harden attemptReducedSynthesis and attemptFallbackSynthesis. Hardening failsafe would cascade all exhausted sessions to withhold.

  **5. Deployment ordering risk** — gate hardening (#2367) before synthesis improvement (#2368) crashes PAR publication rates. Fix: PAR_QUALITY_GATE_ENFORCEMENT_V2 flag. Deploy #2368 first, verify output quality, then enable flag.

  **6. LLM classifier PRIORITY RULE is backwards** — llm-route-classifier.ts:44 explicitly says "career with financial stakes → decision_ethics_tradeoff". This routes all car-01-type prompts to the wrong route. Fix: change priority rule to personal_advisory_reflection.

  **7. Grief/validation fast-pass requires routeFamily + promptText params** — if any checkPersonalAdvisoryStructure call site is missing these params, grief sessions will incorrectly fail after canonical fast-pass removal. All 4 call sites must be audited.

  **8. qualityGateDegraded cascade** — finalization-gate.ts:3195: qualityGateDegraded = qualityGate.passed === false. More PAR failures → more advisory downgrade. Acceptable behavior but needs measurement before flag enable.

  **9. Obligation injection missing from non-primary paths** — reduced, fallback, specificity retry each rebuild the prompt. Obligation object must be computed ONCE and carried through all rungs, not re-extracted per rung.

  **10. DECISION_BOUNDARY_PATTERNS must cover natural-language conditionals** — after removing "Decision boundary" heading from repair prompts (Task #2368), repaired outputs use "if X, then Y" prose. FOQG expansion validation (final-output-quality-gate.ts:714,1186) must still pass these.
  