# EXPRESS Mode — Brand Decision Recommendation

**Status:** Discovery (Task #767)
**Recommendation:** **Option B — Remove EXPRESS mode.**
**Date:** 2026-04-18

---

## 1. Current EXPRESS usage (production data)

Source: `sessions` table, full history (n = 8,105 sessions). Reproducible query:

```sql
SELECT
  COUNT(*) FILTER (WHERE route_profile = 'express' OR execution_mode = 'express') AS express_runs,
  COUNT(*) FILTER (WHERE route_profile != 'express' AND (execution_mode IS NULL OR execution_mode != 'express')) AS non_express_runs,
  COUNT(*) AS total_runs
FROM sessions;

-- Quality signal join
SELECT
  CASE WHEN s.route_profile='express' OR s.execution_mode='express' THEN 'express' ELSE 'non_express' END AS bucket,
  AVG(f.rating)::float AS avg_rating, COUNT(f.id) AS feedback_count
FROM feedback f JOIN sessions s ON s.id = f.session_id
GROUP BY 1;
```

| Bucket | Sessions | % of total |
|---|---:|---:|
| EXPRESS (`route_profile='express'` or `execution_mode='express'`) | **20** | **0.25%** |
| Non-EXPRESS | 8,085 | 99.75% |

Breakdown of EXPRESS runs:
- 17 `user`-mode, 3 `admin`-mode (smoke tests).
- Status: **20 / 20 completed**, 0 failed. (For context, non-EXPRESS has 5,824 failed runs across all profiles.)
- User-tier distribution: all 20 redeemed standard invite codes — no enterprise / API key traffic ever picked EXPRESS.
- Feedback ratings on EXPRESS sessions (`feedback` table): **0 rows.**
- `resonance_rating` / `engagement_score` populated for EXPRESS: **0 rows.**

**Read:** EXPRESS is functionally dormant. We have ~half a year of traffic and not a single qualitative signal. The 100% completion rate is meaningless at n=20 with only 2 phases executed.

## 2. Output quality delta vs ANALYZE

We cannot produce a clean benchmark delta, and the reason itself is informative.

The benchmark suite (`server/lib/benchmark/`) scores runs against 10 structural criteria (C1–C10: contradiction surfacing, evidence grounding, route-family containment, etc.) produced by **mid-pipeline phases (phase_4 through phase_22)**. EXPRESS routes execute only `phase_1` (Intake) and `phase_24` (Output Packaging) — **none of the phases that produce the artifacts the scorer reads**. Running the benchmark corpus through EXPRESS would either:
- Score every case as a structural failure (0/10), or
- Require building a parallel "EXPRESS scorer" with weaker criteria — which itself proves the brand point.

Qualitatively, the synthesizer already concedes the gap: every EXPRESS output ships with an appended disclaimer ("A full ANALYZE run would additionally surface…" — `final-answer-synthesizer.ts:2046`) and the attestation component renders EXPRESS as `certificationDepth: "preliminary"`. **The product already tells users the EXPRESS answer is incomplete.**

## 3. The two options

### Option A — EXPRESS becomes "Preview"
Rename to "Preview", strip the certificate aesthetic entirely (no Fingerprint icon, no attestation panel, distinct neutral-gray UI), label the output `UNCERTIFIED — PREVIEW ONLY`, and gate it behind an explicit "I want a fast estimate" toggle (not a default route).

Cost:
- New UI surface (preview component, separate result page treatment).
- Mode-selector copy revision across `command-input.tsx`, `comparison-panels.tsx`, `attestation-summary.tsx`.
- Documentation, marketing copy update, support for two distinct output contracts.
- Ongoing maintenance of a second output pipeline used by 0.25% of traffic.

Benefit: keeps a fast lane for genuinely trivial inputs (factual lookups, math, definitions). The EXPRESS_SIGNALS regex in `routes.ts` already auto-classifies these.

### Option B — Remove EXPRESS
Delete `EXPRESS_ROUTE`, `EXPRESS_BUDGET_OVERRIDE`, `EXPRESS_SIGNALS`, the `"express"` branches in route detection, the EXPRESS appendix in the synthesizer, and the EXPRESS arms in the mode selector. Auto-classified factual inputs continue to flow through the normal route — the governor's `LOW` tier already handles them with `single_shot` synthesis (see `TIER_SYNTHESIS_BUDGETS.LOW`), so they remain fast without a separate brand.

Cost: one focused refactor, ~1 day of work; small migration to relabel the 20 historical EXPRESS sessions in admin views (or leave as-is with a frozen label).

Benefit: removes the brand contradiction; one product, one promise, one certificate; smaller surface area to test, document, and benchmark; the live-input analyzer already gives users the "this looks simple" speed signal without a separate mode.

## 4. Recommendation: **Option B — Remove EXPRESS**

Three reasons, in order:

1. **Brand integrity.** Every EXPRESS run today already carries an apology in its output. A product that ships a disclaimer telling the user the answer is incomplete is not a product — it's a feature flag with marketing. Either we own the certificate or we don't.
2. **Negligible usage with no quality signal.** 0.25% of runs and zero ratings means we have no evidence anyone wants EXPRESS, and removing it costs ~20 historical sessions of UI label cleanup.
3. **The fast lane already exists.** The governor's `LOW` tier (single-shot synthesis, 8-call budget, 120s timeout) is roughly the same speed envelope as EXPRESS for trivial inputs, but runs the full structural checks. Users who want fast get fast — they just also get the certificate.

Option A is defensible only if leadership has committed roadmap intent to a free/preview tier of the product. If that is not on the roadmap, A is dead weight.

## 5. Decision needed from the user

Pick one:
- **B (recommended):** Remove EXPRESS. File implementation follow-up.
- **A:** Keep as "Preview" with full uncertified rebrand. File implementation follow-up.
- **Defer:** Leave EXPRESS as-is and revisit after a roadmap conversation about a free preview tier.

## 6. Follow-up implementation work

Filed as **task #795 — "EXPRESS mode (implementation): execute the chosen direction"**. It is parked pending the decision in §5 and will, depending on that decision:
- **B:** Strip EXPRESS from `execution-governor.ts`, `routes.ts` (EXPRESS_ROUTE / EXPRESS_SIGNALS / `executionMode='express'` branches), `final-answer-synthesizer.ts` (depth-preview appendix), `command-input.tsx` / `comparison-panels.tsx` / `attestation-summary.tsx`. Add admin-view label fallback for the 20 historical EXPRESS sessions.
- **A:** Rename throughout to "Preview", introduce `certificationDepth='preview'` as a first-class value, build a distinct preview result component, gate behind explicit user opt-in, update marketing/docs copy.
