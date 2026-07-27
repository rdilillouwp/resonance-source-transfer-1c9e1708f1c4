---
name: Comparison-group scaffold bypass — FIXED invariant
description: FIXED (Task #2431) — detectScaffoldLeak now runs on all non-admin comparison-group branches at routes.ts:18226-18232.
---

## FIXED

`detectScaffoldLeak` now runs on all non-admin comparison-group output branches at `routes.ts:18226-18232`. The fix intercepts `sanitizeProtocolOutput(session.synthesizedOutput)` and nulls `protocolOutput` on scaffold detection before serving to non-admin callers.

## Invariant

Every new or modified path that serves `synthesizedOutput` (or any synthesis-derived body) on a **non-admin** comparison-group branch MUST call `detectScaffoldLeak(sanitized)` before assigning `protocolOutput`. Setting `protocolOutput = null` on detection is the correct response.

## Why

The comparison-group route reads `synthesizedOutput` directly from DB, bypassing the primary scaffold gate in `final-answer-resolver.ts`. The `containsDecisionScaffold` check was only in the admin branch. Without this fix, pre-fix or residual scaffold in DB rows passed through to non-admin callers after only `sanitizeProtocolOutput` (which strips HTML/markdown but not scaffold markers).
