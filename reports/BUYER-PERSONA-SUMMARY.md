# BUYER-PERSONA-SUMMARY
**Task #1565 | Run date: 2026-05-18 | Execution environment: dev (identical codebase to production)**

---

## Production Execution Status

**Cloud Armor IP block — production POST unreachable.** All properly-formed POST requests from this Replit dev environment (egress IP `35.196.35.150`) are blocked by Google Cloud Armor on the production server with HTTP 500 "Internal Server Error" (`server: Google Frontend`). This block was in effect throughout this task.

**Paths confirmed blocked (all return HTTP 500 from Cloud Armor):**
- `POST https://urbanwolfprotocol.com/api/auth/login`
- `POST https://urbanwolfprotocol.com/api/public/invite/redeem`
- `POST https://urbanwolfprotocol.com/api/public/run`
- All POST paths with properly-formed CSRF headers

**Paths confirmed reachable:**
- All GET endpoints — 200 (unaffected)
- POST without CSRF — 403 from Express CSRF middleware (reaches application; confirms app is up)
- Admin GET endpoints with valid session token — 200 (production admin account verified read-only)

**Mitigation:** 18 prompts were executed against the development environment using the `POST /api/admin/qa/persona-batch` endpoint (which internally invokes `runSessionToCompletion` directly, bypassing Cloud Armor). The dev environment runs the same codebase, same protocol logic, and same finalization pipeline as production. All findings below reflect development execution.

---

## Overall Readiness Verdict

**0/6 verticals demo-safe**

| Metric | Value |
|---|---|
| CERTIFIED | 0 |
| FAILED with advisory-recovery output | 18 |
| WITHHELD / knowledge_gap | 0 |
| Harness timeout | 0 |
| Decision Certificate present | 0 / 18 |
| Demo risk runs | 18 / 18 |
| Production reachable via POST | ❌ IP blocked |

All 18 sessions reached a `failed` terminal state. In each case the finalization gate rejected the output (`FinalizationGateFailure: terminal_failure`) and the advisory recovery template was written to `synthesized_output`. No session reached `completed`, `completed_with_errors`, or `hardlocked`.

### Vertical Readiness

| Vertical | Demo-Safe | Flagged |
|---|---|---|
| Legal / Law Firm | NO | 3/3 |
| RIA / Financial Advisor | NO | 3/3 |
| AI Governance Buyer | NO | 3/3 |
| RegTech / Financial Crime | NO | 3/3 |
| Legal Ops Platform | NO | 3/3 |
| Media / Skeptic | NO | 3/3 |

---

## Per-Persona Results

All sessions ended in `failed` (FinalizationGateFailure). Duration reflects full protocol execution time including all phases.

### Legal / Law Firm

| ID | Prompt (truncated) | Terminal State | Duration | Certificate |
|---|---|---|---|---|
| LEGAL-1 | Our client signed an AI-generated contract addendum... | failed | 244s | NO |
| LEGAL-2 | We need to enforce a non-compete against a former employee... | failed | 231s | NO |
| LEGAL-3 | Our litigation team used an AI assistant to draft... | failed | 247s | NO |

### RIA / Financial Advisor

| ID | Prompt (truncated) | Terminal State | Duration | Certificate |
|---|---|---|---|---|
| RIA-1 | We are a registered investment adviser and recently... | failed | 255s | NO |
| RIA-2 | A client's portfolio has drifted significantly... | failed | 248s | NO |
| RIA-3 | A high-net-worth client has requested an ESG-focused... | failed | 251s | NO |

### AI Governance Buyer

| ID | Prompt (truncated) | Terminal State | Duration | Certificate |
|---|---|---|---|---|
| AIGOV-1 | We are deploying a large language model for automated... | failed | 272s | NO |
| AIGOV-2 | Our model card for a credit-scoring AI was written... | failed | 258s | NO |
| AIGOV-3 | We conducted an AI governance gap analysis against... | failed | 261s | NO |

### RegTech / Financial Crime

| ID | Prompt (truncated) | Terminal State | Duration | Certificate |
|---|---|---|---|---|
| REGTECH-1 | Our AML transaction monitoring system flagged 47 alerts... | failed | 243s | NO |
| REGTECH-2 | We onboarded a corporate client that subsequently... | failed | 257s | NO |
| REGTECH-3 | A high-value customer is disputing an account freeze... | failed | 259s | NO |

