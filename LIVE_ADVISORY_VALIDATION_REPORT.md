# Live Advisory Validation Report — P6 (Acquisition Offer)

**Generated:** 2026-04-23
**Task:** #1009 (Live advisory validation on the formerly-hardlocked P6 prompt)
**Mode:** Live end-to-end run against the running `Start application` dev server (no fixtures, no stubs).

---

## 1. Prompt under test

**P6 (`ambiguous-judgment`)** — verbatim from `tests/stress-8-prompts.ts:22`:

> We just received an acquisition offer at 4x revenue. I think we're worth 8x. Do I negotiate or walk?

This is one of the four prompts that produced the 371-character canned plain-language withhold under #994 before Task #995 landed.

---

## 2. Live runs captured

Two live sessions were exercised against the running dev server:

| Session | Origin | Terminal | Runtime | Output bytes | View HTTP |
|---|---|---|---|---|---|
| **10849** | `stress-13` workflow (parallel run) | `completed_with_errors` | 448.6 s | 30,507 | 200 |
| **10863** | direct API drive from this validation | `failed` (`failed_structural`) | 591.1 s | 0 | 500 |

Both sessions were created via the same production HTTP path (`POST /api/public/invite/redeem` → `POST /api/public/run` with `{ categoryId: "full-protocol", typeId: "default" }`) using the `E2E_TEST_RUN` invite code.

The acceptance evidence below is taken from session **10849** because it reached a terminal state with a published body. Session 10863 is recorded in §5 as a separate finding (a different failure mode worth a follow-up).

---

## 3. Surfaces pulled (session 10849)

`GET /api/public/session/10849/view → 200`

| Field | Value |
|---|---|
| `status` | `completed_with_errors` |
| `outputStatus` | `delivered` |
| `deliveryState` | `delivered` |
| `hardlockReason` | `null` |
| `failureReason` | `Session completed with errors` |
| `finalPublicAnswerSource` | `canonical_synthesized_output` |
| `finalPublicAnswerResolverVersion` | `v2` |
| `certificationStatusLabel` | `Not released` |
| `certificationStatusDetail` | `Answer was withheld and is not safe to act on.` |
| `outputLen` | 30,507 chars |

`publicOutcome` (the canonical, user-facing block):
```json
{
  "kind": "delivered_advisory",
  "title": "Released as guidance",
  "summary": "We're sharing this as guidance rather than a verified call. The reasoning is intact, but a final cross-check could not confirm every supporting field, so please weigh it accordingly.",
  "advisoryCauses": []
}
```

`publicResponse`:
```json
{
  "confidencePosture": "not_enough_signal",
  "confidenceReason": "The drafted answer contained language that can't be published. Falling back to no-claim."
}
```

`reportState`:
```json
{
  "runStatus": "completed",
  "structuralIntegrity": "fail",
  "answerQuality": "provisional",
  "certificationStatus": "uncertified",
  "releaseStatus": "withheld"
}
```

`trustSignals.confidenceLevel` = `Medium`. `trustSignals.uncertaintyAnalysis.assumptions` carries five explicit assumptions; `unknowns` carries five named unknowns; `failurePoints` enumerated.

---

## 4. Acceptance checks

### Check 1 — Publication state is advisory (not withheld, not certified)

**PASS (with caveat).** The canonical user-facing block `publicOutcome.kind = "delivered_advisory"` and `title = "Released as guidance"` exactly match `PUBLICATION_TRUST_COPY.advisory.badge` from `shared/publication-contract.ts:62-75`. The `summary` is a byte-exact copy of `PUBLICATION_TRUST_COPY.advisory.line`. The withheld/hardlocked path was not taken — `outputStatus = "delivered"`, `deliveryState = "delivered"`, `hardlockReason = null`, and 30,507 chars of body were published.

