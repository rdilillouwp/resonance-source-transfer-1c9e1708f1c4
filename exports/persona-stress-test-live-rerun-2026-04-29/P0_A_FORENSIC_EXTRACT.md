# P0-A Forensic Extract — Public Viewer vs Truth-Integrity Gate Divergence

**Run**: `exports/persona-stress-test-live-rerun-2026-04-29/`
**Date**: 2026-04-29
**Mode**: Read-only — no code changes were made.
**Scope**: Identify the exact code seam(s) responsible for the harness reporting `rawAnswer ≠ renderedAnswer` for 6 of 10 substantive prompts.

---

## TL;DR (read this first)

The harness's reported "rendered ≠ raw" for 6/10 prompts is **not** caused by the viewer's canonical-answer ladder being wrong. The ladder works as designed: for 13848 / 13845 it correctly selects the gate-chosen body via `terminalOutcome.finalAnswer` (Step 2 of the ladder, `routes.ts:16218–16222`).

The divergence comes from **two related seams**, exactly one of which is a real product bug:

| # | Seam | Effect | Severity |
|---|------|--------|----------|
| **A** | The harness's `renderedAnswer` extraction at `scripts/audit/persona-stress-test-2026-04-29-rerun.ts:526–528` reads `v.standardOutput` *before* `v.protocolOutput`. `standardOutput` is the legacy baseline column (a separate, non-gate body), so the harness reports the baseline as "what was rendered." | The harness mis-attributes the comparison-baseline panel as the primary answer. Pure measurement artifact. | Low — cosmetic to the audit; no user-facing miscommunication. |
| **B** | The viewer payload at `routes.ts:16624` exposes `standardOutput` to the public payload unconditionally, and the public UI at `client/src/pages/public/session-view.tsx:3501–3519` renders that same `standardOutput` as a *secondary "baseline" panel beneath* the canonical primary (`protocolOutput`, line 3242). For sessions where the gate chose `synth` over `baseline`, the page therefore shows two visibly different bodies side-by-side — the gate-chosen primary on top, and a longer/shorter baseline panel beneath it. | Real product surface: the page contains a body the gate explicitly did not choose, with no badge explaining that it is a comparison baseline rather than a competing answer. | **P0-A confirmed** — this is the substantive issue. |

