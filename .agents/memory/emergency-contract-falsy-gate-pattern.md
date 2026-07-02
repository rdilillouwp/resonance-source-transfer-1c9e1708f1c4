---
name: Emergency/fallback gates must check substantive-floor, not just falsy
description: Pattern where a completion/fallback contract gates on `!existingOutput` and silently skips floor enforcement when a short-but-nonempty degraded body is already present.
---

## The pattern

Any "emergency fallback" or "completion contract" gate of the form
`if (!existingOutput) { ...run substantive-floor guard... }` has a gap:
a short-but-nonempty degraded body (e.g. a route-specific deterministic
fallback that writes ~150-250 chars, above some earlier low write
threshold but below the real substantive-content floor) makes the falsy
check pass, so the ENTIRE contract — including the floor-supplement logic
— gets skipped. The near-empty body ships as final output.

**Why:** discovered in `server/lib/runtime/phase-controller.ts`'s
emergency-completion contract for personal_advisory_reflection (PAR /
grief-reflective) sessions — the PAR quality gate's deterministic
fallback produced ~200-char bodies that were truthy and skipped the
750-char floor guard entirely.

**How to apply:** when auditing or adding any "does this need a fallback"
gate, check whether it distinguishes "empty" from "present but below the
real minimum-substance floor." The fix pattern is: gate on
`trimmed.length === 0 || trimmed.length < FLOOR`, and when the gate does
fire, prefer the existing short-but-real body as the seed for
floor-supplementation rather than discarding it in favor of a generic/raw
fallback source — the existing degraded content is usually more relevant
than boilerplate.