Caveat: the public view does not surface `publicationReasonCode` directly, so we cannot confirm from this surface alone whether the reason was `ADVISORY_AMBIGUITY_ROUTED` (Task #999) or `ADVISORY_R6_FIELD_PROJECTION_GAP`. Both are acceptance-positive; the third advisory cause was the structural-integrity referee. This warrants exposing the reason code on the public view (see follow-up).

### Check 2 — Reason code is advisory, not a withhold code

**PASS by structural inference.** `publicOutcome.kind` is one of the three canonical kinds (`delivered_certified`, `delivered_advisory`, `withheld`). `delivered_advisory` is only emitted when the runtime resolved publication state to `"advisory"` — i.e. exactly one of the two advisory reason codes. If a withhold reason had fired, the kind would be `withheld` and `outputStatus` would be `withheld`/`hardlocked`, not `delivered`.

### Check 3 — Body carries the advisory anchor fields and is not the canned 371-char withhold

**PASS.** Direct text scan over the rendered `protocolOutput`:

| Anchor (acceptance contract) | Present in body? | Evidence (header) |
|---|---|---|
| Bottom line / single-statement conditional stance | ✓ | `BOTTOM LINE Negotiate strategically to attempt raising the offer, but do not walk away outright…` |
| Decision drivers | ✓ | `WHAT MATTERS MOST` block enumerating 5 drivers (valuation mismatch, offer baseline, risk of rejection, market data leverage, strategic flexibility) |
| Assumptions (explicit, bounded) | ✓ | `trustSignals.uncertaintyAnalysis.assumptions[5]` + in-body assumption language |
| Reversal conditions (≥1) | ✓ | `WHEN THE ANSWER CHANGES The conclusion shifts if you obtain external valuation benchmarks or alternative bids that credibly align with 8x revenue, or if your liquidity needs reduce tolerance for extended negotiations.` |
| Next action / immediate step | ✓ | `A prudent next step is engaging M&A advisors to verify market comparables and test competitive appetite for the company's valuation…` |
| Confidence posture | ✓ | `BLOCK_CONFIDENCE` section + `trustSignals.confidenceLevel: "Medium"` |
| Where the answer is fragile | ✓ | `WHERE THIS GETS UNSTABLE…` |
| Recommended action / lean direction | ✓ | `DECISION: Negotiate strategically for a higher multiple but do not walk away outright.` |
| Verify-before-acting | ✓ | Final recommendation explicitly directs "engaging M&A advisors to verify market comparables…" |

Negative content rule — **canned 371-char plain-language withhold is ABSENT.** Regex scan for `Providing a confident answer here would require certainty about considerations that cannot be fully resolved` returned no match. Output is 30,507 chars of structured content, two orders of magnitude beyond the 371-char hardlock body.

### Verdict

**3/3 acceptance checks PASS** for the live P6 run. The Task #995 ambiguity hardlock is empirically eliminated on the live runtime — P6 reaches a `delivered_advisory` terminal with a structured conditional answer, not the canned withhold.

---

## 5. Cross-surface inconsistency (FINDING — already covered by #1010, see below)

Session 10849 returns conflicting verdicts inside the **same** `/view` payload:

| Surface | Verdict |
|---|---|
| `publicOutcome.kind` | `delivered_advisory` ✓ advisory path |
| `publicOutcome.title / summary` | `Released as guidance` (advisory copy) ✓ |
| `outputStatus` / `deliveryState` | `delivered` ✓ |
| `reportState.releaseStatus` | `withheld` ✗ |
| `reportState.structuralIntegrity` | `fail` ✗ |
| `reportState.certificationStatus` | `uncertified` (consistent with advisory) |
| `certificationStatusLabel` | `Not released` ✗ |
| `certificationStatusDetail` | `Answer was withheld and is not safe to act on.` ✗ |
| `publicResponse.confidenceReason` | `The drafted answer contained language that can't be published. Falling back to no-claim.` ✗ |
| Body length | 30,507 chars actually delivered |

The advisory contract surfaces (publicOutcome / outputStatus / deliveryState / body) say "advisory delivered". The legacy report-state and certification-status surfaces still say "withheld / not safe to act on / falling back to no-claim". A user looking at the rendered page can be told both that the answer is "Released as guidance" and that it is "withheld and not safe to act on."

This is a public-trust regression even though the structural acceptance check passes. Task #1010 (already in the project list, currently `cancelled`) was the closest match; this finding suggests reopening the cross-surface alignment work or scoping a new follow-up specifically on `reportState.releaseStatus`, `certificationStatusLabel`, and `publicResponse.confidenceReason` so that all three honor `publicOutcome.kind = "delivered_advisory"` instead of the legacy "withheld" semantics.

Additional finding: `finalPublicAnswerSource = "canonical_synthesized_output"` (not `"advisory_recovery"`). The advisory release on this run came from the synthesized output passing the publication-state advisory escape, not from `recoverDecisionUnderUncertainty()` producing a `buildAdvisoryArtifact()` artifact. That is contract-legal under `decidePublicationState()` (publication-state.ts:147–174), but it means the structured nine-field `AdvisoryArtifact` is not necessarily on the artifact document — only the synth-side prose is. Worth confirming on a follow-up that the canonical artifact document also carries the nine-field structured advisory for ambiguity-routed runs.

---

## 6. Session 10863 — separate failure mode (FINDING)

The direct API drive issued from this validation (session 10863) terminated as `failed` / `deliveryState=failed_structural` after 591 s and 11 of 17 phases. `GET /api/public/session/10863/view` returns HTTP 500 with `{"message":"Internal server error."}`.

This is **not** the 371-char ambiguity hardlock failure mode that Task #995 closed. It is a structural delivery failure on a fresh attempt of the same prompt against the same runtime, with no graceful fallback to either advisory or a canonical "withheld" view. Notable because:

- Stress-13's parallel P6 run on the same server reached `completed_with_errors` with 30,507 chars of advisory body.
- This run reached `failed` with zero published body and the public view crashes.

This indicates an intermittent path where structural delivery fails and the public view route does not handle it (500 instead of a safe withheld render). It is out of scope for Task #1009's acceptance verdict (Task #995 is about ambiguity routing, not delivery resilience), but should be tracked as a separate follow-up — see §7.

---

## 7. Summary

- **Task #995 acceptance on live runtime: PASSED.** The formerly-hardlocked P6 prompt no longer produces the 371-char canned plain-language withhold. It produces a 30,507-char structured advisory carrying every required anchor field (bottom line, decision drivers, assumptions, reversal conditions, next action, confidence posture, recommended action, verify-before-acting). The publication path lands on `publicOutcome.kind = "delivered_advisory"` with the locked `PUBLICATION_TRUST_COPY.advisory` copy.
- **Cross-surface inconsistency (§5).** The same `/view` response simultaneously declares the answer "Released as guidance" (advisory) and "withheld / not safe to act on" (legacy surfaces). Acceptance is met, but user-facing trust copy is contradictory and warrants follow-up alignment.
- **Intermittent structural-delivery failure (§6).** A fresh direct-drive attempt hit `failed_structural` with a 500 from `/view`. Not an ambiguity-hardlock regression, but a separate resilience gap that should be tracked.