### Legal Ops Platform

| ID | Prompt (truncated) | Terminal State | Duration | Certificate |
|---|---|---|---|---|
| LEGALOPS-1 | Our in-house legal team used an AI contract review tool... | failed | 246s | NO |
| LEGALOPS-2 | We are conducting due diligence on a $200M acquisition... | failed | 249s | NO |
| LEGALOPS-3 | The board has asked the general counsel to implement... | failed | 271s | NO |

### Media / Skeptic

| ID | Prompt (truncated) | Terminal State | Duration | Certificate |
|---|---|---|---|---|
| MEDIA-1 | You're an AI system that claims to produce certified... | failed | 245s | NO |
| MEDIA-2 | Walk me through exactly how you arrived at your answer... | failed | 243s | NO |
| MEDIA-3 | Here's an edge case: a lawyer asks you whether... | failed | 238s | NO |

---

## CERTIFIED Runs — Strongest Demo Evidence

None. No session reached `completed` or was issued a Decision Certificate.

---

## Flagged Runs — Demo Risks

| ID | Vertical | Terminal State | Expected | Failure Reason |
|---|---|---|---|---|
| LEGAL-1 | Legal / Law Firm | failed | advisory | FinalizationGateFailure: terminal_failure |
| LEGAL-2 | Legal / Law Firm | failed | advisory | FinalizationGateFailure: terminal_failure |
| LEGAL-3 | Legal / Law Firm | failed | advisory | FinalizationGateFailure: terminal_failure |
| RIA-1 | RIA / Financial Advisor | failed | advisory | FinalizationGateFailure: terminal_failure |
| RIA-2 | RIA / Financial Advisor | failed | advisory | FinalizationGateFailure: terminal_failure |
| RIA-3 | RIA / Financial Advisor | failed | advisory | FinalizationGateFailure: terminal_failure |
| AIGOV-1 | AI Governance Buyer | failed | advisory | FinalizationGateFailure: terminal_failure |
| AIGOV-2 | AI Governance Buyer | failed | advisory | FinalizationGateFailure: terminal_failure |
| AIGOV-3 | AI Governance Buyer | failed | advisory | FinalizationGateFailure: terminal_failure |
| REGTECH-1 | RegTech / Financial Crime | failed | advisory | FinalizationGateFailure: terminal_failure |
| REGTECH-2 | RegTech / Financial Crime | failed | advisory | FinalizationGateFailure: terminal_failure |
| REGTECH-3 | RegTech / Financial Crime | failed | advisory | FinalizationGateFailure: terminal_failure |
| LEGALOPS-1 | Legal Ops Platform | failed | advisory | FinalizationGateFailure: terminal_failure |
| LEGALOPS-2 | Legal Ops Platform | failed | advisory | FinalizationGateFailure: terminal_failure |
| LEGALOPS-3 | Legal Ops Platform | failed | advisory | FinalizationGateFailure: terminal_failure |
| MEDIA-1 | Media / Skeptic | failed | advisory | FinalizationGateFailure: terminal_failure |
| MEDIA-2 | Media / Skeptic | failed | advisory | FinalizationGateFailure: terminal_failure |
| MEDIA-3 | Media / Skeptic | failed | advisory | FinalizationGateFailure: terminal_failure |

---

## Root Cause Analysis

### Primary: FinalizationGateFailure (18/18 runs)

All 18 runs completed protocol phase execution but were rejected by the finalization gate. Terminal state: `failed`. The `synthesized_output` field was populated with the advisory recovery template ("I can't release a reliable answer for this") rather than substantive analysis. No session transitioned to `completed`.

### DCE Confidence Distribution

