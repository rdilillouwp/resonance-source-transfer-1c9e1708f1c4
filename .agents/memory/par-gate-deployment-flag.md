---
name: PAR gate deployment flag PAR_QUALITY_GATE_ENFORCEMENT_V2 — FIXED, defaults ON
description: FIXED — V2 defaults ON (readBoolEnv(..., true)) since Task #2368 merged; flag is now a kill switch, not a feature gate to enable.
---

## FIXED

`PAR_QUALITY_GATE_ENFORCEMENT_V2` now defaults **ON** via `readBoolEnv("PAR_QUALITY_GATE_ENFORCEMENT_V2", true)`. Task #2368 (obligation model + improved synthesis prompts) has merged and is in production.

## Invariant: flag is a kill switch

- Unset / absent → gate enforcement is **active** (ON by default)
- `PAR_QUALITY_GATE_ENFORCEMENT_V2=0` → gate enforcement disabled (emergency rollback only)

## How to apply

- Do NOT add `PAR_QUALITY_GATE_ENFORCEMENT_V2=1` to the workflow command — it defaults ON without it.
- To disable in an emergency, set `PAR_QUALITY_GATE_ENFORCEMENT_V2=0` in the workflow environment.
- Tests that need the gate OFF must set `process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = "0"` (not "false").
- The gate controls: canonical fast-pass removal, headings-as-actions removal, soft-failure hardening for PAR routes.
