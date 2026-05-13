> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# INVENTOR NOTES — Background, Conception, and Motivation

*These notes are provided to assist the prosecuting attorney in understanding the inventor's conception, the problems the inventor sought to solve, and the inventor's perspective on the key novel aspects of the invention. These notes are not part of the application and are attorney work product.*

---

## Inventor: Russell Dilillo
**Address:** 1580 N. Farwell Ave, Apt. 118, Milwaukee, WI 53202
**Provisional Filed:** May 12, 2025 — U.S. Provisional Application No. 63/804,085
**Confirmation Number:** 9260

---

## Conception Background

The RESONANCE system was conceived and built in response to a fundamental problem with publicly available AI systems: they produce outputs without any verifiable record of how those outputs were produced, without enforcing any minimum quality standard at each step of their reasoning, and without any mechanism to prevent the outputs from disclosing proprietary methodology.

The inventor identified seven distinct failure modes in existing AI output systems:

1. **No sequential gate enforcement.** Existing systems produce outputs in a single pass. There is no mechanism that requires each step of reasoning to pass a quality check before the next step begins. The inventor recognized that trustworthy AI output requires a model analogous to a manufacturing quality control line — each stage must pass inspection before the product moves forward.

2. **No cryptographic provenance.** When an AI system produces an output, there is no way to verify after the fact that the output was produced by the stated process, that it was not modified after generation, or that the inputs used were the inputs claimed. The inventor designed the Canonical Proof Chain v4 to solve this by creating an HMAC-signed hash chain that makes the entire execution history tamper-evident.

3. **No structured confidence management.** Existing AI systems either output or decline to output, without applying a structured three-band confidence model that grants different publication rights based on evidence quality. The inventor designed the confidence band system so that even when full certification is not possible, a meaningful advisory output can be delivered rather than nothing.

4. **No systematic architecture protection.** Existing AI systems will describe their own reasoning processes, methodology, and internal labels if asked. This enables users to reverse-engineer proprietary systems. The inventor designed the Non-Disclosure Layer to prevent any mechanism description from appearing in outputs, system-wide and without per-call reactivation.

5. **No cross-session learning from failures.** Existing AI systems fail identically on similar inputs each time, with no memory of prior failures. The inventor designed the Self-Learning Failure Hardening system to track behavioral signatures of failures and inject corrective rules before similar sessions encounter the same failure pattern.

6. **No forward-looking accountability.** Existing AI systems make predictions without any system to track whether those predictions were accurate. The inventor designed the Falsifiability Tracking system with a conservative honesty contract — the system will not fabricate a resolution when no confirming or refuting signal is available.

7. **No structured constraint governance.** Existing AI systems treat all constraints on their outputs equally. The inventor designed the Constraint Selection Engine to deterministically identify the dominant constraint from a set of competing constraints, using a five-dimensional scoring model with a defined tie-break cascade, so that phase execution always operates under a single governing constraint.

---

## Key Inventive Concepts (Inventor's View)

**The hash chain:** The inventor views the phase-by-phase hash chain as the central innovation. By making each phase hash dependent on all prior phase hashes, any modification to any phase output — by anyone, at any time — is detectable by the verification function. This is analogous to a blockchain for AI inference execution.

**The conservative honesty contract:** The inventor views the falsifiability system's conservative honesty contract as essential to epistemic integrity. The system will say "inconclusive" rather than fabricate a confirming or refuting resolution. This is a deliberate design choice that distinguishes the system from AI systems that produce confident-sounding outputs regardless of evidence quality.

**The drift guard:** The inventor views the drift guard on the self-learning failure hardening system as a safety mechanism for the safety mechanism — ensuring that corrective rules cannot over time weaken the enforcement system they are meant to strengthen.

**The terminal lock:** The inventor views the immutable terminal lock as the guarantee of audit integrity. Once a session is complete, nothing — including administrative actions — can modify the record. This makes the audit trail genuinely trustworthy.

---

## Trade Secrets — Do Not Include in Application

The following specific implementation parameters are maintained as trade secrets and should not appear in the claims or specification:

- The specific values of the five multi-axis scoring weights (w1 through w5) in the Constraint Selection Engine
- The specific SLFL similarity threshold values (0.72) and recurrence thresholds (A through D)
- The specific ECPE dimension weights for the twelve credibility dimensions
- The specific BM25 retrieval parameters
- The specific values of any internal scoring thresholds

The claims and specification should describe these as "a defined threshold," "a weighted combination," "a plurality of dimensions," or similar functional language that does not disclose the specific values. The specific values are proprietary and their disclosure would harm competitive position.

---

## Questions for Attorney

1. Should we pursue design patent protection for the UI presentation of the certification badge and proof certificate?
2. Should we file divisional applications to pursue the falsifiability tracking system and the cross-session failure hardening system as separate applications?
3. Are there continuation claims worth pursuing focused narrowly on the BYOK architecture?
4. What is the expected timeline from filing to first office action, and when should we expect the prior art search results?
