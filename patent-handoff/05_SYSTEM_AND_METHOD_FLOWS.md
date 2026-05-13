> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# System and Method Flows — RESONANCE Runtime Engine

*Detailed process flows with Mermaid diagrams for all major runtime paths.*

---

## Flow 01: Runtime Orchestration — Full Session Lifecycle

```mermaid
flowchart TD
    A([User submits input via POST /api/sessions]) --> B[API validates request\ntoken check, rate limit, CSRF]
    B --> C[Create session record in PostgreSQL\nstatus: pending]
    C --> D[Execution Governor: classifyInput\nweighted 5-dimension scoring]
    D --> E{Protected category?}
    E -- Yes --> F[Apply minimum tier floor\ne.g. standard or deep]
    E -- No --> G[Assign complexity tier\nexpress/low-depth/standard/deep]
    F --> G
    G --> H[Map tier to route profile\nfull/creative/analysis/psych/express]
    H --> I[Build ordered phase list\nfrom ROUTE_PHASE_MAPPINGS]
    I --> J[Session status: in_progress\nincrement active session counter]
    J --> K[Phase Controller: runSessionToCompletion]
    K --> L{Next phase in route?}
    L -- Yes --> M[Build PhaseExecutionContext\ninclude prior phase outputs + DecisionState]
    M --> N[Four-Layer Contract: evaluatePhaseEntryContract\ncheck Layer 1 + Layer 2 presence]
    N --> O{Entry contract passed?}
    O -- Blocking fail --> P[Log cognitiveBlocker\napply degraded flag]
    O -- Pass/Advisory --> Q[executePhase: call AI provider\nwith shielded prompt]
    P --> Q
    Q --> R[Phase Validator: validate output\ncheck validators + hardlock conditions]
    R --> S{Hardlock condition?}
    S -- Yes --> T[triggerHardlock\nwrite terminal state\nrestore credits\nlog audit record]
    T --> U([Session: hardlocked\nUser receives sanitized reason])
    S -- No --> V[mergeStateDelta: accumulate DecisionState\nauthority-tier enforcement]
    V --> W{Decision phase?}
    W -- Yes --> X[Constraint Selection Engine\nextract → normalize → tournament → lock]
    X --> V
    W -- No --> L
    L -- No more phases --> Y[Cross-Phase Contradiction Referee\nevaluate R1–R6 in priority order]
    Y --> Z{Blocking violation?}
    Z -- Yes --> AA{Repairable?}
    AA -- Yes --> BB[Re-execute specific phase\nif still fires → escalate to blocking]
    BB --> Z
    AA -- No --> CC[Action: withhold\nsuppress certificate]
    CC --> DD([Session: delivered with withhold message])
    Z -- No --> EE[synthesizeFinalAnswer\nbuild canonical shell output]
    EE --> FF[ADES Containment: checkAdesDiagnosticLeak\nrunArtifactDeliveryGate]
    FF --> GG{Artifact approved?}
    GG -- No --> HH[buildWithholdArtifact\nwithold_message class]
    GG -- Yes --> II[runDeliveryGate: structural checks\nempty output? missing fields?]
    HH --> II
    II --> JJ{Gate passed?}
    JJ -- No --> KK([Delivery blocked: failed_structural])
    JJ -- Yes --> LL[Terminal Authority: runTerminalAuthority\nmap internal verdict to publication state]
    LL --> MM[atomicFinalizeSession\nwrite all terminal fields]
    MM --> NN[Async post-delivery:\nCertificate Generator\nQuality Gate\nEmergence Detector\nOutput Bundle Assembler]
    MM --> OO([Session: completed/completed_with_errors\nUser receives finalPublicAnswer])
```

---

## Flow 02: Certification Path

