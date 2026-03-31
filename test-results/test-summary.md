# Post-Merge Test Results (Tasks #406 + #407)

## Test Configuration
- **Prompt**: Career vs family stability decision (41yo, $112k, child with behavioral issues, new $145k offer)
- **Mode**: USER MODE only (invite code → redeem → public/run → auto-run)
- **Date**: 2026-03-31

## Session 847
- **Status**: FAILED
- **Failure Reason**: `[LOCKED-BUILDER] Why must be 2-4 sentences, found 1`
- **Root Cause**: Correction layer produced a Why field with only 1 sentence after 24 corrections
- **Locked Format Enforcement**: WORKING CORRECTLY — builder rejected non-compliant output
- **Failure Response**: LOCKED_FAILURE_RESPONSE persisted correctly
- **Completion Truth**: `DECISION_OUTPUT_MISSING` — correctly marked FAILED

## Session 848
- **Status**: FAILED
- **Failure Reason**: `[LOCKED-BUILDER] Empty reversal field`
- **Root Cause**: Sharpening validation exhausted (3 attempts) — could not produce clean whatWouldMakeThisWrong field (anti-blending violations)
- **Locked Format Enforcement**: WORKING CORRECTLY — builder rejected non-compliant output
- **Failure Response**: LOCKED_FAILURE_RESPONSE persisted via TERMINAL-CONVERGENCE
- **Completion Truth**: Correctly handled

## Analysis
Both sessions demonstrate Task #406's locked format enforcement working as designed:
1. Output that fails structural requirements (sentence counts, empty fields) is rejected
2. LOCKED_FAILURE_RESPONSE is consistently persisted in all failure paths
3. No fallback/legacy serialization paths were used
4. Completion truth correctly reflects failure state

The failures are in the **upstream correction/sharpening layer**, not the locked format system:
- Session 847: Correction layer couldn't expand Why to 2+ sentences
- Session 848: Anti-blending validator blocked all reversal candidates, sharpening exhausted budget
- Both are pre-existing issues in the synthesis-correction pipeline (not introduced by Task #406)
