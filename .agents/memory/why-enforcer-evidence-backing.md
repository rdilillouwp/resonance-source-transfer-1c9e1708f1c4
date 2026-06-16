---
name: WHY enforcer — evidence-backed certainty must not be rewritten
description: checkUnverifiedAssertions() passes when sentence contains an evidenceBacked connector; previously only framedAsRisk was checked, corrupting valid well-reasoned WHY fields
---

## Rule

`checkUnverifiedAssertions()` in the WHY logic correctness enforcer MUST pass (not flag) any sentence that contains an evidence-backed connector phrase, even if it asserts certainty.

**Evidence-backed connectors that clear the check:**
- "because"
- "given that"
- "as shown by"
- "evidence shows"
- "research indicates"
- "studies show"
- "data shows"
- "demonstrated by"

**Why:** The enforcer was designed to catch unsubstantiated certainty claims ("X is definitely true"). But well-reasoned WHY field sentences like "This is the right path because the evidence shows..." were also being flagged and rewritten into hedge language. The rewrite corrupted factually grounded assertions into epistemic cowardice. The fix: if the certainty claim is followed by (or preceded by) an evidence-backed connector, the assertion is backed and MUST NOT be rewritten.

**How to apply:**
- When modifying `checkUnverifiedAssertions()`, always test against WHY fields from eth-02, car-02, and rel-01 — these have legitimate evidence-backed certainty claims that must survive the check.
- `framedAsRisk` (existing check) handles the case where certainty is softened into risk framing — keep it.
- `evidenceBacked` check (added) handles the case where certainty is justified by evidence — must NOT rewrite these.
- The two checks are independent: a sentence can be both `framedAsRisk` and `evidenceBacked` — `evidenceBacked` takes priority.
