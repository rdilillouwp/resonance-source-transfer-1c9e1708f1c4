> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# Dependent Claims — Blocks E, F, G, H

---

## Dependent Claims on CLAIM 8 (Method — Four-Layer Cognitive Contract)

**CLAIM 8-D1:** The method of claim 8, wherein the adversarial challenge layer comprises generating a single strongest counter-argument against the session's primary conclusion, evaluating whether the counter-argument successfully invalidates the conclusion, and when the counter-argument successfully invalidates the conclusion, awarding the second certification level regardless of whether the grounding layer and knowledge confidence layer have passed.

**CLAIM 8-D2:** The method of claim 8, wherein the grounding layer comprises: classifying each claim in the session output as one of a factual claim, a causal claim, an evaluative claim, a predictive claim, or a prescriptive claim; assigning each claim a grounding class from the group consisting of verified, user-stated, inferred, assumed, and unknown; and computing a grounding coverage ratio as the ratio of verified or user-stated critical claims to total critical claims.

**CLAIM 8-D3:** The method of claim 8, further comprising selecting, for each processing phase, a cognitive contract profile based on a route family associated with the session, wherein the route family profile specifies which layers are required at the first enforcement point and which are deferred to the second enforcement point.

**CLAIM 8-D4:** The method of claim 8, wherein the first certification level is a certified level and the second certification level is a degraded level, and wherein a session achieving the first certification level and a session achieving the second certification level both produce delivered outputs to the user, with the session achieving the second certification level producing an output marked with a lower trust indicator than the session achieving the first certification level.

---

## Dependent Claims on CLAIM 1-D6 / Cross-Phase Referee Claims

**CLAIM R-D1 (depending on 1-D6):** The system of claim 1-D6, wherein the certificate precondition violation rule is evaluated first in the fixed priority order, and when the certificate precondition violation rule fires, all remaining rules are assigned a superseded disposition without evaluation, and a dispositive designation is assigned to the certificate precondition violation rule.

**CLAIM R-D2 (depending on 1-D7):** The system of claim 1-D7, wherein, when two or more named contradiction rules produce a blocking disposition, one rule is designated as dispositive and remaining blocking rules are designated as superseded, and wherein certificate generation is suppressed when the dispositive rule has a blocking disposition.

**CLAIM R-D3 (depending on 1-D5):** The system of claim 1-D5, wherein a confidence floor violation rule is demoted from a blocking disposition to an advisory disposition when an inevitable decision mode flag is active for the session.

---

## Dependent Claims on CLAIM 6 (System — Artifact Class Delivery Gate)

**CLAIM 6-D1:** The system of claim 6, wherein the non-deliverable internal artifact classes comprise at least: an internal enforcement diagnostic class, an audit note class, a quality gate note class, and a phase intermediate class.

**CLAIM 6-D2:** The system of claim 6, wherein the instructions further cause the system to, for a route family associated with the session having a permissive fallback policy, additionally admit a partial-answer class to the class membership gate.

**CLAIM 6-D3:** The system of claim 6, wherein the diagnostic leak pattern library is derived at least in part from a governance contract module that defines internal terminal state labels, and wherein the governance contract module is the single source of the internal terminal state label patterns incorporated in the diagnostic leak pattern library.

**CLAIM 6-D4:** The system of claim 6, wherein the enumerated set of reason codes used to construct the sanitized withhold output is enforced as a closed enumeration type, preventing any free-text or implementation-specific content from appearing in the internal reason field of the sanitized withhold output.

---

## Dependent Claims on CLAIM 1-D8 / Publication State Claims

**CLAIM H-D1 (depending on 1-D8):** The system of claim 1-D8, wherein a structural integrity score threshold below a defined minimum value prevents assignment of the certified state regardless of the internal execution state, and wherein the structural integrity score is computed from at least: phase completion rate, validation pass rate, and cognitive layer presence.

**CLAIM H-D2 (depending on 1-D8):** The system of claim 1-D8, wherein the single authorized translation module governs all user-visible session fields in a single pass, the fields comprising at least: the publication state, a synthesized output body, a confidence level, and a certification passed indicator, and wherein no other module in the system may write to any of these fields after the single authorized translation module executes.

**CLAIM H-D3 (depending on 1-D8):** The system of claim 1-D8, further comprising a canonical tuple preservation module configured to prevent a rescue or recovery path from upgrading a previously decided publication state to a higher certification level, wherein the canonical tuple preservation module applies a priority rule that derives the session's final status and output status from the publication state when the publication state has already been set.
