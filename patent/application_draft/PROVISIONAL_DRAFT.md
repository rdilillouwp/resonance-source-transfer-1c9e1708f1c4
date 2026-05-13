> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# PROVISIONAL APPLICATION DRAFT — Reference Document

## Status

U.S. Provisional Application No. **63/804,085** was filed May 12, 2025, titled "Urban Wolf Protocol: RESONANCE," Confirmation Number 9260. The provisional is expired. The present CIP application claims the benefit of that provisional under 35 U.S.C. § 119(e).

This file is a reference document summarizing the subject matter disclosed in the provisional, for use by the prosecuting attorney in determining which claims in the CIP are entitled to the May 12, 2025 priority date.

---

## Subject Matter Disclosed in Provisional 63/804,085

Based on the inventor's records, the following subject matter was disclosed in the provisional:

### A. Core Enforcement Chain
- Sequential phase enforcement: phases execute in a defined order; each phase must complete before the next begins.
- Per-phase validation gates: each phase produces output that is evaluated against a phase-specific validation gate.
- Hardlock / terminal halt mechanism: upon repeated validation failure, the session is permanently halted, no further output is produced, and the session record is finalized.
- Terminal state: hardlocked sessions are immutable — no further modifications are permitted.

### B. Confidence-Tiered Output Control
- Three-tier output classification: full output (certified), advisory output, and withheld output.
- Confidence classification based on evidence quality signals.
- Advisory output: reduced-confidence output released with explicit caveats.
- Withheld output: below-threshold output where no output is released.

### C. Pre-Publication Filter
- A pre-publication gate that prevents internally-designated invalid content from appearing in any publicly delivered output.
- Removal of protocol-internal language from synthesized outputs.
- Detection and rejection of output collapse indicators (empty or near-empty outputs).

### D. Non-Disclosure Requirement
- A non-disclosure requirement preventing the AI from disclosing the mechanism of internal processing in any output.
- Outcome-describing language is required; mechanism-describing language is prohibited.
- The non-disclosure requirement applies to all AI calls in the session.

### E. Four-Layer Publication Enforcement
- A four-layer publication enforcement structure that resolves the publication state of every session to exactly one of: certified, advisory, or withheld.
- No layer may be bypassed.

### F. Channel-Specific Output
- Generation of distinct output variants for different delivery channels.
- Independent per-channel validation: each channel variant must independently pass validation against its channel's content permission profile.

### G. Session Audit Trail
- An immutable audit log recording session events.
- Each session is associated with a unique session identifier.

---

## Subject Matter NOT in Provisional (First Disclosed in This CIP)

The following novel mechanisms are first disclosed in the present CIP application:

1. Cryptographic hash chain spanning processing phases (Canonical Proof Chain v4)
2. HMAC-signed Decision Proof Object with canonical sorted-key execution hash
3. Nine-step Deterministic Cognitive Pipeline with Cognitive Commit Token
4. Cross-session Self-Learning Failure Hardening with behavioral signatures and Drift Guard
5. Falsifiability enrollment with conservative honesty contract
6. Twelve-dimension ECPE credibility scoring engine
7. In-flight request coalescer with failure transparency
8. Phase Reuse Cache with ten-component formal key and cascade invalidation
9. Three-layer session status with database-layer legal-combination enforcement
10. Adaptive Memory Engine with fail-closed four-check membership gate
11. Decay-scored composite retrieval ranking with merge-on-similarity deduplication

See `patent/claims/CLAIM_MAPPING_TABLE.md` for the priority date assignment per claim.

---

## Attorney Instruction

- If the USPTO requires a copy of the provisional, it can be retrieved from Patent Center using Application No. 63/804,085.
- The provisional confirmation number is 9260.
- Attorney should verify the provisional text directly for each claim asserted to have priority as of May 12, 2025, before representing that priority date to the USPTO.