```mermaid
flowchart TD
    A[Session finalized with synthesizedOutput] --> B[generateDecisionCertificate\ndecision-certificate-generator.ts]
    B --> C{Certificate already exists?}
    C -- Yes --> D([Return existing certificate])
    C -- No --> E{Terminal state === VALID_DECISION?}
    E -- No --> F([Skip: WRONG_TERMINAL_STATE])
    E -- Yes --> G{Cross-phase referee withhold?}
    G -- Yes --> H([Skip: CROSS_PHASE_CONTRADICTION_WITHHOLD])
    G -- No --> I{Decision validation present?}
    I -- No --> J([Skip: NO_VALIDATION_RESULTS])
    I -- Yes --> K{Structural validators passed?\nrequiredFieldsHard, stateCompleteness}
    K -- No --> L([Skip: STRUCTURAL_VALIDATORS_FAILED])
    K -- Yes --> M[Check phase-degradation-tracker\nhasRequiredPhaseDegradation?]
    M --> N{Degradation detected?}
    N -- Yes --> O[trustClass: degraded\ngetRequiredFallenBackLayers]
    N -- No --> P[trustClass: certified]
    O --> Q[Build constraintSelectionSnapshot\nfrom DecisionState.constraintSelection]
    P --> Q
    Q --> R[Build validatedFields\ndecision, risk, why, reversal, action, confidence]
    R --> S[Attach baselineConfig + protocolConfig\nfor reproducibility attestation]
    S --> T[Build timestampChain\nsessionCreated, phasesCompleted, selectionLocked, synthesisCompleted, certificateGenerated]
    T --> U[Build publicNarration\nsanitizeNarrationEntries for non-admin]
    U --> V[Compute 5-step SHA-256 hash chain\nstep1 → step2 → step3 → step4 → step5 → final]
    V --> W[Persist DecisionCertificate to PostgreSQL\ndecision_certificates table]
    W --> X[Log: decision_certificate_generated\nwith hash prefix and trustClass]
    X --> Y([Certificate available for download as HTML\nverifyCertificateIntegrity on every display])
```

---

## Flow 03: Hardlock and Recovery Flow

```mermaid
flowchart TD
    A[Phase execution produces output] --> B[Phase Validator: validate output]
    B --> C{validatorResults.hardlocked?}
    C -- No --> D([Phase passes: continue execution])
    C -- Yes --> E[checkHardlockConditions\nmap ruleId to breachType]
    E --> F{breachType classification}
    F --> G[SYMBOLIC_CONTAMINATION\nSECTION_0_VIOLATION\nLEGAL_SAFETY_FAILURE\nHARDLOCK_CONDITION_MET]
    G --> H[triggerHardlock\nsessionId, phaseId, reason, breachType]
    H --> I{TERMINAL_OUTCOME_V2 enabled?}
    I -- Yes --> J[buildFailureEnvelopeOutcome\nV2 single atomic writer]
    I -- No --> K[legacyWriteSessionStatusColumns\nstatus: hardlocked]
    J --> L[persistTerminalOutcome]
    K --> L
    L --> M[restoreTokenUsage\ncheck hasRun flag]
    M --> N{userSessionId exists?}
    N -- No --> O[Log: token_restore_skipped\nnot_marked_used]
    N -- Yes --> P[tryUnmarkSessionTokenUsed]
    P --> Q{Unmarked successfully?}
    Q -- No --> O
    Q -- Yes --> R{inviteCodeId present?}
    R -- Yes --> S[decrementInviteCodeUseCount]
    R -- No --> T[Log: token_restored\nno invite code]
    S --> T
    O --> U[logHardlock: audit record\nbreachType, phaseId, timestamp]
    T --> U
    U --> V([Session: hardlocked\nStatus frozen — no further writes])
    
    V --> W{Admin review}
    W --> X[overrideHardlock\njustification, overrideBy]
    X --> Y[Compute SHA-256 overrideHash]
    Y --> Z[logSessionEvent: hardlock_override\nAUDIT_CRITICAL severity]
    Z --> AA[updateSessionStatus: in_progress\nat currentPhaseIndex]
    AA --> AB([Session resumed from override point])
```

---

## Flow 04: Cross-Phase Contradiction Resolution

