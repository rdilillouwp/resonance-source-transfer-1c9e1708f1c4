---
name: Unified benchmark comparator separation
description: Live RESONANCE sessions and direct comparison-model calls are separate benchmark activities with independent completion times.
---

The unified benchmark may complete GPT/Claude comparison answers before RESONANCE production sessions deliver. That is expected when comparisons are direct provider calls; only RESONANCE orders represent live production users and must satisfy the configured live-user concurrency.

**Why:** Direct model calls are usually faster than RESONANCE's multi-phase production pipeline. Treating comparator completion as evidence of a bad prompt set or failed live collection causes an unnecessary stop.

**How to apply:** Keep the current fixture catalog unchanged, track live RESONANCE session concurrency separately, and do not stop solely because comparison artifacts arrive before corresponding production answers. Stop only for an actual hard-stop condition or an explicitly invalid collection contract.