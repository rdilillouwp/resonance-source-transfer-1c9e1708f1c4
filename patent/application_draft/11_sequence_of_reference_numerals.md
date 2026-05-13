> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Application Draft Section 11: Reference Numeral Index

*For use by patent draftsperson when preparing formal drawings.*

---

## Reference Numeral Index

| Numeral | Element | Figure(s) |
|---|---|---|
| 100 | RESONANCE Runtime Engine (system) | 1, 2 |
| 110 | Input Classification and Routing Zone | 1 |
| 120 | Phase Execution Loop Zone | 1 |
| 130 | State Accumulation and Enforcement Zone | 1 |
| 140 | Post-Analysis Governance Zone | 1 |
| 150 | Certification and Publication Zone | 1 |
| 160 | OpenAI GPT model provider | 1, 2 |
| 162 | Anthropic Claude model provider | 1 |
| 164 | Google Gemini model provider | 1 |
| 170 | Shared session state | 1 |
| 180 | Relational database (PostgreSQL) | 1, 2, 5 |
| 182 | Session records | 1 |
| 184 | Phase execution records | 1 |
| 186 | Audit logs | 1, 5 |
| 188 | Decision certificate records | 1, 10 |
| 190 | Output bundles | 1 |
| 192 | Browser client devices | 1 |
| 194 | REST API layer | 1 |
| 200 | Execution Governor module | 3 |
| 202 | User input | 2, 3, 4, 11 |
| 204 | Weighted multi-dimensional scoring function | 3 |
| 206 | Input length dimension | 3 |
| 208 | Constraint count dimension | 3 |
| 210 | Entity count dimension | 3 |
| 212 | Ambiguity score dimension | 3 |
| 214 | Domain flag dimension | 3 |
| 216 | Weighted sum computation step | 3 |
| 218 | Tier thresholds | 3 |
| 220 | GovernorTier | 3, 5 |
| 222 | Protected category evaluation step | 3 |
| 224 | Protected category signals | 3 |
| 226 | Minimum tier floor | 3 |
| 228 | Floor application step | 3 |
| 230 | Domain-specific content signals | 3 |
| 232 | RouteProfile | 3 |
| 234 | RouteProfile assignment step | 3 |
| 236 | Ordered phase list | 3 |
| 238 | Phase list generation step | 3 |
| 240 | Route mapping table | 3 |
| 242 | Phase | 2, 3, 5, 7 |
| 244 | Phase classification store | 3 |
| 246 | Phase classification | 3 |
| 248 | Degraded certification outcome | 3 |
| 300 | Phase Controller module | 2, 5 |
| 302 | PhaseExecutionContext | 2 |
| 304 | Context construction step | 2 |
| 306 | Prior phase outputs | 2 |
| 308 | Inter-phase packer | 2 |
| 310 | DecisionState | 2 |
| 312 | Domain-specific prompt framing | 2 |
| 314 | Domain classifier | 2 |
| 316 | Prompt library (deep-shield.ts) | 2 |
| 318 | Memory context | 2, 13 |
| 320 | Adaptive Memory Engine | 2, 13 |
| 322 | Phase execution invocation step | 2 |
| 324 | Phase Executor | 2 |
| 326 | Phase prompt | 2 |
| 328 | Phase output | 2, 7 |
| 330 | Per-session serialization queue | 2 |
| 332 | Phase group | 2 |
| 334 | Delta merge step | 2 |
| 336 | Delta extraction | 2 |
| 338 | Delta merge | 2 |
| 340 | Authority-tier enforcement | 2 |
| 342 | Tier 1 governing fields | 2 |
| 344 | Tier 2 advisory enrichment fields | 2 |
| 346 | Tier 3 delivery metadata fields | 2 |
| 348 | Override audit trail | 2 |
| 350 | Four-Layer Contract Enforcer | 2, 6 |
| 352 | PhaseEntryContract | 6 |
| 354 | Entry contract evaluation step | 6 |
| 356 | Layer 1 (Grounding) | 6 |
| 358 | Layer 2 (Knowledge Confidence) | 6 |
| 360 | Layer 3 (Consequence Simulation) | 6 |
| 362 | Layer 4 (Adversarial Hard Mode) | 6 |
| 364 | Blocking failures | 6 |
| 366 | Cognitive blockers list | 6 |
| 368 | Degraded phase result | 6 |
| 370 | Evidence Grounding Gate (Layer 1 module) | 6, 14 |
| 372 | Knowledge Confidence module (Layer 2) | 6 |
| 374 | Consequence Simulation module (Layer 3) | 6 |
| 376 | Adversarial Challenge module (Layer 4) | 6 |
| 400 | Constraint Selection Engine | 4 |
| 402 | Dominant constraint | 4 |
| 404 | Candidate constraints | 4 |
| 406 | Decision Route Authority module | 4 |
| 410 | Extraction step | 4 |
| 412 | Extraction prompt | 4 |
| 414 | Candidate constraint strings | 4 |
| 416 | Non-constraint filtering step | 4 |
| 418 | Non-constraint keyword filter | 4 |
| 420 | Discard step | 4 |
| 422 | Proxy expansion step | 4 |
| 424 | Proxy expansion mapping | 4 |
| 426 | Semantic clustering step | 4 |
| 428 | Semantic cluster | 4 |
| 430 | Cluster mapping | 4 |
| 432 | Merge step | 4 |
| 434 | Cluster representative | 4 |
| 436 | Category classification step | 4 |
| 438 | Constraint category | 4 |
| 440 | Ranked category hierarchy | 4 |
| 442 | Tournament execution step | 4 |
| 444 | Pairwise elimination tournament | 4 |
| 446 | Tournament engine | 4 |
| 448 | Priority criterion sequence | 4 |
| 450 | First differentiating criterion | 4 |
| 452 | Tournament winner | 4 |
| 454 | Protected override check step | 4 |
| 456 | Protected system override set | 4 |
| 458 | Override replacement step | 4 |
| 460 | Stability cross-validation step | 4 |
| 462 | Constraint selection trace | 4, 10 |
| 464 | Elimination rounds | 4 |
| 466 | Selection reason | 4 |
| 468 | Collapse risk flag | 4 |
| 470 | Stability result | 4 |
| 500 | Hardlock trigger condition | 5 |
| 502 | Phase validator | 5 |
| 504 | Validation result | 5 |
| 506 | Hardlocked flag | 5 |
| 508 | Validation rules | 5 |
| 510 | Triggering rule identifier | 5 |
| 512 | Breach type | 5 |
| 514 | Breach type classification table | 5 |
| 516 | Hardlock Manager module | 5 |
| 518 | Terminal state write step | 5 |
| 520 | Failure envelope | 5 |
| 522 | persistTerminalOutcome() | 5 |
| 524 | legacyWriteSessionStatusColumns() | 5 |
| 526 | Database transaction | 5 |
| 528 | Credit restoration step | 5 |
| 530 | restoreTokenUsage() | 5 |
| 532 | Prior restoration check step | 5 |
| 534 | Double-restoration skip step | 5 |
| 536 | User session retrieval step | 5 |
| 538 | hasRun flag | 5 |
| 540 | tryUnmarkSessionTokenUsed() | 5 |
| 542 | Token restoration step | 5 |
| 544 | Invite code identifier | 5 |
| 546 | decrementInviteCodeUseCount() | 5 |
| 548 | Invite credit restoration step | 5 |
| 550 | token_restored event | 5 |
| 552 | token_restore_skipped event | 5 |
| 554 | Audit record creation step | 5 |
| 556 | Hardlock audit log entry | 5 |
| 558 | Triggering reason | 5 |
| 560 | Prompt hash | 5 |
| 562 | Timestamp | 5 |
| 564 | Sanitized reason descriptions | 5 |
| 566 | Public contract (hardlock-public-contract.ts) | 5 |
| 568 | Administrator override | 5 |
| 570 | Override initiation step | 5 |
| 572 | Justification string | 5 |
| 574 | Override-by identifier | 5 |
| 576 | Override hash (SHA-256) | 5 |
| 578 | Override timestamp | 5 |
| 580 | Override audit log entry | 5 |
| 582 | Critical severity designation | 5 |
| 584 | Session resume step | 5 |
| 586 | Phase index at hardlock | 5 |
| 600 | Cross-Phase Contradiction Referee | 7 |
| 602 | CrossPhaseEvaluationContext | 7 |
| 604 | Context construction step | 7 |
| 606 | Frozen snapshot | 7 |
| 608 | Freeze operation | 7 |
| 610 | Named rules | 7 |
| 612 | Fixed priority order | 7 |
| 614 | R6 evaluation step | 7 |
| 616 | Dispositive disposition | 7 |
| 618 | Superseded disposition | 7 |
| 620 | R1 evaluation step | 7 |
| 622 | Phase-level tier assertions | 7 |
| 624 | R2 evaluation step | 7 |
| 626 | R5 evaluation step | 7 |
| 628 | Session confidence score | 7 |
| 630 | Minimum confidence floor | 7 |
| 632 | Inevitable Decision Mode | 7 |
| 634 | R5 advisory demotion step | 7 |
| 636 | R3 evaluation step | 7 |
| 638 | R4 evaluation step | 7 |
| 640 | R3 (TONAL_REGISTER_DRIFT) | 7 |
| 642 | R4 (PHASE_FAMILY_CONTAMINATION) | 7 |
| 644 | Repair-and-escalate mechanism | 7 |
| 646 | Repair initiation step | 7 |
| 648 | Affected phase | 7 |
| 650 | In-process phase re-execution step | 7 |
| 652 | Stricter prompting | 7 |
| 654 | Repaired phase output | 7 |
| 656 | Re-evaluation step | 7 |
| 658 | Escalation to blocking step | 7 |
| 660 | Repaired disposition assignment step | 7 |
| 662 | Blocking violation check step | 7 |
| 664 | Dispositive designation | 7 |
| 666 | Superseded designation | 7 |
| 668 | Referee action | 7 |
| 670 | Withhold action | 7 |
| 672 | Certificate suppression step | 7 |
| 674 | Skip code | 7 |
| 676 | crossPhaseRefereeOutcome | 7, 9 |
| 678 | adaptiveIntelligence field | 7 |
| 680 | Outcome recording step | 7 |
| 682 | Candidate output | 8 |
| 684 | Synthesis module | 8 |
| 686 | Artifact class | 8 |
| 688 | Artifact Classification module | 8 |
| 690 | Artifact tagging step | 8 |
| 692 | Defined set of artifact classes | 8 |
| 694 | Class membership gate step | 8 |
| 696 | Delivery Gate module | 8 |
| 698 | Deliverable classes set | 8 |
| 700 | Delivery rejection step / Certificate Generator module | 8, 10 |
| 702 | Route-family-aware delivery gate variant | 8 |
| 704 | Permissive fallback policy | 8 |
| 706 | Diagnostic Leak Scanner | 8 |
| 708 | Pattern library | 8 |
| 710 | Pattern scan step | 8 |
| 712 | Regular expression patterns | 8 |
| 714 | Internal terminal state labels (governance-contract.ts) | 8 |
| 716 | Internal containment state strings | 8 |
| 718 | Internal enforcement diagnostic identifiers | 8 |
| 720 | Pattern match step | 8 |
| 722 | Candidate rejection step | 8 |
| 724 | Sanitized Withhold Generator | 8 |
| 726 | Withhold artifact | 8 |
| 728 | Withhold generation step | 8 |
| 730 | WithholdReason enum | 8 |
| 800 | Terminal Authority module | 9 |
| 802 | Internal execution state | 9 |
| 804 | User-facing publication state | 9 |
| 806 | Governance constraint | 9 |
| 808 | Field evaluation step | 9 |
| 810 | finalStatus | 9 |
| 812 | outputStatus | 9 |
| 814 | Canonical terminal combination | 9 |
| 816 | publicationState | 9 |
| 818 | integrityScore | 9 |
| 820 | terminalAssessment.certification_passed | 9 |
| 822 | Critical failure conditions | 9 |
| 824 | Translation table | 9 |
| 826 | Translation step | 9 |
| 828 | Single pass field governance | 9 |
| 830 | synthesizedOutput | 9 |
| 832 | terminalAssessment.delivery_tier | 9 |
| 834 | terminalAssessment.certification_passed (output) | 9 |
| 836 | adaptiveIntelligence.confidenceLevel | 9 |
| 838 | confidenceJustification | 9 |
| 840 | Canonical Tuple Preservation module | 9 |
| 842 | Tuple preservation step | 9 |
| 844 | derivePreservedCanonicalTuple() | 9 |
| 900 | BYOK Sidecar module | 11 |
| 902 | Isolated execution path | 11 |
| 904 | Governed protocol runtime | 11 |
| 906 | User-supplied key AI call | 11 |
| 908 | Governed protocol output | 11 |
| 910 | User-supplied API key | 11 |
| 912 | Browser-side session storage | 11 |
| 914 | Request body | 11 |
| 916 | Strict control group rules | 11 |
| 918 | No system prompt rule | 11 |
| 920 | Provider-default model rule | 11 |
| 922 | Replay configuration | 11 |
| 924 | Maximum tokens rule | 11 |
| 926 | No temperature override rule | 11 |
| 928 | BYOK baseline output | 11 |
| 930 | Baseline configuration record | 11 |
| 932 | Provider identifier | 11 |
| 934 | AI model identifier | 11 |
| 936 | Prompt hash | 11 |
| 938 | System prompt hash | 11 |
| 940 | Temperature sentinel | 11 |
| 942 | Maximum tokens value | 11 |
| 944 | baselineRequest field | 11 |
| 946 | Replay request | 11 |
| 948 | Replay AI inference call | 11 |
| 950 | Match result | 11 |
| 952 | Mismatch result | 11 |
| 954 | Verification result | 11 |