```mermaid
flowchart TD
    A[All protocol phases complete] --> B[Build CrossPhaseEvaluationContext\nfrozen snapshot of all phase outputs]
    B --> C[Evaluate R6: CERTIFICATE_PRECONDITION_VIOLATION\nblocking]
    C --> D{R6 fires?}
    D -- Yes --> E[R6: dispositive blocking\nall other rules → superseded]
    D -- No --> F[Evaluate R1: TIER_ASSERTION_MISMATCH\nblocking]
    F --> G{R1 fires?}
    G -- Yes --> H[R1: blocking unless another dispositive exists]
    G -- No --> I[Evaluate R2: CONSTRAINT_INVERSION\nblocking]
    I --> J{R2 fires?}
    J -- Yes --> K[R2: blocking]
    J -- No --> L[Evaluate R5: CONFIDENCE_FLOOR_VIOLATION\nblocking / advisory under IDM]
    L --> M{R5 fires?}
    M -- Yes --> N{Inevitable Decision Mode active?}
    N -- Yes --> O[R5: advisory under IDM\ndo not block]
    N -- No --> P[R5: blocking]
    M -- No --> Q[Evaluate R3: TONAL_REGISTER_DRIFT\nrepairable]
    O --> Q
    Q --> R{R3 fires?}
    R -- Yes --> S[Re-execute affected phase\nwith stricter prompting]
    S --> T{R3 fires on re-execution?}
    T -- Yes --> U[R3 escalated: blocking]
    T -- No --> V[R3: repaired]
    R -- No --> W[Evaluate R4: PHASE_FAMILY_CONTAMINATION\nrepairable]
    W --> X{R4 fires?}
    X -- Yes --> Y[Re-execute affected phase]
    Y --> Z{R4 fires on re-execution?}
    Z -- Yes --> AA[R4 escalated: blocking]
    Z -- No --> BB[R4: repaired]
    X -- No --> CC[All rules evaluated]
    V --> CC
    BB --> CC
    CC --> DD{Any blocking violations?}
    DD -- Yes --> EE[Identify dispositive blocker\nmark others as superseded]
    EE --> FF[Action: withhold or escalate\nskip certificate generation]
    FF --> GG([Delivery: withhold_message artifact])
    DD -- No --> HH([Delivery: proceed to Terminal Authority])
```

---

## Flow 05: Publication and Output Bundling

```mermaid
flowchart TD
    A[Terminal Authority verdict: certified/advisory/withheld] --> B[Determine canonical tuple\nderivePreservedCanonicalTuple]
    B --> C{publicationState already set?}
    C -- Yes --> D[Derive tuple from publication_state\n advisory ADVISORY_TRUST_DEGRADED → degraded+delivered\n advisory other → certified+advisory\n withheld → knowledge_gap+withheld\n certified → certified+delivered]
    C -- No --> E{Prior finalStatus/outputStatus set?}
    E -- Yes --> F[Preserve existing tuple\nrescue path has no new information]
    E -- No --> G[Default: certified+delivered\nclean first-write case]
    D --> H[atomicFinalizeSession\nsingle DB transaction]
    F --> H
    G --> H
    H --> I[Write all terminal columns atomically:\nstatus, finalStatus, outputStatus\npublicationState, synthesizedOutput\nstandard_output_preserved\nphaseRoute, integrityScore\ncertification details]
    I --> J[Emit delivery state: delivered\nfreeze deliveredPayloadSnapshot]
    J --> K[Async post-delivery IIFE begins\nper-session idempotency lock]
    K --> L[generateDecisionCertificate\nasync]
    K --> M[Output Bundle Assembler\nparse all phase outputs]
    K --> N[Emergence Detector\ncomputeBehavioralSignature]
    K --> O[Quality Gate\nrunFinalOutputQualityGate]
    K --> P[Confidence Evaluator\ncomputeKnowledgeConfidence]
    M --> Q[Build OutputBundle:\nLiteralObservation\nSymbolicInterpretation\nCopyVariants\nTitleSuggestions\nTagBlocks\nIdentityStatus\nPsychologicalProfile]
    Q --> R[Persist: output_bundles table]
    L --> S[Persist: decision_certificates table\nHTML certificate export available]
    N --> T[Persist: emergent_functions table\nupdate recurrence counts]
    O --> U[Update: adaptiveIntelligence.qualityGateResult]
    P --> V[Update: adaptiveIntelligence.knowledgeConfidence]
    R --> W([All post-delivery records committed\nDelivery state: complete])
    S --> W
    T --> W
    U --> W
    V --> W
```

