> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Technical Support Citations
## RESONANCE Runtime Engine — Patent Application Support

**Purpose:** This document provides technical literature, standards, and industry references that support the claims of novelty and non-obviousness for the RESONANCE Runtime Engine. All citations are provided as starting points for attorney research. Attorney should conduct an independent freedom-to-operate (FTO) analysis and novelty search before filing.

---

## 1. Hash-Chain Integrity & Proof Systems

| Ref | Citation | Relevance to Claims |
|-----|----------|---------------------|
| [HC-1] | Nakamoto, S. (2008). *Bitcoin: A Peer-to-Peer Electronic Cash System.* bitcoin.org | Establishes hash-chain linking as a tamper-evidence mechanism. Claim 1 (Canonical Proof Chain) extends this to LLM phase outputs with HMAC signing and reproduction nonces. |
| [HC-2] | Merkle, R.C. (1987). *A Digital Signature Based on a Conventional Encryption Function.* CRYPTO 1987, LNCS 293, pp. 369–378. | Foundational Merkle-tree hash chaining. RESONANCE uses sequential per-phase chaining, not tree-based, but attorney may wish to distinguish. |
| [HC-3] | NIST FIPS 198-1 (2008). *The Keyed-Hash Message Authentication Code (HMAC).* National Institute of Standards and Technology. | Standards basis for HMAC-SHA256 usage in Decision Proof Objects and Certificate signatures. |
| [HC-4] | NIST SP 800-107 Rev. 1 (2012). *Recommendation for Applications Using Approved Hash Algorithms.* | Supports SHA-256 selection for phase hashing. |

---

## 2. Multi-Phase / Multi-Stage AI Pipeline Architectures

| Ref | Citation | Relevance to Claims |
|-----|----------|---------------------|
| [MP-1] | Wei, J. et al. (2022). *Chain-of-Thought Prompting Elicits Reasoning in Large Language Models.* NeurIPS 2022. arXiv:2201.11903. | Chain-of-thought is a multi-step prompting technique. RESONANCE is distinguished by: (a) cryptographic chaining of phase outputs, (b) per-phase validation with retry, (c) hardlock termination authority — none of which appear in CoT. |
| [MP-2] | Yao, S. et al. (2023). *Tree of Thoughts: Deliberate Problem Solving with Large Language Models.* NeurIPS 2023. arXiv:2305.10601. | Tree-structured reasoning. Distinguished from RESONANCE's linear phase pipeline with constraint enforcement and proof chain. |
| [MP-3] | Park, J.S. et al. (2023). *Generative Agents: Interactive Simulacra of Human Behavior.* UIST 2023. arXiv:2304.03442. | Multi-agent coordination. Distinguished from RESONANCE's single-engine, multi-phase, governance-layer approach. |
| [MP-4] | Shinn, N. et al. (2023). *Reflexion: Language Agents with Verbal Reinforcement Learning.* NeurIPS 2023. arXiv:2303.11366. | Retry/self-reflection loop. RESONANCE retry logic is validated against a schema, not verbal reinforcement. Exponential backoff + hardlock termination is novel. |

---

## 3. AI Output Validation & Governance

| Ref | Citation | Relevance to Claims |
|-----|----------|---------------------|
| [GOV-1] | Weidinger, L. et al. (2021). *Ethical and Social Risks of Harm from Language Models.* arXiv:2112.04359. | Motivating background for AI governance. Not prior art to mechanical claims. |
| [GOV-2] | Perez, E. et al. (2022). *Red Teaming Language Models with Language Models.* arXiv:2202.03286. | Adversarial testing of LLM outputs. RESONANCE's deterministic adversary pass (Claim 4) is a systematic, per-run contractual adversary pass, not a red-team research method. |
| [GOV-3] | Ouyang, L. et al. (2022). *Training Language Models to Follow Instructions with Human Feedback (InstructGPT).* NeurIPS 2022. arXiv:2203.02155. | RLHF-based alignment. Distinguished — RESONANCE governs post-inference outputs, not training. |
| [GOV-4] | Askell, A. et al. (2021). *A General Language Assistant as a Laboratory for Alignment.* arXiv:2112.00861. | Constitutional AI foundations. Distinguished — RESONANCE enforces constraints at runtime via CSE, not at training time. |
| [GOV-5] | EU AI Act (Regulation (EU) 2024/1689) (2024). *Laying down harmonised rules on artificial intelligence.* Official Journal of the EU. | Regulatory context establishing market need for auditable, traceable AI outputs. Supports § 101 utility argument. |
| [GOV-6] | NIST AI RMF (2023). *Artificial Intelligence Risk Management Framework.* NIST AI 100-1. | Standards context for AI governance. Supports utility and non-obviousness arguments. |

---

## 4. Constraint Satisfaction & Decision Theory

| Ref | Citation | Relevance to Claims |
|-----|----------|---------------------|
| [CSE-1] | Rossi, F., van Beek, P., Walsh, T. (Eds.) (2006). *Handbook of Constraint Programming.* Elsevier. | Background on constraint satisfaction. RESONANCE CSE is distinguished by: runtime dominance selection, weighted multi-axis scoring, and injection into a live AI execution state — not static CSP. |
| [CSE-2] | Saaty, T.L. (1980). *The Analytic Hierarchy Process.* McGraw-Hill. | Multi-criteria weighting. Attorney should confirm whether CSE's specific 5-axis scoring methodology is sufficiently distinguished from AHP to support claims. |
| [CSE-3] | Keeney, R.L., Raiffa, H. (1976). *Decisions with Multiple Objectives.* Wiley. | Multi-attribute decision theory. Background only; RESONANCE CSE operates in a real-time AI inference pipeline, not a decision analysis tool. |