Both seams stem from one design fact: **`session.standardOutput` is the pre-gate baseline writer (baseline-mode synthesizer output)** and is preserved on the row as a comparison source. The truth-integrity gate (Task #1168) writes the chosen body to `terminalOutcome.finalAnswer` and (when `chosenSource === "synth"`) mirrors it into `synthesized_output`, but **never writes to `standard_output`**, so the baseline column drifts from the gate-chosen body whenever the gate prefers synth.

---

## Evidence — Sessions 13848 + 13845

DB query (live, against the same instance the run wrote into):

| Field | 13848 | 13845 |
|---|---|---|
| `status` | `completed_with_errors` | `completed_with_errors` |
| `publication_state` | `advisory` | `advisory` |
| `publication_reason_code` | `ADVISORY_R6_FIELD_PROJECTION_GAP` | `ADVISORY_R6_FIELD_PROJECTION_GAP` |
| `has_bypass_bug` | `false` | `false` |
| `synthesized_output_stale` | `false` | `false` |
| `LENGTH(standard_output)` | **3578** | **800** |
| `LENGTH(synthesized_output)` | **641** | **4111** |
| `adaptive_intelligence.finalPublicAnswer` | *(empty / null)* | *(empty / null)* |
| `adaptive_intelligence.terminalOutcome.finalAnswer` length | **641** | **4111** |
| `terminalOutcome.sourceAnswerType` | `substantive_answer` | `substantive_answer` |
| `terminalOutcome.truthIntegrityMetadata.chosenSource` | **`synth`** | **`synth`** |
| `truthIntegrityMetadata.publicFallback.source` | `synthesized_output` | `synthesized_output` |
| `truthIntegrityMetadata.publicFallback.chosenLen` | 641 | 4111 |
| `truthIntegrityMetadata.publicFallback.synth.len` | 638 | 4413 |
| `truthIntegrityMetadata.publicFallback.baseline.len` | 3578 | 800 |
| Harness `rawAnswer` length | 641 | 4111 |
| Harness `renderedAnswer` length | **3578** | **800** |
| Harness `renderedAnswer` head | "It sounds like you're trying to assess the practical benefits…" | "Of course. Without seeing the image, I'll focus on the feeling…" |
| Harness `rawAnswer` head | "Avoid purchases driven by superficial depth or aesthetic allure…" | "The sense of connection you're describing likely stems from…" |

**Decoding the table**: For both sessions, the gate received two candidates (synth + baseline) and chose **synth**. That choice is durably persisted to `terminalOutcome.finalAnswer` and to `synthesized_output`. The viewer's canonical ladder selects Step 2 (`terminalOutcome.finalAnswer`) → `protocolOutput` in the response = the gate-chosen body. ✅

What the harness reports as `renderedAnswer` is `v.standardOutput`, which is the pre-gate baseline writer's output (a *different* answer the gate considered and rejected). The lengths line up exactly: harness `renderedLength` = `LENGTH(standard_output)` for both rows.

---

## All 6 divergent sessions in this run

```
sid    prompt-snippet                                           rawLen  renderedLen  rendered=stdOut?
13808  "I'm reviewing a system like this for potential IP…"      4235    4238         (≈std)
13809  "Be honest — isn't this just aestheticizing trauma?"      4578    4249         (≈std)
13843  "I don't get this at all. People keep saying…"            4262    4046         (≈std)
13845  "I just got out of something that kind of wrecked me…"    4111     800         std=800  ← confirmed
13846  "What happens if you're wrong about what the symbols…"    4596    3419         (≈std)
13848  "I'm considering buying something like this…"              641    3578         std=3578 ← confirmed
```

All six have `publication_state ∈ {certified, advisory}` — i.e., the gate published a non-withheld body. In all six the harness's "rendered" body equals the row's `standard_output` column, not the gate-chosen body.

---

## Section-by-section code extract

### 1. Viewer route (`/api/public/session/:id/view`) — answer-source ladder

`server/routes.ts:16188–16246` (TASK #613 "Canonical Final Answer Unification"):

```ts
// 16188
let resolvedFinalPublicAnswerSource: string | null = null;
let resolvedFinalPublicAnswerResolverVersion: string | null = null;
const viewAiData = (session.adaptiveIntelligence as Record<string, any>) || {};
const nativeViewFinalAnswer = typeof viewAiData.finalPublicAnswer === "string"
    && viewAiData.finalPublicAnswer.length > 0
  ? (viewAiData.finalPublicAnswer as string)
  : null;

// 16203
let viewFinalPublicAnswer: string;
const v2OnFinalAnswer = isTerminalOutcomeV2Enabled();
const v2EnvelopeForFinalAnswer = v2OnFinalAnswer
  ? (viewAiData.terminalOutcome as { finalAnswer?: string | null } | null) ?? null
  : null;

// LADDER:
if (nativeViewFinalAnswer) {                                    // Step 1
  viewFinalPublicAnswer = nativeViewFinalAnswer;
  resolvedFinalPublicAnswerSource = typeof viewAiData.finalPublicAnswerSource === "string"
    ? (viewAiData.finalPublicAnswerSource as string) : null;
  resolvedFinalPublicAnswerResolverVersion = typeof viewAiData.finalPublicAnswerResolverVersion === "string"
    ? (viewAiData.finalPublicAnswerResolverVersion as string) : null;
} else if (v2OnFinalAnswer && v2EnvelopeForFinalAnswer
    && typeof v2EnvelopeForFinalAnswer.finalAnswer === "string") {   // Step 2 — V2 envelope
  viewFinalPublicAnswer = v2EnvelopeForFinalAnswer.finalAnswer;
  resolvedFinalPublicAnswerSource = "v2_envelope";
  resolvedFinalPublicAnswerResolverVersion = "v2";
} else if (v2OnFinalAnswer) {                                   // Step 3 — synth passthrough
  viewFinalPublicAnswer = (session.synthesizedOutput || session.standardOutput || "") as string;
  resolvedFinalPublicAnswerSource = viewFinalPublicAnswer ? "v2_synth_passthrough" : "withhold_message";
  resolvedFinalPublicAnswerResolverVersion = "v2";
} else {                                                        // Step 4 — legacy resolver (FLAG-OFF only)
  const legacyViewResolved = resolveFinalPublicAnswerV2({...});
  viewFinalPublicAnswer = legacyViewResolved.finalPublicAnswer;
  ...
}

// 16249
let protocolOutput: string | null = viewFinalPublicAnswer;
```

**For 13848 / 13845**:
- Step 1: `viewAiData.finalPublicAnswer` is empty → skip.
- Step 2: V2 flag is ON, `viewAiData.terminalOutcome.finalAnswer` is the gate-chosen synth body → **selected**. ✅
- `protocolOutput` = gate-chosen body. ✅

The ladder is correct. `protocolOutput` in the JSON response equals `terminalOutcome.finalAnswer` for both sessions.

### 2. Viewer route — public payload assembly (the seam that exposes the baseline)

`server/routes.ts:16616–16797` (response payload). Key field at **line 16624**:

```ts
const responsePayload: Record<string, any> = {
  sessionId,
  status: session.status,
  ...
  standardOutput: compressedStandardOutput || session.standardOutput || null,   // ← line 16624
  ...
  protocolOutput: protocolOutput,                                                // ← line 16629 (= viewFinalPublicAnswer, gate-chosen)
  ...
};
```

`compressedStandardOutput` is just `session.standardOutput || null` (line 16345), so `responsePayload.standardOutput` is **always** the raw `standard_output` column, with **no consultation of the gate's chosenSource**. It is not stripped for non-admin viewers either — it survives into the public payload (the only sanitization that runs after this point is `sanitizeSessionForPublic` + `serializeSessionViewForPublic`, neither of which removes `standardOutput`).

### 3. Viewer route — `attachedPublicResponse` (the gate-aware path)

`server/routes.ts:16924–16938` — under V2 the viewer also attaches the typed `PublicResponse` produced by the gate-aware assembler (`buildPublicResponseForSession`):

```ts
let attachedPublicResponse: PublicResponse | null = null;
if (isTerminalOutcomeV2Enabled()) {
  attachedPublicResponse =
    (responsePayload.publicResponse as PublicResponse | null) ?? null;
} else {
  try {
    const { buildPublicResponseForSession } = await import(
      "./lib/runtime/output/public-response-for-session"
    );
    attachedPublicResponse = await buildPublicResponseForSession(sessionId);
  } catch (e) {
    console.warn(`[PUBLIC-RESPONSE] view assembly failed for session ${sessionId}:`, e);
  }
  (responsePayload as Record<string, unknown>).publicResponse = attachedPublicResponse;
}
```

The flag-ON path (which is active in this run) reuses the V2 projector's `publicResponse` (set at line 16905). **`publicResponse.answer` IS the gate-chosen body.** It coexists with the divergent `standardOutput` field on the same payload.

### 4. `buildPublicResponseForSession` (what the harness uses for `rawAnswer`)

`server/lib/runtime/output/public-response-for-session.ts` — full file (398 lines). Loads the session, runs the assessment, and calls `assemblePublicResponse(...)` which routes through the truth-integrity gate. `pr.answer` is the gate-chosen body verbatim.

The harness binds:

```ts
// scripts/audit/persona-stress-test-2026-04-29-rerun.ts:492
const pr = await buildPublicResponseForSession(row.sessionId);
...
row.rawAnswer = (pr?.answer ?? "") as string;
row.rawLength = row.rawAnswer.length;
```

So `rawAnswer` ≡ gate-chosen body. ✅

### 5. Public response assembler (`assemblePublicResponse`)

`server/lib/runtime/output/public-response-assembler.ts` — full file (773 lines). Step 5 (line 600–607) attaches the truth-integrity ceiling — `applyTruthIntegrityCeiling(response, truthIntegrity)` — and `response.answer` is the gate's `body`.

### 6. Resolver (`resolveTerminalOutcome`)

`server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` — full file (993 lines). Substantive paths (lines 802–809) all do:

```ts
// ── 6b. Single body authority on substantive paths. ──────────────────
// Task #1168 — `gate.body` IS the body.
const publishedBody = gate.body;
```

…and pass `publishedBody` to `buildOutcome(...)` as `finalAnswer`, which lands in `terminalOutcome.finalAnswer`. ✅

### 7. Persist (`persistTerminalTruthAtomic`)

`server/storage.ts:3039–3197`. Step 2 (lines 3094–3127) is the critical "scoped synth-write rule":

```ts
const synthMode = payload.synthesizedOutputMode ?? "overwrite";
if (synthMode === "preserve_and_mark_stale") {
  await tx.update(sessions)
    .set({ synthesizedOutputStale: true })
    .where(eq(sessions.id, payload.sessionId));
} else {
  await tx.update(sessions).set({
    synthesizedOutput: payload.finalAnswer && payload.finalAnswer.length > 0
      ? payload.finalAnswer : null,
    synthesizedOutputStale: false,
  }).where(eq(sessions.id, payload.sessionId));
}
```

**`standardOutput` is never written by this method.** Per the comment at `storage.ts:2960`, the `standardOutput` column is written upstream by the synthesizer→storage chokepoint as the pre-gate baseline. Once the gate chooses, only `synthesized_output` is touched. The `standard_output` column therefore retains the baseline-mode body indefinitely.

Confirmed for 13848: `chosenSource=synth` → `synthesizedOutput=641 chars (gate-chosen)`, `standardOutput=3578 chars (pre-gate baseline)`, `synthesized_output_stale=false`.

### 8. View projector (`projectTerminalOutcomeForView`)

`server/lib/runtime/terminal-outcome/view-projector.ts` — full file (225 lines). Returns `publicResponse`, `publicationState`, `validationResult`, `publicOutcome`, `proof.hash`, etc., **but does not return or modify `standardOutput`**. The viewer route assembles the public payload's `standardOutput` field independently at `routes.ts:16624`, before the projector is consulted.

### 9. `derivePublicOutcomeForSession` + `public-outcome.ts`

`server/lib/runtime/output/derive-public-outcome.ts` (148 lines) and `shared/public-outcome.ts` (360 lines). Pure transforms over `terminalAssessment + finalAnswerBody + finalPublicAnswerSource + publicationState`. Do not reach into `standard_output`. Not implicated.

---

## The harness extraction (where the cosmetic mis-attribution lives)

`scripts/audit/persona-stress-test-2026-04-29-rerun.ts:518–531`:

```ts
const view = await apiRequest<Record<string, unknown>>(
  submissionJar,
  "GET",
  `/api/public/session/${row.sessionId}/view`,
);
if (view.status === 200 && view.json && typeof view.json === "object") {
  const v = view.json as Record<string, unknown>;
  const rendered =
    (typeof v["standardOutput"] === "string" && v["standardOutput"]) ||   // ← reads BASELINE field first
    (typeof v["protocolOutput"] === "string" && v["protocolOutput"]) ||    // ← falls back to canonical only when standardOutput is absent
    "";
  row.renderedAnswer = rendered as string;
  row.renderedLength = (rendered as string).length;
  ...
}
```

For every advisory/certified session in this run, `v.standardOutput` is non-empty (it is the pre-gate baseline column), so the fallback to `v.protocolOutput` never fires. `renderedAnswer` therefore equals `session.standardOutput`, not the gate-chosen body.

If the user's intent for `renderedAnswer` is "what the canonical primary answer panel renders," this extraction order should be reversed (or should read `v.publicResponse?.answer` directly). If the intent is "what the entire viewer page surfaces, including baseline panel," then the divergence isn't a measurement artifact — it's the real seam B.

---

## The viewer-payload contract (the seam B / P0-A surface)

The viewer endpoint emits **two body fields** to the public:

- `protocolOutput` — single-source-of-truth, gate-chosen body. ✅ correct.
- `standardOutput` — pre-gate baseline body, preserved unconditionally from `sessions.standard_output`.

The public UI consumes both. Search of `client/src/pages/public/session-view.tsx`:

| Line | Render | Content |
|---|---|---|
| 3242 | `effectiveData.protocolOutput` (when `status === "completed"`) | Primary answer panel — gate-chosen body |
| 3309 | `effectiveData.protocolOutput && briefData.mainParagraph` | Brief overlay — gate-chosen body |
| 3448–3456 | `protocolOutput && standardOutput` → `<ComparisonPanel baseline={standardOutput} protocol={protocolOutput} />` | Side-by-side compare panel |
| 3501–3519 | `!isWithheld && !canonicalShell && standardOutput` → `<PlainAIOutput text={standardOutput} testId="text-baseline-output" />` | Standalone baseline panel beneath primary |
| 3524–3539 | hardlocked-only fallback rendering of `standardOutput` | Hardlock fallback |
| 3141–3156 | withheld-but-LOW-confidence + `standardOutput` exists | Recovery surface |

For `publication_state = advisory` (this run's case), the page renders **both** the gate-chosen primary (line 3242) **and** the divergent baseline panel (lines 3448–3519). The baseline panel is intended as a comparison artifact, but the page does not visually demarcate "this is a baseline we considered and rejected" with the same prominence as the primary, so a casual reader can plausibly mistake it for a competing version of the answer.

That visible-on-the-page coexistence — gate body + a non-gate body — is the substantive symptom of P0-A. The truth-integrity gate's chosen body is correctly published at `protocolOutput`, but a different (gate-rejected) body is also surfaced at `standardOutput` with no contract enforcing they are the "same answer."

---

## Test coverage gap

`tests/contracts/public-response-endpoint.test.ts` (428 lines) — covers `buildPublicResponseForSession` (the gate path) but does not assert `viewerPayload.standardOutput === viewerPayload.protocolOutput` for substantive sessions, nor does it assert `viewerPayload.standardOutput === viewerPayload.publicResponse?.answer`.

`tests/contracts/public-output-leak.test.ts` (117 lines), `public-response-card-leak.test.ts` (225 lines), `public-endpoint-leak.test.ts` (225 lines) — all about field leakage to non-admin viewers, not about same-payload body coherence.

`tests/integration/baseline-quarantine-v2-bypass.test.ts` (covers `/view` for the baseline-missing case at lines 212–531) is the closest integration coverage of the viewer route, but it asserts `baselineMissing` advisory presence, not body coherence between `standardOutput` and `protocolOutput`.

**No existing test asserts the invariant**: "for a substantive (certified|advisory) session, the public viewer payload's primary body fields (`standardOutput`, `protocolOutput`, `publicResponse.answer`) all derive from the same gate-chosen body."

---

## Exact divergence line(s) (per request: identify, do not patch)

Two candidate "bug locations," depending on the chosen interpretation:

1. **Harness measurement** (cosmetic):
   `scripts/audit/persona-stress-test-2026-04-29-rerun.ts:526–528` — extraction prefers `standardOutput` over `protocolOutput`. Reversing the order makes the reported divergence vanish.

2. **Viewer payload contract** (substantive — recommended P0-A interpretation):
   `server/routes.ts:16624` — public payload unconditionally exposes `session.standardOutput` (pre-gate baseline) alongside `protocolOutput` (gate-chosen body). Combined with the absence of any storage-layer rule keeping `standard_output` ≤ gate-chosen body when the gate prefers synth (`server/storage.ts:3094–3127` writes `synthesized_output` only), the public payload by construction can carry two materially different bodies.

The downstream UI consequence lives at:
- `client/src/pages/public/session-view.tsx:3501–3519` — renders `standardOutput` as a standalone panel under the primary `protocolOutput` panel for advisory sessions, with no badge clarifying it is a comparison baseline rather than an alternate answer.

No code was changed.
