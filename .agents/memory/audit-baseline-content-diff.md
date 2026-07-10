---
name: Audit baseline drift verification method
description: How to safely regenerate a structural-proof audit baseline (route-profile-read-sites.json style) and confirm it's pure line-shift, not new/removed/reclassified sites.
---

When a structural-proof scanner baseline (e.g. `*-read-sites.json`) fails only due to line-number drift from unrelated intervening edits, don't manually eyeball old vs new line numbers to decide if a site is "the same." Instead:

1. Back up the old baseline before running `--write`.
2. After regen, group both old and new site lists by a content key: `file + context + name` (ignore line/column).
3. Compute: sites in new-only-keys (truly new), sites in old-only-keys (removed), and same-key groups whose bucket/classification multiset changed (reclassified).
4. Only treat drift as "safe pure line-shift" when all three sets are empty and total counts match.
5. To fix a reviewed-exceptions file after a confirmed pure line-shift: for each exception, find its old site by exact (file,line,column), locate its index within the old content-key group, and take the same index from the new content-key group to get the corrected line/column. This preserves correct exception-to-site mapping even when multiple sites share identical context text.

**Why:** Manual/approximate line-number matching after a `--write` baseline regen risks silently dropping legitimate reviewed exceptions or approving a genuinely new/reclassified site as "just drift" — the task's audit constitution requires proof, not assumption, that no new unreviewed site slipped through.

**How to apply:** Any RESONANCE task involving `route-profile-precedence-scan.ts --write` or similar audit-baseline regeneration must follow this diff method before touching the exceptions/reviewed-sites file.
