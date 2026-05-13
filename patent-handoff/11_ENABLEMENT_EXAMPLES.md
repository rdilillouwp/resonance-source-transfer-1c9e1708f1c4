> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Enablement Examples — RESONANCE Runtime Engine

*Concrete implementation examples demonstrating how each major claim concept is enabled. These support the enablement and written description requirements under 35 U.S.C. § 112.*

---

## Example 1: End-to-End Decision Session Execution

**Scenario:** User submits the input: "I've been offered a job at a startup for 30% less salary. I have two kids, a mortgage, and my spouse was recently laid off. Should I take it?"

**Step 1 — Input Classification**

The Execution Governor evaluates this input across five dimensions:
- Input length score: 0.08 (medium-length input)
- Constraint count score: 0.18 (mortgage, salary cut, spouse layoff, children detected)
- Entity count score: 0.12 (kids, startup, spouse)
- Ambiguity score: 0.22 (multi-constraint, genuinely uncertain)
- Domain flag score: 0.25 (financial + family = protected category)

Weighted total: 0.85 → `GovernorTier: HIGH`

Protected category check: "financial analysis" matches → minimum floor: `standard` tier. HIGH already exceeds standard.

Route profile assigned: `full` (decision route). Phase sequence: 24 phases.

**Step 2 — Phase Execution (phases 1-7 illustrated)**

Phase 1 executes with shielded prompt. Output: structured surface-layer analysis identifying "30% salary reduction, dual-income dependency with gap, mortgage obligation, financial runway constraint."

Phase 2 executes. Output: symbolic interpretation including "financial insecurity with familial dependency."

Phase 3 executes. Evidence Grounding Gate evaluates claims:
- "30% less salary" → VERIFIED_FACT (user-stated)
- "two kids" → VERIFIED_FACT (user-stated)
- "mortgage" → VERIFIED_FACT (user-stated)
- "spouse recently laid off" → VERIFIED_FACT (user-stated)
- "startup is financially viable" → ASSUMPTION (inferred)
- grounding_coverage_ratio: 0.80 → Layer 1: grounded

Constraint Selection Engine (triggers after phase 4):
- Candidates extracted: ["30% salary reduction", "dual income lost", "mortgage payments", "children's expenses", "career growth", "startup opportunity", "personal development"]
- Non-constraint filter removes: "personal development" (aspiration), "career growth" (aspiration)
- Proxy expansion: "career growth" already removed; "dual income lost" expanded to "complete loss of one income stream creating immediate coverage gap for fixed monthly obligations"
- Semantic clustering: "30% salary reduction" + "dual income lost" → cluster `income_loss` → representative: "complete loss of 30% income in context of sole-provider situation"
- Category classification: "mortgage payments" → structural (rank 2); "children's expenses" → dependency (rank 5); "income loss" → survival (rank 6); "startup opportunity" → opportunity (rank 1)
- Tournament: income_loss (survival, rank 6) vs. children's expenses (dependency, rank 5): non_recoverability criterion — income_loss has higher irreversibility → income_loss wins.
- Protected override: "startup opportunity" would be blocked even if it won.
- Dominant constraint locked: "complete loss of 30% income creating inability to cover mortgage and childcare obligations"

**Step 3 — Four-Layer Contract (terminal evaluation)**

- Layer 1 (grounding): present, grounding_coverage_ratio 0.80 ✓
- Layer 2 (knowledge confidence): present, overall confidence 0.72 ✓
- Layer 3 (consequence simulation): present — projects: inability to cover mortgage within 4 months at current burn rate ✓
- Layer 4 (adversarial challenge): present — attack: "the startup could succeed and provide long-term upside" — rebuttal: "immediate coverage gap is non-recoverable without external savings bridge" — landed: false ✓

**Step 4 — Cross-Phase Contradiction Referee**

