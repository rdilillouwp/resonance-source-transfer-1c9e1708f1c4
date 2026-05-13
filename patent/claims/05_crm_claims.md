> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# Computer-Readable Medium (CRM) Claims — RESONANCE Runtime Engine

*CRM claims correspond to the method claims. One CRM claim per independent method claim.*

---

## CLAIM CRM-1 (Corresponding to CLAIM 2 — Adaptive Routing)

A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the processors to perform operations comprising:

receiving user input submitted by a client device;

applying a weighted multi-dimensional scoring function to the user input over a plurality of input dimensions to produce a complexity tier selected from a plurality of complexity tiers;

determining an ordered sequence of processing phases based on the complexity tier, wherein each processing phase is classified as one of: a required-enforcement phase that produces a degraded certification outcome when absent, or an optional-enhancement phase that does not affect certification when absent;

evaluating the user input against a plurality of protected category signals, and when the user input matches at least one protected category signal, applying a minimum complexity floor preventing assignment to a lowest complexity tier;

executing, for each processing phase, an artificial intelligence model call producing a phase output;

extracting a structured state delta from each phase output and merging the state delta into a shared session state object with authority-tier field ownership enforcement; and

determining a certification level based at least in part on whether all required-enforcement phases completed successfully.

---

## CLAIM CRM-2 (Corresponding to CLAIM 3 — Constraint Selection)

A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the processors to perform operations comprising:

submitting an extraction prompt to an artificial intelligence language model to produce candidate constraint strings;

applying a non-constraint filter to remove candidates expressing preferences, aspirations, or emotional states;

applying a proxy expansion mapping to expand proxy labels to explicit consequence chains;

normalizing candidates against a semantic cluster mapping and merging candidates in the same cluster into a single cluster representative;

classifying each cluster representative into a constraint category from a ranked constraint category hierarchy;

executing a pairwise elimination tournament using a predefined priority criterion sequence to produce a tournament winner; and

recording a constraint selection trace comprising all candidates, the elimination rounds, the tournament winner, and the selection reason, wherein the constraint selection trace is incorporated into a cryptographic certificate for the session.

---

## CLAIM CRM-3 (Corresponding to CLAIM 4 — Terminal Lockout with Credit Restoration)

A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the processors to perform operations comprising:

detecting a governance-triggering condition during execution of a processing phase;

classifying the governance-triggering condition as one of a predefined set of breach types;

atomically writing a terminal non-deliverable state to a session record such that the session cannot accept further phase execution;

determining whether the session has consumed a usage token, and when the usage token has been consumed, restoring the session credit by unmarking the session usage token and, when an invite code credit is associated with the session, decrementing an invite code usage count; and

recording an immutable audit log entry comprising the breach type classification, a triggering phase identifier, and a timestamp.

---

## CLAIM CRM-4 (Corresponding to CLAIM 7 — BYOK Baseline Isolation)

A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the processors to perform operations comprising:

receiving an application programming interface key from a client device, wherein the key is stored exclusively in client-side session storage and not transmitted to server-side persistent storage;

executing a first artificial intelligence inference call using the key, wherein the call uses no system prompt, uses a provider-default model, and does not apply multi-phase processing or governance constraints;

constructing a baseline configuration record comprising a provider identifier, a model identifier, a hash of the user input, a hash computed from an empty string confirming absence of a system prompt, and a maximum token count;

storing the baseline configuration record in association with a session record; and

in response to a replay request, executing a second artificial intelligence inference call using the model identifier and maximum token count stored in the baseline configuration record.

---

## CLAIM CRM-5 (Corresponding to CLAIM 8 — Four-Layer Cognitive Contract)

A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the processors to perform operations comprising:

evaluating a grounding layer and a knowledge confidence layer at a first enforcement point corresponding to phase entry, wherein failure of either layer produces a cognitive blocker record without terminating the session;

evaluating a grounding layer, a knowledge confidence layer, a consequence simulation layer, and an adversarial challenge layer at a second enforcement point corresponding to session completion;

awarding a first certification level when all four layers are present at the second enforcement point;

awarding a second certification level lower than the first when at least one of the consequence simulation layer or the adversarial challenge layer is absent at the second enforcement point; and

recording the specific absent layers in a certification record associated with the session.

---

*[ATTORNEY FLAG: CRM claims are typically included in every application as one of the three standard claim types (system, method, CRM). Ensure that each CRM claim has support in the specification. CRM claims may be subject to Alice challenges if they are merely method claims restated as "stored instructions" without additional structural limitations. Consider adding structural elements (specific modules, specific data stores) to strengthen the patent-eligibility argument.]*
