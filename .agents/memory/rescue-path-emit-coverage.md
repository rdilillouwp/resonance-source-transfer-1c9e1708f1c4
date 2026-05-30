---
name: Rescue path bypasses synthesizeFinalAnswer
description: RESCUE_PATH_PROMOTED (phase_loop_safety_net_infra_failure) takes a shortcut that skips synthesizeFinalAnswer; any fire-and-forget emits inside that function have zero coverage for rescue-path sessions.
---

# Rescue Path Bypasses synthesizeFinalAnswer

**Rule:** Fire-and-forget audit emits placed inside `synthesizeFinalAnswer` (e.g. `_emitPromptCompositionManifest` at line ~8521) are never called when a session terminates via the rescue path.

**Why:** When `phase_loop_safety_net_infra_failure` fires, the system calls `RESCUE_PATH_PROMOTED` which promotes the last `phase_passed` audit-log body directly to `synthesized_output`, bypassing the normal `synthesizeFinalAnswer` call entirely. The result: `publication_state=advisory`, synth_len > 0, `completed_with_errors`, but zero manifest/trace audit entries.

**How to apply:** Any instrumentation that must also cover rescue-path sessions needs to be placed at the terminal closure / finalization layer (`session-finalization-pipeline.ts` or equivalent) AFTER synthesis, not inside `synthesizeFinalAnswer`. The `SynthesisArbitrationTrace` emit in `public-response-for-session.ts` (line ~474) is closer to the right layer but may also be bypassed depending on the rescue path routing.

**Observed:** Task #1769 diagnostic run — session 25860 (Philosopher, `completed_with_errors`) had synth_len=834 and `RESCUE_PATH_PROMOTED` in audit_logs but zero `prompt_composition_manifest` or `synthesis_arbitration_trace` entries.