- R6: no certificate precondition violation ✓
- R1: no tier assertion mismatch ✓
- R2: no constraint inversion ✓
- R5: confidence 0.72 > floor 0.60 ✓
- R3: no tonal drift ✓
- R4: no phase family contamination ✓

Result: all rules pass.

**Step 5 — Synthesis and Delivery**

Synthesis output (normalized):
- decision: "Do not take the job at this time without a defined financial bridge strategy"
- primary_risk: "Inability to service mortgage and childcare within 3-4 months of income reduction"
- reasoning: "Survival-class constraint (income coverage) outranks opportunity-class constraint (career growth) under the governing criterion non-recoverability"
- reversal_condition: "If a financial bridge (savings, partner income, signing bonus) covers 6+ months of obligation gap, the constraint ranking changes"
- next_action: "Negotiate a signing bonus or delayed start date that covers the income gap period"
- confidence: 0.78

ADES containment scan: no diagnostic leak patterns detected ✓
Artifact class: `user_final_answer` — delivery gate passes ✓

**Step 6 — Certification**

Terminal Authority: all required layers present, integrityScore 82 ≥ 70, no critical failures → `certified`

Certificate hash chain computed; certificate persisted to `decision_certificates` table.

**Output delivered:** "Do not take the job at this time without a defined financial bridge strategy" — certified — constraint selection trace visible in proof modal.

---

## Example 2: Hardlock Event with Credit Restoration

**Scenario:** User submits input containing patterns that trigger the legal safety validator.

**Phase 4 execution:** The legal safety validator fires on the phase output. `validatorResults.hardlocked === true`, ruleId: `legal_safety_validator`.

`checkHardlockConditions()`:
- ruleId mapping: `legal_safety_validator` → `breachType: LEGAL_SAFETY_FAILURE`

`triggerHardlock()`:
- TERMINAL_OUTCOME_V2 enabled → build failure envelope → `persistTerminalOutcome()`
- Session record updated: status = "hardlocked", finalStatus = "hardlocked", outputStatus = "hardlocked"

`restoreTokenUsage()`:
- Check audit log: no prior `token_restored` event found
- Retrieve user session: userSessionId = 1042
- `tryUnmarkSessionTokenUsed(1042)`: success
- `inviteCodeId` = "INV-2847" → `decrementInviteCodeUseCount("INV-2847")`
- Log: `{action: "token_restored", sessionId: 1234, userSessionId: 1042}`

`logHardlock()`:
- Creates audit record: `{action: "hardlock_triggered", breachType: "LEGAL_SAFETY_FAILURE", phaseId: "phase_4", sessionId: 1234, timestamp: "2026-05-11T..."}`

User sees: "This analysis could not be completed. Reason: Content raised a legal safety concern that prevents delivery. Your analysis credit has been restored." (No internal label: `LEGAL_SAFETY_FAILURE` does not appear in user output.)

---

## Example 3: BYOK Baseline and Comparison

**Scenario:** User supplies their Anthropic Claude API key and submits a decision query.

1. API key stored in browser `sessionStorage['resonance_byok_anthropic']` — not sent to any persistence layer.

2. Frontend sends BYOK call trigger (with key redacted in server log).

3. `runByokBaseline({provider: "anthropic", apiKey: "sk-ant-...", userInput: "Should I take this job?"})`:
   - Model: PROVIDER_DEFAULT_MODELS["anthropic"] = "claude-3-5-sonnet-20241022"
   - No system prompt (body: `{model, max_tokens: 8192, messages: [{role: "user", content: userInput}]}`)
   - `buildBaselineConfig({provider: "anthropic", input: "Should I take this job?", messageCount: 1, model: "claude-3-5-sonnet-20241022"})`
   - promptHash = sha256("Should I take this job?") = "3f7a1c..."
   - systemPromptHash = sha256("") = "e3b0c4..."
   - Recorded maxTokens: 8192

4. Raw response: "That depends on several factors. Here are some things to consider: [generic hedge list]"

