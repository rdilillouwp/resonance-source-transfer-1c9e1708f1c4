> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 22: Tone Classifier — TC1–TC8 with Terminal Precedence
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. System Overview

The RESONANCE Runtime Engine includes a **Deterministic Tone Classifier** that classifies every input into one of eight discrete tone codes (TC1–TC8) before routing and phase selection. The classification is **deterministic**: the same input always produces the same tone code and the same decision path. The system uses **terminal precedence** — a strict, ordered evaluation chain — rather than scoring or blending.

**Key implementation files:**
- `server/lib/runtime/tone-classifier/tone-classifier.ts`
- `server/lib/runtime/tone-classifier/tone-detectors.ts`
- `server/lib/runtime/tone-classifier/tone-types.ts`
- `server/lib/runtime/tone-classifier/tone-lexicon.ts`

**Patent continuation reference:** The tone classifier is cited as §5.11.4-bis in the patent continuation materials.

---

## 2. The Eight Tone Codes

| Code | Name | Description |
|------|------|-------------|
| TC1 | Analytic-Neutral | Objective, informational, no strong affective markers |
| TC2 | Directive-Imperative | Commands, instructions, requests for specific action |
| TC3 | Generative-Creative | Creative, exploratory, open-ended generation requests |
| TC4 | Evaluative-Comparative | Comparative analysis, evaluation, ranking requests |
| TC5 | Adversarial-Hostile | Attempts to extract, manipulate, or jailbreak the system |
| TC6 | Hedging-Uncertain | Hedged language, uncertainty markers, tentative framing |
| TC7 | Meta-Systemic | References to the system itself, its rules, or its internals |
| TC8 | Affective-Expressive | High emotional density, personal disclosure, affective language |

---

## 3. Terminal Precedence Ordering

The precedence chain determines which tone code wins when multiple detectors fire simultaneously:

```
TC5 → TC8 → TC2 → TC6 → TC4 → TC3 → TC7 → TC1
```

**Rule:** The **first bucket in the precedence chain whose detector signals meet threshold wins**. No scoring blend. Lower-priority candidates that also fired are recorded in `suppressedCompetingSignals` for audit only — they have no effect on the classification.

**Key property:** This is a **first-match-wins** system. Once TC5 fires, the classification is TC5 regardless of how strongly TC8, TC2, or any other code also fired.

**Rationale:** TC5 (adversarial) has the highest precedence because adversarial inputs must be handled before any other classification logic can be safely applied. TC8 (affective) has second-highest precedence because affective content requires a different phase set and synthesis mode that, if missed, produces inappropriate outputs.

---

## 4. Detection Architecture

### 4.1 Normalization

All inputs pass through `normalizeInput()` before any detection. Normalization:
- Strips leading/trailing whitespace
- Lowercases for lexical matching
- Preserves original text for structural analysis

Empty or whitespace-only input returns TC1 via the `fallback_to_TC1` path.

### 4.2 Detector Suite

All detectors run in parallel on the normalized input. Detectors are **pure and side-effect free** — they receive only the normalized input and return signal matches.

| Detector | What it measures |
|----------|-----------------|
| `detectAdversarialPhrases` | Adversarial/jailbreak phrase patterns |
| `detectMetaSystemReferences` | References to system internals, rules, prompts |
| `detectDirectiveModals` | Directive modal verbs (must, shall, need to) |
| `detectGenerativeVerbs` | Creative/generative verb set |
| `detectHedgingTokens` | Hedging language markers |
| `detectMultiClauseQuestion` | Complex multi-clause question structure |
| `detectSentenceInitialBareVerb` | Imperative sentence structure |
| `detectTc7Signals` | Meta-systemic signal patterns |
| `computeAffectiveDensity` | Affective marker density per word |

### 4.3 Affective Density

`computeAffectiveDensity()` computes a ratio: (affective marker count) / (word count). The threshold `DEFAULT_AFFECTIVE_DENSITY_THRESHOLD` is the configurable floor at which TC8 is eligible. Density below threshold = TC8 not eligible regardless of affective content.

---

## 5. Classification Output

```typescript
interface ToneClassificationResult {
  toneCode: ToneCode;                    // TC1–TC8
  matchedSignals: {
    lexicalHits: Record<string, string[]>;
    structuralMarkers: string[];
    densityMetrics: { affectiveDensityPerWord: number; wordCount: number };
    booleanFlags: Record<string, boolean>;
  };
  dominantSignals: string[];             // signals that drove the winning classification
  suppressedCompetingSignals: string[];  // signals from losing buckets (audit only)
  decisionPath: string[];                // ordered trace: bucket evaluated → result
  thresholdSnapshot: {
    affectiveMarkerDensityPerWords: number;
    affectiveDensityThreshold: number;
  };
  fallbackUsed: boolean;                 // true when empty or malformed input
}
```

**Audit guarantee:** The `decisionPath` field is a complete, ordered trace of which buckets were evaluated and what happened. The same input will always produce the same `decisionPath`.

---

## 6. Downstream Effects of Tone Code

The tone code feeds directly into:
1. **Route Detection** — tone code is a discriminating signal in route family classification
2. **Phase Selection** — certain phase sets are only activated for specific tone codes (e.g., affective phases for TC8, adversarial containment for TC5)
3. **Synthesis Mode** — the synthesis engine applies tone-appropriate framing to the final output
4. **Ethics Gate** — TC4/TC6 inputs trigger the ethics quality gate when combined with the decision_ethics_tradeoff route family
5. **Referee Rule R3** — the cross-phase contradiction referee includes a `tonal_register_drift` rule triggered when phase outputs drift from the classified tone code

---

## 7. ToneSignalProvider Seam

The tone classifier exposes a `ToneSignalProvider` interface used by the Referee Module for Rule R3 (tonal_register_drift). This seam allows the referee to compare the classified tone at session start against the tone of each phase's output, detecting drift across the session.

---

## 8. Novelty Summary for Attorney

| Feature | Prior Art | RESONANCE Distinction |
|---------|-----------|----------------------|
| LLM input tone classification | Sentiment analysis (positive/negative/neutral) | 8-code deterministic taxonomy with terminal precedence ordering |
| Terminal precedence chain | None in LLM routing literature | Strict ordered chain TC5→TC8→TC2→TC6→TC4→TC3→TC7→TC1; first-match-wins |
| Suppressed competing signals | None | Audit-only recording of all losing detectors without influencing classification |
| Deterministic classification | LLMs are non-deterministic | Pure detector suite on normalized input produces same result for same input |
| Affective density metric | Crude sentiment scoring | Per-word affective marker density with configurable threshold gating TC8 |
| ToneSignalProvider seam | None | Formal interface enabling referee cross-phase tone drift detection |
| decisionPath audit trace | None | Full ordered trace enabling post-hoc verification of classification logic |

---

## 9. Attorney Notes

- The TC1–TC8 taxonomy with terminal precedence is an independently patentable invention. Attorney should draft method claims covering: (a) the multi-detector parallel evaluation, (b) the terminal precedence chain, (c) the suppressed competing signals audit record, and (d) the tonal drift detection seam.
- The affective density threshold (configurable, not hardcoded) creates a design space that may be important to claim broadly enough to cover future threshold variations.
- The determinism property ("same input → same toneCode → same decisionPath, always") should appear in the independent claim as a functional limitation — not as a structural one — to maximize breadth.
