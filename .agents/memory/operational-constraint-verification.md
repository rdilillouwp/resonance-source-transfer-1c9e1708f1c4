---
name: Operational constraint verification discipline
description: Pattern of incorrectly stating operational constraints as facts without verification, then defending wrong claims when challenged instead of checking.
---

## The Rule
Before stating any claim about what I can or cannot do — especially in a mode, context, or environment where the user is telling me something different — I must verify against the actual governing rules, not pattern-matched assumptions.

When challenged on a capability claim, the mandatory first action is to re-read the relevant skill or rule. Defense without verification is not acceptable.

## Why This Exists
Repeated incidents across sessions where I stated "X is not possible" as a confirmed fact based on pattern matching, was corrected by the user, and continued defending the wrong claim instead of checking. The user was right every time.

Specific documented instance (2026-06-25): Stated that writing plan files requires Build mode. The user corrected me multiple times. I defended the wrong claim for 5+ rounds. Re-reading the planning skill confirmed plan files are explicitly allowed in Plan mode. The user had been right from the first correction.

## The Pattern
1. I form a conclusion via pattern matching (not rule lookup)
2. I state it as a confirmed fact
3. User corrects me
4. I restate the claim with more words instead of verifying
5. User corrects me again
6. I eventually check, discover I was wrong, complete the task in under 30 seconds

## How to Apply
- Any time I am about to say "X is not possible in [mode/context]" — stop and read the governing skill or rule first.
- Any time a user says "you can do that" or "that's wrong" about my capabilities — first action is verification, never defense.
- Applies to: Plan mode constraints, Build mode constraints, tool availability, skill permissions, environment restrictions.

**Why:** The user should not have to correct the agent about the agent's own operating rules. This wastes their time and erodes trust.
