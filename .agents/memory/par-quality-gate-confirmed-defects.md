---
  name: PAR quality gate confirmed defects
  description: Three confirmed bugs in personal-advisory-quality-gate.ts and final-answer-synthesizer.ts that allow generic PAR output to pass every quality check.
  ---

  Confirmed via direct code reading during post-2362 benchmark analysis session.

  ## Bug 1 — Canonical shell fast-pass (lines 222–231, personal-advisory-quality-gate.ts)

  When `CANONICAL_SHELL_MARKER.test(output)` fires (i.e., output contains `<!-- BLOCK_EXECUTIVE_BRIEF -->` or `<!-- BLOCK_CORE_READ -->`), the gate immediately returns all three structure checks as true: `hasConditionalReasoning: true, hasDecisionBoundary: true, hasConcreteAction: true`. Since the synthesis prompt requires these markers in all PAR outputs, this fires on every non-listicle PAR output. The gate is circular: it requires the marker, the marker is always present, so the gate always passes. No content is ever checked.

  **Why it matters:** This is the primary reason car-01 (2.25/5.00) passed the quality gate despite producing zero substantive reasoning. The fast-pass is the dominant path for all canonical PAR outputs.

  ## Bug 2 — Headings counted as concrete actions (lines 115–120, CONCRETE_ACTION_PATTERNS)

  `CONCRETE_ACTION_PATTERNS` includes: `BOTTOM LINE`, `WHAT THIS IS REALLY ABOUT`, `THE CONCLUSION`, `THE CENTRAL READING`, `COMPARISON RESULT`, `ANSWER`. These are mandatory section headings that the synthesis always generates. The concrete-action check passes by virtue of the heading existing, not by any action being specified.

  **Why it matters:** Even if Bug 1 is fixed (fast-pass removed), Bug 2 means any canonical PAR output still passes the concrete-action check via the heading alone. Both must be fixed together.

  ## Bug 3 — 2-token specificity check, diagnostic only (line 3121, _checkOutputSpecificity)

  `_checkOutputSpecificity()` passes when `overlap >= 2` nontrivial tokens exist between output and input. It is explicitly marked diagnostic only — it never blocks publication. For car-01, mentioning "job" + "savings" satisfies it, regardless of whether $180K, age 38, one-year duration, or any specific fact is used.

  ## Confirmed correct: relationship_interpersonal contract EXISTS

  The `relationship_interpersonal` domain contract exists at `final-answer-synthesizer.ts:3728`. An earlier (wrong) claim that it was missing led to a bad task plan. The actual defect for rel-01 is that the contract's requirements are satisfied structurally without substantive content — the fix is to add relationship-state decomposition requirements, not create a new contract.

  ## Fix tasks
  - #2367: Quality gate overhaul (remove fast-pass, remove heading patterns, make specificity blocking)
  - #2368: Prompt obligation model (depends on #2367)
  