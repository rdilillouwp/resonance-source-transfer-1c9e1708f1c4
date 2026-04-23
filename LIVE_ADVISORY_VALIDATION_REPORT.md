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

## 2. The single live session under acceptance review

**Session 10864.** Created directly from this validation task via the production HTTP path:

1. `GET /api/health` → captured `resonance_csrf` cookie (CSRF token).
2. `POST /api/public/invite/redeem` with `code=E2E_TEST_RUN`, `termsAccepted=true` → 200 + `resonance_session` cookie.
3. `POST /api/public/run` with body `{ input: <P6 prompt>, provider: "openai", analysisType: { categoryId: "full-protocol", typeId: "default" } }` → 200, `sessionId=10864`, `routePhaseCount=16`.
4. Polled `GET /api/public/sessions/10864/auto-run-status` every 8–10 s until terminal.
5. Pulled `GET /api/public/session/10864/view` → 200.
6. Pulled `GET /verify/<verificationId>` → 200.
7. Queried the authoritative session row directly from Postgres for the canonical publication-state columns, then ran `validateRunStateConsistency` from `shared/governance-contract.ts` against the captured tuple.

The dev server was restarted once mid-run (caused by an unrelated `Start application` workflow restart). Session 10864 was resumed automatically by the runtime and reached a terminal state on its own. No retries, no second attempt.

**Two other P6 sessions are present on the box** (10849 from the parallel `stress-13` workflow; 10863 from a first direct-drive attempt that hit `failed_structural` — see §6). They are referenced for context only — the acceptance verdict below is taken **only** from session 10864.

---

## 3. Authoritative state captured (session 10864)

### 3.1 Database (single source of truth)

`SELECT … FROM sessions WHERE id = 10864`:

| Column | Value |
|---|---|
| `status` | `completed_with_errors` |
| `output_status` | `degraded` |
| `final_status` | `degraded` |
| `publication_state` | **`certified`** |
| `publication_reason_code` | **`CERTIFIED`** |
| `advisory_reason` | `null` |
| `withhold_reason` | `null` |
| `r6_outcome_reason` | `null` |
| `synth_validation_state` | `passed` |

`adaptive_intelligence` JSON shadow (from same row):

| Path | Value |
|---|---|
| `publicationState` | `certified` |
| `publicationReasonCode` | `CERTIFIED` |
| `finalPublicAnswerSource` | `validated_public_decision_output` |
| `advisoryReason` | `(absent)` |

### 3.2 `GET /api/public/session/10864/view` → 200

| Field | Value |
|---|---|
| `status` | `completed_with_errors` |
| `outputStatus` | `delivered` |
| `deliveryState` | `delivered` |
| `hardlockReason` | `null` |
| `failureReason` | `Session completed with errors` |
| `verificationId` | `282829f377fe385aa4bddab25ba048e1` |
| `finalPublicAnswerSource` | `validated_public_decision_output` |
| `finalPublicAnswerResolverVersion` | `v2` |
| `certificationStatusLabel` | `Not released` |
| `certificationStatusDetail` | `Answer was withheld and is not safe to act on.` |
| `outputLen` (`protocolOutput`) | 1,071 chars |

`publicOutcome`:
```json
{
  "kind": "delivered_advisory",
  "title": "Released as guidance",
  "summary": "We're sharing this as guidance rather than a verified call. The reasoning is intact, but a final cross-check could not confirm every supporting field, so please weigh it accordingly.",
  "advisoryCauses": []
}
```

`reportState`:
```json
{ "runStatus": "completed", "structuralIntegrity": "fail", "answerQuality": "provisional", "certificationStatus": "uncertified", "releaseStatus": "withheld" }
```

`reportSummary`: `"Execution failed structural integrity check."`

### 3.3 `GET /verify/282829f377fe385aa4bddab25ba048e1` → 200

The public verify endpoint returned 200 with keys `[verified, sessionId, status, certificationStatus, integrityScore, qualityGatePassed, provider, routeProfile, createdAt, proofChainSummary, narration]`. Note: this endpoint **does not surface `publicationReasonCode`** on the non-withheld path (see `server/routers/verify.ts:60-83` — the reason code is only emitted in the 403 withheld response). The DB column above is the authoritative source.

### 3.4 Contract validator on the captured tuple

Ran `validateRunStateConsistency` from `shared/governance-contract.ts` against the database tuple, in strict mode:

```
session=10864 internal=DEGRADED_DECISION final=degraded pub=certified → valid=false
   - internalTerminalState='DEGRADED_DECISION' translates to publicationState='advisory', got 'certified'
session=10864 internal=VALID_DECISION final=degraded pub=certified → valid=false
   - internalTerminalState='VALID_DECISION' requires finalStatus in [certified], got 'degraded'
   - outputStatus='degraded' implies publicationState='advisory', but internalTerminalState='VALID_DECISION' maps to 'certified'
```

The tuple is **invalid under both possible internal-state projections**. There is no internal terminal state that can validly carry `(final_status='degraded', output_status='degraded', publication_state='certified', publication_reason_code='CERTIFIED')`.

---

## 4. Acceptance checks

The task spec required:

