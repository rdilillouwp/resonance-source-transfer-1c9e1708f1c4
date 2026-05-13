> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Prosecution Support: Terminology Normalization Map

## Purpose
Establish a consistent, patent-maximizing terminology map for all RESONANCE claims, specification sections, and continuation families. Inconsistent terminology across the claims and spec creates prosecution estoppel risk and narrows claim scope unintentionally. This document identifies every significant term used across the package, its recommended canonical form, and its current inconsistent variants.

---

## Canonical Terminology Map

### Tier 1 — Core System Terms (Highest Claim Priority)

| Concept | Recommended Canonical Term | Avoid / Current Variants | Risk if Not Normalized |
|---------|---------------------------|--------------------------|------------------------|
| The overall runtime system | **AI output governance system** | "runtime engine," "orchestration system," "RESONANCE engine" | Accidental product-name tie |
| The server-side execution controller | **execution governance system** | "runtime," "backend," "engine" | Over-narrow to one architecture |
| The phase-by-phase orchestrator | **multi-phase orchestration layer** | "phase controller," "phase runner," "executor" | Internal label leakage |
| The routing decision authority | **session routing governor** | "execution governor," "governor," "router" | "Governor" is generic; tie to function |
| The phase-ordering constraint | **phase dependency map** | "phase order," "route," "phase sequence" | ✓ Already consistent in claims |
| The failure halt mechanism | **terminal enforcement authority** | "hardlock manager," "hardlock," "terminal authority" | "Hardlock" is proprietary — do not put in claims |
| Per-phase output validator | **phase-specific validation gate** | "validator," "quality gate," "QG," "gate" | ✓ Mostly consistent |
| The halt state | **terminal halt** | "hardlock state," "locked session," "HLOCKED" | ✓ Mostly consistent |
| Halt identification code | **enumerated canonical failure code** | "hardlock reason," "canonical code," "reason code" | ✓ Consistent |

### Tier 2 — Inference & Output Pipeline Terms

| Concept | Recommended Canonical Term | Avoid / Current Variants | Risk |
|---------|---------------------------|--------------------------|------|
| What the AI produces per phase | **phase output** | "response," "result," "completion," "inference" | ✓ Consistent |
| The final combined AI result | **synthesized output** | "synthesis," "final answer," "public response" | Partially inconsistent; "synthesis" leaks internal label |
| Multi-band quality classification | **multi-band confidence classification** | "confidence score," "trust level," "quality tier" | ✓ Consistent in claim 11 |
| The confidence levels | **strong band / qualified band / low band** | "STRONG," "QUALIFIED," "LOW," "tier 1/2/3" | Normalize across spec and claims |
| Output permission set per band | **output publication permissions** | "entitlements," "delivery rights," "access level" | ✓ Consistent |
| Deciding what users see | **canonical publication decision** | "output decision," "publication gate," "delivery gate" | Partially inconsistent |
| The full pre-delivery check | **publication enforcement contract** | "four-layer contract," "four-layer enforcement," "FLC" | "Four-layer" over-narrows to exactly 4 |
| The last-mile output filter | **pre-publication gate** | "delivery gate," "output filter," "pre-scan" | ✓ Consistent in claims |
| Output classification by deliverability | **artifact class** | "ADES class," "artifact type," "output class" | ✓ Consistent in claims |

### Tier 3 — Cryptographic Verification Terms

| Concept | Recommended Canonical Term | Avoid / Current Variants | Risk |
|---------|---------------------------|--------------------------|------|
| Hash linking phases together | **step hash** / **phase hash** | "phase fingerprint," "phase hash chain link" | ✓ Consistent |
| Full tamper-evident hash chain | **cryptographic execution hash chain** | "proof chain," "canonical proof chain," "hash chain" | "Canonical proof chain" is internal label |
| The structured provenance record | **decision proof object** | "DPO," "proof record," "execution proof" | ✓ Consistent in claims |
| The record's authentication code | **HMAC proof signature** | "signature," "HMAC," "proof sig" | ✓ Consistent |
| Hash of the normalized input | **input hash** | "prompt hash," "input fingerprint" | ✓ Consistent |
| Hash of reasoning text | **reasoning fingerprint** | "reasoning hash," "analysis fingerprint" | ✓ Consistent |
| Root hash of all DPO fields | **execution hash** | "root hash," "proof hash" | ✓ Consistent |
| The recompute-and-compare function | **verification function** | "verifier," "replay function," "checker" | ✓ Consistent |
| Certificate asserting run completion | **decision certificate** | "cert," "session certificate" | Partially inconsistent |

### Tier 4 — Evidence & Credibility Terms

| Concept | Recommended Canonical Term | Avoid / Current Variants | Risk |
|---------|---------------------------|--------------------------|------|
| Scored evidence item | **evidence object** | "claim object," "evidence record," "fact" | Partially inconsistent |
| Per-dimension evaluation score | **credibility dimension score** | "dimension weight," "sub-score" | ✓ Consistent in claims 26–27 |
| Upper limit by source type | **source-type credibility ceiling** | "credibility cap," "max credibility," "trust ceiling" | ✓ Consistent |
| Conflict between evidence items | **evidence conflict** | "claim conflict," "credibility conflict," "evidence tension" | ✓ Consistent |
| Outcome for losing claim | **memory effect classification** | "quarantine effect," "memory-block effect" | ✓ Consistent |
| Entity continuity across phases | **entity overlap ratio** | "spine grounding," "entity match ratio" | "Spine" is internal — normalize |
| Phase-specific entity enforcement | **grounding mode classification** | "phase grounding mode," "grounding context" | ✓ Consistent |
| Specific-value fabrication check | **concrete claim fabrication detector** | "fabrication scan," "fabrication flag" | ✓ Consistent |

