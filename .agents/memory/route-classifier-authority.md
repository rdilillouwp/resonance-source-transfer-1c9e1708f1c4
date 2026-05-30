---
name: classifyRouteFamily is the sole authority for route assignment
description: Static output of classifyRouteFamily matches live locked_rf in DB for all sessions tested; no runtime override or re-classification exists in the execution path.
---

# classifyRouteFamily Is the Sole Authority for Route Assignment

**Rule:** `classifyRouteFamily(prompt, null)` result equals `sessions.locked_rf` (= `adaptive_intelligence.lockedRouteFamily`) for every session. Route misclassifications originate entirely in this function — fixing them requires editing signal patterns in `route-families.ts`.

**Why:** The diagnostic run (Task #1769, 8 sessions, sessions 25858–25865) showed static route = live route in all 8 cases (100%). There is no runtime governor, re-classification step, or adaptive override that changes the initial classification.

**How to apply:** When investigating why a prompt routes unexpectedly, run `classifyRouteFamily(prompt, null)` locally. The result you get is what the system will use. No need to trace through the full execution pipeline to understand route assignment.

**Known misclassifications confirmed (2026-05-30):**
- Grief/estate prompts → `decision_ethics_tradeoff` instead of `personal_advisory_reflection` (decision-pattern words dominate)
- Album/artist symbolism prompt → `personal_advisory_reflection` instead of `symbolic_creative_platform` (needs compound "symbolize" + album/artist signal)
- Consumer purchase ("which should I buy") → `decision_ethics_tradeoff` instead of `personal_advisory_reflection`
- "cognitive performance" research query → `diagnostic_software_architecture` (false-positive software signal)
