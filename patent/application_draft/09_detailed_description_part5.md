> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Application Draft Section 9: Detailed Description — Part 5 (Memory Engine, Emergence Detection, and Evidence Grounding)

---

## DETAILED DESCRIPTION — PART 5

### XV. Adaptive Memory Engine

#### A. Purpose and Scope

The Adaptive Memory Engine module 1000 provides cross-session contextual enrichment for paid-tier users by retrieving decay-scored memory entries from prior validated sessions and injecting them as read-only context into the current session's processing pipeline. The memory context augments but does not override the protocol — memory entries are explicitly labeled as non-authoritative and cannot replace protocol logic or skip protocol steps.

#### B. Membership Gating

Referring to FIG. 13, the Adaptive Memory Engine 1000 first evaluates membership status 1002 at step 1004 via the checkMembershipStatus() function 1006. The membership evaluation 1008 retrieves the user session record 1010, identifies the associated organization record 1012, and validates that:
- The organization has an active subscription plan 1014 (not "free")
- The subscription plan is marked as active 1016 in the plan registry
- The current period start date 1018 is within the allowed billing window (45 days in the illustrated embodiment)

When any membership condition fails, the Adaptive Memory Engine 1000 returns an empty memory context 1020 at step 1022 without accessing any stored entries.

#### C. Decay-Weighted Retrieval

For users with confirmed membership 1024, the Adaptive Memory Engine 1000 retrieves all memory entries 1026 for the user session identifier at step 1028. Memory entries 1026 are filtered at step 1030 to exclude entries with decay scores 1032 below the prune threshold 1034 (0.15 in the illustrated embodiment).

The remaining entries 1036 are ranked at step 1038 using a compound scoring formula 1040:

```
score = impactWeight × confidenceScore × decayScore × log2(recurrenceCount + 1)
```

Where:
- impactWeight 1042: a value indicating the historical impact of the entry on prior session outcomes
- confidenceScore 1044: a value indicating the reliability of the entry
- decayScore 1046: a time-decayed relevance score decrementing by DECAY_RATE (0.05) per processing cycle
- recurrenceCount 1048: the number of times the entry has been reinforced across sessions

The ranked entries 1036 are sliced to the top MAX_RETRIEVAL_COUNT (8 in the illustrated embodiment) at step 1050.

#### D. Context Block Formation

The Adaptive Memory Engine 1000 formats the retrieved entries 1036 as a context block 1052 at step 1054 with explicit annotations: "HISTORICAL SIGNALS (from prior validated runs - read-only context, do not override logic or skip protocol steps)." These annotations instruct the AI model receiving the context that memory entries are supplemental, not authoritative.

The context block 1052 is injected into the Phase 1 execution context 302 as supplemental context 1056. It is not inserted into later phases to avoid compounding context window consumption.

### XVI. Emergent Function Detection Layer (EFDL)

#### A. Behavioral Signature Computation

Referring to FIG. 14, the Emergence Detector module 1100 computes a behavioral signature 1102 for the session at step 1104 using computeBehavioralSignature() 1106. The behavioral signature 1102 is a SHA-256 hash 1108 computed from the concatenation of:
- Phase route JSON 1110 (the specific route taken through the phase sequence)
- Retried phases list 1112 (sorted phase identifiers of phases that required retry)
- Validators fired list 1114 (sorted list of validators that activated during the session)
- Phase-specific symbol list 1116 (symbols extracted during a designated analysis phase)

The resulting behavioral signature 1102 identifies a unique execution pattern across multiple dimensions simultaneously, enabling detection of recurring patterns that no single dimension would identify alone.

#### B. Condition Detection

The Emergence Detector 1100 evaluates the session against five condition codes 1118 at step 1120:

- C1_multi_module: at least 3 phases passed successfully
- C2_multi_phase: at least 2 phases passed AND (at least one retry OR at least one symbol extraction)
- C3_structural_pattern: structural pattern markers (heading, section, summary, analysis) found in phase outputs
- C4_recurrence: the behavioral signature has recurred at least 3 times across sessions
- C5_symbolic_or_legal_effect: symbol extractions present OR legal-relevant phase retry OR session is hardlocked