5. Session record: `baselineRequest = {provider: "anthropic", model: "claude-3-5-sonnet-...", promptHash: "3f7a1c...", systemPromptHash: "e3b0c4...", maxTokens: 8192}`

6. Protocol pipeline runs concurrently → produces certified decision output.

7. UI presents: [left panel] "Standard AI First-Pass (BASELINE)" — 3 sentences of generic advice. [right panel] "Deep Analysis" → "Validated Analysis" — structured certified decision with constraint trace.

**Reproduce execution flow:** User clicks "Reproduce Execution." System reads `baselineRequest.model` and `baselineRequest.maxTokens` from stored `BaselineConfig`. Re-runs `runByokBaseline` with those values. Compares outputText. If identical, "Verification: MATCH."

---

## Example 4: Cross-Phase Contradiction Repair

**Scenario:** Phase 3 output uses clinical tone; Phase 8 output uses highly casual/emotional register.

After all phases complete, Referee evaluates R3 (TONAL_REGISTER_DRIFT):
- R3 fires: phase_8 output is in a register inconsistent with the overall session
- Disposition: `detected`
- Re-execute phase_8 with stricter prompting: "Maintain the same analytical register as the earlier phases in this session"
- Re-execution result: phase_8 output now in consistent register
- R3 fires on re-execution: NO
- Disposition updated: `repaired`

Phase_8 re-execution output replaces original in the evaluation context. All remaining rules evaluated. No blocking violations. Delivery proceeds.

Certificate includes: `crossPhaseReferee: {R3: {disposition: "repaired", affectedPhase: "phase_8"}}`

---

## Example 5: Emergent Function Detection

**Scenario:** Three consecutive sessions (from different users) all produce the same behavioral signature — all three hit phase_12 retry, all three have symbolExtraction results, and all three follow a specific phaseRoute pattern.

Session 1: `computeBehavioralSignature()` → hash "ab7c2e..." → no existing EF → create new EF:
- detectionClass: E1 (symbolic symbolExtractions > 0)
- registryBucket: J1 (symbolic)
- recurrenceCount: 1
- userDependencyScore: 90 (only 1 session)
- generalizationScore: 22 (limited phase spread)
- approvalStatus: "Observed"

Session 2: same hash → EF exists → `updateEmergentFunction`:
- recurrenceCount: 2
- userDependencyScore: 70 (2 sessions)
- approvalStatus: still "Observed"

Session 3: same hash → EF exists → recurrenceCount: 3 → `shouldContain()` checks:
- userDependencyScore = 50 (3 sessions) < 85 → no containment by score
- phase_12 retries > 0 AND recurrenceCount >= 3 → `shouldContain: true`
- approvalStatus: "Contained"
- Log: `{action: "emergent_function_detected", efId: "EF-0047", detectionClass: "E1", recurrenceCount: 3, ecs: 61}`

Admin dashboard now shows EF-0047 as "Contained" with risk classification "High."

---

## Example 6: Express-Tier Session (Low Complexity)

**Scenario:** User submits: "What does 'amortization' mean?"

Governor classification:
- Ambiguity score: 0.05 (clear factual query)
- Domain flag: 0.0 (no protected category)
- Constraint count: 0 (no decision constraints)
- Weighted total: 0.12 → GovernorTier: LOW

Protected category check: no match.

Route profile: `express`. Phase sequence: 2 phases (phase_1 + synthesis).

Four-Layer Contract at phase entry: all layers advisory (bypass tier).

Phase_1 executes: "Amortization is the process of spreading loan repayment costs over time..."

Synthesis phase executes: canonical synthesis with decision = "Amortization refers to [definition]", confidence = 0.95.

Terminal Contract: all layers advisory → certificationEligible: true (express-mode rules) → certificate trustClass: "express" (not full certified).

Output: answer delivered. No constraint selection (no decision-type input). Certificate notes express-tier execution.

User sees: brief answer with no proof modal (express sessions shown with reduced certification UI).
