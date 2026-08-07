---
name: Personal-stakes secondary capability pattern
description: Personal stakes must annotate, never promote; PAR enters capability set as secondary when stakes detected
---

# Personal-stakes secondary capability (D-1 repair)

## The rule
`detectPersonalStakes()` result must NEVER mutate `bestFamily` or `bestScore` in `classifyRouteFamily()`.
Personal stakes activates PAR as a **secondary capability** in `computeActiveCapabilitySet()` — not a primary route.

## Why
Sessions with personal framing on decision/financial/business topics were being promoted to PAR, overriding
the domain-correct route and producing advisory output instead of certified decision analysis. Three forensic
smoke sessions (3004–3006) confirmed the promotion fired on prompts the LLM classifier correctly scored as
`decision_ethics_tradeoff` with PAR well below threshold.

## How to apply
- In `classifyRouteFamily()`: only push to `matchedSignals[]`, never set `bestFamily`/`hintApplied`.
- In `computeActiveCapabilitySet()`: add `personalStakesSecondary` boolean check: `fid === "personal_advisory_reflection" && primary !== fid && classification.hasPersonalStakes === true`.
- This lets EXPO blend advisory reflection phases into decision/research sessions without overriding route authority.
