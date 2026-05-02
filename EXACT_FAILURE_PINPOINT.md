# EXACT_FAILURE_PINPOINT — session 138 (urbanwolfprotocol.com / grief-painting prompt)

**Status:** Pinpoint only. **No fix applied.** Patch sketch and one regression test name included at bottom.

**Evidence frame (from telemetry, not assumption):**
- `sessionId`: 138
- `lockedRouteFamily`: `personal_advisory_reflection`
- `outputs.finalOutput`: 6795 chars present
- `outputs.sanitizedOutput`: 6795 chars present
- `finalPublicAnswerSource`: `withhold_message`
- `publicationReasonCode`: `WITHHELD_MISSING_CORE_OUTPUT`
- `synthesisFailureClass`: `candidate_generation_empty`
- `synthesisFailureDetail`: `synthesizedOutput absent or empty at delivery time`
- resolver reason: `selected: withhold_message — no valid candidate passed all checks`

---

## TL;DR — the exact line where the run is lost

**File:** `server/lib/runtime/final-answer-synthesizer.ts`
**Function:** `applySynthesisCandidateContract`
**Conditional:** line **7557**

```ts
// final-answer-synthesizer.ts:7553-7566
export function applySynthesisCandidateContract(result: SynthesisResult, input: SynthesisInput): SynthesisResult {
  if (!result.synthesizedOutput || result.synthesizedOutput.trim().length === 0) {
    if (result.synthesisFailureClass) return result;
    return {
      ...result,
      synthesisFailureClass: "candidate_generation_empty",          // ← Q4 assignment site
      synthesisFailureDetail: result.synthesisFailureReason
        ? `empty synthesizedOutput; upstream reason: ${result.synthesisFailureReason}`
        : "empty synthesizedOutput",
    };
  }
```

For session 138 the synthesizer's underlying ladder (`_synthesizeFinalAnswerImpl`, line 7632+) **returned `synthesizedOutput: ""`** for the `personal_advisory_reflection` × grief-painting input. Every downstream symptom is a deterministic consequence of that single empty value.

---

## Field-mismatch confession — why the 6795-char body is **not** a lost candidate

The 6795-char content the orchestrator JSON labels `outputs.finalOutput` / `outputs.sanitizedOutput` is **NOT a persisted candidate column**. It does not live on the `sessions` row. It is **reconstructed at admin-view time** by:

```ts
// server/routes.ts:6237  GET /api/admin/sessions/:id/content
6252→  let finalOutput: string | null = null;
6254→  if (session?.synthesizedOutput) {
6255→    finalOutput = sanitizeProtocolOutput(session.synthesizedOutput);
6256→  } else if (passedLogs.length > 0) {
6257→    if (session?.phaseRoute && session.phaseRoute.length > 0) {
...
6266→      finalOutput = sortedByRoute.length > 0 ? sortedByRoute[sortedByRoute.length - 1].output : passedLogs[0].output;
6273→    finalOutput = sortedByTime[sortedByTime.length - 1].output;
...
6276→  const sanitizedOutput = sanitizeProtocolOutput(finalOutput);
```

