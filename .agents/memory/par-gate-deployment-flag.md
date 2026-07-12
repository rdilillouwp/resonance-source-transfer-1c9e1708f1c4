---
  name: PAR gate deployment flag PAR_QUALITY_GATE_ENFORCEMENT_V2
  description: The PAR quality gate hardening (Task #2367) is gated behind this flag. Must remain OFF until Task #2368 (obligation model) is merged and verified in production.
  ---

  **Flag name:** PAR_QUALITY_GATE_ENFORCEMENT_V2

  **Why needed:** Gate hardening (removing canonical fast-pass, removing heading-as-action, hardening soft failures) increases PAR gate failures. Without improved synthesis prompts (#2368), this cascades more sessions to failsafe/withhold, crashing PAR certification and publication rates.

  **Deployment sequence:**
  1. Merge #2367 with flag OFF by default (flag absent = old behavior)
  2. Merge #2368 (obligation model + improved synthesis prompts)
  3. Verify PAR output quality improves in production (check synthesized_output, check audit logs for obligation satisfaction)
  4. Enable PAR_QUALITY_GATE_ENFORCEMENT_V2=1 in workflow env
  5. Monitor advisory/certified/withheld ratios for PAR sessions

  **Where to add:**
  - server/lib/runtime/feature-flags.ts: parQualityGateEnforcementV2: featureFlagActive("PAR_QUALITY_GATE_ENFORCEMENT_V2")
  - Steps 2–5 of Task #2367 check this flag before enforcing

  **How to apply:** Never enable before #2368 is in production. In the workflow Start application command, add PAR_QUALITY_GATE_ENFORCEMENT_V2=1 as the final enablement step.
  