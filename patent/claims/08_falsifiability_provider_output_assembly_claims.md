> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# Claims File 08: Falsifiability Layer, Provider Architecture, Output Assembly & Synthesis Correction Claims
## RESONANCE Runtime Engine — Draft Independent & Dependent Claims

*All claim numbers are placeholders. Final claim numbering assigned by prosecuting attorney.*

**Drafting note:** These claims cover systems documented in patent-handoff documents 31–34. Attorney must integrate with Claims 1–48 and verify consistency of defined terms before filing.

---

## Independent Claim 49 — Falsifiability Evaluation Layer

A computer-implemented method for epistemic accountability in AI-generated output comprising:
- receiving a synthesized AI output containing one or more conditional predictions, each conditional prediction specifying a condition, an expected impact, and a time-bounded evaluation window;
- validating each conditional prediction for falsifiability by: (i) checking that the condition is empirically observable and non-vague, and (ii) rejecting predictions containing generic temporal language that does not specify a concrete testable condition;
- for each validated prediction, storing a falsifiability record comprising the condition, expected impact, a parsed evaluation-due timestamp, and a content hash preventing duplicate tracking;
- after the evaluation-due timestamp has passed, resolving each falsifiability record to one of: HELD, FALSIFIED, or INCONCLUSIVE based solely on internally available signal sources;
- wherein the resolution uses a conservative honesty contract: the system resolves to INCONCLUSIVE rather than fabricating HELD or FALSIFIED when no confirming or refuting signal is available; and
- feeding resolved falsifiability outcomes into a calibration profile updater for improving future run quality.

### Dependent Claims on Claim 49:

**Claim 49a.** The method of Claim 49, wherein falsifiability capture is non-blocking — capture failures do not affect artifact publication of the session from which the prediction was extracted.

**Claim 49b.** The method of Claim 49, wherein records with unparseable timeframes receive a grace window period before resolving to INCONCLUSIVE, preventing premature resolution of time-deferred predictions.

**Claim 49c.** The method of Claim 49, further comprising aggregating resolved records into an accuracy ledger snapshot reporting raw counts and rates simultaneously, wherein rates are reported as null rather than zero when no resolved records exist.

**Claim 49d.** The method of Claim 49, wherein the batch evaluator applies a per-tick cap on processed records to bound database load.

---

## Independent Claim 50 — Deterministic Attachment Chunker with Provenance

A computer-implemented system for processing multi-modal input documents comprising:
- receiving a document text input;
- segmenting the text into chunks using a deterministic algorithm with fixed chunk size, overlap window, and stride parameters such that the same input always produces identical chunk boundaries;
- computing UTF-8 byte range offsets (byteRangeStart, byteRangeEnd) for each chunk using incremental byte accumulation;
- enforcing a maximum chunks-per-document cap and recording a truncation flag when the cap is reached;
- ranking chunks against a query using Okapi BM25 scoring that accounts for inverse document frequency across the full corpus;
- enforcing a model-specific token budget (maximum percentage of model context window) for chunk injection; and
- on retrieval failure, returning an empty chunk set and emitting an explicit, structured retrieval-failure audit event rather than a silent fallback or substitute value.

### Dependent Claims on Claim 50:

**Claim 50a.** The system of Claim 50, wherein BM25 scoring uses IDF weighting such that query terms rare across the corpus are weighted more heavily than common terms.

**Claim 50b.** The system of Claim 50, wherein model-specific context window sizes are maintained per AI provider (OpenAI 128K, Anthropic 200K, Gemini 1M) and the budget ratio is applied against the model-specific window.

---

## Independent Claim 51 — In-Flight Request Coalescer with Failure Transparency

A computer-implemented system for managing concurrent AI model requests comprising:
- computing a deterministic fingerprint for each provider request based on provider, model, system prompt, user messages, token limit, and temperature parameters;
- when a new request arrives with a fingerprint matching an in-flight request, joining the new caller as a waiter to the existing in-flight promise rather than launching a duplicate upstream call;
- when the in-flight request resolves — whether to success or failure — propagating the identical outcome to all waiters;
- wherein the failure transparency contract is non-negotiable: no failure is masked by substituting a fallback value for waiters;
- removing the in-flight entry immediately upon settlement so coalescing never spans logically distinct calls sharing the same fingerprint at different times; and
- maintaining structured telemetry counters including originator calls, coalesced waiters, max waiters per execution, and kill-switch bypasses.

### Dependent Claims on Claim 51:

**Claim 51a.** The system of Claim 51, wherein coalescing is bypassed entirely for unfingerprintable requests, which launch independently without queuing.

**Claim 51b.** The system of Claim 51, comprising at least one kill switch that disables coalescing for all requests, enabling isolated benchmark execution.

**Claim 51c.** The system of Claim 51, wherein optional per-call telemetry records coalesced status, waiter count at resolution, latency, provider, model, phase identifier, and attempt number as a structured JSON log line.

---

## Independent Claim 52 — Phase Reuse Cache with Cascade Invalidation