---

## 5. Cryptographic Certificates & Audit Systems

| Ref | Citation | Relevance to Claims |
|-----|----------|---------------------|
| [CERT-1] | Cooper, D. et al. (2008). *Internet X.509 Public Key Infrastructure Certificate and CRL Profile.* RFC 5280. IETF. | X.509 certificate structure. RESONANCE Proof Certificates are AI-execution certificates, not PKI identity certificates. Attorney should distinguish. |
| [CERT-2] | Laurie, B. et al. (2013). *Certificate Transparency.* RFC 6962. IETF. | Append-only certificate logs. Supports novelty of per-session HMAC chain (not a public log, but a session-scoped proof). |
| [CERT-3] | NIST SP 800-92 (2006). *Guide to Computer Security Log Management.* | Audit log management. RESONANCE audit logs are phase-granular, immutable, and tied to cryptographic proof — not generic log management. |

---

## 6. Browser-Side Key Management (BYOK)

| Ref | Citation | Relevance to Claims |
|-----|----------|---------------------|
| [BYOK-1] | WHATWG. *Web Storage API.* https://html.spec.whatwg.org/multipage/webstorage.html | Defines sessionStorage behavior (tab-scoped, cleared on session end). Supports claim that BYOK keys are never persisted server-side. |
| [BYOK-2] | OWASP. *Session Management Cheat Sheet.* https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html | Security context for browser-bounded key storage. |
| [BYOK-3] | Bonneau, J. et al. (2012). *The Quest to Replace Passwords.* IEEE S&P 2012. | Background on credential management. BYOK claim is distinguished by AI-provider key injection pattern, not password replacement. |

---

## 7. Emergent Behavior Detection

| Ref | Citation | Relevance to Claims |
|-----|----------|---------------------|
| [EB-1] | Wei, J. et al. (2022). *Emergent Abilities of Large Language Models.* TMLR 2022. arXiv:2206.07682. | Defines "emergent" LLM behaviors. RESONANCE EFDL monitors for and flags novel/unexpected behaviors at runtime — distinct from studying emergent abilities in research settings. |
| [EB-2] | Bommasani, R. et al. (2021). *On the Opportunities and Risks of Foundation Models.* arXiv:2108.07258. | Foundation model risks. Supports utility argument for runtime monitoring layer. |

---

## 8. Reproduction / Deterministic Re-execution

| Ref | Citation | Relevance to Claims |
|-----|----------|---------------------|
| [REP-1] | Claerbout, J., Karrenbach, M. (1992). *Electronic Documents Give Reproducible Research a New Meaning.* SEG Technical Program Expanded Abstracts. | Foundational reproducibility concept. RESONANCE "Reproduce Execution" (Claim 5) extends reproducibility to live AI inference via archived inputs + nonce. |
| [REP-2] | Stodden, V. et al. (2016). *Enhancing Reproducibility for Computational Methods.* Science, 354(6317), 1240–1241. | Scientific reproducibility standards. Supports non-obviousness of applying deterministic reproduction to AI governance outputs. |

---

## 9. Attorney Research Directives

The following areas require a dedicated prior art search before filing:

| Area | Search Directive |
|------|-----------------|
| **LLM pipeline orchestration** | Search LangChain, AutoGPT, LlamaIndex patents/publications for multi-phase AI pipeline claims |
| **AI output certification** | Search IBM, Google, Microsoft, OpenAI patent filings for "AI certification," "AI audit certificate," "LLM output validation" |
| **Constraint enforcement in AI** | Search for "runtime constraint enforcement," "AI constraint satisfaction," "dominant constraint selection" in AI contexts |
| **BYOK for AI providers** | Search for "bring your own key" + "LLM" or "AI provider" in API product patents |
| **Hardlock / termination authority** | Search for "AI termination condition," "LLM safety termination," "automated AI session termination" |
| **Proof chain for AI** | Search for "AI provenance," "LLM output hash chain," "AI execution proof" |

---

## 10. Prosecution History Awareness

**Attorney note:** The following claim elements have the highest risk of obviousness rejections based on analogous prior art combinations and should be supported with the strongest non-obviousness arguments:

1. **CSE weighted scoring** — distinguish from generic multi-criteria decision analysis by emphasizing real-time injection into `DecisionRuntimeState` during live AI inference
2. **Retry + hardlock sequence** — distinguish from generic retry logic by emphasizing canonical hardlock codes, sanitized public display, and immutable audit record
3. **Canonical Proof Chain** — distinguish from Merkle/blockchain by emphasizing per-phase granularity, HMAC signing, and reproduction nonce for deterministic re-execution
4. **Synthesis isolation** — distinguish from chain-of-thought by emphasizing contractual field-first generation, adversary pass, and confidence unification under a formal contract

---

*Document prepared for patent attorney review. All citations are attorney starting points only.*
