---
name: checkHasFalseAuthority canonical gate
description: Exported function in final-answer-synthesizer.ts is the single source of truth for false_authority boolean detection; all pattern changes must go here.
---

## Rule
`checkHasFalseAuthority(userInput: string): boolean` (exported from `final-answer-synthesizer.ts`) is the canonical false_authority detector. Both `detectAdversarialContent` and `enforceScanLayer` call this function instead of maintaining inline regex copies.

## Why
Task #2009 (A-6) extracted the function to prevent pattern drift after Task #2006 expanded the canonical patterns. The inline copy in `enforceScanLayer` diverged silently from `detectAdversarialContent`'s patternTriggers entries because there was no compile-time enforcement.

## How to apply
- Any expansion of false_authority detection patterns must be made **only in `checkHasFalseAuthority()`**.
- Do NOT add false_authority regex entries to `detectAdversarialContent.patternTriggers`.
- Do NOT write inline regex for false_authority detection in `enforceScanLayer` or any other call site.
- `phase-controller.ts`'s `_classifyAdversarialCategories` false_authority regex (line ~8485) is a separate axis (phase instruction injection category assignment) and has NOT been unified — it is a known remaining drift risk.
