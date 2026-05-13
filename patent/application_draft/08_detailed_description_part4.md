> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Application Draft Section 8: Detailed Description — Part 4 (Certificate, BYOK, and Alternative Embodiments)

---

## DETAILED DESCRIPTION — PART 4

### X. Cryptographic Certificate Generator

#### A. Certificate Generation Eligibility

Referring to FIG. 10, the Certificate Generator module 700 is invoked asynchronously after delivery at step 702. Before computing the hash chain, the Certificate Generator 700 evaluates certificate generation eligibility 704 at step 706. Eligibility requires:
- The session's internal terminal state 802 must be VALID_DECISION (step 708)
- The Cross-Phase Referee outcome 676 must not indicate a withhold action (step 710)
- Decision validation results 712 must be present (step 714)
- Structural validators (requiredFieldsHard, stateCompleteness) must have passed (step 716)

When any eligibility condition fails, a skip code 718 is recorded identifying the specific cause, and no certificate is generated.

#### B. Trust Class Determination

When eligibility is confirmed, the Certificate Generator 700 determines the trust class 720 at step 722 by consulting the phase degradation tracker 724. When the degradation tracker 724 records that at least one required cognitive layer fell back (Layer 3 or Layer 4 absent), the trust class 720 is set to `degraded` 726. Otherwise, the trust class 720 is `certified` 728.

#### C. Hash Chain Construction

The Certificate Generator 700 constructs the validated fields object 730 comprising: the final decision 732, the primary risk 734, the reasoning 736, the reversal condition 738, the next action 740, and the confidence score 742.

The Certificate Generator 700 then assembles the constraint selection snapshot 744 from the constraint selection trace 462 recorded by the Constraint Selection Engine 400.

The five-step hash chain 746 is computed as follows:

**Step 1 hash** 748: SHA-256 of the concatenation of the session identifier 750, the input hash 752 (SHA-256 of the user input 202), and the JSON-serialized constraint selection snapshot 744.

**Step 2 hash** 754: SHA-256 of the concatenation of step 1 hash 748 and the JSON-serialized validated fields object 730.

**Step 3 hash** 756: SHA-256 of the concatenation of step 2 hash 754 and the SHA-256 of the synthesized output body 830.

**Step 4 hash** 758: SHA-256 of the concatenation of step 3 hash 756 and the JSON-serialized validation results object 760.

**Step 5 hash** 762: SHA-256 of the concatenation of step 4 hash 758 and the JSON-serialized timestamp chain 764. The timestamp chain 764 comprises: session created timestamp 766, phases completed timestamp 768, constraint selection locked timestamp 770, synthesis completed timestamp 772, and certificate generated timestamp 774.

When a public narration object 776 is non-empty, the Certificate Generator 700 computes an extended final hash 778 as the SHA-256 of the concatenation of step 5 hash 762 and the JSON-serialized public narration 776. The extended hash 778 serves as the certificate hash 780 when narration is present; the step 5 hash 762 serves as the certificate hash 780 when narration is absent.

The certificate hash 780 is stored in the decision certificate record 188 in the database 180.

#### D. Certificate Persistence and Export

The decision certificate record 188 is persisted to the `decision_certificates` table at step 782 and associated with the session record 182. The certificate record 188 comprises: the certificate hash 780, the trust class 720, the validated fields 730, the constraint selection snapshot 744, the timestamp chain 764, the validation results 760, the baseline configuration 784, the protocol configuration 786, and the public narration 776.

The Certificate Generator 700 renders a self-contained HTML certificate export 788 at step 790 containing all data required for third-party hash chain verification. The HTML certificate 788 includes a verification section that displays the expected certificate hash 780 alongside the recomputed hash 792 (produced by verifyCertificateIntegrity() 794) and a match/mismatch indicator 796.

#### E. Third-Party Verification

The verifyCertificateIntegrity() function 794 recomputes the hash chain 746 from the inputs stored in the certificate record 188 and compares the recomputed hash 792 against the stored certificate hash 780. Any third party with access to the HTML certificate 788 and the original user input 202 can independently verify that:

1. The input that produced the certificate matches the claimed input (via input hash 752)
2. The constraint selection snapshot 744 matches the claimed constraint selection
3. The synthesized output body 830 matches the claimed output
4. The validation results 760 were as claimed
5. The timestamps 764 are internally consistent

A match indicates that the certificate was not tampered with. A mismatch indicates that one or more inputs in the certificate do not match the claimed values.

### XI. BYOK Baseline Sidecar

