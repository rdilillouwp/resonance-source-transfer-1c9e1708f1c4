> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Trade Secret Candidates — Disclose vs. Hold-Secret Analysis

*Patent prosecution requires public disclosure of the claimed invention. This document analyzes which elements of the RESONANCE system are better protected as trade secrets, and which should be disclosed in the patent application. The goal is to maximize total IP protection — patent claims for the conceptual architecture + trade secret protection for the specific implementation parameters.*

---

## Framework for Analysis

A trade secret is commercially valuable confidential information that provides competitive advantage and is subject to reasonable secrecy measures. Trade secret and patent protection are generally mutually exclusive for the same specific information: **once you patent it, you must disclose it; once you publicly disclose it (including in a patent), trade secret protection is lost.**

The key question for each element: **Is the commercial advantage in the concept (patent candidate) or in the specific parameter values (trade secret candidate)?**

---

## Element Analysis

### 1. Execution Governor Classifier Weights

**Description:** The five weights used in the input classification function:
- w1_input_length = 0.15
- w2_constraint_count = 0.20
- w3_entity_count = 0.15
- w4_ambiguity_score = 0.25
- w5_domain_flag = 0.25

**Analysis:**
- These weights are currently hardcoded as defaults in `execution-governor.ts` and configurable via environment variables
- The patent concept (weighted multi-dimensional scoring for route assignment) can be claimed without specifying the weights
- The specific tuned values represent competitive optimization that took engineering time to calibrate
- A competitor learning these weights could tune their system to match RESONANCE's routing behavior

**Recommendation:** ⚠️ **TRADE SECRET CANDIDATE**
- Claim the concept of weighted multi-dimensional classification with the named dimensions (w1–w5)
- Do NOT disclose the specific weight values in the patent application
- Maintain the weight values as confidential by keeping them configurable via environment variables (not hardcoded in published code)
- If environment variable configuration is maintained, the production values are not visible to end users

---

### 2. CONSTRAINT_CATEGORY_RANK Values

**Description:** The specific numeric ranks assigned to constraint categories:
- survival = 6, dependency = 5, time = 4, irreversibility = 3, structural = 2, opportunity = 1

**Analysis:**
- The patent concept (ranked constraint category hierarchy driving pairwise tournament) is novel without the specific numbers
- The specific ranking order (survival highest) reflects a normative judgment about decision-making priorities that has competitive value
- However, the general ordering (survival > dependency > time > structural > opportunity) is likely discoverable by competitors through behavioral testing of the system

**Recommendation:** ⚠️ **PARTIAL DISCLOSURE**
- Claim the concept of ranked constraint categories with the named categories
- Disclose the general ordering relationship (survival > dependency > time) as it is implied by the system's observable behavior
- The specific integer values (6, 5, 4, 3, 2, 1) add no independent legal scope — they are just an implementation of the ordering relationship
- Consider whether to name the ordering in claims or describe it functionally

---

### 3. ADES Diagnostic Leak Pattern Library

**Description:** The set of 15+ regex patterns in `ADES_DIAGNOSTIC_LEAK_PATTERNS` that detect internal system state strings in candidate output.

**Analysis:**
- The patent concept (artifact class delivery gate + diagnostic leak scan) can be claimed without specifying the patterns
- The specific patterns are custom-engineered to prevent disclosure of RESONANCE's internal architecture
- Disclosing the exact patterns would provide a roadmap for competitors to determine what RESONANCE's internal state machine looks like
- Competitors knowing the patterns could potentially craft AI inputs that produce outputs bypassing detection

**Recommendation:** ✅ **TRADE SECRET — DO NOT DISCLOSE IN PATENT**
- Claim the concept of pattern-based diagnostic leak scanning in the delivery gate
- Describe the function ("scanning for internal diagnostic state strings using a predefined pattern library") without disclosing the patterns
- Maintain the pattern library as confidential

---

### 4. NON_CONSTRAINT_KEYWORDS Regex Set

**Description:** The set of regex patterns used to filter candidates that are preferences, aspirations, or meta-commentary rather than binding constraints.

**Analysis:**
- The concept (filtering non-constraints from constraint candidates) is the patentable concept
- The specific patterns represent engineering judgment about how people phrase non-constraints in natural language
- Competitors learning the specific patterns could craft inputs to bypass the filter

**Recommendation:** ⚠️ **PARTIAL TRADE SECRET**
- Claim the concept of non-constraint filtering with examples of non-constraint categories (preferences, aspirations, emotional states, meta-commentary)
- Do NOT publish the specific regex patterns
- The concept is novel enough to claim without the specific implementation

---

### 5. SEMANTIC_CLUSTERS Implementation

**Description:** The six semantic cluster definitions (income_loss, child_impact, mortgage_default, dependency_burden, career_stagnation, time_window_closure) with their keyword patterns and synonym lists.

