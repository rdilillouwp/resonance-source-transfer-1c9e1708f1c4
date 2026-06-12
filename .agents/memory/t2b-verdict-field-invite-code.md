---
name: T2-B verdict field and benchmark invite-code pool
description: T2B scored JSON verdict field name; each concurrent slot needs its own invite code
---

**Rule:** When parsing raw T2-B output files from `benchmarks/competitive/track2/t2b*/`, use `d.verdict` to read the adversarial verdict. The field `d.adversarial_verdict` is always `undefined` in raw files — do not use it.

**Rule:** Each concurrent benchmark slot needs its own invite code. A single shared code causes every second+ concurrent session to hit viewOnly 403 ("already been used for a run").

**Current pool in DB:** BENCH-BASELINE, BENCH-B1, BENCH-B2, BENCH-B3, BENCH-B4 (all max_uses=1101, adaptive_calibration_enabled=false)

**Why BENCH-BASELINE stays viewOnly under concurrency:** It has 100+ prior sessions. The redemption endpoint returns the existing (viewOnly) token for codes with prior use when called concurrently. Fresh codes (B1-B4) work reliably because each redemption creates a new account.

**collect-track2.ts and collect-outputs.ts:** Both use `--invite-codes` pool; round-robin per task index; CONCURRENCY auto-derives from pool size. Always pass the full 5-code pool.

**For future benchmark cycles:** Create fresh codes (BENCH-Cn pattern) if the B1-B4 pool accumulates enough sessions to become viewOnly.

**How to apply:**
- Never use a single `--invite-codes CODE` for concurrent runs
- Always pass: `--invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4`
- Concurrency is automatically set to pool size; never override manually
- `d.verdict` (not `d.adversarial_verdict`) for raw T2-B file parsing