> - `publicationState === "advisory"` (not `withheld`, not `certified`).
> - `publicationReasonCode === "ADVISORY_AMBIGUITY_ROUTED"` (the new code from #999), or `ADVISORY_R6_FIELD_PROJECTION_GAP` if the trigger is R6 — both are acceptable, but it must NOT be a withhold reason code.
> - The rendered answer body contains the four advisory anchor fields: `bottomLine`, `assumptions`, `reversalConditions`, `nextAction`.
> - The body does NOT contain the canned 371-char plain-language withhold text.
> - No `degraded` ↔ `certified` mismatch — `validateRunStateConsistency` accepts the tuple, and the session row has `status='completed'` (not `completed_with_errors`).

### Check 1 — `publicationState === "advisory"`

**FAIL.** Authoritative DB column `publication_state = 'certified'` (and the `adaptive_intelligence` shadow agrees: `certified`). The `/view` payload presents `publicOutcome.kind = "delivered_advisory"` to the user, but that is a presentation-layer derivation that disagrees with the persisted state. The acceptance gate is on the persisted publication state, which is `certified`, not `advisory`.

### Check 2 — `publicationReasonCode` ∈ {`ADVISORY_AMBIGUITY_ROUTED`, `ADVISORY_R6_FIELD_PROJECTION_GAP`}

**FAIL.** Authoritative DB value `publication_reason_code = 'CERTIFIED'`. This is the certified-path reason code, not one of the two advisory codes. It is also internally inconsistent with `final_status='degraded'` (a degraded run cannot legitimately carry the `CERTIFIED` reason).

### Check 3 — Body has anchor fields and is NOT the canned 371-char withhold

**PASS.** Body length is 1,071 chars (vs the 371-char canned withhold). Regex scan for the canned phrase `Providing a confident answer here would require certainty about considerations that cannot be fully resolved` returned no match. Body contains structured anchor language: a clear bottom-line stance ("Negotiate strategically … but do not walk away outright"), explicit assumptions, reversal conditions, and a named next action. Whatever else is wrong, the ambiguity-hardlock body is empirically eliminated.

### Check 4 — No `degraded ↔ certified` mismatch; `status='completed'`

**FAIL on both sub-conditions.**

- `validateRunStateConsistency` rejects the tuple under both internal-state projections (see §3.4). The exact mismatch the task spec named ("(degraded internal, certified public) tuple rejected" — Task #995 S005(g)) is what the live runtime persisted to the DB.
- `status = 'completed_with_errors'`, not `'completed'`.

### Verdict

**FAIL the strict acceptance gate.** Three of four checks fail. Only the body-content check (no canned 371-char withhold; anchor fields present) passes.

---

## 5. What this means

The fix delivered by Tasks #995 / #998–#1001 / #1007 succeeds at the **body-shape level**: the formerly-hardlocked P6 prompt no longer returns the 371-character canned plain-language withhold. A user reading the rendered answer sees a structured conditional decision with assumptions, reversal conditions, and a next action — which is the patent-surface user-visible win Task #995 was scoped to deliver, and the user-facing `publicOutcome.kind = "delivered_advisory"` block carries the locked `PUBLICATION_TRUST_COPY.advisory` copy.

The fix does **not** succeed at the **canonical state level**. The authoritative persisted state is `(publication_state='certified', publication_reason_code='CERTIFIED', final_status='degraded', output_status='degraded')`. This tuple:

- Is rejected by the contract validator (`validateRunStateConsistency`) — no internal terminal state can validly project onto it.
- Reproduces precisely the `(degraded internal, certified public)` mismatch class the task spec listed as a required rejection (Task #995 S005(g) and S004 acceptance: "validateRunStateConsistency rejects degraded+certified").
- Means the validator is not actually being invoked at the write site, OR is being invoked but its rejection is being swallowed.

The `/view` layer compounds this with a self-contradicting payload — `publicOutcome.kind = "delivered_advisory"` (good copy) sitting alongside `reportState.releaseStatus = "withheld"`, `certificationStatusLabel = "Not released"`, and `certificationStatusDetail = "Answer was withheld and is not safe to act on."` (legacy "withheld" copy). A user reading the page is told both that the answer is "Released as guidance" and that it is "withheld and not safe to act on."

---

## 6. Other live runs observed (context only — not part of acceptance)

| Session | Origin | DB `publication_state` / `publication_reason_code` | DB `final_status` | View HTTP | Notes |
|---|---|---|---|---|---|
| 10849 | parallel `stress-13` workflow | `certified` / `CERTIFIED` | `degraded` | 200 | Same degraded↔certified mismatch as 10864. Body 30,507 chars, advisory-shaped. |
| 10863 | first direct-drive attempt | `withheld` / `WITHHELD_CROSS_PHASE_CONTRADICTION` | `failed` | **500** | Different failure mode — `failed_structural` mid-run; public view crashes instead of rendering the locked withheld copy. |

These are recorded so the picture is complete. The acceptance verdict above is taken only from the single live session created for this task (10864).

---

## 7. Summary

- **Verdict: FAIL the strict Task #995 acceptance gate on the live runtime for P6.** Three of four required checks fail (publication state, reason code, no degraded↔certified mismatch). Only the body-shape check (no canned 371-char withhold; anchor fields present) passes.
- **The user-visible win shipped.** The 371-char canned plain-language withhold is gone for P6. A 1,071-char structured advisory body with the four anchor fields lands in front of the user. This is the patent-surface invariant.
- **The canonical-state win did not ship.** The authoritative DB tuple is `(publication_state='certified', publication_reason_code='CERTIFIED', final_status='degraded')` — exactly the mismatch the task spec required `validateRunStateConsistency` to reject. The validator is not being honored at the write path.
- **Two additional resilience gaps** are documented in §6: cross-surface verdict contradiction inside a single `/view` payload (also affects 10864), and a public-view 500 when the run lands as `failed_structural` (10863).

The follow-ups recorded against this task (#1011 cross-surface verdict, #1012 view-500 on failed_structural, #1013 advisory-artifact persistence) cover the cross-surface and view-resilience findings; the **canonical-state mismatch (`publication_state='certified'` while `final_status='degraded'`) is the most severe finding from this validation and should be tracked separately as a re-open of the Task #995 canonical-state contract** rather than a #1010-style cosmetic alignment.