`passedLogs` is `audit_logs WHERE action = 'phase_passed'`. So when `session.synthesizedOutput` is empty (session 138's case), the admin endpoint **fabricates** `finalOutput` by picking the **last `phase_passed` audit-log row's `output` column** and runs it through `sanitizeProtocolOutput`. That is the 6795-char body.

The resolver (which runs during finalization, before any admin GET) **never sees this value**. There is no code path anywhere in `server/lib/runtime/**` that reads `audit_logs.output` and promotes it into the resolver's candidate ladder.

This corrects the original Q9 hypothesis. The bug is **NOT** "candidate stored in finalOutput/sanitizedOutput but resolver only checks synthesizedOutput". The bug is the simpler, harder one:

> **The candidate was never written to `synthesizedOutput`. The synthesizer's `personal_advisory_reflection` ladder returned an empty body, and the 6795-char content visible in admin is an audit-log reconstruction the runtime never consumed.**

---

## Q-by-Q answers (each with file path + line + excerpt)

### Q1. Where is the model/synthesis candidate first produced?

`server/lib/runtime/final-answer-synthesizer.ts:7548` — public entrypoint:

```ts
7548→ export async function synthesizeFinalAnswer(input: SynthesisInput): Promise<SynthesisResult> {
7549→   const result = await _synthesizeFinalAnswerImpl(input);
7550→   return applySynthesisCandidateContract(result, input);
7551→ }
```

`_synthesizeFinalAnswerImpl` (line 7632+) runs the 5-rung synthesis ladder. The candidate body is the `synthesizedOutput` field on the returned `SynthesisResult`. **For session 138 this field came back as `""`.**

### Q2. Where is the candidate assigned to `synthesizedOutput` / `finalOutput` / `sanitizedOutput` / `protocolOutput`?

| Sink | Writer | Notes |
|---|---|---|
| `sessions.synthesizedOutput` (column) | `server/lib/runtime/phase-controller.ts:2468` → `storage.updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput)` (impl `server/storage.ts:2971`) | **The only persistent write of the synthesis candidate.** Writes `""` if synth returned empty. |
| `outputs.finalOutput` (admin-view field) | `server/routes.ts:6252-6276` (admin `/content` handler) | **Not a column.** Computed from `session.synthesizedOutput` if present, otherwise the **last `phase_passed` audit-log row** + `sanitizeProtocolOutput(...)`. This is the source of the misleading 6795 chars. |
| `outputs.sanitizedOutput` (admin-view field) | `server/routes.ts:6276` — `sanitizeProtocolOutput(finalOutput)` | Same source as `finalOutput` above; same 6795 chars. |
| `protocolOutput` (column on a different table — `shared/schema.ts:1538`) | not on `sessions`; not on the failure path for session 138 | irrelevant to this run. |
| `auto_benchmark_cases.finalOutput` (`shared/schema.ts:2013`) | benchmark harvester | irrelevant; not the admin endpoint's source. |

Other writers of `sessions.synthesizedOutput` (all funnel through `updateSessionSynthesizedOutput`):
```
phase-controller.ts:2103   leanSynthOutput
phase-controller.ts:2468   synthResult.synthesizedOutput     ← primary path; wrote "" for s138
phase-controller.ts:2968   emergencyOutput
phase-controller.ts:3144   reshapedOutput
phase-controller.ts:3173   adesOutput
phase-controller.ts:3183   adesOutput
```

### Q3. Where does `synthesizedOutput` become empty/null?

It was **never non-empty** for session 138. The synthesizer ladder returned `synthesizedOutput: ""` and `applySynthesisCandidateContract` confirmed it at line 7557:

```ts
// final-answer-synthesizer.ts:7557
if (!result.synthesizedOutput || result.synthesizedOutput.trim().length === 0) { ... }
```

Possible upstream causes (each independently capable of producing empty body for `personal_advisory_reflection` grief-painting):
1. **Defensive hard-withhold guard** at `final-answer-synthesizer.ts:7669-7679` — returns `{ synthesizedOutput: "", qualityPass: false }` if `outputStatus === "withheld"` OR `terminalClass ∈ {FAILED_PHASE_GATE, FAILED_INTEGRITY_GATE}`. (Telemetry should be checked — if either condition was true on entry, this is the precise emit site.)
2. **Personal-advisory route builder** failed silently / returned an empty deliverable. Cannot be distinguished without per-rung trace; would surface at the same line 7557 check.

`storage.updateSessionSynthesizedOutput` (line 2971) does NOT mask the empty value into a recoverable fallback. The Task #1215 baseline-authority lock at `server/storage.ts:2999-3010` **explicitly neutralized** the legacy `standardOutput → synthesizedOutput` copy:

```ts
// storage.ts (around 3000) — F-002 Baseline Authority Lock
//   "Baseline is comparison-only and may never become the synthesized /
//   protocol / proof answer through any path — including upstream storage writers."
```

So once the synthesizer emits `""`, the column stays `""` (or `null`), and every downstream consumer sees an empty candidate.

### Q4. Where does `candidate_generation_empty` get assigned?

**`server/lib/runtime/final-answer-synthesizer.ts:7561`** (only assignment site in the codebase):

```ts
7557→ if (!result.synthesizedOutput || result.synthesizedOutput.trim().length === 0) {
7558→   if (result.synthesisFailureClass) return result;
7559→   return {
7560→     ...result,
7561→     synthesisFailureClass: "candidate_generation_empty",
7562→     synthesisFailureDetail: result.synthesisFailureReason
7563→       ? `empty synthesizedOutput; upstream reason: ${result.synthesisFailureReason}`
7564→       : "empty synthesizedOutput",
7565→   };
7566→ }
```

(The string also appears in `shared/synthesis-failure.ts:414, 609, 617` as the type union and detail-builder mappings, but those are consumers/declarations, not assignments.)

### Q5. Where does `WITHHELD_MISSING_CORE_OUTPUT` get assigned?

Two assignment sites, both in `server/lib/runtime/publication-state.ts` inside `decidePublicationState`:

```ts
// publication-state.ts:78
function isSubstantiveOutput(s: string | null | undefined): boolean {
  if (!s || typeof s !== "string") return false;
  return s.trim().length >= MIN_SUBSTANTIVE_OUTPUT_LEN;   // 200
}

// publication-state.ts:161-169   ← the site that fires for s138
if (!isSubstantiveOutput(input.synthesizedOutput)) {
  return {
    state: "withheld",
    reasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
    advisoryEligible: false,
    synthValidationState: "not_evaluated",
    missingCertificateFields: listMissingFields(input.certificateFields),
    rationale: "No substantive synthesized output available to release.",
  };
}

// publication-state.ts:227-238   ← R6 / core-fields-missing branch (NOT s138)
if (blocking.length === 1 && blocking[0] === R6_RULE_ID) {
  if (!hasCoreDecisionFields(input.certificateFields)) {
    return { state: "withheld", reasonCode: "WITHHELD_MISSING_CORE_OUTPUT", ... };
  }
}
```

Session 138 fires the **line 164 site** because `input.synthesizedOutput` is `""` and `"".trim().length` (0) is `< 200`. Note the input parameter — the function consumes the same empty `synthesizedOutput` that `phase-controller.ts:2468` wrote.

A third declaration site exists at `coherence-resolver.ts:86,125` (cross-phase-coherence terminal class), but session 138's failure mode is the publication-state path, not the coherence-resolver path.

The phase-controller mirrors the code into the run record at `phase-controller.ts:3899` and `:4311`, but those are **mirrors of the publication-state decision**, not new producers.

### Q6. Where does `finalPublicAnswerSource` become `"withhold_message"`?

**`server/lib/runtime/final-answer-resolver.ts:1267`** (the end-of-resolver fall-through):

```ts
1245→ // ── Candidate 3: Withhold message ─────────────────────────────────────
1246→ _withheldTotal++;
1247→ _sourceDistribution.withhold_message++;
1248→ resolverReasons.push("selected: withhold_message — no valid candidate passed all checks");
1249→ emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", { ... chosenSource: "withhold_message" ... });
...
1264→ const withholdArtifact = buildWithholdArtifact();
1265→ const withheldResult: FinalAnswerResolverResult = {
1266→   finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
1267→   finalPublicAnswerSource: "withhold_message",          // ← Q6 assignment
1268→   finalPublicAnswerClass: "withhold_message",
1269→   resolvedOutputStatus: "withheld",
...
```

A second `finalPublicAnswerSource: "withhold_message"` exists at `:875` inside the **hard-withhold gate** branch (line 818-892). That branch is gated by `getHardWithholdState({ passedPhaseCount, totalRoutePhases, integrityScore })` — it only fires if the session was already integrity- or phase-gated. Session 138 fell through to the end-of-resolver site (`:1267`), per its `resolverReasons` text.

### Q7. Which candidate sources are considered before `withhold_message`?

In source order inside `resolveFinalPublicAnswer` (`final-answer-resolver.ts:441` entry → `:1248` withhold push):

| # | Source | File:line | Read source | Why session 138 fails it |
|---|---|---|---|---|
| 0 | Hard-withhold gate (FAILED_PHASE_GATE / FAILED_INTEGRITY_GATE) | `:824-892` | derived from `passedPhaseCount / totalRoutePhases / integrityScore` inputs | Did not trip (would have produced different `resolverReasons`) |
| 1 | **Candidate 1 — `synthesizedOutput`** | `:945-979` | `input.synthesizedOutput` | `synthesizedOutput` is `""`; `if (synthesizedOutput && typeof synthesizedOutput === "string")` is **false** → block skipped, no `candidatesEvaluated++` from this rung |
| 2 | **Candidate 2 — `publicDecisionOutput`** | `:982-1028` | `input.publicDecisionOutput` | Empty/absent for personal_advisory_reflection; same skip pattern |
| 3 | Task #910 synthesis-normalization fast-path | `:1042-1133` | `input.synthesizedOutput` (recovery) | Gated on `synthesizedOutput.trim().length > 0` (line 1045) — **skipped because synth is empty** |
| 4 | Task #825 `tryProvisionalFallback` (`standardOutput` baseline) | `:1137` (call), `:786` (def) | `input.standardOutput` | Whether this fires depends on `standardOutput`. If session 138's `standardOutput` is also empty/short, this returns `null` |
| 5 | Task #911 usable-answer rescue | `:1171-1208` | `input.synthesizedOutput` (`hasUsableAnswerText(...)`) | Triple-gated: requires `featureFlags.deliveryTiersV1` AND non-empty `synthesizedOutput` AND **NOT decision-shaped prompt** (line 1169 `_suppressUsableRescueForDecisionShape`). Empty synth alone defeats it. |
| 6 | Task #995 `tryAdvisoryRecovery` final interceptor | `:1228-1239` (call), `:551` (def) | `preBakedFromSynth` = `input.synthesizedOutput` if non-empty, else `null` | Empty synth means `preBakedFromSynth = null`. The recovery helper for `personal_advisory_reflection` cannot synthesize advisory fields from nothing without a pre-baked frame; it returned `recovery.delivered = null` → fall-through |
| 7 | **Withhold message** | `:1245-1285` | hard-coded `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` | Selected. |

**No rung in the ladder reads `audit_logs.output`, the admin `/content` reconstruction, or any phase-output table.** The 6795-char content visible in the admin view exists in none of these inputs.

### Q8. Why is `finalOutput` / `sanitizedOutput` not considered a valid protocol candidate?

Because they are **not protocol candidates at all** — they are derived projections built **only at admin-GET time**. The persisted ground truth is:

- `sessions.synthesizedOutput` — written by `storage.updateSessionSynthesizedOutput` (the one and only candidate sink).
- `sessions.standardOutput` — baseline; per Task #1215 F-002 (`storage.ts` ~3000 comment) **forbidden from being promoted to a synthesized/protocol/proof answer**, including by upstream writers.
- `audit_logs.output` (where `action = 'phase_passed'`) — durable record of each phase's text, **never wired to the resolver**.

The `outputs.finalOutput` field returned by `GET /api/admin/sessions/:id/content` is built fresh at request time by:

```ts
// routes.ts:6254-6275 — the only producer of the orchestrator's outputs.finalOutput
if (session?.synthesizedOutput) {
  finalOutput = sanitizeProtocolOutput(session.synthesizedOutput);
} else if (passedLogs.length > 0) {
  // Pick the LAST phase_passed audit-log row's output, in route order
  finalOutput = sortedByRoute[sortedByRoute.length - 1].output;
}
const sanitizedOutput = sanitizeProtocolOutput(finalOutput);
```

So `outputs.finalOutput` (6795 chars) and `outputs.sanitizedOutput` (6795 chars) for session 138 are the **last `phase_passed` audit log entry's `output`**, sanitized. They're a **viewing artifact**, not a runtime candidate.

### Q9. Bug class

Of the six options listed in the task:

1. ❌ candidate written then nulled — no, never written non-empty.
2. ❌ candidate rejected by validator — no, the resolver's Candidate 1 block at `:945` is **skipped entirely** (the `if (synthesizedOutput && ...)` guard is false; nothing increments `candidatesEvaluated`).
3. ❌ finalization gate overwrites candidate state — no, there's nothing to overwrite.
4. ❌ public assembler ignores `terminalOutcome.finalAnswer` — no, the assembler faithfully renders the `withhold_message` it received.
5. ❌ candidate stored in `finalOutput`/`sanitizedOutput` but resolver only checks `synthesizedOutput` — **misleading**: those fields are not real candidate stores; they don't exist at resolver time. The original hypothesis was wrong.
6. ✅ **candidate never written to `synthesizedOutput`** — the synthesizer's ladder for `personal_advisory_reflection` × grief-painting returned `synthesizedOutput: ""`. Every downstream symptom cascades from that.

**Latent secondary bug (out of scope of this pinpoint, worth a separate task):** the admin `/content` endpoint (`routes.ts:6252-6275`) producing a 6795-char `outputs.finalOutput` from audit logs while the user sees the 371-char canned withhold message creates a **persistent observability illusion** — investigators (including this trace's first pass) believe a candidate was discarded when in fact none ever existed at the runtime layer. This audit reconstruction should be either (a) removed, (b) labelled `auditLogReconstruction: true`, or (c) actually wired into the resolver as a real candidate rung. That decision belongs to the fix task.

---

## Exact field mismatch (formal statement)

| Layer | Reads from | Value for s138 |
|---|---|---|
| Resolver Candidate 1 (`final-answer-resolver.ts:945`) | `input.synthesizedOutput` (← `sessions.synthesizedOutput`) | `""` (or null) |
| Publication state (`publication-state.ts:161`) | `input.synthesizedOutput` (same) | `""` → `isSubstantiveOutput` returns `false` |
| Synthesis candidate contract (`final-answer-synthesizer.ts:7557`) | `result.synthesizedOutput` from `_synthesizeFinalAnswerImpl` | `""` → tags `candidate_generation_empty` |
| Admin `/content` (`routes.ts:6252-6276`) | `session.synthesizedOutput` then **falls back to last `phase_passed` audit-log row** | 6795-char audit-log reconstruction (the misleading "candidate") |

**Mismatch:** the 6795-char string in the admin view comes from `audit_logs.output` (where `action = 'phase_passed'`). The resolver / publication-state / synthesis-contract all read `sessions.synthesizedOutput`. **There is no plumbing that connects audit-log phase outputs into the runtime candidate ladder.** Both can be true simultaneously: a substantive last-phase output exists in `audit_logs`, AND `sessions.synthesizedOutput` is empty.

---

## Exact minimum patch needed (proposal — NOT YET IMPLEMENTED)

Two non-overlapping fix shapes are viable. They address different root locations; either alone resolves session 138. Choose at fix-task time.

### Fix shape A — root-cause: synthesizer must produce a body

**Location:** `server/lib/runtime/final-answer-synthesizer.ts` — the `personal_advisory_reflection` synthesis rung (and any peer rung that can return `synthesizedOutput: ""` while reporting `qualityPass !== false` and no `synthesisFailureReason`).

**Change:** Guarantee that `_synthesizeFinalAnswerImpl` for `lockedRouteFamily === "personal_advisory_reflection"` either:
- returns a non-empty `synthesizedOutput` (length ≥ `MIN_SUBSTANTIVE_OUTPUT_LEN` = 200), OR
- returns a non-null `synthesisFailureReason` describing why the rung produced no body, so the contract guard at `:7557` attaches an upstream-attributed `synthesisFailureClass` instead of the generic empty fallback.

This eliminates `candidate_generation_empty` at its origin and, by extension, every downstream symptom (publication-state still passes `isSubstantiveOutput`, resolver Candidate 1 fires).

### Fix shape B — defense-in-depth at the resolver

**Location:** `server/lib/runtime/final-answer-resolver.ts`, between Candidate 2 (`:1028`) and Task #910 normalization (`:1042`).

**Change:** Add **Candidate 2.5 — last verified phase output**. Read the last `phase_passed` audit log entry (or, more cleanly, accept it as a new optional `lastPassedPhaseOutput?: string | null` input on `resolveFinalPublicAnswer`) and run the same `containsNonDeliverableArtifact` + length ≥ 30 + canonical-shell parse checks already used for Candidate 1. On pass, return via `returnDelivered(text, "verified_phase_output", "last passed phase used as candidate when synthesis empty")`.

This converts the audit-log reconstruction from "viewing artifact" into a real candidate rung, eliminating the field mismatch in Q8 permanently.

**Picking between A and B:** A fixes the actual semantic failure (why didn't the synthesizer produce a body?). B prevents the same class of failure from ever silently dropping a 6795-char usable answer again. A is correct; B is defensive. The fix task should consider both; this report does not prescribe.

---

## One regression test name and assertion

**Test file:** `tests/unit/synthesizer/personal-advisory-reflection-grief-painting.test.ts`

**Test name:** `"synthesizer must not return empty synthesizedOutput for personal_advisory_reflection on a grief/painting reflective prompt (regression: session 138)"`

**Core assertion:**

```ts
import { synthesizeFinalAnswer } from "../../../server/lib/runtime/final-answer-synthesizer";

test("synthesizer must not return empty synthesizedOutput for personal_advisory_reflection on a grief/painting reflective prompt (regression: session 138)", async () => {
  const result = await synthesizeFinalAnswer({
    sessionId: -138,
    originalUserInput:
      "I lost my mother last spring. I haven't been able to paint since. I keep starting canvases and abandoning them. What do I do?",
    lockedRouteFamily: "personal_advisory_reflection",
    routeProfile: "personal_advisory_reflection",
    phaseOutputs: SESSION_138_PHASE_OUTPUTS_FIXTURE,   // captured from the live run
    outputStatus: "delivered",                          // hard-withhold guard MUST NOT fire
    sessionTerminalClass: null,
    /* …minimum SynthesisInput fields the route requires… */
  });

  // The contract: a personal_advisory_reflection synthesis on a substantive
  // reflective prompt MUST emit a substantive body OR an attributed failure
  // reason — but NEVER an empty body with no upstream attribution.
  expect(result.synthesizedOutput.trim().length).toBeGreaterThanOrEqual(200);
  expect(result.synthesisFailureClass).not.toBe("candidate_generation_empty");
});
```

A second, complementary publication-state assertion (same fixture, downstream):

```ts
test("decidePublicationState must not return WITHHELD_MISSING_CORE_OUTPUT for session-138-shaped run (regression)", () => {
  const decision = decidePublicationState({
    synthesizedOutput: SESSION_138_SYNTH_OUTPUT,   // produced by the synth path above
    advisoryRecoveryDelivered: false,
    infrastructureFailed: false,
    refereeBlockingRules: [],
    structuralFailure: false,
    safetyBlocked: false,
    promptText: SESSION_138_PROMPT,
    certificateFields: SESSION_138_CERT_FIELDS,
    /* … */
  });

  expect(decision.reasonCode).not.toBe("WITHHELD_MISSING_CORE_OUTPUT");
  expect(decision.state).not.toBe("withheld");
});
```

Both assertions must pass before the fix is considered complete.

---

## Pinpoint summary card

| Field | Value |
|---|---|
| **Broken file** | `server/lib/runtime/final-answer-synthesizer.ts` |
| **Broken function** | `_synthesizeFinalAnswerImpl` (line 7632+) — for `personal_advisory_reflection` × grief-painting input it returned `synthesizedOutput: ""` |
| **Confirming conditional** | `final-answer-synthesizer.ts:7557` — `if (!result.synthesizedOutput || result.synthesizedOutput.trim().length === 0)` |
| **First downstream tag** | `synthesisFailureClass = "candidate_generation_empty"` at `final-answer-synthesizer.ts:7561` |
| **Persistence write that locks the empty value in** | `phase-controller.ts:2468` → `storage.updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput)` (writes `""`) |
| **Publication state decision** | `publication-state.ts:161-169` — `!isSubstantiveOutput("")` → `WITHHELD_MISSING_CORE_OUTPUT` |
| **Resolver final selection** | `final-answer-resolver.ts:1248` push, `:1267` `finalPublicAnswerSource: "withhold_message"` |
| **Field mismatch** | The 6795 chars in `outputs.finalOutput` are produced at admin-GET time by `routes.ts:6266` from `audit_logs WHERE action='phase_passed'`. The resolver reads `sessions.synthesizedOutput` (empty). No code path bridges the two. |
| **Bug class (Q9)** | **candidate never written to `synthesizedOutput`** |
| **Minimum patch** | Either (A) fix the `personal_advisory_reflection` synthesis rung to never return empty without an attributed failure reason, OR (B) add a `verified_phase_output` candidate rung in `final-answer-resolver.ts` between Candidate 2 and Task #910 normalization. |
| **Regression test** | `tests/unit/synthesizer/personal-advisory-reflection-grief-painting.test.ts` — assert `result.synthesizedOutput.trim().length ≥ 200` AND `result.synthesisFailureClass !== "candidate_generation_empty"` for the session-138 fixture. |

**End of pinpoint. No fix applied.**
