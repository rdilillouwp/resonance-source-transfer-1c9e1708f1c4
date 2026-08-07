---
name: Synthesis re-entry trusted-completion check
description: Re-entry must require full completion metadata triplet, not just text presence in synthesized_output
---

# Synthesis re-entry trusted-completion check (D-2 repair)

## The rule
A phase-controller re-entry may skip synthesis ONLY when ALL of the following are true:
1. `synthesizedOutput` exists and length ≥ 150 chars
2. `synthesisStatus === "succeeded"` or `"completed"`
3. `synthesisFinishedAt` is a non-empty string (ISO timestamp)
4. `synthesisMs` is a finite non-negative number
5. `synthesisOutputChars` ≥ 150

If text exists but metadata is absent → emit `synthesis_existing_output_unverified` audit event + proceed with full synthesis.
If all five pass → emit `synthesis_reentry_reused_completed_output` audit event + skip synthesis WITHOUT mutating synthesisStatus.

## Why
The old check skipped synthesis whenever `synthesizedOutput` had ≥ 150 chars and set `synthesisStatus = "skipped_with_reason" / synthesisSkippedReason = "synthesized_output_already_present"`. This:
- Overwrote valid `succeeded` stamps with a weaker status
- CPA mapped `skipped_with_reason` flat → `"not_required"`, pushing sessions into Bug-C rescue unnecessarily

## How to apply
NEVER downgrade `synthesisStatus` from `succeeded`/`completed` to `skipped_with_reason` on re-entry.
The CPA normalization now handles `"synthesized_output_already_present"` reason by checking completion metadata to recover the correct state (`completed` or `failed`).
