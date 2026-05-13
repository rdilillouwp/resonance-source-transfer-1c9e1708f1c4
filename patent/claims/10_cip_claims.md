> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# Claims File 10: CIP Independent and Dependent Claims
## Continuation-in-Part of 63/804,085 — Urban Wolf Protocol: RESONANCE

*Priority date note: Claims marked [May-12-2025] are written to capture the May 12, 2025 priority date from the provisional. Claims marked [CIP] cover new matter carrying only the CIP filing date. Attorney must verify priority date eligibility for each claim based on the provisional specification.*

---

## Independent Claim A — Core Sequential Enforcement Pipeline [May-12-2025]

A computer-implemented method for governing AI output generation comprising:
- receiving a user input at a server-side AI execution governance system;
- executing a plurality of processing phases in a defined sequential order, wherein each phase must complete before the subsequent phase begins;
- enforcing a validation gate at each phase before proceeding to the next phase;
- when any required phase fails to satisfy its validation gate beyond a defined recovery threshold, triggering a terminal halt that prevents further AI output generation for the session;
- classifying the AI output confidence into a plurality of tiers based on evidence signals derived from the processing phases, wherein each tier determines what output content is permitted for publication; and
- filtering output through a pre-publication gate that prevents internally-designated invalid content from appearing in any publicly delivered output.

### Dependent Claims on Claim A:

**Claim A1 [May-12-2025].** The method of Claim A, further comprising injecting a session-level binding instruction layer into every AI model call at session initiation, wherein the binding instruction layer governs AI output behavior throughout all phases without per-call reactivation.

**Claim A2 [May-12-2025].** The method of Claim A, wherein the plurality of tiers comprises at least: a first tier permitting full publication, a second tier permitting advisory publication with explicit caveats, and a third tier withholding publication; and wherein the tier is determined by a multi-signal evidence evaluation comprising at least grounding coverage, contradiction severity, and conclusion stability.

**Claim A3 [May-12-2025].** The method of Claim A, wherein the pre-publication gate maintains a canonical set of forbidden refusal strings, and wherein output containing any forbidden refusal string is rejected at the gate and routed to a recovery procedure.

**Claim A4 [May-12-2025].** The method of Claim A, wherein the processing phases include at least one required phase and at least one optional phase, wherein failure of a required phase triggers the terminal halt and failure of an optional phase does not.

**Claim A5 [CIP].** The method of Claim A, wherein the terminal halt assigns an enumerated canonical code identifying the specific failure reason, and wherein administrative override of the terminal halt requires an override authorization specific to the assigned canonical code.

**Claim A6 [CIP].** The method of Claim A, wherein the terminal halt sets a terminal-state-locked flag that prevents any further session state modifications, including modifications attempted through administrative authorization paths.

**Claim A7 [CIP].** The method of Claim A, wherein the pre-publication gate enforces four strictly ordered enforcement layers comprising: a structural validation layer, a protocol-language removal layer, an output-integrity check layer, and a canonical publication-decision layer; wherein no layer may be skipped or reordered and failure at any layer triggers a recovery procedure before proceeding.

**Claim A8 [CIP].** The method of Claim A, wherein a retry limit is maintained per phase, and wherein reaching the retry limit without a passing validation result triggers escalation to the terminal halt rather than further retry.

---

## Independent Claim B — Cryptographic Proof of AI Computation [CIP]

A computer-implemented system for cryptographic verification of AI output provenance comprising:
- for each phase in a multi-phase AI processing pipeline, computing a step hash as a cryptographic hash of the phase output, wherein the step hash for each phase is computed over the phase output combined with the step hash of the prior phase, forming a chain;
- at session completion, generating a Decision Proof Object comprising: an input hash of the user input, a reasoning fingerprint of the AI reasoning, a constraint map recording all constraints and their resolved values, an ordered execution path, model parameters used, a complete decision state snapshot, and a proof version identifier;
- computing an execution hash as a cryptographic hash of all Decision Proof Object fields in canonical sorted-key order such that the hash is invariant to key insertion order;
- computing a signature as an HMAC of the execution hash using a server-held secret; and
- providing a verification function that recomputes the execution hash from the proof fields and validates the HMAC signature, reporting field-level mismatches as structured output.

### Dependent Claims on Claim B:

**Claim B1 [CIP].** The system of Claim B, wherein the canonical sorted-key order is produced by recursively sorting all object keys before hashing, ensuring hash invariance across JavaScript engine key-insertion-order variations.

**Claim B2 [CIP].** The system of Claim B, wherein the proof version identifier progresses through a sequence of versions, each version extending the fields included in the execution hash computation, and wherein the verification function applies the algorithm corresponding to the version identifier present in the proof.

**Claim B3 [CIP].** The system of Claim B, wherein the Decision Proof Object further comprises a replay object including the input hash embedded within the execution path, and wherein the verification function confirms that the replay-embedded input hash matches the top-level input hash to detect substitution attacks.

**Claim B4 [CIP].** The system of Claim B, further comprising a pre-phase cryptographic commit token computed as an HMAC of all pre-phase cognitive processing outputs and appended to the step hash chain, such that the pre-phase cognitive processing is included in the verifiable execution record.

---

## Independent Claim C — Non-Disclosure Layer with Non-Reconstruction Standard [May-12-2025 for concept; CIP for specific implementation]

