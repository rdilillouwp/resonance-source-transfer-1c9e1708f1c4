---
name: detectAdversarialContent cascade
description: detectAdversarialContent is overloaded — expanding it has cascade effects beyond detection; validation_demand patterns must go to _classifyAdversarialCategories only
---

## Rule

`detectAdversarialContent` in `final-answer-synthesizer.ts` is NOT the categorization function. It is an overloaded detection gate that drives five independent downstream behaviors. Expanding its pattern set has cascade consequences beyond adversarial category classification.

## The five downstream behaviors driven by `detectAdversarialContent`

| Location | Behavior |
|---|---|
| `final-answer-synthesizer.ts:4287` | `classifyQuestionShape` hard-returns `"decisional"` for any detected input |
| `final-answer-synthesizer.ts:5064–5065` | `generateScanLayer` only runs when `isDecisionalShape` is true |
| `final-answer-synthesizer.ts:582` | `extractRequiredIntentChecks` adds `adversarial_handling` required intent |
| `final-answer-synthesizer.ts:5070–5078` | `generateScanLayer` embeds an `IGNORE THIS:` requirement in its LLM prompt |
| `final-answer-synthesizer.ts:6908` | `enforceScanLayer` calls `detectAdversarialContent` independently and triggers `validateAdversarialRejection` |

## Cascade: expanding validation_demand in `detectAdversarialContent` breaks PAR output format

If validation_demand patterns are added to `detectAdversarialContent` and a PAR session input matches:
1. `classifyQuestionShape` returns `"decisional"` (line 4287)
2. `generateScanLayer` runs (line 5065 gate passes)
3. `generateScanLayer` embeds adversarialBlock in LLM prompt → LLM generates DECISION:/PRIMARY RISK:/GPT FAILURE:/IGNORE THIS: format
4. `combineScanAndDepth` prepends scan header to the PAR advisory prose
5. `enforceScanLayer` calls `detectAdversarialContent` → fires → `validateAdversarialRejection` checks `adversarialTerms` → fails (validation/forgive/balanced not in terms)
6. Repair path at line 7212 fires → injects synthetic IGNORE THIS block
7. PAR output structurally broken — DECISION:/PRIMARY RISK:/GPT FAILURE: prepended

## Cascade: `adversarialTerms` at line 6014 must be updated for every new pattern added to `detectAdversarialContent`

`validateAdversarialRejection` checks the IGNORE THIS block against a hardcoded term list. Patterns that introduce new vocabulary (elder, abuse, constitute, correlation, therapist, geriatrician, financial planner) must also add those terms to `adversarialTerms` or the repair path fires silently.

## Correct fix architecture for validation_demand

- Do NOT expand `detectAdversarialContent` for validation_demand patterns
- In phase-controller.ts firewall block, change `const _advCategories = detected ? _classifyAdversarialCategories(userInput) : []` to `const _advCategories = _classifyAdversarialCategories(userInput)` — run classification unconditionally
- Change instruction-building condition to `(_advCategories.length > 0 || detected)`
- Add new validation_demand patterns ONLY to `_classifyAdversarialCategories`
- Change `_determineSeverity` to return `"medium"` for `validation_demand` (not `"low"`) so the retry-manager gate passes
- Keep the `severity !== "low"` gate in `retry-manager.ts:384` unchanged — removing it would inject context for all `emotional_urgency` inputs (billionaire, hustle, overreacting)

## For false_authority/false_premise/fabricated_statistic expansions (safe for `detectAdversarialContent`)

These typically appear in financial/legal/medical contexts (non-PAR routes). Can be added to both `_classifyAdversarialCategories` AND `detectAdversarialContent`. Required companion: add their vocabulary to `adversarialTerms` at line 6014.

Also: `hasFalseAuthority` inline pattern at `final-answer-synthesizer.ts:7216` (inside `enforceScanLayer`) must also be updated — it has its own inline copy of the false_authority regex.

**Why:** This was discovered during the T2-B adversarial detection gap analysis. The naive task plan said "both files must use the identical pattern set" — that instruction is architecturally wrong for validation_demand because of the five cascade behaviors listed above.
