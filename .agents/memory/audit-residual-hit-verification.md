---
name: Audit false-positive discipline for residual pattern hits
description: When a runtime-fix audit finds residual instances of a fixed anti-pattern (e.g. leftover hardcoded model strings after a centralization task), verify each hit is actually in-scope before flagging it as PARTIALLY-LIVE or filing a follow-up.
---

During a runtime-fix verification audit, a grep for a fixed anti-pattern (hardcoded `"gpt-4o"` literals) surfaced two residual hits after a "centralize the model constant" task was marked VERIFIED-LIVE for its primary call sites. On first pass these were flagged as a low-risk PARTIALLY-LIVE gap and a follow-up was drafted.

On closer inspection, neither hit was actually in scope for the audited task:
- One was a key in a static pricing lookup table (`MODEL_PRICING["gpt-4o"]`) — a data catalog entry, not a model-selection call site.
- The other belonged to a completely separate, unrelated integration (a generic chat feature), not the runtime being audited.

**Why:** Grep-based pattern audits find every textual match, not every relevant match. Treating "the string appears elsewhere in the repo" as evidence of an unfixed defect produces false positives and can lead to filing an inaccurate follow-up task against code that was never in scope.

**How to apply:** Before classifying a residual pattern hit as a live defect (PARTIALLY-LIVE/DEAD) or filing a follow-up about it, read the surrounding code to confirm: (1) it belongs to the same subsystem the original task targeted, and (2) it functions as the same kind of call site (not a lookup key, config table, or unrelated feature). If either check fails, reclassify as a false positive and say so explicitly in the ledger rather than leaving an inaccurate finding in place.
