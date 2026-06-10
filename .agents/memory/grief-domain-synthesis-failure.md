---
name: Grief-domain synthesis failure
description: grief-class prompts produce 110-char abort envelopes (regression ca. June 2026); was working pre-regression
---

## Rule
The grief domain (purely emotional support, no decision component) fails synthesis in builds after June 2026. Track 1 grief-01/02/03 all score 1.00/5.0 (abort envelope).

## Why
Pre-regression: grief-01/02/03 scored 4.38/3.50/4.38 — fully working.
Post-regression (confirmed 2026-06-09): all three returned the 110-char "no usable answer" abort.
Likely root cause: the advisory output pipeline now requires a decision-tree classification; purely emotional prompts fail routing and abort before synthesis.

## How to apply
- When debugging output failures on emotional/grief prompts, check the advisory routing path and synthesis fallback
- biz-02 (pivot decision) also fails with the same abort — may share root cause
- This is a P0 regression to fix in a subsequent task; it is NOT a Track 1 infrastructure issue