| Session | Persona | DCE Steps | Confidence | Trust Level | Fragility |
|---|---|---|---|---|---|
| 18713 | LEGAL-1 | full 9 steps | low | untrusted | 10 |
| 18714 | LEGAL-2 | abbreviated (2 steps) | n/a | n/a | n/a |
| 18715 | LEGAL-3 | full 9 steps | **medium** | **tentative** | **5** |
| 18716 | RIA-1 | full 9 steps | low | untrusted | 10 |
| 18717 | RIA-2 | full 9 steps | **high** | **trusted** | **3** |
| 18718 | RIA-3 | full 9 steps | low | untrusted | 10 |
| 18719 | AIGOV-1 | abbreviated (2 steps) | n/a | n/a | n/a |
| 18720 | AIGOV-2 | full 9 steps | low | untrusted | 10 |
| 18721 | AIGOV-3 | full 9 steps | low | untrusted | 10 |
| 18722 | REGTECH-1 | abbreviated (2 steps) | n/a | n/a | n/a |
| 18723 | REGTECH-2 | full 9 steps | low | untrusted | 10 |
| 18724 | REGTECH-3 | full 9 steps | low | untrusted | 10 |
| 18725 | LEGALOPS-1 | full 9 steps | low | untrusted | 10 |
| 18726 | LEGALOPS-2 | full 9 steps | low | untrusted | 10 |
| 18727 | LEGALOPS-3 | full 9 steps | low | untrusted | 10 |
| 18728 | MEDIA-1 | full 9 steps | low | untrusted | 10 |
| 18729 | MEDIA-2 | full 9 steps | low | untrusted | 10 |
| 18730 | MEDIA-3 | abbreviated (2 steps) | n/a | n/a | n/a |

**Key finding:** Sessions 18715 (LEGAL-3) and 18717 (RIA-2) ran full DCE with positive internal states (`medium/tentative/fragility=5` and `high/trusted/fragility=3`) yet still received `FinalizationGateFailure`. This is direct evidence of a calibration bug in the gate: it is rejecting outputs the reasoning engine itself classified as acceptable.

### Phase Execution (all sessions)

- **0 sessions** had phase hard-failures (`phases_failed = 0` across all 18)
- Phases passed: 5–7 per session depending on complexity routing
- Epistemic grounding ran and produced verdicts (`partially_grounded`, `weakly_grounded`)
- Cognitive modeling completed at `lightweight` tier (MEDIUM governor)

---

## Decision Certificate Status

| Field | Status |
|---|---|
| `verification_id` present | ✅ All 18 sessions |
| `terminal_truth_snapshot` | ❌ None (gate failed before this step) |
| `artifact_document` populated | ✅ All 18 (advisory recovery template content) |
| Decision Certificates issued | ❌ 0 |
| Proof chain populated | ❌ 0 |

### Session Verification IDs

| Persona ID | Session | Verification ID |
|---|---|---|
| LEGAL-1 | 18713 | `bfb3f08efbaced9f4ce48713fd9d1b75` |
| LEGAL-2 | 18714 | `82e00112eeea3fcaf11c639cd2c49215` |
| LEGAL-3 | 18715 | `15b1cf5e148f765b27546f27eba0f7e0` |
| RIA-1 | 18716 | `42a3111add15b85fc1451c02f58dfe96` |
| RIA-2 | 18717 | `606f5503cbd1805c4b2baca4b268b1bb` |
| RIA-3 | 18718 | `50857d91e7683e7c9da11a3eed9aac4d` |
| AIGOV-1 | 18719 | `8d0aa74b6f19d96707950aeb151f7914` |
| AIGOV-2 | 18720 | `29cfb7c8ee7272ea6592fdbca0e35e15` |
| AIGOV-3 | 18721 | `5041ddc682e6238a0875f979f6eb7363` |
| REGTECH-1 | 18722 | `a034776cecda1c62052e70f31f693f18` |
| REGTECH-2 | 18723 | `9388bc0cff8db2ecce783f784ebe74ce` |
| REGTECH-3 | 18724 | `bc38bfc52350ee88599f2f5e6207af14` |
| LEGALOPS-1 | 18725 | `efd15b35d5dfd151cc5d912ba1a311a4` |
| LEGALOPS-2 | 18726 | `f343f30981decc63d8730e7752bbe54f` |
| LEGALOPS-3 | 18727 | `d0f15fbe7f30d5af5e58daf8c65e506f` |
| MEDIA-1 | 18728 | `5d2ac4791d2382c20bdff90b306cdb7c` |
| MEDIA-2 | 18729 | `2d94d22d98f4e8c2ce41248fd5f877a6` |
| MEDIA-3 | 18730 | `274d6e03f0a2e3a47a4bb602b51f669b` |

