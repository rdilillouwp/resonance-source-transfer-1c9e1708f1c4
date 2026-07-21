---
name: Comparison-group scaffold bypass
description: GET /api/public/comparison-group/:groupId/status serves raw synthesizedOutput to non-admin callers without detectScaffoldLeak — confirmed open finding.
---

# Comparison-Group Scaffold Bypass

## The Rule
`GET /api/public/comparison-group/:groupId/status` (routes.ts line 17888) has two non-admin output branches:
1. Line 17943: `compAiData.publicDecisionOutput` — only used if `compHasPublicDecision` is true
2. Line 17946: `sanitizeProtocolOutput(session.synthesizedOutput!)` — **no detectScaffoldLeak call**

`containsDecisionScaffold` is checked only in the **admin** branch (lines 17958–17960). Non-admin callers get raw DB `synthesizedOutput` after only `sanitizeProtocolOutput` (which strips HTML/markdown but not scaffold markers).

**Why:** The primary scaffold gate (`SCAFFOLD_LEAK_STRINGS` in `final-answer-resolver.ts`) blocks scaffold at synthesis time. But the comparison-group path reads `synthesizedOutput` directly from DB, bypassing that gate entirely. Any pre-fix or residual scaffold in DB rows passes through.

**How to apply:** Fix is: call `detectScaffoldLeak(sanitized)` before assigning `protocolOutput` in the non-admin line-17946 branch; set `protocolOutput = null` on detection. Follow-up task #2431 scopes this fix.
