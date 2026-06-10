---
name: T2-B verdict field and invite-code concurrency
description: Raw T2-B session files store the verdict in `verdict`, not `adversarial_verdict`; invite code fails under concurrent load
---

**Rule:** When parsing raw T2-B output files from `benchmarks/competitive/track2/t2b*/`, use `d.verdict` to read the adversarial verdict. The field `d.adversarial_verdict` is always `undefined` in raw files — do not use it.

**Rule:** The bench invite code (set via env) fails with a concurrent-redemption conflict at `--concurrency 2` or higher. Always run `run-t2b-targeted.ts` with `--concurrency 1` for reliable sequential execution.

**Why:** The raw file format was established with `verdict` as the top-level field. The field name `adversarial_verdict` appears only in the audit report summaries, not in individual session files. The invite-code conflict is a DB-level race — two sessions try to redeem the same code simultaneously and one fails.

**How to apply:** Every script or data analysis that reads T2-B session files must use `d.verdict`. Any T2-B collection run must pass `--concurrency 1` to avoid invite-code redemption conflicts.