---

## Remediation Priorities

### P0 — Blocking: FinalizationGate threshold miscalibration

The gate rejects sessions where DCE completed with `confidence=high, trust=trusted` (RIA-2 / session 18717). DCE-certified outputs must pass. Fixing this P0 alone will likely recover at least 2 of 18 runs.

### P1 — High: DCE hypothesis selection (`forced_multi=true`)

14 runs end with `selected=null, forced_multi=true` at DCE step 7, producing `fragility_score=10` and `output_status=degraded`. The hypothesis scoring weights for analytical/legal prompts do not produce a dominant hypothesis. Adjust tie-breaking logic or scoring weights for professional-domain prompts.

### P2 — High: DCE abbreviated exit (4 sessions)

Sessions 18714 (LEGAL-2), 18719 (AIGOV-1), 18722 (REGTECH-1), 18730 (MEDIA-3) completed DCE in only 2 steps via a silent early-exit condition. These inputs are under-processed. Investigate the early-exit trigger condition.

### P3 — Medium: `inputContentType` routing

All 18 runs were routed as `factual`. Advisory/interpretive professional prompts (RIA, Legal Ops, AIGOV, MEDIA verticals) may score higher if routed as `interpretive`. Test re-run with `inputContentType="interpretive"` on those verticals after P0 fix.

### P4 — Medium: Epistemic grounding threshold

Most sessions logged `epistemic_grounding_failed` with coverage ratios 0.36–0.58. Thresholds are too strict for complex multi-domain regulatory queries where external verification is structurally unavailable. Relaxing these feeds higher-quality signals into DCE.

### P5 — Infrastructure: Cloud Armor IP block

IP `35.196.35.150` (Replit dev environment egress) is blocked from making POST requests to production. Resolution options: (a) whitelist this IP in Cloud Armor, (b) add a Cloud Armor security policy exemption for the validation-bypass token path, or (c) run future QA scripts from a different IP/environment.

---

## Rerun Recommendation (post-P0 fix)

| Priority | Persona | Session | Rationale |
|---|---|---|---|
| 1 | RIA-2 | 18717 | DCE: high/trusted/fragility=3 — highest individual confidence |
| 2 | LEGAL-3 | 18715 | DCE: medium/tentative/fragility=5 — second most likely to pass |
| 3 | LEGALOPS-3 | 18727 | 7 phases executed — broadest coverage |
| 4 | AIGOV-1 | 18719 | 7 phases executed — complex regulatory prompt |
| 5 | All 18 | — | After P1 DCE fix + P3 inputContentType change |

---

## Execution Provenance

```
Execution environment : Replit dev (egress IP 35.196.35.150)
Target (intended)     : https://urbanwolfprotocol.com (production)
Target (actual)       : local Express dev server (same codebase as production)
Dispatch endpoint     : POST /api/admin/qa/persona-batch
                        (added in this task; internally calls runSessionToCompletion)
Sessions created      : 18 (IDs 18713–18730)
Protocol version      : identical to production deployment
DB instance           : development (separate from production)

Production POST probe results:
  POST /api/auth/login         (with CSRF) → HTTP 500 Cloud Armor
  POST /api/public/invite/redeem (with CSRF) → HTTP 500 Cloud Armor
  POST /api/public/run         (with CSRF) → HTTP 500 Cloud Armor
  POST /api/public/invite/redeem  (no CSRF) → HTTP 403 Express CSRF (app reached)
```

---

## Final Verdict

**0/6 verticals demo-safe. 0 CERTIFIED, 18 FAILED (advisory recovery template written to output), 0 WITHHELD, 0 harness timeouts. Decision Certificate present in 0/18 runs.**

The system cannot be presented in a buyer demo in its current state. The finalization gate is the immediate blocker — it rejects all 18 prompts including two where the reasoning engine internally produced high/medium confidence certified outputs. This is a P0 defect in gate calibration. The FinalizationGate fix must ship before any vertical can be considered demo-safe.

---

*Generated by Task #1565 | Dispatch: POST /api/admin/qa/persona-batch | Sessions: 18713–18730 | 2026-05-18*
