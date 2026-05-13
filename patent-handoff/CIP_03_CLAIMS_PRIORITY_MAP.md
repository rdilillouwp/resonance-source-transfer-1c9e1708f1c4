> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# CIP Document 03: Claims Priority Map
## Which Claims Carry May 12, 2025 vs. CIP Filing Date

---

## How to Read This Document

- **May 12, 2025 priority** = The concept was disclosed in provisional 63/804,085. Claims written to cover this concept can claim the provisional's priority date.
- **CIP date only** = The concept is new matter not present in the provisional. Claims covering this concept carry only the CIP's filing date.
- The goal is to write independent claims broad enough to capture the May 12, 2025 priority wherever possible, with dependent claims adding CIP-date-only specifics.

---

## Priority Date Map

### Claims Carrying May 12, 2025 Priority

| Claim Concept | Provisional Support | Claim Language Anchor |
|---|---|---|
| Multi-phase sequential execution with mandatory completion gate | Sec. II: "No section may begin before all steps in previous sections are complete" | "executing a plurality of phases in a defined sequential order wherein each phase must complete before the next begins" |
| Terminal lockout halting all output when phase fails validation | "Global failsafe: if any section fails to satisfy protocol, execution halts"; "SYMBOLIC PHASE LOCKED" | "wherein failure of any required phase to satisfy a validation criterion triggers a terminal halt preventing further output generation" |
| Session-level binding instruction layer governing all AI behavior from initiation | Section 0: "all assistant behavior is governed immediately by its content"; "No further prompting required" | "injecting a session-level binding instruction layer into all AI model calls at session initiation without per-call reactivation" |
| Tiered confidence classification where tier determines publication permissions | 4-tier identity system: CONFIRMED/PROBABLE-CONFIRMED/UNCONFIRMED-LIKELY/UNKNOWN, each with different permitted outputs | "classifying AI output confidence into a plurality of tiers, wherein each tier governs a distinct set of output publication permissions" |
| Pre-publication filter blocking internally-flagged invalid content | "No ❌ tag may appear in final output. All must be filtered or substituted." | "filtering internally-flagged invalid content before publication such that flagged content cannot appear in any public output" |
| Multi-variant output from single input with independent validation per variant | Three copy variants (A/B/C) each with independent validation; "No variant may be skipped" | "producing a plurality of differentiated output variants from a single input, each variant subject to independent validation criteria" |
| Platform/channel-specific output with different content permission rules per channel | 4 platform outputs with different name-usage and content rules per platform | "producing channel-specific output variants, wherein each channel has independent content permission rules governing what content may appear" |
| Mandatory empirical grounding before interpretive processing | "No symbolism is assumed — only derived"; "Every interpreted symbol must tie back to a visual element" | "requiring completion of an empirical grounding phase before any interpretive or inferential processing is permitted" |
| Repass/retry mechanism with escalation on repeated failure | "Conditional Repass — triggers if any above fails"; multiple required passes before advancing | "wherein repeated failure of a phase validation gate triggers escalation beyond retry to a terminal halt condition" |
| Non-disclosure of internal processing mechanisms in AI output | Protocol is described as proprietary; internal sections marked for internal use only | "wherein the AI is instructed to produce output describing outcomes of internal processing without revealing the mechanisms of that processing" |

### Claims Carrying CIP Date Only (New Matter)

| Claim Concept | New Matter Reason |
|---|---|
| HMAC-signed Decision Proof Object | Cryptographic proof not present in provisional |
| Per-phase step hash chain | Phase-level cryptographic hashing not present in provisional |
| Proof version schema (v1–v4) | Not present in provisional |
| Constraint Selection Engine pairwise tournament | Not present in provisional |
| Canonical hardlock codes (enumerated) | Provisional only had repass trigger; codes are new |
| `terminalStateLocked` flag | Specific implementation not present in provisional |
| Per-code override permission matrix | Not present in provisional |
| Three-layer session status taxonomy with persistence-layer enforcement | Not present in provisional |
| Deterministic Cognition Pipeline (9-step) | Not present in provisional |
| Cognitive commit token (HMAC of cognitive products) | Not present in provisional |
| SLFL Self-Learning Failure Hardening (M-SLF1–10) | Not present in provisional |
| Failure behavioral signature (SHA-256 hash) | Not present in provisional |
| Adaptive Memory Engine (decay-scored cross-session) | Not present in provisional |
| ECPE Credibility Engine (12-dimension) | Not present in provisional |
| Truth Integrity Arbitration Layer (6-stage) | Not present in provisional |
| Cross-phase Contradiction Referee (R1–R7 rules) | Not present in provisional |
| Non-Disclosure Layer (permitted/prohibited taxonomy) | Provisional had non-disclosure concept; specific taxonomy is new |
| Non-reconstruction standard | New matter |
| Falsifiability Ledger (HELD/FALSIFIED/INCONCLUSIVE) | Not present in provisional |
| Conservative honesty contract (INCONCLUSIVE default) | Not present in provisional |
| Four-layer publication enforcement contract | Not present in provisional |
| BREACH_PLACEHOLDER_STUB semantic detection | Not present in provisional |
| Synthesis recovery ladder | Not present in provisional |
| Answerability contract (hard refusal prohibition) | Not present in provisional |
| In-flight request coalescer with failure transparency | Not present in provisional |
| Phase reuse cache (10-component formal key) | Not present in provisional |
| Semantic coherence checker (three-dimension) | Not present in provisional |
| ECRE five-dimensional conflict resolution | Not present in provisional |
| Emergence detector (EFDL) | Not present in provisional |
| Benchmark system (10 governance checks) | Not present in provisional |
| Validation campaign suite with patient polling | Not present in provisional |

---

## Recommended Claim Structure

### Independent Claim Strategy

Write independent claims at the broadest level that the provisional supports — capturing the May 12, 2025 priority date. Then add dependent claims for each CIP-date-only specific mechanism.

**Example:**

> **Claim 1 (Independent — May 12, 2025 priority):**
> A computer-implemented method for AI output governance comprising:
> receiving a user input;
> executing a plurality of processing phases in a defined sequential order, wherein each phase must complete before the subsequent phase begins;
> enforcing a validation gate at each phase, wherein failure of a required phase triggers a terminal halt that prevents further AI output generation;
> classifying AI output confidence into a plurality of tiers based on evidence signals, wherein each tier determines what output is permitted for publication; and
> filtering output through a pre-publication gate that blocks internally-designated invalid content from appearing in any public output.

> **Claim 2 (Dependent — CIP date):**
> The method of Claim 1, wherein the terminal halt assigns an enumerated canonical code identifying the specific failure reason, and wherein administrative override of the terminal halt requires authorization specific to the canonical code.

> **Claim 3 (Dependent — CIP date):**
> The method of Claim 1, further comprising generating a cryptographic Decision Proof Object comprising an HMAC-signed execution hash computed over all session fields in canonical sorted-key order.

---

## Attorney Priority Assessment

**Strongest May 12, 2025 claims** (most clearly supported by provisional language):
1. Sequential phase execution with mandatory completion gate
2. Terminal lockout on phase failure
3. Session-level binding instruction layer
4. Tiered confidence classification with tier-dependent permissions
5. Pre-publication invalid-content filter

**Weakest May 12, 2025 candidates** (provisional support exists but may be too thin):
- Non-disclosure of internal mechanisms (provisional has the concept implicitly; not as explicit as other elements)

**Recommend attorney review:** Whether the provisional's 298-page specification (filed as the full document) contains sufficient technical detail to support enabling disclosure for the broad claims, or whether the CIP needs to re-introduce even the foundational concepts with full technical specificity.
