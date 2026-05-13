> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 28: Behavioral Intelligence, ECPE Credibility Engine & Cross-Run Pattern System
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. User Behavioral Intelligence System

**Key implementation files:**
- `server/lib/intelligence/behavioral-aggregator.ts`
- `server/lib/intelligence/ip-lookup.ts`
- `server/lib/intelligence/risk-scorer.ts`
- `server/lib/intelligence/signal-psychology-mapper.ts`
- `server/lib/intelligence/symbol-behavior-correlator.ts`
- `server/lib/intelligence/research-data-service.ts`

### 1.1 IP Geolocation & Intelligence (`ip-lookup.ts`)

For each new session, the system queries an IP geolocation service to produce an `IpIntelligenceRecord` containing:
- Country, region, city, ISP, organization
- VPN/proxy/tor detection flags
- Connection type classification
- Mobile carrier (if applicable)
- Latitude/longitude (for regional pattern analysis)

This data is persisted in the `ip_intelligence` table and linked to the session.

### 1.2 Behavioral Aggregation (`behavioral-aggregator.ts`)

The `aggregateBehavior()` function produces a `BehavioralSummary` from all sessions associated with an IP address or invite code:

**BehavioralSummary fields:**
- `totalSessions`, `completedSessions`, `failedSessions`, `hardlockedSessions`, `inProgressSessions`
- `completionRate`, `hardlockRate`
- `contentTypes` — distribution of content types across sessions
- `avgPhaseDepth`, `maxPhaseDepth`
- `totalTokensConsumed`
- `routeProfiles` — distribution of route profiles used
- `activityTimeline` — date-bucketed session counts
- `firstSeen`, `lastSeen`
- `relatedIps`, `relatedInviteCodes` — cross-linked identifiers

### 1.3 AI-Powered Risk Scoring (`risk-scorer.ts`)

Combines `IpIntelligenceRecord` + `BehavioralSummary` + optional form answers into an AI-generated risk assessment:

**RiskScoreResult fields:**
- `riskScore` — composite float (0.0–1.0)
- `riskBreakdown` — per-category score with flags
- `psychProfile`:
  - `traits` — inferred personality/behavioral traits
  - `intentSignals` — signals about user intent
  - `redFlags` — concerning patterns
  - `summary` — synthesized risk summary
  - `usagePattern` — high-level usage characterization

### 1.4 Symbol-Behavior Correlator (`symbol-behavior-correlator.ts`)

Maps behavioral signals to symbolic patterns, correlating what symbols appear in a session (extracted by the Symbol Extractor) with behavioral outcomes (hardlock rate, depth, completion). Used by the admin Intelligence Hub and for cross-run pattern seeding.

---

## 2. ECPE Credibility Engine (12-Dimension Scoring)

**Key implementation file:** `server/lib/runtime/ecpe/credibility-engine.ts`

### 2.1 Overview

The Evidence Credibility and Precision Evaluator (ECPE) produces a structured credibility score for each evidence object in a session. Every evidence claim is scored across 12 dimensions.

### 2.2 The 12 Credibility Dimensions (with weights)

| Dimension | Weight | What it measures |
|-----------|--------|-----------------|
| `traceability` | 0.10 | Can the evidence be traced to a specific source? |
| `verification` | 0.12 | Has the claim been externally verified? |
| `methodologicalQuality` | 0.10 | Quality of the methodology producing the evidence |
| `sampleAdequacy` | 0.08 | Sample size and representativeness |
| `domainRelevance` | 0.09 | Relevance to the specific domain of the question |
| `temporalRelevance` | 0.07 | How recent is the evidence? |
| `independence` | 0.10 | Is the source independent of interested parties? |
| `internalConsistency` | 0.09 | Does the evidence contradict itself? |
| `crossEvidenceConsistency` | 0.08 | Does it agree with other evidence in the session? |
| `falsifiability` | 0.06 | Could the claim be proven wrong? |
| `constructPrecision` | 0.06 | How precisely defined is the construct being measured? |
| `manipulationRisk` | 0.05 | Risk that the evidence was produced to manipulate |

### 2.3 Five Strength Factor Weights

| Factor | Weight | Description |
|--------|--------|-------------|
| `directness` | 0.25 | How directly the evidence bears on the claim |
| `effectMagnitude` | 0.20 | Size/strength of the documented effect |
| `specificity` | 0.20 | How specific the evidence is to this context |
| `claimTypeWeight` | 0.15 | Weight based on claim type (see below) |
| `replicationSupport` | 0.20 | Whether the finding has been replicated |

### 2.4 Source Type Taxonomy (10 Types) with Base Scores and Caps

| Source Type | Base Score | Cap |
|------------|------------|-----|
| `DirectTelemetry` | 0.90 | None |
| `PeerReviewedResearch` | 0.85 | None |
| `ExpertAssessment` | 0.80 | None |
| `InstitutionalReport` | 0.75 | None |
| `SystemGenerated` | 0.70 | None |
| `CrossRunPattern` | 0.65 | None |
| `AdminInput` | 0.70 | None |
| `CrowdsourcedData` | 0.50 | 0.60 |
| `AnecdotalReport` | 0.40 | 0.55 |
| `PromptProvidedClaim` | 0.25 | 0.35 |