#### A. Isolation Architecture

Referring to FIG. 11, the BYOK Sidecar module 900 executes in an isolated execution path 902 that is completely separate from the governed protocol runtime 904. No data produced by the BYOK Sidecar 900 affects the protocol runtime 904; no data produced by the protocol runtime 904 affects the BYOK Sidecar 900. The isolated path 902 ensures that an error in the user-supplied key call 906 cannot affect the governed protocol output 908.

#### B. Key Storage and Transmission

A user-supplied API key 910 is stored exclusively in browser-side session storage 912 (sessionStorage in the illustrated embodiment). The API key 910 is never transmitted to server-side persistent storage 180 or logged in any server-side log. The key 910 is included in the API request to the sidecar endpoint in the request body 914; the server discards the key 910 after the sidecar call completes and does not store it.

#### C. Strict Control Group Rules

The BYOK Sidecar 900 adheres to strict control group rules 916 that are documented as non-negotiable in the implementation:
- No system prompt 918: the AI model call 906 includes only the user input 202 in a single user message; no system prompt is included
- Provider-default model 920: the AI model 160 used is the provider's current default model unless a replay configuration 922 overrides it
- Maximum tokens 924: 8192 tokens in the illustrated embodiment, avoiding artificial truncation
- No temperature override 926: the provider's default temperature is used; no explicit temperature is set

These rules ensure that the BYOK baseline 928 represents the "raw" AI response to the user input 202 without any prompt engineering, system instructions, or parameter tuning — a clean control group for comparison with the governed protocol output 908.

#### D. Baseline Configuration Recording

At execution time, the BYOK Sidecar 900 constructs a baseline configuration record 930 comprising:
- Provider identifier 932 (anthropic, gemini, or openai)
- AI model identifier 934 (the specific model used for the call)
- Prompt hash 936: SHA-256 of the user input 202
- System prompt hash 938: SHA-256 of an empty string, confirming no system prompt was used
- Temperature sentinel 940: a value indicating provider-default temperature was used
- Maximum tokens 942: the value used for the call

The baseline configuration record 930 is persisted to the session record 182 as the `baselineRequest` field 944.

#### E. Reproducible Replay

When a replay request 946 is received, the BYOK Sidecar 900 reads the baseline configuration record 930 from the session record 182 and executes a new AI inference call 948 using the recorded model identifier 934 and maximum tokens 942. The replay call 948 adheres to the same strict control group rules 916 as the original call.

The outputs of the replay call 948 are compared with the original sidecar output 928 to verify consistency. A match 950 confirms that the baseline execution is reproducible; a mismatch 952 indicates that model behavior has changed (e.g., due to model version updates) and is recorded in the verification result 954.

### XII. Alternative Embodiments

#### A. Distributed Runtime Embodiment

In an alternative embodiment, the phase execution pipeline is distributed across multiple server processes. The DecisionState 310 is persisted to the database 180 after each phase rather than maintained in server memory. Phase group parallelism is implemented via a distributed task queue rather than in-process async dispatch. The authority-tier enforcement 340, canonical tuple preservation 844, and governance contract 806 mechanisms operate identically to the primary embodiment.

#### B. Single-Phase Express Embodiment

In an alternative embodiment for low-complexity inputs assigned to the express tier, the system 100 executes a two-phase route comprising an analysis phase and a synthesis phase. The Four-Layer Contract 350 applies all layers at the advisory level only. The certificate 188 produced for express-tier sessions is marked with an express designation 956 indicating reduced processing depth, and the trust class 720 is set to `express` to distinguish from full-protocol certification.

#### C. API Mode Embodiment

In an alternative embodiment, the system 100 is deployed as an API service. User-supplied API keys 910 are passed in request headers rather than browser session storage 912. Certificate records 188 are returned as JSON objects in the API response rather than as downloadable HTML files 788. All governance pipeline modules 200, 400, 516, 600, 688, 800, 700 operate identically to the primary embodiment.

#### D. Multi-Model Routing Embodiment

In an alternative embodiment, different phases 242 in the route are executed by different AI provider models 160, 162, 164. The Phase Executor 324 includes a model router 958 that maps phase types 960 to preferred providers based on the phase's computational requirements and the governance tier. Provider health status 962 is maintained by a concurrency throttle module 964; failed providers are replaced by failover providers from a configured list 966.

### XIII. Claims

*[See `patent/claims/` directory for draft claims. All claims are draft for attorney review only.]*

### XIV. Abstract

*[See `patent/application_draft/12_abstract.md`]*