### Tier 5 — Anti-Abuse & Confidentiality Terms

| Concept | Recommended Canonical Term | Avoid / Current Variants | Risk |
|---------|---------------------------|--------------------------|------|
| Session-scoped system prompt layer | **non-disclosure instruction layer** | "NDL," "shielded prompt," "system prompt layer" | "NDL" is internal label; ✓ Claims use full form |
| What AI may reveal | **permitted disclosures** | "allowed disclosures," "white-listed outputs" | ✓ Consistent |
| What AI may not reveal | **prohibited disclosures** | "forbidden disclosures," "black-listed outputs" | ✓ Consistent |
| Attacker probing the system | **protocol-extraction attempt** | "extraction attack," "system probe," "jailbreak" | "Jailbreak" is informal; ✓ Claims use full form |
| Scanning input before AI call | **prompt inspector** | "pre-scan," "input scanner" | ✓ Consistent |
| Alternate path for attacker inputs | **meta-handling path** | "meta-handler," "deflection path" | ✓ Consistent |
| Rule requiring abstracted output | **mandatory abstraction rule** | "abstraction enforcement," "abstraction gate" | "Mandatory" is over-limiting — see §4 |
| Preventing architecture reconstruction | **non-reconstruction standard** | "architecture concealment," "opacity requirement" | ✓ Consistent |

### Tier 6 — Session State & Lifecycle Terms

| Concept | Recommended Canonical Term | Avoid / Current Variants | Risk |
|---------|---------------------------|--------------------------|------|
| Per-request isolated context | **processing session** | "run," "execution," "request" | ✓ Consistent |
| Session progress state | **session-layer status** | "session state," "run status" | ✓ Consistent |
| Output delivery state | **output-layer status** | "output status," "delivery status" | ✓ Consistent |
| Completion-class state | **finalization-layer status** | "finalization status," "terminal class" | ✓ Consistent |
| Immutable halt record | **terminal-state-locked flag** | "hardlock flag," "locked flag," "session lock" | ✓ Consistent |
| Cross-session failure pattern | **behavioral signature** | "failure fingerprint," "session pattern" | ✓ Consistent |
| Failure pattern clustering | **anomaly cluster** | "failure cluster," "pattern cluster" | ✓ Consistent in claims 33–34 |

---

## Inconsistency Register — Items Requiring Normalization Before Filing

| Location | Current Language | Problem | Recommended Replacement |
|----------|-----------------|---------|------------------------|
| Spec §11, §14 | "cognitive pipeline" | Sounds like human cognition; internally-labeled | "pre-phase inference preparation pipeline" |
| Spec §11 | "cognitive commit token" | "Cognitive" sounds mental | "pre-phase preparation commit token" |
| Spec §11 | "cognitive modeling" | Mental process risk | "input complexity modeling" / "inference depth modeling" |
| Spec §23 | "abstract-reasoning mode" | Sounds like §101-problematic "abstract idea" | "abstraction-distance processing mode" |
| Spec §6, §14 | "spine" (entity spine) | Internal proprietary term | "entity continuity record" / "phase entity chain" |
| Claims 30, 39 | "deterministic" in title/context | Over-narrowing — see §4 | "systematic" / "reproducible" |
| Claim 15 | "mandatory cognitive pipeline" | "mandatory" + "cognitive" both problematic | "defined pre-phase inference preparation pipeline" |
| Claim 15 | "fixed sequential order" | "Fixed" is over-narrowing | "defined sequential order" / "specified sequential order" |
| Claim 13 | "exactly one of" | Absolute — could cause §112 issues if embodiment produces combined states | "a publication state selected from the group consisting of" |
| Claim 4 | "is required to substitute" | "Required" is limiting | "is configured to substitute" / "substitutes" |
| Spec §4 | "four-layer contract" | Ties to exactly 4 layers | "multi-layer publication enforcement contract" |
| Spec/Claims | "hardlock" (residual uses) | Proprietary term | "terminal enforcement" / "session halt" |
| Abstract | "must be satisfied" | "Must" is over-limiting | "is to be satisfied" / "is evaluated for satisfaction" |
| Claim 38 | "always set to false" | "Always" is an absolute | "is set to false by default" / "defaults to false" |
| Claim 11 | "requires a strong grounding ratio" | "Requires" is limiting | "is conditioned on a strong grounding ratio" |
| Spec general | "ADES," "ECPE," "ECRE," "SLFL," "NDL," "DPO" | Internal acronyms — none should appear in claims | Use full descriptive forms only |

---

## Attorney Action Items

1. **Before filing:** Perform a global find-and-replace of "mandatory" → "defined" / "specified" in the specification body (not claims — claims are already normalized).
2. **Before filing:** Replace all "cognitive pipeline" and "cognitive commit token" occurrences in the spec with non-cognition language.
3. **Before filing:** Replace "four-layer" with "multi-layer" to preserve embodiment flexibility.
4. **Before filing:** Replace "hardlock" with "terminal enforcement" or "session halt" everywhere it appears in non-claim spec text.
5. **During prosecution:** If examiner raises §101 on claim 15 ("cognitive pipeline"), argue that every step is a concrete computational operation (HMAC computation, data structure construction, cryptographic hash, scoring function) — not a mental process.
6. **In continuation applications:** Use "pre-phase inference preparation pipeline" as the canonical term for the 9-step pipeline.