**Source caps:** `PromptProvidedClaim`, `AnecdotalReport`, and `CrowdsourcedData` have explicit credibility caps — regardless of dimension scores, they cannot exceed their cap. This prevents user-provided assertions from being treated as highly credible evidence.

### 2.5 Claim Type Weights (8 Types)

| Claim Type | Weight |
|-----------|--------|
| `causal` | 0.9 |
| `correlational` | 0.7 |
| `descriptive` | 0.5 |
| `predictive` | 0.8 |
| `evaluative` | 0.6 |
| `definitional` | 0.4 |
| `comparative` | 0.65 |
| `existential` | 0.5 |

---

## 3. Cross-Run Pattern Engine

**Key implementation file:** `server/lib/runtime/cross-run-pattern-engine.ts`

### 3.1 Overview

Detects and names structural patterns across multiple sessions. Patterns are stored with deterministically generated **Canon Names** — human-readable identifiers that remain stable across runs.

### 3.2 Run Feature Extraction

For each completed session, the engine extracts a `RunFeatures` record:

| Feature | Description |
|---------|-------------|
| `symbols` | Symbols extracted from the session's content |
| `identityTier` | CLSS identity tier (numeric) |
| `legalTier` | CLSS legal tier (numeric) |
| `tags` | All tags across all phases |
| `phases` | Phase IDs executed |
| `toneCodes` | Tone codes assigned |
| `compositionalHash` | SHA-256 hash of symbol+tag combination |
| `emotionalGeometry` | emotionalProjection, identitySubtext, nostalgiaAndMemory |
| `audienceResonance` | UWP/stealth/Instagram tag counts |
| `mythRecursion` | irony/metaphor/protest/symbolicThesis presence + recursionScore |
| `clssRange` | identityTier, legalTier, combinedRange |

### 3.3 Canon Name Generation (Deterministic)

Each detected pattern is assigned a human-readable Canon Name generated deterministically from the symbol set:

```
canonName = PREFIX[hash_based_index] + " " + SUFFIX[hash_based_index]
```

**Prefix vocabulary:** 16 words (Ash, Iron, Velvet, Obsidian, Silver, Crimson, Hollow, Gilded, Burning, Silent, Frozen, Shattered, Woven, Fallen, Rising, Deep)

**Suffix vocabulary:** 16 words (Crown, Halo, Thread, Spiral, Gate, Mirror, Echo, Flame, Cycle, Sequence, Arc, Pattern, Weave, Pulse, Bridge, Ring)

**Determinism guarantee:** The same symbol set always produces the same Canon Name, regardless of session order.

### 3.4 Drift Detection

The engine detects **drift** between sessions — when the same user's symbolic/behavioral profile shifts across sessions:

```typescript
interface DriftWarning {
  sessionA: number;
  sessionB: number;
  dimension: string;      // which dimension drifted
  valueA: string;         // value in session A
  valueB: string;         // value in session B
  likelyCause: string;    // inferred cause of drift
}
```

Drift warnings feed into the admin Behavioral Resonance page and can seed Adaptive Memory entries.

### 3.5 Pattern Registry

Patterns are stored in `cross_run_patterns` table with:
- Pattern type (`drift_detection` or `SYM`)
- Pattern ID (prefix DRF- or SYM- + 8-char hash)
- Canon Name
- Symbol signature
- Sessions participating
- Recurrence count

---

## 4. Novelty Summary for Attorney

| Feature | Prior Art | RESONANCE Distinction |
|---------|-----------|----------------------|
| 12-dimension evidence credibility scoring | Basic source quality checks | Formal 12-dimension weighted scoring with source type caps |
| Source type credibility caps | None | Hard caps preventing user-provided claims from reaching high credibility |
| Claim type weight taxonomy | None | 8-type taxonomy weighting claims by logical strength |
| Cross-session symbol pattern detection | None in AI context | Compositional hash of symbol+tag combinations; drift detection across sessions |
| Deterministic Canon Name generation | None | Hash-based human-readable pattern naming; same symbols → same name |
| Behavioral risk profiling via AI | Traditional fraud scoring | AI-generated psychological profile from behavioral + geolocation signals |
| Symbol-behavior correlation | None | Symbol extraction linked to behavioral outcome metrics |

---

## 5. Attorney Notes

- The 12-dimension ECPE credibility scoring system should be claimed as a method for evaluating evidence credibility in AI-generated analysis. The specific dimension list and weights are implementation details; the claim should be broad enough to cover any multi-dimensional credibility framework with source type caps.
- The Canon Name generation system (deterministic, hash-based) is a novel approach to creating stable, human-readable identifiers for cross-session patterns — attorney should consider whether this is worth claiming separately or as a dependent claim element.
- The drift detection system (detecting behavioral/symbolic shift across sessions for the same user) has no prior art in AI governance and should be claimed.
- **Trade secret alert:** The specific dimension weights (0.10, 0.12, etc.) and source type caps are implementation details that provide competitive advantage. Attorney must advise whether to disclose exact weights in claims or claim the architecture without the specific numbers.
