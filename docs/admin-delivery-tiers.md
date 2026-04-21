# Admin Diagnostics: Delivery Tiers and Blocking Failures

> Companion to Task #911 (Delivery Tiers V1) and Task #923
> (Admin diagnostics for blocking vs non-blocking failures).

The system classifies every completed run into one of three canonical
delivery tiers. The tier is computed once by the deterministic assessor in
`shared/delivery-tier.ts` and read by every surface (result view, exports,
PDF, session detail, comparison panels, API responses). No surface invents
its own tier logic.

## The three tiers

| Tier         | Meaning                                                                 |
|--------------|-------------------------------------------------------------------------|
| `CERTIFIED`  | A usable answer was produced **and** the full certification path passed. |
| `PROVISIONAL`| A usable answer was produced, **but** the certification path did not fully pass. The answer is preserved and shown — never replaced with a generic apology. |
| `FAILED`     | No usable answer was reached. Core reasoning required for the conclusion did not complete cleanly. |

## Answer-path vs cert-path failures

Two different failure axes drive the tier assignment. Admins can inspect
both axes in the **Delivery Tier &amp; Blocking Failures** section of any
admin run detail page.

### Answer-critical failures (`answer_critical_failures`)

Failures on the **answer path**. These destroy the usability of the
result itself — e.g. the resolver could not produce a public answer, the
final string was reclassified as a withhold message, or no candidate
output cleared the minimum-length / containment gates.

Any non-empty `answer_critical_failures` list forces the tier to
`FAILED`, regardless of certification state.

### Non-answer-critical failures (`non_answer_critical_failures`)

Failures on the **certification path**. These do not destroy the usable
answer but they did block the certification verdict — e.g. validator
non-pass, missing required cert artifacts, integrity gate degradation,
or a quality gate that fell short.

A run with a usable answer plus one or more non-answer-critical failures
lands in `PROVISIONAL` rather than being blanked out. The user still sees
the analysis; the banner just tells them to treat it as informed rather
than fully certified.

### Blocking failures (`blocking_failures`)

The union of the two lists above. Useful for "show me everything that
went wrong" displays without forcing admins to merge two arrays.

## Where to look in the admin UI

- **Admin run detail (`/session/:id/view` while unlocked as admin)** —
  the **Delivery Tier &amp; Blocking Failures** section shows the tier
  badge, both `usable_answer_exists` / `certification_passed` booleans,
  and the two failure lists side-by-side, with the union list below.

- **Admin sessions list (`/sessions`, embedded in Sessions hub)** —
  every completed row shows a small `CERTIFIED` / `PROVISIONAL` /
  `FAILED` badge next to the status. The tier filter dropdown buckets
  the table by tier (or `Unrated` for runs with no canonical
  assessment yet). Top-bar tally chips show per-tier counts so
  operators can spot tier drift over time.

- **Admin benchmarks dashboard (`/admin/benchmarks`)** — the
  benchmark dashboard renders four canonical-tier bucket cards
  (`CERTIFIED`, `PROVISIONAL`, `FAILED`, `UNRATED`) with counts and
  percentages of all benchmark-result rows in the active scope (run
  filter applies). A tier filter dropdown narrows the per-benchmark
  result lists, aggregate stats (win rate, score deltas, category
  win-rates), and the metric averages to a single tier. Tiers are
  derived from the canonical assessor against the `pipeline_session_id`
  recorded for each benchmark result, so dashboard buckets always match
  the per-session detail view.

## API surfaces

- `GET /api/sessions/:id/status` — returns `terminalAssessment` on
  every completed run when the `DELIVERY_TIERS_V1` kill switch is on.
- `GET /api/public/session/:id/view` — same, mirrored for the detail
  page and exports.
- `GET /api/admin/sessions/delivery-tiers` *(admin-only, Task #923)* —
  returns `{ enabled, assessments: { [sessionId]: TerminalAssessment } }`
  for every completed run. Used by the sessions list to bucket and
  filter without re-running the full status assembler per row.
- `GET /api/admin/benchmarks` and `GET /api/admin/benchmarks/aggregate`
  *(admin-only, Task #923)* — accept an optional `?tier=` filter
  (`CERTIFIED`, `PROVISIONAL`, `FAILED`, or `UNRATED`). The aggregate
  endpoint additionally returns `deliveryTierCounts`,
  `deliveryTiersEnabled`, `appliedTierFilter`, and
  `totalResultsUnfiltered` so the dashboard can render bucket cards
  without a second round-trip. Each result row in the listing endpoint
  is decorated with a `deliveryTier` field derived from its
  `pipeline_session_id`.

## Kill switch

Everything above is gated by `runtimeFeatureFlags.deliveryTiersV1`. When
the flag is OFF, server endpoints return `terminalAssessment: null` and
the admin sessions list omits the tier filter / badges entirely. Clients
fall back to the legacy heuristic (status + integrity score). This lets
us roll out tier UI without altering certification, validator, decision,
risk, or confidence semantics.