When no conditions 1118 are met, no emergent function record is created and the evaluation terminates.

#### C. Classification and Scoring

When at least one condition 1118 is met and no existing emergent function record matches the behavioral signature 1102, the autoClassify() function 1122 assigns a detection class 1124 from the set {E1, E2, E3, E4, E5, E6} and a registry bucket 1126 from the set {J1, J2, J3, J4, J5, J6, J7, J8} based on session characteristics.

The computeScores() function 1128 computes:
- userDependencyScore 1130: inversely related to the number of unique sessions that share the signature (high score = concentrated in few users)
- generalizationScore 1132: weighted combination of phase spread ratio, module spread ratio, and recurrence ratio

The computeConfidenceScore() function 1134 computes an emergence confidence score 1136 from six components: symbolic stability, reproducibility, cross-invocation, cross-phase spread, cross-user generalization, and system impact.

#### D. Containment Evaluation

The shouldContain() function 1138 evaluates whether the emergent function warrants a containment flag 1140 based on:
- userDependencyScore 1130 ≥ 85 (highly concentrated in a small number of users)
- The legal-safety-relevant phase showing retries AND recurrenceCount ≥ 3
- Registry bucket J6 (safety-relevant classification) AND recurrenceCount ≥ 2

When containment is warranted, the emergent function's approval status 1142 is set to "Contained." Otherwise, the status progresses from "Observed" to "Candidate" when recurrenceCount reaches 3.

#### E. Seed EF Matching

After creating or updating an emergent function record, the Emergence Detector 1100 matches the session's modules involved 1144 against a set of pre-seeded known emergent function templates 1146 (implemented in `server/lib/runtime/seed-ef-registry.ts`). Seed templates 1146 represent known behavioral patterns used to bootstrap detection. When a seed template 1148 has module overlap 1150 of at least 1 with the session's modules, the seed template's recurrence count and confidence score are updated at step 1152 to reflect the new matching session.

### XVII. Evidence Grounding Gate (Layer 1)

#### A. Claim Registry Construction

The Evidence Grounding Gate module 370 constructs a claim registry 1200 at step 1202. The claim registry 1200 is populated from:
- The user input 202 (source: user-stated facts)
- The cognitive model produced by the Cognitive Model Builder module 1204 (source: inferred entities and relationships)
- The hypotheses produced by the Hypothesis Generator module 1206
- The adversarial challenges produced by the Adversarial Challenge module 376

Each claim entry 1208 in the claim registry 1200 is assigned:
- A claim type 1210 (factual, causal, evaluative, predictive, or prescriptive)
- A grounding class 1212 (verified, user_stated, inferred, assumed, or unknown)
- A FourLayerGroundingType 1214 (VERIFIED_FACT, INFERRED, ASSUMPTION, or SPECULATIVE)
- A decision relevance 1216 (critical, important, supporting, or contextual)
- A verification status 1218 (verified, unverified, failed, or not_applicable)
- An if_wrong_impact 1220 (catastrophic, high, moderate, low, or negligible)

#### B. Grounding Coverage Computation

The Evidence Grounding Gate 370 computes a grounding coverage 1222 at step 1224 comprising:
- grounding_coverage_ratio 1226: verified_claims / total_decision_relevant_claims
- strong_grounding_ratio 1228: (verified + user_stated) claims / total claims
- critical_verified_claims 1230 vs. critical_unverified_claims 1232

#### C. Epistemic Verdict

Based on the grounding coverage 1222, the Evidence Grounding Gate 370 assigns an EpistemicGroundingVerdict 1234:
- `grounded`: high coverage ratio; certification_eligible = true
- `partially_grounded`: moderate coverage; certification_eligible = true with degraded_required = true
- `weakly_grounded`: low coverage; certification_eligible = false; blockers list 1236 populated
- `ungrounded`: no verified claims; certification_eligible = false; blockers list 1236 populated

The EpistemicGroundingVerdict 1234 feeds Layer 1 status 356 into the Four-Layer Contract 350 for inclusion in the terminal certification evaluation.