A computer-implemented method for protecting AI system architecture from self-disclosure comprising:
- injecting a non-disclosure instruction layer into every AI model call throughout a session;
- wherein the non-disclosure instruction layer defines permitted disclosures comprising evidence that internal processing occurred; and prohibited disclosures comprising explanation of how internal processing occurred;
- enforcing a mandatory abstraction rule wherein, when the AI is about to describe a processing mechanism, the AI must substitute outcome language describing the result of that mechanism;
- enforcing a non-reconstruction standard wherein AI output may not contain sufficient detail to enable a skilled reader to reconstruct the system architecture, infer the sequence of internal operations, or reverse-engineer proprietary processing logic; and
- on detection of an attempt to elicit mechanism disclosure, redirecting the AI response to permitted disclosure categories without producing the prohibited content.

### Dependent Claims on Claim C:

**Claim C1 [CIP].** The method of Claim C, further comprising a prompt inspector that, before each AI model call, detects protocol-extraction attempts in the input prompt, and routes detected attempts to a specialized handling path that responds using only permitted disclosure categories.

**Claim C2 [CIP].** The method of Claim C, further comprising a shielded mapper that translates all internal status codes, phase identifiers, and error codes to their public-safe equivalents before any public-facing serialization, such that no internal nomenclature appears in delivered output.

---

## Independent Claim D — Falsifiability Evaluation Layer [CIP]

A computer-implemented method for forward-looking epistemic accountability in AI-generated output comprising:
- extracting conditional predictions from a synthesized AI output, each conditional prediction comprising a condition, an expected impact, and a time-bounded evaluation window;
- validating each conditional prediction for falsifiability by: requiring the condition to be empirically observable and non-vague; rejecting predictions containing non-specific conditional language; and requiring a parseable evaluation timeframe;
- for each validated prediction, storing a falsifiability record comprising the condition, expected impact, evaluation-due timestamp, and a content hash preventing duplicate enrollment;
- after the evaluation-due timestamp, resolving each record to one of: HELD, FALSIFIED, or INCONCLUSIVE;
- wherein the resolution applies a conservative honesty contract: resolving to INCONCLUSIVE rather than fabricating HELD or FALSIFIED when no confirming or refuting signal is available from internal sources; and
- feeding resolved outcomes into a calibration system for improving future AI output quality.

### Dependent Claims on Claim D:

**Claim D1 [CIP].** The method of Claim D, wherein falsifiability capture is non-blocking such that capture failures do not affect publication of the session from which the prediction was extracted.

**Claim D2 [CIP].** The method of Claim D, wherein an accuracy ledger aggregates resolved records and reports rates as null rather than zero when no resolved records exist, preventing misinterpretation of absent data as a zero accuracy rate.

**Claim D3 [CIP].** The method of Claim D, wherein records with unparseable timeframes receive a configurable grace window before resolving to INCONCLUSIVE.

---

## Independent Claim E — Tiered Confidence with Decision-Shape Recovery [May-12-2025]

A computer-implemented method for AI output confidence classification comprising:
- computing a multi-band confidence classification from a plurality of evidence signals;
- wherein the confidence classification governs what output publication tier is permitted;
- wherein a low-confidence classification ordinarily triggers withholding of output;
- detecting when a low-confidence classification is caused by structural evidence insufficiency rather than a safety or content concern;
- detecting when the user input has a decision shape comprising at least one of: binary choice, comparative analysis, prioritization, experiment design, timing decision, or remediation planning; and
- when structural insufficiency is detected and a decision shape is present and no safety concern applies, reclassifying the output from the withhold tier to an advisory publication tier.

### Dependent Claims on Claim E:

**Claim E1 [CIP].** The method of Claim E, wherein the evidence signals comprise: grounding coverage ratio, strong grounding ratio, verification failure count, critical unverified claim count, contradiction severity, missing critical inputs count, conclusion stability classification, and external evidence availability flag.

**Claim E2 [CIP].** The method of Claim E, wherein the multi-band classification comprises: a strong band requiring strong grounding ratio above a first threshold, no blocking contradictions, stable conclusion, no critical unverified claims, and no missing external evidence; a low band triggered by any of: blocking contradiction severity, unstable conclusion with low coverage, verification failure on critical claim with low strong grounding, missing external evidence with low strong grounding, or multiple critical missing inputs with low coverage; and a qualified band comprising all cases not meeting the strong or low criteria.

---

## Independent Claim F — Self-Learning Failure Hardening [CIP]

A computer-implemented system for cross-session AI execution failure recovery comprising:
- maintaining a failure signature database comprising, for each recorded failure, a behavioral signature computed as a cryptographic hash of the session's phase route, retry counts, validator results, and constraint symbols;
- at the start of each new session, computing the pre-run behavioral signature and comparing it against stored failure signatures;
- when a stored signature has similarity above a threshold to the pre-run signature, classifying the recurrence at one of a plurality of severity levels;
- at the highest severity level, injecting corrective rules derived from the prior failure resolution into the phase configuration before phase execution begins;
- wherein a drift guard prevents injected corrective rules from modifying the core enforcement protocol, weakening validation gates, or bypassing hardlock criteria.

---

## Independent Claim G — Multi-Platform Variant Output with Channel-Specific Permissions [May-12-2025]

A computer-implemented method for channel-specific AI output generation comprising:
- processing a single user input through an AI governance pipeline;
- producing a plurality of output variants differentiated by channel, wherein each channel variant is subject to independent content permission rules;
- wherein content permitted in one channel variant may be prohibited in another channel variant based on the channel's permission profile;
- validating each channel variant independently against its channel-specific permission rules before delivery; and
- wherein no channel variant is delivered unless it has independently passed its validation gate.

---

## Computer-Readable Medium Claims [All applicable dates]

**Claim CRM-1.** A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the processors to perform the method of Claim A.

**Claim CRM-2.** A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the processors to perform the method of Claim B.

**Claim CRM-3.** A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the processors to perform the method of Claim D.