---

## Flow 06: Evidence Grounding Gate

```mermaid
flowchart TD
    A[Phase execution — Layer 1 required] --> B[runFullEvidenceGrounding\nevidence-grounding.ts]
    B --> C[Build ClaimRegistry\nfrom ProblemModel + HypothesisGenerationResult\n+ AdversarialChallengeResult + userInput]
    C --> D[Classify each claim:\nfactual/causal/evaluative/predictive/prescriptive]
    D --> E[Assign grounding class per claim:\nverified/user_stated/inferred/assumed/unknown]
    E --> F[Assign FourLayerGroundingType:\nVERIFIED_FACT/INFERRED/ASSUMPTION/SPECULATIVE]
    F --> G[Compute grounding_coverage:\ntotal, verified, inferred, assumed, unknown\ncritical_verified vs critical_unverified]
    G --> H[Check external evidence requirement\nreal-world fact patterns?]
    H --> I[Compute EpistemicGroundingVerdict:\ngrounded/partially_grounded/weakly_grounded/ungrounded]
    I --> J{verdict === grounded?}
    J -- Yes --> K[certification_eligible: true\npassed: true]
    J -- Partially --> L[certification_eligible: true\ndegraded_required: true]
    J -- Weakly/Ungrounded --> M[certification_eligible: false\nblockers list populated]
    K --> N[formatGroundingSummaryForOutput\nfor inclusion in phase context]
    L --> N
    M --> O[Log grounding failure\nupdate four-layer contract Layer 1 status]
    N --> P([Layer 1 grounding result\navailable to downstream phases])
    O --> P
```

---

## Flow 07: Synthesis Normalization

```mermaid
flowchart TD
    A[Raw AI synthesis output string] --> B{featureFlags.synthesisNormalizationV1?}
    B -- Off --> C([Legacy path: no normalization])
    B -- On --> D[Parse output for FIELD_LABEL_MAP matches\nper CANONICAL_SYNTHESIS_FIELDS]
    D --> E[Map label drift:\nMain Risk → primary_risk\nRecommendation → decision\nBottom Line → decision\netc.]
    E --> F[Normalize confidence value:\n0-100 int → 0.0-1.0 float\nhigh/medium/low → 0.85/0.55/0.25]
    F --> G{All 6 canonical fields present\nand non-empty?}
    G -- No --> H[Log withhold trace:\nmissing field name\nblocking check identifier]
    H --> I[isSubstantivelyValid: false\ndelivery blocked for this candidate]
    G -- Yes --> J[Freeze CanonicalSynthesisOutput\nObject.freeze to prevent mutation]
    J --> K[Emit normalization trace:\nmapped fields, original labels]
    K --> L([Normalized canonical synthesis\nready for delivery gate])
    I --> M([Synthesis candidate withheld\nnext candidate or withhold artifact])
```

---

## Flow 08: Adaptive Memory Retrieval

```mermaid
flowchart TD
    A[Session start: user input received] --> B{disableMemory flag?}
    B -- Yes --> C([Empty memory context])
    B -- No --> D[checkMembershipStatus\nuserSessionId → organizations → subscription plan]
    D --> E{Active paid subscription?}
    E -- No --> C
    E -- Yes --> F[getAdaptiveMemoryEntries\nall entries for userSessionId]
    F --> G[Filter: decayScore >= PRUNE_THRESHOLD 0.15]
    G --> H[Rank entries:\nimpactWeight × confidenceScore × decayScore × log2 recurrenceCount+1]
    H --> I[Slice: top MAX_RETRIEVAL_COUNT 8 entries]
    I --> J{Any entries?}
    J -- No --> C
    J -- Yes --> K[Format as HISTORICAL SIGNALS context block\nread-only, non-override note prepended]
    K --> L[Compute memoryInfluenceScore\nnormalized weighted sum]
    L --> M([Return MemoryRetrievalResult\nentries + contextBlock + influenceScore])
    M --> N[Inject into phase_1 system context\nas supplemental context only]
    N --> O([Phase execution proceeds with memory-enriched context])
```