A computer-implemented system for same-session AI phase result reuse comprising:
- maintaining a process-local, session-scoped cache of validated phase outputs;
- computing a formal cache key comprising: session identifier, phase identifier, input hash, dependency hash of all upstream phase outputs, prompt version, validator version, phase logic version, inter-phase handoff schema version, provider key, and route type;
- permitting cache reuse only when all components of the formal key match exactly;
- on any upstream phase output change, performing cascade invalidation that evicts the changed phase and all downstream phases from the cache;
- before reuse, verifying the output hash (SHA-256 of cached output) to detect drift or tampering; and
- dropping all cache entries on session finalization or process restart.

### Dependent Claims on Claim 52:

**Claim 52a.** The method of Claim 52, wherein bumping any version tag (prompt, validator, phase logic, or handoff schema version) forces invalidation of every cache entry bearing the prior version.

**Claim 52b.** The method of Claim 52, wherein the cache tracks reuse-saved milliseconds and total hits/misses per session for performance instrumentation.

---

## Independent Claim 53 — Answerability Obligation Contract

A computer-implemented method for enforcing output obligations in an AI analysis system comprising:
- classifying each incoming prompt as answerable or unanswerable based on criteria comprising: presence of a concrete scenario, describable context not requiring private facts, and a question or decision framing;
- wherein uncertainty about the answer and absence of private information do NOT render a prompt unanswerable;
- when a prompt is classified as answerable and no safety block applies, enforcing a hard obligation: the system MUST produce a non-empty analysis body;
- maintaining a canonical set of forbidden refusal strings; and
- before publication, verifying that the output does not contain any forbidden refusal string, and routing to synthesis recovery if it does.

### Dependent Claims on Claim 53:

**Claim 53a.** The method of Claim 53, wherein the answerability evaluator produces a three-band classification (low/qualified/strong) from multi-dimensional evidence signals including grounding coverage ratio, verification failures, contradiction severity, and conclusion stability.

**Claim 53b.** The method of Claim 53, further comprising decision-shape advisory recovery: when band = low and the underlying cause is structural (not safety), and a decision shape is detected (binary, comparative, prioritization, experiment, timing, or remediation), reclassifying the band from low to qualified to prevent inappropriate withholding of safe decision-shaped responses.

---

## Independent Claim 54 — Output Integrity Gate with Semantic Stub Detection

A computer-implemented method for pre-publication output integrity enforcement comprising:
- before publishing a synthesized AI output, evaluating the output against: (a) an empty-output check, (b) an absolute minimum length check, (c) a relative-to-baseline minimum length check, and (d) a semantic placeholder-stub pattern check;
- wherein the placeholder-stub check uses regular expression patterns identifying apology phrases, inability statements, and generic advisory stubs;
- when any check fails, returning a structured breach result classifying the failure as either an output-collapse breach or a semantic-placeholder-stub breach, rather than throwing an unhandled exception, such that the caller may route to a synthesis recovery procedure;
- applying bypass conditions when the publication state is already terminal-negative (withheld/failed) or synthesis was intentionally skipped with a recorded reason; and
- applying semantic stub detection unconditionally, independent of synthesis status metadata.

---

## Independent Claim 55 — Four-Layer Publication Enforcement Contract

A computer-implemented system for multi-layer AI output enforcement prior to publication comprising:
- a first enforcement layer executing absolute decision enforcement validation comprising at least seven structural checks on the synthesized output;
- a second enforcement layer executing synthesis correction to remove protocol-internal language from structured output fields;
- a third enforcement layer executing output integrity gate verification for collapse and stub detection;
- a fourth enforcement layer executing canonical publication decision resolution to one of: certified, advisory, or withheld;
- wherein the layers are strictly ordered and no layer may be skipped or reordered;
- wherein failure at any layer triggers recovery before proceeding, not bypass; and
- wherein each layer produces a structured result that feeds into the subsequent layer.

### Dependent Claims on Claim 55:

**Claim 55a.** The system of Claim 55, wherein the synthesis correction layer produces a semantic hardening audit including: constraint canonicalization method, WHY source fields used, cross-field duplicate detection, single-action purity check, and single-monitor purity check.

**Claim 55b.** The system of Claim 55, wherein the synthesis correction layer maintains a whitelist of insight-preserved patterns that must not be stripped by the prohibited-phrase filter even when they superficially resemble prohibited phrases.

---

## Independent Claim 56 — Banned Language Filter with Insight Preservation

A computer-implemented method for content enforcement in AI-generated output comprising:
- maintaining a prohibited-phrase library comprising internal protocol terminology, methodology references, validation gate labels, weakness phrases, and decision-abdication phrases;
- maintaining a separate insight-preserved pattern list comprising phrases indicating genuine novel analytical insight such as counter-intuitive observations, second-order effects, hidden risks, and structural asymmetries;
- filtering synthesized output by removing matches to the prohibited-phrase library; and
- exempting from filtering any content matching the insight-preserved pattern list, ensuring that high-value analytical content is never inadvertently removed by the content filter.