**Analysis:**
- The concept (semantic clustering to merge synonymous constraints) is the patentable concept
- The specific clusters and keywords represent a domain-specific ontology for financial/career decision contexts
- This ontology took engineering effort to calibrate and provides competitive advantage in domain-specific accuracy

**Recommendation:** ⚠️ **PARTIAL DISCLOSURE**
- Claim the concept of semantic clustering with normalization
- Disclose the cluster category names (income_loss, mortgage_default, etc.) as they describe the concept without being the implementation secret
- Do NOT publish the specific keyword patterns and synonym lists

---

### 6. Emergence Detector Scoring Formulas

**Description:**
- `userDependencyScore` formula: inverse relationship to unique session count (90/70/50/30 at 1/3/6/6+ sessions)
- `generalizationScore` formula: `(phaseRatio × 40) + (moduleRatio × 30) + (recurrenceRatio × 30)`
- `computeConfidenceScore()` breakdown: 6 components summing to 100

**Analysis:**
- The concept (behavioral fingerprinting with user dependency and generalization scoring for emergent AI behavior) is patentable
- The specific scoring formula represents calibration that took engineering effort
- Competitors learning the formula thresholds could craft executions that avoid triggering containment flags

**Recommendation:** ✅ **TRADE SECRET — DO NOT DISCLOSE FORMULA DETAILS IN PATENT**
- Claim the concept of computing a user dependency score and generalization score from session execution characteristics
- Describe the inputs (session count, phase spread, module spread, recurrence) without the specific formula weights
- Maintain formula as trade secret

---

### 7. PROVIDER_DEFAULT_MODELS Mapping

**Description:** The specific AI model versions assigned as defaults for each provider (e.g., "claude-3-5-sonnet-20241022" for Anthropic).

**Analysis:**
- Model selection is a business/operational decision, not patentable
- But the specific models used for the baseline comparison (recorded in `BaselineConfig`) affect reproducibility

**Recommendation:** ✅ **NEITHER — OPERATIONAL DECISION**
- Not a trade secret (model names are public and change frequently)
- Not a patent claim (model selection is operational)
- May need to be disclosed as part of the reproducibility system description

---

### 8. Shielded Prompt Library

**Description:** The full set of phase-specific prompts in `deep-shield.ts` (10,000+ lines).

**Analysis:**
- The prompt library represents significant engineering effort and is core to the system's output quality
- Prompt engineering is not patentable as such but may qualify for trade secret protection
- Competitors accessing the prompts would gain significant advantage in replicating the system

**Recommendation:** ✅ **TRADE SECRET — STRONG CANDIDATE**
- Do NOT include prompt text in patent application
- Claim the concept of domain-specific prompt framing for AI governance phases without disclosing the prompts themselves
- Maintain the prompt library as confidential proprietary information
- Consider whether any specific prompt structure (e.g., the "canonical shell" format) is the claimed concept vs. the broader prompt library

---

### 9. Phase Reuse Cache Parameters

**Description:** TTL = 30 minutes, max 200 entries, content-addressable key structure.

**Analysis:**
- Performance optimization parameters, not inventive concept
- Can be tuned by competitors through performance testing

**Recommendation:** ✅ **NOT A TRADE SECRET (LOW VALUE)**
- Not worth protecting as trade secret
- Not a patent claim
- Operational parameters

---

## Summary Table

| Element | Recommendation | Patent Disclosure Level |
|---|---|---|
| Governor classifier weights | Trade secret | Claim concept only; no weight values |
| Constraint category rank order | Partial disclosure | Claim ordering relationship; no int values |
| ADES leak patterns | Trade secret | Claim scanning concept; no patterns |
| Non-constraint keywords | Partial trade secret | Claim concept with examples; no regex |
| Semantic clusters | Partial disclosure | Claim concept + category names; no keywords |
| Emergence scoring formulas | Trade secret | Claim inputs; no formula weights |
| Provider model defaults | Operational (neither) | Describe reproducibility without model names |
| Shielded prompt library | Strong trade secret | Claim framing concept; no prompt text |
| Cache parameters | Neither | Not claimed |

---

## Trade Secret Maintenance Requirements

For any element designated as a trade secret:
1. **Limited access:** Restrict access to the implementation to a need-to-know basis
2. **Confidentiality agreements:** Employees and contractors with access must have NDAs in place
3. **No public disclosure:** Do not include in conference talks, blog posts, or public documentation
4. **Code repository access:** Ensure the repository containing implementation details is private
5. **Patent application review:** Before filing, confirm that the patent application does not inadvertently disclose trade secret elements through implementation specificity

*[ATTORNEY FLAG: Trade secret law varies by jurisdiction. In the U.S., the Defend Trade Secrets Act (DTSA) provides federal civil and criminal remedies. In the EU, Directive (EU) 2016/943 provides similar protection. Confirm that the secrecy measures listed above are in place.]*
