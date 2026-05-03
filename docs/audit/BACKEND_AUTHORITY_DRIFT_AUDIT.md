# Backend Authority Drift Audit (Task #1261, Stream B)

Generated: 2026-05-03T04:12:02.400Z

Read-only audit. No source/test/config/schema/script/fixture changes.

A duplicate copy of this report is tracked at `docs/audit/BACKEND_AUTHORITY_DRIFT_AUDIT.md` (the spec mandates the deliverable path `.local/audits/BACKEND_AUTHORITY_DRIFT_AUDIT.md`, but `.local/` is repo-ignored, so a tracked mirror is provided for review).

## Scope

Searched `server/`, `shared/`, `client/`, `scripts/`, `tests/` for the following symbols:

`finalPublicAnswer`, `finalPublicAnswerSource`, `publication_state`, `synthesizedOutput`, `standardOutput`, `provisional_baseline_fallback`, `withhold_message`, `TERMINAL_OUTCOME_V2`, `PUBLIC_RESPONSE_V2`.

## Classification rubric

Per the #1260 read/write authority contract and the #1257 V2 mirror-writer contract:

| Label | Meaning |
|---|---|
| **OK mirror** | V2 → V1 mirror writes; column writer + adaptive-intelligence mirror map; mirror-drift guards/alerts; column-as-input reads in V2 producers; canonical column reads inside decision logic; type/schema declarations; comments; quoted-string field-name labels; log-message text; object-literal keys constructing V2-producer return shapes; reads of local resolver-return objects (e.g. `resolved.finalPublicAnswer`). |
| **OK legacy fallback** | The canonical helper `shared/v2-output-authority.ts` (only) reading `ai.finalPublicAnswer*` as a fallback when the V2 envelope is absent. |
| **forbidden decision read** | A decision-logic file (`final-answer-resolver.ts`, `phase-controller.ts`, `finalization-gate.ts`, `terminal-authority.ts`) performs a direct property-access read of `<aiEnvelope>.finalPublicAnswer*` (where the receiver is an AI-envelope identifier such as `ai`, `sessionAI`, `aiData`, `_qgAi`, or `*.adaptiveIntelligence?.…`) instead of going through the canonical helper. |
| **forbidden writer** | A direct property-access write `<aiEnvelope>.finalPublicAnswer(?:Source)? = …` outside the sanctioned mirror writer chain (`persistTerminalOutcome` and `server/storage.ts`). |
| **needs migration** | A non-decision-logic surface (routes serializer, artifact builder, evolution hook, validation harness, client view) reads `<aiEnvelope>.finalPublicAnswer*` directly rather than via the canonical helper. |
| **test-only** | Test fixtures, parity tests, and QA/diagnostic scripts. |

Comments, type declarations, log strings, object-literal return-shape construction, and reads of local resolver-return variables are explicitly **not** counted as semantic reads/writes.

## Summary counts

| Classification | Count |
|---|---|
| OK mirror | 1200 |
| OK legacy fallback | 4 |
| forbidden decision read | 5 |
| forbidden writer | 0 |
| needs migration | 5 |
| test-only | 1686 |
| **TOTAL** | **2900** |

## Spotlight: every non-OK-mirror, non-test-only finding

| Symbol | File | Line | Class | Snippet |
|---|---|---:|---|---|
| `finalPublicAnswer` | `server/lib/runtime/finalization-gate.ts` | 186 | forbidden decision read | `const fpa = (ai.finalPublicAnswer as string \| null \| undefined) \|\| null;` |
| `finalPublicAnswerSource` | `server/lib/runtime/finalization-gate.ts` | 1644 | forbidden decision read | `const finalPublicAnswerSource = sessionAI.finalPublicAnswerSource as string \| undefined;` |
| `finalPublicAnswer` | `server/lib/runtime/finalization-gate.ts` | 1704 | forbidden decision read | `((sessionAI.finalPublicAnswer as string \| null \| undefined) ??` |
| `finalPublicAnswer` | `server/lib/runtime/phase-controller.ts` | 1433 | forbidden decision read | `const _qgFinalPublicAnswer = (_qgAi.finalPublicAnswer as string \| null \| undefined) \|\| "";` |
| `finalPublicAnswer` | `server/lib/runtime/terminal-authority.ts` | 201 | forbidden decision read | `const fpa = (ai.finalPublicAnswer as string \| null \| undefined) \|\| "";` |
| `finalPublicAnswer` | `client/src/pages/admin/ip-assessment.tsx` | 477 | needs migration | `(ai?.finalPublicAnswer as string) \|\|` |
| `finalPublicAnswer` | `server/lib/runtime/output/artifact-for-session.ts` | 92 | needs migration | `asString(ai.finalPublicAnswer) ??` |
| `finalPublicAnswer` | `server/lib/runtime/system-evolution-hook.ts` | 49 | needs migration | `(ai.finalPublicAnswer as string) \|\|` |
| `finalPublicAnswer` | `server/routes.ts` | 7187 | needs migration | `const existing = getAiField<string>(s.adaptiveIntelligence, "finalPublicAnswer");` |
| `finalPublicAnswer` | `server/routes.ts` | 7208 | needs migration | `const currentFpa = getAiField<string>(currentSession?.adaptiveIntelligence, "finalPublicAnswer");` |
| `finalPublicAnswer` | `shared/v2-output-authority.ts` | 86 | OK legacy fallback | `return asString((ai as V1MirrorShape).finalPublicAnswer);` |
| `finalPublicAnswerSource` | `shared/v2-output-authority.ts` | 103 | OK legacy fallback | `return asString((ai as V1MirrorShape).finalPublicAnswerSource);` |
| `finalPublicAnswer` | `shared/v2-output-authority.ts` | 135 | OK legacy fallback | `return asString((ai as V1MirrorShape).finalPublicAnswer) !== null;` |
| `finalPublicAnswer` | `shared/v2-output-authority.ts` | 166 | OK legacy fallback | `const v1Raw = ((ai as V1MirrorShape).finalPublicAnswer ?? null) as` |

## Findings (full)

### Symbol: `finalPublicAnswer`

#### `client/src/pages/admin/ip-assessment.tsx` (2: OK mirror=1, needs migration=1)

| Line | Classification | Snippet |
|---:|---|---|
| 472 | OK mirror | `// the canonical body; finalPublicAnswer survives only as a` |
| 477 | needs migration | `(ai?.finalPublicAnswer as string) \|\|` |

#### `scripts/dump-lodge-session.mjs` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 19 | test-only | `await fs.writeFile('${OUT}/final-public-answer.txt', sRow.adaptive_intelligence?.finalPublicAnswer \|\| "");` |
| 37 | test-only | `finalPublicAnswer: sRow.adaptive_intelligence?.finalPublicAnswer,` |
| 71 | test-only | `finalPublicAnswerLength: (sRow.adaptive_intelligence?.finalPublicAnswer \|\| "").length,` |

#### `scripts/qa/task1243-repro.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 134 | test-only | `finalPublicAnswer: typeof ai.finalPublicAnswer === "string" ? ai.finalPublicAnswer.slice(0, 200) : null,` |

#### `server/lib/runtime/adaptive-intelligence-guards.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 34 | OK mirror | `// persisted, the V1 mirror fields ('finalPublicAnswer',` |
| 64 | OK mirror | `["finalPublicAnswer", "finalAnswer"],` |

#### `server/lib/runtime/final-answer-resolver.ts` (11: OK mirror=11)

| Line | Classification | Snippet |
|---:|---|---|
| 5 | OK mirror | `// SOLE authority for finalPublicAnswer at delivery time, API serialization,` |
| 200 | OK mirror | `finalPublicAnswer: string;` |
| 721 | OK mirror | `finalPublicAnswer: body,` |
| 795 | OK mirror | `finalPublicAnswer: body,` |
| 942 | OK mirror | `finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,` |
| 999 | OK mirror | `finalPublicAnswer: wrapped,` |
| 1067 | OK mirror | `finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,` |
| 1110 | OK mirror | `finalPublicAnswer: text,` |
| 1489 | OK mirror | `finalPublicAnswer: rescueText,` |
| 1558 | OK mirror | `finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,` |
| 1593 | OK mirror | `finalPublicAnswer: result.finalPublicAnswer,` |

#### `server/lib/runtime/finalization-gate.ts` (2: forbidden decision read=2)

| Line | Classification | Snippet |
|---:|---|---|
| 186 | forbidden decision read | `const fpa = (ai.finalPublicAnswer as string \| null \| undefined) \|\| null;` |
| 1704 | forbidden decision read | `((sessionAI.finalPublicAnswer as string \| null \| undefined) ??` |

#### `server/lib/runtime/output/artifact-for-session.ts` (3: OK mirror=2, needs migration=1)

| Line | Classification | Snippet |
|---:|---|---|
| 83 | OK mirror | `// the canonical body; 'finalPublicAnswer' is a compatibility mirror and` |
| 86 | OK mirror | `// dev/test, logs P0 in production when ai.finalPublicAnswer disagrees` |
| 92 | needs migration | `asString(ai.finalPublicAnswer) ??` |

#### `server/lib/runtime/phase-controller.ts` (27: OK mirror=26, forbidden decision read=1)

| Line | Classification | Snippet |
|---:|---|---|
| 164 | OK mirror | `// Resolves exactly one finalPublicAnswer for all viewers (admin and non-admin).` |
| 270 | OK mirror | `finalPublicAnswer: string;` |
| 286 | OK mirror | `finalPublicAnswer: synth,` |
| 311 | OK mirror | `finalPublicAnswer: pdo,` |
| 323 | OK mirror | `finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,` |
| 925 | OK mirror | `// V2 owns deliveryState/finalPublicAnswer*/publicResponse; lifecycle fields still flow.` |
| 938 | OK mirror | `finalPublicAnswer: advisoryRendered,` |
| 1283 | OK mirror | `finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,` |
| 1431 | OK mirror | `// Real-column mapping: synthesizedOutput \|\| ai.finalPublicAnswer \|\| standardOutput.` |
| 1433 | forbidden decision read | `const _qgFinalPublicAnswer = (_qgAi.finalPublicAnswer as string \| null \| undefined) \|\| "";` |
| 3499 | OK mirror | `finalPublicAnswer: adesHardFailResolved.finalPublicAnswer,` |
| 3509 | OK mirror | `finalPublicAnswer: adesHardFailResolved.finalPublicAnswer,` |
| 4091 | OK mirror | `finalPublicAnswer: advisoryReleasePayload,` |
| 4098 | OK mirror | `finalPublicAnswer: crossPhaseHeldOutputMessage,` |
| 4139 | OK mirror | `// V2 owns deliveryState + finalPublicAnswer* + publication mirror.` |
| 4158 | OK mirror | `finalPublicAnswer: gateFailResolved.finalPublicAnswer,` |
| 4176 | OK mirror | `finalPublicAnswer: gateFailResolved.finalPublicAnswer,` |
| 4318 | OK mirror | `// TASK #614: Resolve the single canonical finalPublicAnswer at delivery time.` |
| 4443 | OK mirror | `const finalPublicAnswer = resolvedAnswer.finalPublicAnswer;` |
| 4448 | OK mirror | `console.log('[TASK613] Session ${sessionId}: finalPublicAnswer resolved — source=${finalPublicAnswerSource}, length=${finalPublicAnswer.length}');` |
| 4453 | OK mirror | `finalPublicAnswer,` |
| 4497 | OK mirror | `finalPublicAnswer,` |
| 4553 | OK mirror | `synthesizedOutput: finalPublicAnswer ?? null,` |
| 4819 | OK mirror | `hasDeliverable: (finalPublicAnswer && finalPublicAnswer.length > 0) \|\| (deliverySession?.synthesizedOutput?.length ?? 0) > 0,` |
| 4894 | OK mirror | `finalPublicAnswerExists: typeof finalPublicAnswer === "string" && finalPublicAnswer.length > 0,` |
| 4963 | OK mirror | `finalPublicAnswerLength: finalPublicAnswer.length,` |
| 5020 | OK mirror | `finalPublicAnswerExists: typeof finalPublicAnswer === "string" && finalPublicAnswer.length > 0,` |

#### `server/lib/runtime/session-delivery-tier.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 49 | OK mirror | `finalPublicAnswer: session.synthesizedOutput \|\| session.standardOutput \|\| null,` |

#### `server/lib/runtime/session-state-transitions.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 65 | OK mirror | `const fpa = (ai.finalPublicAnswer as string \| null \| undefined) \|\| null;` |

#### `server/lib/runtime/system-evolution-hook.ts` (3: OK mirror=2, needs migration=1)

| Line | Classification | Snippet |
|---:|---|---|
| 44 | OK mirror | `const finalPublicAnswer =` |
| 49 | needs migration | `(ai.finalPublicAnswer as string) \|\|` |
| 53 | OK mirror | `await runBenchmarkHarvest(sessionId, snapshot, routeType, input, finalPublicAnswer);` |

#### `server/lib/runtime/terminal-assessment-helpers.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 94 | OK mirror | `const finalPublicAnswer = pickString(` |
| 96 | OK mirror | `snap.finalPublicAnswer,` |
| 129 | OK mirror | `finalPublicAnswer,` |

#### `server/lib/runtime/terminal-authority.ts` (8: OK mirror=7, forbidden decision read=1)

| Line | Classification | Snippet |
|---:|---|---|
| 182 | OK mirror | `* Real columns: 'synthesizedOutput \|\| (adaptiveIntelligence.finalPublicAnswer) \|\| standardOutput'.` |
| 197 | OK mirror | `// "adaptiveIntelligence.finalPublicAnswer", "standardOutput") leaked` |
| 201 | forbidden decision read | `const fpa = (ai.finalPublicAnswer as string \| null \| undefined) \|\| "";` |
| 362 | OK mirror | `//    canonical answer to finalPublicAnswer so downstream surfaces (verify` |
| 370 | OK mirror | `finalPublicAnswer: newBody,` |
| 374 | OK mirror | `changedFields.push("adaptiveIntelligence.finalPublicAnswer");` |
| 471 | OK mirror | `finalPublicAnswer: newBody,` |
| 474 | OK mirror | `changedFields.push("adaptiveIntelligence.finalPublicAnswer");` |

#### `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 200 | OK mirror | `// Task #1255 §4 — compatibility mirror. The V1 'finalPublicAnswer'` |
| 203 | OK mirror | `// still consults 'ai.finalPublicAnswer' therefore reads a value` |
| 209 | OK mirror | `finalPublicAnswer: finalAnswer.length > 0 ? finalAnswer : null,` |
| 281 | OK mirror | `// mirror.finalPublicAnswer === mirror.terminalOutcome.finalAnswer.` |

#### `server/lib/runtime/terminal-truth-snapshot.ts` (8: OK mirror=8)

| Line | Classification | Snippet |
|---:|---|---|
| 52 | OK mirror | `/** 2. Does a finalPublicAnswer exist in DB? (DB write result — NOT in-memory presence) */` |
| 350 | OK mirror | `// Combo 1: finalPublicAnswer exists in DB but deliveryState says structural failure` |
| 570 | OK mirror | `/** Whether the finalPublicAnswer was successfully persisted. */` |
| 761 | OK mirror | `/** Whether the finalPublicAnswer was successfully persisted to DB. */` |
| 819 | OK mirror | `//    canonical body; finalPublicAnswer is a compatibility mirror.` |
| 821 | OK mirror | `const finalPublicAnswer =` |
| 823 | OK mirror | `(ai.finalPublicAnswer as string \| null \| undefined);` |
| 824 | OK mirror | `const finalPublicAnswerExistsFromDB = typeof finalPublicAnswer === "string" && finalPublicAnswer.length > 0;` |

#### `server/routes.ts` (16: OK mirror=14, needs migration=2)

| Line | Classification | Snippet |
|---:|---|---|
| 7172 | OK mirror | `// Idempotent: never overwrites sessions that already have finalPublicAnswer set.` |
| 7187 | needs migration | `const existing = getAiField<string>(s.adaptiveIntelligence, "finalPublicAnswer");` |
| 7208 | needs migration | `const currentFpa = getAiField<string>(currentSession?.adaptiveIntelligence, "finalPublicAnswer");` |
| 7228 | OK mirror | `finalPublicAnswer: resolved.finalPublicAnswer,` |
| 15623 | OK mirror | `// for sessions that predate finalPublicAnswer persistence).` |
| 15644 | OK mirror | `// Native: finalPublicAnswer was resolved at delivery time (all new sessions).` |
| 15651 | OK mirror | `// TASK #614: Compatibility resolver for legacy sessions that predate finalPublicAnswer.` |
| 15672 | OK mirror | `protocolOutput = sanitizeProtocolOutput(legacyResolved.finalPublicAnswer);` |
| 15901 | OK mirror | `finalPublicAnswer: protocolOutput,` |
| 16454 | OK mirror | `// protocolOutput must always equal adaptiveIntelligence.finalPublicAnswer for` |
| 16459 | OK mirror | `// for sessions that predate finalPublicAnswer persistence).` |
| 16516 | OK mirror | `viewFinalPublicAnswer = legacyViewResolved.finalPublicAnswer;` |
| 16899 | OK mirror | `// TASK #613: protocolOutput must always equal the canonical finalPublicAnswer.` |
| 17022 | OK mirror | `finalPublicAnswer: protocolOutput,` |
| 17552 | OK mirror | `//   1. native 'finalPublicAnswer' persisted on adaptiveIntelligence` |
| 17600 | OK mirror | `protocolOutput = legacyResolved.finalPublicAnswer \|\| null;` |

#### `shared/delivery-tier.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 42 | OK mirror | `finalPublicAnswer?: string \| null;` |
| 218 | OK mirror | `hasUsableAnswerText(input.finalPublicAnswer)` |

#### `shared/v2-output-authority.ts` (9: OK mirror=6, OK legacy fallback=3)

| Line | Classification | Snippet |
|---:|---|---|
| 7 | OK mirror | `// 'ai.finalPublicAnswer' / 'ai.finalPublicAnswerSource' directly.` |
| 12 | OK mirror | `//   source of truth. The V1 fields ('finalPublicAnswer',` |
| 57 | OK mirror | `finalPublicAnswer?: CompatibilityMirrorOnly<string \| null \| undefined>;` |
| 71 | OK mirror | `* otherwise falls back to the V1 mirror 'finalPublicAnswer' for` |
| 86 | OK legacy fallback | `return asString((ai as V1MirrorShape).finalPublicAnswer);` |
| 135 | OK legacy fallback | `return asString((ai as V1MirrorShape).finalPublicAnswer) !== null;` |
| 141 | OK mirror | `* not null-tolerant — a legacy writer that nulls 'finalPublicAnswer'` |
| 166 | OK legacy fallback | `const v1Raw = ((ai as V1MirrorShape).finalPublicAnswer ?? null) as` |
| 184 | OK mirror | `'V2.finalAnswer ${v2Tag} V1.finalPublicAnswer ${v1Tag}${divergenceTag}';` |

#### `tests/unit/canonical-final-answer.test.ts` (29: test-only=29)

| Line | Classification | Snippet |
|---:|---|---|
| 162 | test-only | `expect(result.finalPublicAnswer).toBe(VALID_CANONICAL_SHELL.trim());` |
| 165 | test-only | `test("returned finalPublicAnswer from canonical shell equals synthesizedOutput content exactly", () => {` |
| 170 | test-only | `expect(result.finalPublicAnswer).toContain("<!-- BLOCK_CORE_READ -->");` |
| 171 | test-only | `expect(result.finalPublicAnswer).toContain("<!-- /BLOCK_DEEP_VIEW -->");` |
| 200 | test-only | `expect(result.finalPublicAnswer).toBe(VALID_LOCKED_DECISION_OUTPUT.trim());` |
| 244 | test-only | `expect(result.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 267 | test-only | `test("returns the same finalPublicAnswer and source regardless of which role calls it", () => {` |
| 276 | test-only | `expect(resultForAdmin.finalPublicAnswer).toBe(resultForUser.finalPublicAnswer);` |
| 289 | test-only | `expect(result1.finalPublicAnswer).toBe(result2.finalPublicAnswer);` |
| 296 | test-only | `expect(result1.finalPublicAnswer).toBe(result2.finalPublicAnswer);` |
| 297 | test-only | `expect(result1.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 304 | test-only | `// The legacy resolver in routes.ts (for sessions without finalPublicAnswer)` |
| 312 | test-only | `expect(legacyResult.finalPublicAnswer).toBe(deliveryTimeResult.finalPublicAnswer);` |
| 321 | test-only | `expect(legacyResult.finalPublicAnswer).toBe(deliveryTimeResult.finalPublicAnswer);` |
| 336 | test-only | `? result.finalPublicAnswer` |
| 347 | test-only | `? result.finalPublicAnswer` |
| 484 | test-only | `const nativeFinalAnswer = typeof aiData.finalPublicAnswer === "string" && (aiData.finalPublicAnswer as string).length > 0` |
| 485 | test-only | `? (aiData.finalPublicAnswer as string)` |
| 502 | test-only | `protocolOutput: resolved.finalPublicAnswer,` |
| 507 | test-only | `test("admin and non-admin get byte-for-byte equal protocolOutput for a native finalPublicAnswer session", () => {` |
| 511 | test-only | `finalPublicAnswer: VALID_CANONICAL_SHELL,` |
| 524 | test-only | `test("admin and non-admin get byte-for-byte equal protocolOutput for a legacy session (no finalPublicAnswer)", () => {` |
| 545 | test-only | `finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,` |
| 592 | test-only | `expect(routesSrc).not.toContain("aiData.finalPublicAnswer.length > 30");` |
| 593 | test-only | `expect(routesSrc).not.toContain("finalPublicAnswer.length > 30");` |
| 671 | test-only | `test("delivery gate failure handler persists finalPublicAnswer = PLAIN_LANGUAGE_WITHHOLD_MESSAGE", () => {` |
| 675 | test-only | `expect(gateFailSection).toContain("finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE");` |
| 684 | test-only | `test("ADES hard-fail branch persists finalPublicAnswer at block time (not only on gate pass)", () => {` |
| 688 | test-only | `expect(adesSection).toContain("finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE");` |

#### `tests/unit/decision-recovery-wiring.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 98 | test-only | `expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 103 | test-only | `const body = result.finalPublicAnswer;` |
| 286 | test-only | `expect(result.finalPublicAnswer).not.toMatch(/^PROVISIONAL/i);` |
| 301 | test-only | `expect(result.finalPublicAnswer).toMatch(/Bottom line/i);` |
| 460 | test-only | `expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 470 | test-only | `expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |

#### `tests/unit/delivery-tier.test.ts` (15: test-only=15)

| Line | Classification | Snippet |
|---:|---|---|
| 46 | test-only | `finalPublicAnswer: longAnswer,` |
| 53 | test-only | `finalPublicAnswer: longAnswer,` |
| 60 | test-only | `finalPublicAnswer: longAnswer,` |
| 69 | test-only | `finalPublicAnswer: longAnswer,` |
| 78 | test-only | `finalPublicAnswer: longAnswer,` |
| 86 | test-only | `finalPublicAnswer: null,` |
| 124 | test-only | `finalPublicAnswer: longAnswer,` |
| 137 | test-only | `finalPublicAnswer: longAnswer,` |
| 150 | test-only | `finalPublicAnswer: longAnswer,` |
| 164 | test-only | `finalPublicAnswer: longAnswer,` |
| 176 | test-only | `finalPublicAnswer: longAnswer,` |
| 189 | test-only | `finalPublicAnswer: longAnswer,` |
| 204 | test-only | `finalPublicAnswer: conciseAnswer,` |
| 216 | test-only | `finalPublicAnswer: "Output cannot be delivered — enforcement failure.",` |
| 229 | test-only | `finalPublicAnswer: null,` |

#### `tests/unit/interpretive-synthesis-pipeline-contract.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 569 | test-only | `expect(resolved.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 614 | test-only | `expect(resolved.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 646 | test-only | `expect(resolved.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 742 | test-only | `&& resolved.finalPublicAnswer !== PLAIN_LANGUAGE_WITHHOLD_MESSAGE` |

#### `tests/unit/provisional-baseline-fallback.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 24 | test-only | `expect(result.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 119 | test-only | `expect(result.finalPublicAnswer).toContain("Provisional — Not Certified");` |
| 120 | test-only | `expect(result.finalPublicAnswer).toContain("MEMORANDUM");` |

#### `tests/unit/publish-matrix-rule-3-and-5.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 148 | test-only | `expect(r.source).not.toBe("adaptiveIntelligence.finalPublicAnswer");` |
| 152 | test-only | `it("selectCanonicalBody emits a Rule #3-allowlisted canonical source for ai.finalPublicAnswer fallback", () => {` |
| 156 | test-only | `adaptiveIntelligence: { finalPublicAnswer: "y".repeat(50) },` |
| 247 | test-only | `expect(result.finalPublicAnswer ?? "").not.toContain("BASELINE:");` |
| 292 | test-only | `expect(result.finalPublicAnswer ?? "").not.toContain("BASELINE:");` |
| 550 | test-only | `expect(r.finalPublicAnswer ?? "").not.toContain("BASELINE:");` |

#### `tests/unit/synthesis-normalization-resolver.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 89 | test-only | `expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 90 | test-only | `expect(result.finalPublicAnswer).toContain("<!-- BLOCK_CORE_READ -->");` |
| 91 | test-only | `expect(result.finalPublicAnswer).toContain("vendor A");` |
| 93 | test-only | `expect(result.finalPublicAnswer).toMatch(/0\.25\|25%/);` |
| 108 | test-only | `expect(result.finalPublicAnswer).toContain("Ship the v2 redesign on Tuesday");` |
| 123 | test-only | `expect(result.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |

#### `tests/unit/terminal-assessment-helpers.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 21 | test-only | `finalPublicAnswer: longBody,` |
| 37 | test-only | `finalPublicAnswer: longBody,` |

#### `tests/unit/terminal-authority.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 103 | test-only | `it("falls back to ai.finalPublicAnswer", () => {` |
| 107 | test-only | `adaptiveIntelligence: { finalPublicAnswer: "the canonical answer body" },` |
| 130 | test-only | `adaptiveIntelligence: { finalPublicAnswer: "actually long enough body" },` |

#### `tests/unit/v1-mirror-legacy-writer-guard.test.ts` (13: test-only=13)

| Line | Classification | Snippet |
|---:|---|---|
| 6 | test-only | `// ('finalPublicAnswer', 'finalPublicAnswerSource') once a V2 outcome` |
| 25 | test-only | `{ finalPublicAnswer: "anything", finalPublicAnswerSource: "synth" },` |
| 41 | test-only | `{ finalPublicAnswer: V2_ENV.finalAnswer },` |
| 45 | test-only | `field: "finalPublicAnswer",` |
| 60 | test-only | `it("rejects a divergent finalPublicAnswer write after V2 is persisted", () => {` |
| 63 | test-only | `{ finalPublicAnswer: "Different body that disagrees with V2" },` |
| 67 | test-only | `field: "finalPublicAnswer",` |
| 89 | test-only | `{ finalPublicAnswer: null },` |
| 93 | test-only | `field: "finalPublicAnswer",` |
| 102 | test-only | `{ finalPublicAnswer: "Stale body that should never overwrite null V2" },` |
| 106 | test-only | `field: "finalPublicAnswer",` |
| 115 | test-only | `{ finalPublicAnswer: null },` |
| 119 | test-only | `field: "finalPublicAnswer",` |

#### `tests/unit/v1-v2-writer-parity.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 6 | test-only | `// ('finalPublicAnswer', 'finalPublicAnswerSource') must be a byte-identical` |
| 15 | test-only | `//   1.  mirror.finalPublicAnswer === terminalOutcome.finalAnswer` |
| 115 | test-only | `// Invariant 1 — finalPublicAnswer mirror parity.` |
| 116 | test-only | `expect(cap.mirror.finalPublicAnswer).toBe(v2.finalAnswer);` |
| 152 | test-only | `expect(cap.mirror.finalPublicAnswer).toBe(v2.finalAnswer);` |
| 175 | test-only | `expect(cap.mirror.finalPublicAnswer).toBe(v2.finalAnswer);` |

#### `tests/unit/v2-output-authority.test.ts` (11: test-only=11)

| Line | Classification | Snippet |
|---:|---|---|
| 46 | test-only | `finalPublicAnswer: V2_BODY,` |
| 58 | test-only | `finalPublicAnswer: V1_LEGACY_BODY,` |
| 85 | test-only | `finalPublicAnswer: V1_LEGACY_BODY,` |
| 97 | test-only | `finalPublicAnswer: V2_BODY,` |
| 104 | test-only | `const ai = { finalPublicAnswer: V1_LEGACY_BODY };` |
| 111 | test-only | `finalPublicAnswer: null,` |
| 119 | test-only | `finalPublicAnswer: "DIFFERENT BODY (legacy writer leaked)",` |
| 128 | test-only | `// cleared 'finalPublicAnswer'. Strict parity must catch this — a` |
| 134 | test-only | `finalPublicAnswer: null,` |
| 144 | test-only | `finalPublicAnswer: "stale body from legacy writer",` |
| 159 | test-only | `finalPublicAnswer: null,` |

#### `tests/unit/verified-phase-rescue-rung.test.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 71 | test-only | `expect(result.finalPublicAnswer).toContain("vendor A");` |
| 73 | test-only | `expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 119 | test-only | `expect(result.finalPublicAnswer ?? "").not.toContain(` |
| 150 | test-only | `expect(result.finalPublicAnswer ?? "").not.toContain(` |
| 206 | test-only | `expect(result.finalPublicAnswer ?? "").not.toContain("vendor A");` |

### Symbol: `finalPublicAnswerSource`

#### `client/src/pages/public/session-view.tsx` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 135 | OK mirror | `finalPublicAnswerSource?: "canonical_synthesized_output" \| "validated_public_decision_output" \| "withhold_message" \| "verified_phase_output" \| null;` |
| 2858 | OK mirror | `\|\| effectiveData.finalPublicAnswerSource === "withhold_message");` |

#### `scripts/benchmarks/run-suite.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 576 | test-only | `?? statusBody?.finalPublicAnswerSource` |

#### `scripts/benchmarks/types.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 166 | test-only | `*   source_answer_type           ← /api/public/status .sourceAnswerType / .finalPublicAnswerSource (when present)` |

#### `scripts/dump-lodge-session.mjs` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 38 | test-only | `finalPublicAnswerSource: sRow.adaptive_intelligence?.finalPublicAnswerSource,` |
| 72 | test-only | `finalPublicAnswerSource: sRow.adaptive_intelligence?.finalPublicAnswerSource,` |

#### `scripts/poll-lodge-session.mjs` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 52 | test-only | `console.log('[poll] [${t}s] ${sig} delivery=${view.deliveryState} src=${view.finalPublicAnswerSource\|\|"-"}');` |
| 111 | test-only | `finalPublicAnswerSource: view.finalPublicAnswerSource,` |

#### `scripts/qa/_lib.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 170 | test-only | `finalPublicAnswerSource?: string \| null;` |

#### `scripts/qa/build-single-prompt-pdf.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 102 | test-only | `finalPublicAnswerSource: tel.finalPublicAnswerSource,` |

#### `scripts/qa/build-task1226-combined-pdf.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 188 | test-only | `const finalAnswerSource = readString(v, "finalPublicAnswerSource");` |

#### `scripts/qa/capture-batch.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 170 | test-only | `finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,` |

#### `scripts/qa/capture-by-session.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 115 | test-only | `finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,` |

#### `scripts/qa/diagnose-task1223-withholds.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 244 | test-only | `finalPublicAnswerSource?: string \| null;` |
| 374 | test-only | `finalPublicAnswerSource: pickString(v?.finalPublicAnswerSource),` |

#### `scripts/qa/inspect.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 45 | test-only | `console.log("ai.finalPublicAnswerSource:", ai.finalPublicAnswerSource ?? ai.finalAnswerSource);` |

#### `scripts/qa/run-final-live-production-validation.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 219 | test-only | `out.finalPublicAnswerSource = viewerJson.finalPublicAnswerSource ?? null;` |

#### `scripts/qa/run-final-live-qa-parallel.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 150 | test-only | `finalPublicAnswerSource: string \| null;` |
| 173 | test-only | `finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,` |
| 251 | test-only | `finalPublicAnswerSource: dbRow?.finalPublicAnswerSource ?? null,` |

#### `scripts/qa/run-final-live-qa.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 248 | test-only | `finalPublicAnswerSource: string \| null;` |
| 274 | test-only | `finalPublicAnswerSource: ai.finalPublicAnswerSource ?? ai.finalAnswerSource ?? null,` |
| 296 | test-only | `finalPublicAnswerSource: string \| null;` |
| 383 | test-only | `finalPublicAnswerSource: dbRow?.finalPublicAnswerSource ?? null,` |
| 411 | test-only | `finalPublicAnswerSource: (captureOut.finalPublicAnswerSource as string \| undefined) ?? null,` |

#### `scripts/qa/run-publish-matrix.ts` (18: test-only=18)

| Line | Classification | Snippet |
|---:|---|---|
| 15 | test-only | `*   verified_phase_output_rescue_used \| finalPublicAnswerSource \|` |
| 25 | test-only | `*   3. Every published row's finalPublicAnswerSource is one of:` |
| 368 | test-only | `finalPublicAnswerSource: string \| null;` |
| 478 | test-only | `//     'publicationReasonCode', 'finalPublicAnswerSource',` |
| 513 | test-only | `const finalPublicAnswerSource =` |
| 514 | test-only | `pickString(aaTerminal, "finalPublicAnswerSource") ??` |
| 516 | test-only | `pickString(aaTelemetry, "finalPublicAnswerSource") ??` |
| 517 | test-only | `pickString(aa, "finalPublicAnswerSource") ??` |
| 518 | test-only | `pickString(ac, "finalPublicAnswerSource");` |
| 519 | test-only | `const verifiedPhaseRescueUsed = finalPublicAnswerSource === "verified_phase_output";` |
| 590 | test-only | `finalPublicAnswerSource,` |
| 705 | test-only | `const src = r.finalPublicAnswerSource;` |
| 710 | test-only | `rule: "3. Every published row's finalPublicAnswerSource is on the allowlist",` |
| 714 | test-only | `: 'violating rows: ${r3Violations.map(r => '#${r.idx}=${r.finalPublicAnswerSource ?? "<null>"}').join(", ")}',` |
| 763 | test-only | `//   finalPublicAnswerSource \| publicationState \| publicationReasonCode \|` |
| 777 | test-only | `"\| lockedRouteFamily \| synthesizedOutput.length \| verified_phase_output_rescue_used \| finalPublicAnswerSource \| publicationState \| publicationReasonCode \| sy...` |
| 784 | test-only | `r.finalPublicAnswerSource ?? "-",` |
| 872 | test-only | `console.log('[capture] #${rec.idx} sid=${rec.sessionId} src=${rec.derived.finalPublicAnswerSource} ps=${rec.derived.publicationState} rsn=${rec.derived.publi...` |

#### `scripts/qa/task1228-admin-retry.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 124 | test-only | `out.finalPublicAnswerSource = viewerJson.finalPublicAnswerSource ?? null;` |

#### `scripts/qa/task1243-repro.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 133 | test-only | `finalPublicAnswerSource: ai.finalPublicAnswerSource,` |

#### `scripts/run-lodge-deal-review.mjs` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 194 | test-only | `finalPublicAnswerSource: view.finalPublicAnswerSource,` |

#### `scripts/save-lodge-artifacts.mjs` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 95 | test-only | `finalPublicAnswerSource: view.finalPublicAnswerSource,` |

#### `scripts/validate-task-1018.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 266 | test-only | `finalPublicAnswerSource: c.expect.outputStatus === "withheld" ? "withhold_message" : null,` |

#### `server/lib/admin-access-control/public-serializers.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 76 | OK mirror | `"finalPublicAnswerSource",` |
| 208 | OK mirror | `"finalPublicAnswerSource",` |

#### `server/lib/runtime/adaptive-intelligence-guards.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 35 | OK mirror | `// 'finalPublicAnswerSource') are owned exclusively by` |
| 65 | OK mirror | `["finalPublicAnswerSource", "sourceAnswerType"],` |

#### `server/lib/runtime/final-answer-resolver.ts` (13: OK mirror=13)

| Line | Classification | Snippet |
|---:|---|---|
| 201 | OK mirror | `finalPublicAnswerSource: FinalPublicAnswerSource;` |
| 234 | OK mirror | `* with 'finalPublicAnswerSource' / 'finalPublicAnswerResolverReasons'` |
| 457 | OK mirror | `// finalPublicAnswerSource === "advisory_recovery" rather than parsing the` |
| 722 | OK mirror | `finalPublicAnswerSource: "advisory_recovery",` |
| 796 | OK mirror | `finalPublicAnswerSource: "advisory_recovery",` |
| 902 | OK mirror | `//   • finalPublicAnswerSource = "withhold_message" (canonical label)` |
| 943 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 1000 | OK mirror | `finalPublicAnswerSource: "provisional_baseline_fallback",` |
| 1068 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 1111 | OK mirror | `finalPublicAnswerSource: source,` |
| 1490 | OK mirror | `finalPublicAnswerSource: "provisional_baseline_fallback",` |
| 1559 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 1592 | OK mirror | `finalPublicAnswerSource: result.finalPublicAnswerSource,` |

#### `server/lib/runtime/finalization-gate.ts` (5: OK mirror=4, forbidden decision read=1)

| Line | Classification | Snippet |
|---:|---|---|
| 1640 | OK mirror | `// Task #614: finalPublicAnswerSource === "withhold_message" is authoritative.` |
| 1644 | forbidden decision read | `const finalPublicAnswerSource = sessionAI.finalPublicAnswerSource as string \| undefined;` |
| 1645 | OK mirror | `const resolverForcedWithhold = finalPublicAnswerSource === "withhold_message";` |
| 1741 | OK mirror | `// Task #614: If the v2 resolver set finalPublicAnswerSource = "withhold_message", that is` |
| 1746 | OK mirror | `'[FINALIZATION-GATE][TASK614] Session ${sessionId}: Resolver finalPublicAnswerSource=withhold_message ' +` |

#### `server/lib/runtime/output/canonical-publication-decision.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 42 | OK mirror | `/** finalPublicAnswerSource label from the resolved-answer record. */` |
| 43 | OK mirror | `finalPublicAnswerSource: string \| null \| undefined;` |
| 319 | OK mirror | `inputs.finalPublicAnswerSource === "advisory_recovery";` |
| 331 | OK mirror | `inputs.finalPublicAnswerSource === "verified_phase_output";` |

#### `server/lib/runtime/output/derive-public-outcome.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 25 | OK mirror | `finalPublicAnswerSource: string \| null;` |
| 75 | OK mirror | `args.finalPublicAnswerSource === "synthesized_output" \|\|` |
| 76 | OK mirror | `args.finalPublicAnswerSource === "canonical_synthesized_output";` |
| 116 | OK mirror | `finalPublicAnswerSource: args.finalPublicAnswerSource,` |
| 146 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |

#### `server/lib/runtime/phase-controller.ts` (26: OK mirror=26)

| Line | Classification | Snippet |
|---:|---|---|
| 271 | OK mirror | `finalPublicAnswerSource: FinalPublicAnswerSource;` |
| 287 | OK mirror | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 312 | OK mirror | `finalPublicAnswerSource: "validated_public_decision_output",` |
| 324 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 939 | OK mirror | `finalPublicAnswerSource: "advisory_recovery",` |
| 1196 | OK mirror | `finalPublicAnswerSource: "advisory_recovery",` |
| 1284 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 3500 | OK mirror | `finalPublicAnswerSource: adesHardFailResolved.finalPublicAnswerSource,` |
| 3510 | OK mirror | `finalPublicAnswerSource: adesHardFailResolved.finalPublicAnswerSource,` |
| 4092 | OK mirror | `finalPublicAnswerSource: gateFailAdvisorySource,` |
| 4099 | OK mirror | `finalPublicAnswerSource: "cross_phase_referee_held_output" satisfies FinalPublicAnswerSource,` |
| 4159 | OK mirror | `finalPublicAnswerSource: gateFailResolved.finalPublicAnswerSource,` |
| 4177 | OK mirror | `finalPublicAnswerSource: gateFailResolved.finalPublicAnswerSource,` |
| 4444 | OK mirror | `const finalPublicAnswerSource = resolvedAnswer.finalPublicAnswerSource;` |
| 4448 | OK mirror | `console.log('[TASK613] Session ${sessionId}: finalPublicAnswer resolved — source=${finalPublicAnswerSource}, length=${finalPublicAnswer.length}');` |
| 4454 | OK mirror | `finalPublicAnswerSource,` |
| 4485 | OK mirror | `const advisoryRecoveryDelivered = resolvedAnswer.finalPublicAnswerSource === "advisory_recovery";` |
| 4498 | OK mirror | `finalPublicAnswerSource,` |
| 4554 | OK mirror | `finalPublicAnswerSource: resolvedAnswer.finalPublicAnswerSource,` |
| 4813 | OK mirror | `\|\| resolvedAnswer.finalPublicAnswerSource === "withhold_message")` |
| 4893 | OK mirror | `deliveryState: finalPublicAnswerSource === "withhold_message" ? "withheld" : "delivered",` |
| 4895 | OK mirror | `finalPublicAnswerSource: finalPublicAnswerSource ?? null,` |
| 4962 | OK mirror | `finalPublicAnswerSource,` |
| 4974 | OK mirror | `const terminalType = finalPublicAnswerSource === "withhold_message"` |
| 4978 | OK mirror | `meta: { finalPublicAnswerSource, deliveredAt },` |
| 5019 | OK mirror | `finalPublicAnswerSource: finalPublicAnswerSource ?? null,` |

#### `server/lib/runtime/publication-state.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 59 | OK mirror | `/** True when 'finalPublicAnswerSource === "advisory_recovery"' (Task #995).` |
| 65 | OK mirror | `*  deliver (or did deliver) the body via 'finalPublicAnswerSource ===` |

#### `server/lib/runtime/session-delivery-tier.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 48 | OK mirror | `finalPublicAnswerSource: (ai.finalPublicAnswerSource as string \| null) ?? null,` |

#### `server/lib/runtime/session-replay-engine.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 118 | OK mirror | `finalPublicAnswerSource: (originalSnapshot.finalPublicAnswerSource as string \| null) ?? null,` |

#### `server/lib/runtime/terminal-assessment-helpers.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 89 | OK mirror | `const finalPublicAnswerSource = pickString(` |
| 91 | OK mirror | `snap.finalPublicAnswerSource,` |
| 103 | OK mirror | `finalPublicAnswerSource === "withhold_message"` |
| 122 | OK mirror | `finalPublicAnswerSource === "withhold_message"` |
| 128 | OK mirror | `finalPublicAnswerSource,` |

#### `server/lib/runtime/terminal-authority.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 187 | OK mirror | `// Task #1250 (PUBLISH_MATRIX rule #3 — finalPublicAnswerSource leak):` |
| 189 | OK mirror | `// 'adaptiveIntelligence.finalPublicAnswerSource', which is the same` |
| 371 | OK mirror | `finalPublicAnswerSource: bodySource,` |
| 472 | OK mirror | `finalPublicAnswerSource: bodySource,` |

#### `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 199 | OK mirror | `finalPublicAnswerSource: outcome.sourceAnswerType,` |

#### `server/lib/runtime/terminal-truth-snapshot.ts` (19: OK mirror=19)

| Line | Classification | Snippet |
|---:|---|---|
| 81 | OK mirror | `finalPublicAnswerSource: string \| null;` |
| 288 | OK mirror | `field === "finalPublicAnswerSource" \|\|` |
| 447 | OK mirror | `finalPublicAnswerSource: string \| null;` |
| 461 | OK mirror | `finalPublicAnswerSource,` |
| 492 | OK mirror | `if (deliveryState === "withheld" \|\| finalPublicAnswerSource === "withhold_message") {` |
| 573 | OK mirror | `finalPublicAnswerSource: string \| null;` |
| 620 | OK mirror | `finalPublicAnswerSource,` |
| 635 | OK mirror | `const isFallbackDelivered = finalPublicAnswerSource === "withhold_message";` |
| 656 | OK mirror | `finalPublicAnswerSource,` |
| 707 | OK mirror | `finalPublicAnswerSource,` |
| 764 | OK mirror | `finalPublicAnswerSource?: string \| null;` |
| 916 | OK mirror | `const finalPublicAnswerSource =` |
| 917 | OK mirror | `"finalPublicAnswerSource" in seed` |
| 918 | OK mirror | `? (seed.finalPublicAnswerSource ?? null)` |
| 919 | OK mirror | `: ((ai.finalPublicAnswerSource as string) \|\| null);` |
| 920 | OK mirror | `const isFallbackDelivered = finalPublicAnswerSource === "withhold_message";` |
| 976 | OK mirror | `finalPublicAnswerSource,` |
| 1064 | OK mirror | `finalPublicAnswerSource,` |
| 1105 | OK mirror | `finalPublicAnswerSource: null,` |

#### `server/lib/validation/campaign-runner.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 378 | OK mirror | `const publicAnswerSource = typeof sessionRecord.finalPublicAnswerSource === "string" ? sessionRecord.finalPublicAnswerSource as string : null;` |
| 545 | OK mirror | `typeof view.body.finalPublicAnswerSource === "string"` |
| 546 | OK mirror | `? (view.body.finalPublicAnswerSource as string)` |

#### `server/routes.ts` (10: OK mirror=10)

| Line | Classification | Snippet |
|---:|---|---|
| 7229 | OK mirror | `finalPublicAnswerSource: resolved.finalPublicAnswerSource,` |
| 7234 | OK mirror | `if (resolved.finalPublicAnswerSource === "withhold_message") {` |
| 15668 | OK mirror | `resolvedFinalPublicAnswerSource = legacyResolved.finalPublicAnswerSource;` |
| 15881 | OK mirror | `finalPublicAnswerSource: resolvedFinalPublicAnswerSource,` |
| 15900 | OK mirror | `finalPublicAnswerSource: resolvedFinalPublicAnswerSource,` |
| 16517 | OK mirror | `resolvedFinalPublicAnswerSource = legacyViewResolved.finalPublicAnswerSource;` |
| 16922 | OK mirror | `// "certified" → "delivered"; force "withheld" when finalPublicAnswerSource === "withhold_message"` |
| 16949 | OK mirror | `finalPublicAnswerSource: resolvedFinalPublicAnswerSource,` |
| 17021 | OK mirror | `finalPublicAnswerSource: resolvedFinalPublicAnswerSource,` |
| 17119 | OK mirror | `finalPublicAnswerSource: resolvedFinalPublicAnswerSource ?? null,` |

#### `shared/delivery-tier.ts` (8: OK mirror=8)

| Line | Classification | Snippet |
|---:|---|---|
| 40 | OK mirror | `finalPublicAnswerSource?: string \| null;` |
| 225 | OK mirror | `// is "delivered" and finalPublicAnswerSource is the synthesis/baseline` |
| 232 | OK mirror | `(input.finalPublicAnswerSource === "synthesized_output" \|\|` |
| 233 | OK mirror | `input.finalPublicAnswerSource === "provisional_baseline_fallback" \|\|` |
| 234 | OK mirror | `input.finalPublicAnswerSource === "standard_output");` |
| 255 | OK mirror | `if (input.finalPublicAnswerSource === "provisional_baseline_fallback") return false;` |
| 259 | OK mirror | `if (input.finalPublicAnswerSource === "advisory_recovery") return false;` |
| 315 | OK mirror | `input.finalPublicAnswerSource === "provisional_baseline_fallback"` |

#### `shared/public-outcome.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 114 | OK mirror | `finalPublicAnswerSource?: string \| null;` |
| 139 | OK mirror | `if (input.finalPublicAnswerSource === "withhold_message") return false;` |

#### `shared/v2-output-authority.ts` (4: OK mirror=3, OK legacy fallback=1)

| Line | Classification | Snippet |
|---:|---|---|
| 7 | OK mirror | `// 'ai.finalPublicAnswer' / 'ai.finalPublicAnswerSource' directly.` |
| 13 | OK mirror | `//   'finalPublicAnswerSource') are read-only compatibility mirrors of` |
| 58 | OK mirror | `finalPublicAnswerSource?: CompatibilityMirrorOnly<string \| null \| undefined>;` |
| 103 | OK legacy fallback | `return asString((ai as V1MirrorShape).finalPublicAnswerSource);` |

#### `tests/contracts/public-outcome-cross-surface.test.ts` (10: test-only=10)

| Line | Classification | Snippet |
|---:|---|---|
| 80 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 90 | test-only | `finalPublicAnswerSource: "synthesized_output",` |
| 102 | test-only | `finalPublicAnswerSource: "synthesized_output",` |
| 118 | test-only | `finalPublicAnswerSource: "synthesized_output",` |
| 131 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 212 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 310 | test-only | `finalPublicAnswerSource?: string \| null;` |
| 319 | test-only | `\|\| payload.finalPublicAnswerSource === "withhold_message");` |
| 335 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 345 | test-only | `finalPublicAnswerSource: "withhold_message", // adversarial` |

#### `tests/integration/finalize-advisory-recovery.test.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 35 | test-only | `*   (a) finalPublicAnswerSource === "advisory_recovery"` |
| 172 | test-only | `// (a) finalPublicAnswerSource is the canonical advisory_recovery source.` |
| 173 | test-only | `expect(ai.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 295 | test-only | `expect(ai.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 394 | test-only | `expect(ai.finalPublicAnswerSource).toBe("advisory_recovery");` |

#### `tests/integration/runtime-attribution-flag-parity.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 23 | test-only | `//       • advisory wiring     → 'adaptiveIntelligence.finalPublicAnswerSource',` |
| 178 | test-only | `finalPublicAnswerSource: unknown;` |
| 216 | test-only | `finalPublicAnswerSource: ai.finalPublicAnswerSource ?? null,` |
| 262 | test-only | `expect(on.finalPublicAnswerSource).toBe(off.finalPublicAnswerSource);` |

#### `tests/system-evolution-validation.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 245 | test-only | `finalPublicAnswerSource: string \| null;` |
| 296 | test-only | `finalPublicAnswerSource: null,` |
| 323 | test-only | `result.finalPublicAnswerSource = snapshotData.finalPublicAnswerSource ?? null;` |

#### `tests/unit/advisory-recovery-vs-contradiction.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 489 | test-only | `expect(result.finalPublicAnswerSource).toBe("advisory_recovery");` |

#### `tests/unit/canonical-final-answer.test.ts` (36: test-only=36)

| Line | Classification | Snippet |
|---:|---|---|
| 10 | test-only | `* 6. finalPublicAnswerSource is deterministic regardless of caller role` |
| 161 | test-only | `expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");` |
| 180 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("canonical_synthesized_output");` |
| 189 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("canonical_synthesized_output");` |
| 199 | test-only | `expect(result.finalPublicAnswerSource).toBe("validated_public_decision_output");` |
| 208 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("validated_public_decision_output");` |
| 216 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("validated_public_decision_output");` |
| 224 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("validated_public_decision_output");` |
| 233 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("validated_public_decision_output");` |
| 243 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 252 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 260 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 277 | test-only | `expect(resultForAdmin.finalPublicAnswerSource).toBe(resultForUser.finalPublicAnswerSource);` |
| 290 | test-only | `expect(result1.finalPublicAnswerSource).toBe(result2.finalPublicAnswerSource);` |
| 313 | test-only | `expect(legacyResult.finalPublicAnswerSource).toBe(deliveryTimeResult.finalPublicAnswerSource);` |
| 314 | test-only | `expect(legacyResult.finalPublicAnswerSource).toBe("canonical_synthesized_output");` |
| 322 | test-only | `expect(legacyResult.finalPublicAnswerSource).toBe("validated_public_decision_output");` |
| 328 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 335 | test-only | `const simulatedProtocolOutput = result.finalPublicAnswerSource !== "withhold_message"` |
| 338 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 346 | test-only | `const simulatedProtocolOutput = result.finalPublicAnswerSource !== "withhold_message"` |
| 349 | test-only | `expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");` |
| 467 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("canonical_synthesized_output");` |
| 482 | test-only | `}): { protocolOutput: string; finalPublicAnswerSource: string \| null } {` |
| 489 | test-only | `const source = typeof aiData.finalPublicAnswerSource === "string" ? (aiData.finalPublicAnswerSource as string) : null;` |
| 490 | test-only | `return { protocolOutput: nativeFinalAnswer, finalPublicAnswerSource: source };` |
| 503 | test-only | `finalPublicAnswerSource: resolved.finalPublicAnswerSource,` |
| 512 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 520 | test-only | `expect(adminResult.finalPublicAnswerSource).toBe(userResult.finalPublicAnswerSource);` |
| 536 | test-only | `expect(adminResult.finalPublicAnswerSource).toBe(userResult.finalPublicAnswerSource);` |
| 537 | test-only | `expect(adminResult.finalPublicAnswerSource).toBe("validated_public_decision_output");` |
| 546 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 555 | test-only | `expect(adminResult.finalPublicAnswerSource).toBe("withhold_message");` |
| 678 | test-only | `test("delivery gate failure handler persists finalPublicAnswerSource = withhold_message", () => {` |
| 681 | test-only | `expect(gateFailSection).toContain('finalPublicAnswerSource: "withhold_message"');` |
| 689 | test-only | `expect(adesSection).toContain('finalPublicAnswerSource: "withhold_message"');` |

#### `tests/unit/canonical-publication-decision.test.ts` (18: test-only=18)

| Line | Classification | Snippet |
|---:|---|---|
| 155 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 172 | test-only | `finalPublicAnswerSource: "advisory_recovery",` |
| 189 | test-only | `finalPublicAnswerSource: "advisory_recovery",` |
| 206 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 223 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 240 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 257 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 275 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 292 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 311 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 330 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 382 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 397 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 411 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 427 | test-only | `finalPublicAnswerSource: "synthesizer",` |
| 444 | test-only | `it("Task #1244: finalPublicAnswerSource=verified_phase_output → advisory + ADVISORY_VERIFIED_PHASE_RESCUE", () => {` |
| 450 | test-only | `finalPublicAnswerSource: "verified_phase_output",` |
| 468 | test-only | `finalPublicAnswerSource: "verified_phase_output",` |

#### `tests/unit/decision-recovery-wiring.test.ts` (18: test-only=18)

| Line | Classification | Snippet |
|---:|---|---|
| 99 | test-only | `expect(result.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 118 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 126 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 138 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 147 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 156 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 285 | test-only | `expect(result.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 300 | test-only | `expect(result.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 314 | test-only | `result.finalPublicAnswerSource,` |
| 459 | test-only | `expect(result.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 469 | test-only | `expect(result.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 478 | test-only | `expect(result.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 486 | test-only | `expect(result.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 493 | test-only | `expect(result.finalPublicAnswerSource).toBe("advisory_recovery");` |
| 545 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 546 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("advisory_recovery");` |
| 582 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 606 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |

#### `tests/unit/delivery-tier.test.ts` (12: test-only=12)

| Line | Classification | Snippet |
|---:|---|---|
| 68 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 77 | test-only | `finalPublicAnswerSource: "synthesized_output",` |
| 108 | test-only | `finalPublicAnswerSource: "provisional_baseline_fallback",` |
| 125 | test-only | `finalPublicAnswerSource: "user_final_answer",` |
| 138 | test-only | `finalPublicAnswerSource: "user_final_answer",` |
| 151 | test-only | `finalPublicAnswerSource: "user_final_answer",` |
| 165 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 177 | test-only | `finalPublicAnswerSource: "provisional_baseline_fallback",` |
| 190 | test-only | `finalPublicAnswerSource: "synthesized_output",` |
| 205 | test-only | `finalPublicAnswerSource: "user_final_answer",` |
| 217 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 230 | test-only | `finalPublicAnswerSource: null,` |

#### `tests/unit/interpretive-synthesis-pipeline-contract.test.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 565 | test-only | `expect(resolved.finalPublicAnswerSource).not.toBe(` |
| 608 | test-only | `expect(resolved.finalPublicAnswerSource).not.toBe(` |
| 642 | test-only | `expect(resolved.finalPublicAnswerSource).not.toBe(` |
| 683 | test-only | `expect(resolved.finalPublicAnswerSource).not.toBe(` |
| 724 | test-only | `if (resolved.finalPublicAnswerSource === "provisional_baseline_fallback") {` |

#### `tests/unit/provisional-baseline-fallback.test.ts` (8: test-only=8)

| Line | Classification | Snippet |
|---:|---|---|
| 23 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 37 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 50 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 63 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 77 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 90 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 102 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 117 | test-only | `expect(result.finalPublicAnswerSource).toBe("provisional_baseline_fallback");` |

#### `tests/unit/public-outcome.test.ts` (21: test-only=21)

| Line | Classification | Snippet |
|---:|---|---|
| 65 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 79 | test-only | `finalPublicAnswerSource: "synthesized_output",` |
| 95 | test-only | `finalPublicAnswerSource: "synthesized_output",` |
| 107 | test-only | `finalPublicAnswerSource: "validated_public_decision_output",` |
| 123 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 135 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 154 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 170 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 183 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 194 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 207 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 215 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 228 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 240 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 254 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 268 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 297 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 312 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 324 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 338 | test-only | `finalPublicAnswerSource: "synthesized_output",` |
| 354 | test-only | `finalPublicAnswerSource: "withhold_message",` |

#### `tests/unit/publish-matrix-derivation.test.ts` (16: test-only=16)

| Line | Classification | Snippet |
|---:|---|---|
| 27 | test-only | `*     'finalPublicAnswerSource', 'publicResponse', etc. INTO that` |
| 74 | test-only | `//     authoritative finalPublicAnswerSource = "verified_phase_output".` |
| 96 | test-only | `finalPublicAnswerSource: "verified_phase_output",` |
| 110 | test-only | `expect(row.finalPublicAnswerSource).toBe("verified_phase_output");` |
| 144 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 158 | test-only | `expect(row.finalPublicAnswerSource).toBe("canonical_synthesized_output");` |
| 195 | test-only | `finalPublicAnswerSource: "validated_public_decision_output",` |
| 225 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 259 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 298 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 323 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 349 | test-only | `finalPublicAnswerSource: "canonical_synthesized_output",` |
| 353 | test-only | `finalPublicAnswerSource: "advisory_recovery",` |
| 358 | test-only | `finalPublicAnswerSource: "validated_public_decision_output",` |
| 362 | test-only | `finalPublicAnswerSource: "verified_phase_output",` |
| 370 | test-only | `expect(row.finalPublicAnswerSource).toBe("verified_phase_output");` |

#### `tests/unit/publish-matrix-rule-3-and-5.test.ts` (13: test-only=13)

| Line | Classification | Snippet |
|---:|---|---|
| 23 | test-only | `* "synthesizedOutput" finalPublicAnswerSource leak from row #4).` |
| 244 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 251 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 291 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 293 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 384 | test-only | `expect(MATRIX_ALLOWED_PUBLISHED_SOURCES.has(result.finalPublicAnswerSource)).toBe(true);` |
| 385 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("withhold_message");` |
| 447 | test-only | `finalPublicAnswerSource: string;` |
| 470 | test-only | `finalPublicAnswerSource: r.finalPublicAnswerSource,` |
| 483 | test-only | `(r) => r.finalPublicAnswerSource === "provisional_baseline_fallback",` |
| 497 | test-only | `r.finalPublicAnswerSource !== "withhold_message" \|\|` |
| 547 | test-only | `r.finalPublicAnswerSource,` |
| 553 | test-only | `expect(r.finalPublicAnswerSource).toBe("withhold_message");` |

#### `tests/unit/synthesis-normalization-resolver.test.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 88 | test-only | `expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");` |
| 107 | test-only | `expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");` |
| 122 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 139 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 165 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 179 | test-only | `expect(r1.finalPublicAnswerSource).toBe("canonical_synthesized_output");` |
| 192 | test-only | `expect(r2.finalPublicAnswerSource).toBe("withhold_message");` |

#### `tests/unit/terminal-assessment-helpers.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 20 | test-only | `finalPublicAnswerSource: "synthesized_output",` |
| 36 | test-only | `finalPublicAnswerSource: "provisional_baseline_fallback",` |
| 50 | test-only | `terminalTruthSnapshot: { finalPublicAnswerSource: "withhold_message" },` |

#### `tests/unit/v1-mirror-legacy-writer-guard.test.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 6 | test-only | `// ('finalPublicAnswer', 'finalPublicAnswerSource') once a V2 outcome` |
| 25 | test-only | `{ finalPublicAnswer: "anything", finalPublicAnswerSource: "synth" },` |
| 52 | test-only | `{ finalPublicAnswerSource: V2_ENV.sourceAnswerType },` |
| 56 | test-only | `field: "finalPublicAnswerSource",` |
| 73 | test-only | `it("rejects a divergent finalPublicAnswerSource write after V2 is persisted", () => {` |
| 76 | test-only | `{ finalPublicAnswerSource: "advisory_recovery" },` |
| 80 | test-only | `field: "finalPublicAnswerSource",` |

#### `tests/unit/v1-v2-writer-parity.test.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 6 | test-only | `// ('finalPublicAnswer', 'finalPublicAnswerSource') must be a byte-identical` |
| 16 | test-only | `//   2.  mirror.finalPublicAnswerSource === terminalOutcome.sourceAnswerType` |
| 119 | test-only | `expect(cap.mirror.finalPublicAnswerSource).toBe(v2.sourceAnswerType);` |
| 153 | test-only | `expect(cap.mirror.finalPublicAnswerSource).toBe(v2.sourceAnswerType);` |
| 176 | test-only | `expect(cap.mirror.finalPublicAnswerSource).toBe(v2.sourceAnswerType);` |

#### `tests/unit/v2-output-authority.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 47 | test-only | `finalPublicAnswerSource: "synth",` |
| 59 | test-only | `finalPublicAnswerSource: "baseline",` |
| 86 | test-only | `finalPublicAnswerSource: "baseline",` |
| 98 | test-only | `finalPublicAnswerSource: "synth",` |

#### `tests/unit/verified-phase-rescue-rung.test.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 9 | test-only | `* promoted via 'finalPublicAnswerSource = "verified_phase_output"'.` |
| 70 | test-only | `expect(result.finalPublicAnswerSource).toBe("verified_phase_output");` |
| 89 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");` |
| 117 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 146 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");` |
| 148 | test-only | `result.finalPublicAnswerSource,` |
| 168 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");` |
| 203 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");` |
| 228 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");` |

### Symbol: `publication_state`

#### `client/src/pages/admin/failure-patterns.tsx` (7: OK mirror=7)

| Line | Classification | Snippet |
|---:|---|---|
| 54 | OK mirror | `publication_state: string \| null;` |
| 62 | OK mirror | `publication_state: string \| null;` |
| 555 | OK mirror | `{row.publication_state ? (` |
| 559 | OK mirror | `background: STATE_BG[row.publication_state] ?? "rgba(148,163,184,0.18)",` |
| 560 | OK mirror | `color: STATE_COLORS[row.publication_state] ?? "rgba(148,163,184,0.95)",` |
| 563 | OK mirror | `{row.publication_state}` |
| 615 | OK mirror | `state: <span className="font-mono">{f.publication_state ?? "—"}</span>` |

#### `scripts/audit/persona-stress-test-2026-04-28.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 550 | test-only | `// eligible (publication_state = withheld / failed / still in` |

#### `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` (19: test-only=19)

| Line | Classification | Snippet |
|---:|---|---|
| 886 | test-only | `// Withhold behavior: when publication_state is withheld/failed, the` |
| 898 | test-only | `return indet("D", NAME, "P0", 'not a withhold/failed state (publication_state=${ps \|\| "null"}) — assertion N/A for this row');` |
| 909 | test-only | `return bad("D", NAME, "P0", 'publication_state=${ps} but terminalOutcome.finalAnswer is EMPTY — runtime did not emit a canonical envelope');` |
| 913 | test-only | `return bad("D", NAME, "P0", 'publication_state=${ps}; terminalOutcome.finalAnswer (len=${tofa.length}) does NOT match any canonical envelope pattern — first ...` |
| 921 | test-only | `return bad("D", NAME, "P0", 'publication_state=${ps}; rendered (len=${renderedBody.length} src=${renderedSrc}) ≠ terminalOutcome.finalAnswer (len=${tofa.leng...` |
| 924 | test-only | `return bad("D", NAME, "P0", 'publication_state=${ps}; rendered === standardOutput (len=${baselineBody.length}) — baseline leaked into primary surface for wit...` |
| 930 | test-only | `return bad("D", NAME, "P0", 'publication_state=${ps}; terminalOutcome.finalAnswer === standardOutput — baseline was promoted into the canonical envelope slot');` |
| 937 | test-only | `'publication_state=${ps}; canonical envelope verified (tofaLen=${tofa.length}, matched pattern: ${describeCanonicalEnvelopeMatch(tofa)}); ${haveViewCapture ?...` |
| 973 | test-only | `// Withhold / failed carve-out: when 'publication_state ∈ {failed, withheld}',` |
| 997 | test-only | `'synthesized_output is UNOBSERVABLE via the admin HTTP API (/content sanitizes its body before returning). publication_state=${ps \|\| "null"}, chosenSource=${...` |
| 1005 | test-only | `'publication_state=${ps} — synth-rule N/A in failed/withheld states (forensic synth body is intentionally disjoint from canonical envelope; synthLen=${(synth...` |
| 1016 | test-only | `'synthesized_output is empty/null in non-withhold state (publication_state=${ps \|\| "null"}, chosenSource=${row.chosenSource ?? "null"}) — synth-rule's "non-n...` |
| 1452 | test-only | `// Success-path session count: sessions where publication_state is one of` |
| 1513 | test-only | `md.push('- **Success-path sessions** (\'publication_state\' ∈ \'{published, advisory, certified}\'): **${successPathCount}**');` |
| 1514 | test-only | `md.push('- **Withheld / failed sessions** (\'publication_state\' ∈ \'{withheld, failed}\'): **${withheldOrFailedSessions.length}**');` |
| 1557 | test-only | `md.push('4. **Withhold / degrade behavior intact?** ${verdict("D")} — assertion D: when \'publication_state\' is \'withheld\' or \'failed\', the primary is t...` |
| 1567 | test-only | `md.push('Zero FAILs were observed in the captured assertions. However, **no captured session reached a success-path publication state** (published / advisory...` |
| 1584 | test-only | `md.push("\| idx \| persona \| terminalStatus \| posture \| tier \| publication_state \| chosenSource \| renderedSource \| rawLen \| renderedLen \| A \| B \| C \| D \| E \| F...` |
| 1658 | test-only | `md.push('**Session:** \'${r.sessionId ?? "—"}\' · **Posture:** \'${r.posture}\' · **Tier:** \'${r.confidenceTier ?? "-"}\' · **Source:** \'${r.chosenSource ?...` |

#### `scripts/audit/persona-stress-test-2026-04-29-rerun.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 561 | test-only | `// eligible (publication_state = withheld / failed / still in` |

#### `scripts/backfill-coherence-states.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 6 | test-only | `//   - publication_state` |

#### `scripts/benchmarks/bench-pipeline-invariants.ts` (52: test-only=52)

| Line | Classification | Snippet |
|---:|---|---|
| 110 | test-only | `/** I1 — 'publication_state' must be in the canonical 4-vocab. */` |
| 112 | test-only | `if (f.publication_state === null) {` |
| 113 | test-only | `return notObservable("I1_NOT_OBSERVABLE", "publication_state was not captured", {` |
| 114 | test-only | `publication_state: null,` |
| 117 | test-only | `if (!PUBLICATION_STATES.has(f.publication_state)) {` |
| 120 | test-only | `'publication_state '${f.publication_state}' is not in the canonical 4-vocab',` |
| 121 | test-only | `{ publication_state: f.publication_state, vocab: [...PUBLICATION_STATES] },` |
| 128 | test-only | `*  whenever 'publication_state' was observed. The reason-code is the` |
| 139 | test-only | `if (f.publication_state === null) {` |
| 142 | test-only | `"publication_reason_code skipped (publication_state not captured)",` |
| 143 | test-only | `{ publication_state: null, publication_reason_code: f.publication_reason_code },` |
| 153 | test-only | `'publication_reason_code missing or empty for publication_state='${f.publication_state}'',` |
| 155 | test-only | `publication_state: f.publication_state,` |
| 163 | test-only | `/** I3 — when 'publication_state === "withheld"' and the reason code is a` |
| 168 | test-only | `if (f.publication_state === null) return null;` |
| 169 | test-only | `if (f.publication_state !== "withheld") return null;` |
| 179 | test-only | `{ publication_state: f.publication_state, publication_reason_code: reason },` |
| 188 | test-only | `'publication_state='withheld' with reason_code='${reason}' but withheld_causes is empty',` |
| 190 | test-only | `publication_state: f.publication_state,` |
| 205 | test-only | `if (f.publication_state === null) return null;` |
| 215 | test-only | `publication_state: f.publication_state,` |
| 222 | test-only | `if (f.publication_state === "withheld") {` |
| 226 | test-only | `"publication_state='withheld' but body does not byte-equal CANONICAL_WITHHOLD_BODY",` |
| 228 | test-only | `publication_state: f.publication_state,` |
| 236 | test-only | `if (f.publication_state === "failed") {` |
| 240 | test-only | `"publication_state='failed' but body does not byte-equal FAILURE_ENVELOPE_FINAL_ANSWER",` |
| 242 | test-only | `publication_state: f.publication_state,` |
| 254 | test-only | `'publication_state='${f.publication_state}' but body is empty',` |
| 255 | test-only | `{ publication_state: f.publication_state, body_length: f.body_length },` |
| 261 | test-only | `'publication_state='${f.publication_state}' but body equals a non-success envelope',` |
| 263 | test-only | `publication_state: f.publication_state,` |
| 295 | test-only | `*  When 'publication_state ∈ {certified, advisory}' it must additionally` |
| 314 | test-only | `(f.publication_state === "certified" \|\| f.publication_state === "advisory")` |
| 319 | test-only | `'publication_state='${f.publication_state}' but candidate_count=${f.candidate_count} (expected ≥ 1)',` |
| 320 | test-only | `{ publication_state: f.publication_state, candidate_count: f.candidate_count },` |
| 347 | test-only | `/** I8 — 'source_answer_type' ↔ 'publication_state' coherence (when` |
| 372 | test-only | `{ source_answer_type: null, publication_state: f.publication_state },` |
| 375 | test-only | `if (f.publication_state === null) return null;` |
| 377 | test-only | `// Forward: source_answer_type ⇒ publication_state.` |
| 378 | test-only | `if (f.source_answer_type === "runtime_error" && f.publication_state !== "failed") {` |
| 381 | test-only | `'source_answer_type='runtime_error' but publication_state='${f.publication_state}' (expected 'failed')',` |
| 382 | test-only | `{ source_answer_type: f.source_answer_type, publication_state: f.publication_state },` |
| 385 | test-only | `if (f.source_answer_type === "safety_refusal" && f.publication_state !== "withheld") {` |
| 388 | test-only | `'source_answer_type='safety_refusal' but publication_state='${f.publication_state}' (expected 'withheld')',` |
| 389 | test-only | `{ source_answer_type: f.source_answer_type, publication_state: f.publication_state },` |
| 393 | test-only | `// Reverse (bi-directional half): publication_state="failed" MUST be` |
| 398 | test-only | `if (f.publication_state === "failed" && f.source_answer_type !== "runtime_error") {` |
| 401 | test-only | `'publication_state='failed' but source_answer_type='${f.source_answer_type}' (expected 'runtime_error')',` |
| 402 | test-only | `{ source_answer_type: f.source_answer_type, publication_state: f.publication_state },` |
| 452 | test-only | `f.publication_state === "withheld"` |
| 457 | test-only | `'suppressed_candidates_count=${f.suppressed_candidates_count} but publication_state='${f.publication_state}' with reason_code='${reason}' is not a policy wit...` |
| 459 | test-only | `publication_state: f.publication_state,` |

#### `scripts/benchmarks/failure-patterns.ts` (10: test-only=10)

| Line | Classification | Snippet |
|---:|---|---|
| 9 | test-only | `//   - publication_state distribution` |
| 14 | test-only | `//   - chosen_source histogram (per publication_state bucket)` |
| 15 | test-only | `//   - confidence_tier histogram (per publication_state bucket)` |
| 91 | test-only | `publication_state: string \| null;` |
| 103 | test-only | `publication_state: string \| null;` |
| 162 | test-only | `publication_state: null,` |
| 170 | test-only | `const stateKey = fields.publication_state ?? "unknown";` |
| 201 | test-only | `publication_state: fields.publication_state,` |
| 210 | test-only | `publication_state: fields.publication_state,` |
| 408 | test-only | `console.log('  publication_state: ${JSON.stringify(report.publication_state_distribution)}');` |

#### `scripts/benchmarks/run-suite.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 527 | test-only | `// publication_state: pass through the raw value as-is. The I1 checker` |
| 531 | test-only | `const publication_state: string \| null =` |
| 559 | test-only | `publication_state,` |
| 920 | test-only | `// Each strict diff is a locked-field regression (publication_state,` |

#### `scripts/benchmarks/structural-comparator.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 10 | test-only | `// invariant assertions guarantee (publication_state, withheld_causes,` |
| 14 | test-only | `//   publication_state` |
| 112 | test-only | `"publication_state",` |

#### `scripts/benchmarks/types.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 152 | test-only | `*   publication_state            ← /api/public/status .publicationState` |
| 175 | test-only | `publication_state: "certified" \| "advisory" \| "withheld" \| "failed" \| string \| null;` |

#### `scripts/check-terminal-writer-uniqueness.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 49 | test-only | `"publication_state\\s*:",` |
| 342 | test-only | `//     'Column publication_state: ...' etc.` |
| 344 | test-only | `if (/'[^']*\b(publication_state\|publicationState\|delivery_state\|deliveryState\|validation_result\|validationResult\|certification_tier\|certificationTier\|release...` |

#### `scripts/poll-and-dump-lodge-rerun.mjs` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 25 | test-only | `publication_state, publication_reason_code, r6_outcome_reason, synth_validation_state,` |
| 34 | test-only | `console.log('[${s}s] status=${row.status} cpi=${row.current_phase_index} pub=${row.publication_state \|\| "-"} reason=${row.publication_reason_code \|\| "-"}');` |
| 85 | test-only | `publication_state: session.publication_state,` |
| 160 | test-only | `publication_state: session.publication_state,` |
| 177 | test-only | `console.log("publication_state:", session.publication_state);` |

#### `scripts/qa/_run-and-poll.sh` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 39 | test-only | `psql "$DATABASE_URL" -tA -F $'\t' -c "SELECT publication_state, publication_reason_code FROM sessions WHERE id=$SID" > "$DIR/db-row.tsv"` |

#### `scripts/qa/run-final-live-production-validation.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 217 | test-only | `out.publicationState = viewerJson.publicationState ?? viewerJson.publication_state ?? null;` |

#### `scripts/qa/run-final-live-qa.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 8 | test-only | `* publication_state (via direct SQL) and the /api/public/session/:id/view` |
| 205 | test-only | `// sessions.publication_state directly — instead it surfaces` |
| 208 | test-only | `// sessions.publication_state below is the explicit audit the spec asks for.` |

#### `scripts/render-evaluation-pdf.mjs` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 21 | test-only | `SELECT id, status, output_status, final_status, publication_state, publication_reason_code,` |
| 38 | test-only | `publication_state: s.publication_state, publication_reason_code: s.publication_reason_code,` |
| 63 | test-only | `["Publication state", s.publication_state \|\| "—"],` |

#### `scripts/validate-task-1018.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 119 | test-only | `label: "Withheld — must NOT silently certify (publication_state=withheld preserved)",` |
| 239 | test-only | `// Gate 4 — public outcome state aligns with persisted publication_state.` |

#### `server/lib/alerts/mirror-drift-alert.ts` (6: OK mirror=6)

| Line | Classification | Snippet |
|---:|---|---|
| 121 | OK mirror | `"write because it disagreed with the persisted sessions.publication_state " +` |
| 134 | OK mirror | `"sessions.publication_state column. The column is authoritative, but the " +` |
| 183 | OK mirror | `'Column publication_state: ${input.columnPublicationState ?? "<null>"}',` |
| 184 | OK mirror | `'Mirror publication_state: ${input.mirrorPublicationState ?? "<null>"}',` |
| 202 | OK mirror | `'Column publication_state: ${escHtml(String(input.columnPublicationState ?? "<null>"))}\n' +` |
| 203 | OK mirror | `'Mirror publication_state: ${escHtml(String(input.mirrorPublicationState ?? "<null>"))}\n\n' +` |

#### `server/lib/runtime/baseline-quarantine-bypass.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 46 | OK mirror | `/** Value of 'sessions.publication_state' (column). May be null on legacy rows. */` |

#### `server/lib/runtime/canonical-tuple-preservation.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 8 | OK mirror | `*   against a session whose canonical publication_state column had` |
| 12 | OK mirror | `*   while leaving publication_state on 'advisory'. That produced the` |
| 21 | OK mirror | `*     1. If 'publication_state' is set, it is the canonical authority.` |
| 22 | OK mirror | `*        Derive the tuple from publication_state + publication_reason_code.` |
| 30 | OK mirror | `*     3. Otherwise (neither publication_state nor a prior tuple), default` |

#### `server/lib/runtime/output/canonical-publication-decision.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 21 | OK mirror | `// than stamp 'publication_state='certified'' directly. The helper also` |

#### `server/lib/runtime/phase-controller.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 792 | OK mirror | `// outputStatus="delivered" + publication_state="advisory" but never` |
| 1021 | OK mirror | `// publication_state="advisory" but historically left sessions.status` |
| 4528 | OK mirror | `// persisted publication_state column always agree.` |

#### `server/lib/runtime/terminal-authority.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 18 | OK mirror | `* The spec uses 'session.publication_state', 'session.synthesized_output.standard_output',` |
| 66 | OK mirror | `// 2. publication_state must already be "certified" to permit certified verdict.` |
| 396 | OK mirror | `* STEP 4 — Normalize a successful certified run. Ensures publication_state,` |

#### `server/routers/system-health.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 193 | OK mirror | `// Task #1037 — recent mirror-drift trips (publication_state guard).` |

#### `server/routes.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 16227 | OK mirror | `// canonical 'sessions.publication_state' column ONLY — never from` |
| 16321 | OK mirror | `// Task #854: publication_state is the SOURCE OF TRUTH for the viewer` |
| 16325 | OK mirror | `// The legacy status-based check is consulted only when publication_state` |
| 16333 | OK mirror | `// Task #1031: defensive observability — sessions.publication_state is` |
| 16421 | OK mirror | `// an explicit publication_state.` |

#### `server/storage.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 1517 | OK mirror | `// publication_state. The previous hardcoded (certified, delivered) write` |
| 1520 | OK mirror | `// derives the tuple from publication_state when set, falls back to any` |
| 1536 | OK mirror | `'publication_state=${(current as { publicationState?: string \| null }).publicationState ?? "null"})',` |

#### `shared/coherence-contract.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 46 | OK mirror | `// publication_state === "advisory" — value is the dispositive cause:` |
| 62 | OK mirror | `// publication_state === "withheld". Otherwise null.` |

#### `shared/schema.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 139 | OK mirror | `publicationState: text("publication_state"),` |
| 155 | OK mirror | `// the matching publication_state applies (advisory_reason iff "advisory",` |

#### `shared/terminal-outcome.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 443 | OK mirror | `// Single source of truth for projecting the raw 'sessions.publication_state'` |

#### `tests/integration/baseline-quarantine-v2-bypass.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 18 | test-only | `//     STILL receives the 409 quarantine, even when publication_state is` |
| 19 | test-only | `//     set on the row. publication_state alone is intentionally NOT enough.` |
| 276 | test-only | `// This is the central non-regression. A row with publication_state` |

#### `tests/integration/finalize-advisory-recovery.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 422 | test-only | `// publication_state="advisory" but NEVER marked sessions.status terminal.` |

#### `tests/integration/publish-pipeline-column-mirror-parity.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 5 | test-only | `* 'sessions.publication_state' (the column) is the SINGLE decision authority` |

#### `tests/unit/artifact-quality/fixtures/e2e/withheld-cross-phase-10427.json` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 6 | test-only | `"note": "publication_state=withheld, publication_reason_code=WITHHELD_CROSS_PHASE_CONTRADICTION, r6_outcome_reason='Cross-phase blockers present beyond field...` |

#### `tests/unit/baseline-quarantine-bypass.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 72 | test-only | `// publication_state set without ever having gone through the V2` |

#### `tests/unit/bench-failure-patterns.test.ts` (12: test-only=12)

| Line | Classification | Snippet |
|---:|---|---|
| 24 | test-only | `publication_state: "certified",` |
| 92 | test-only | `it("counts publication_state distribution and per-state buckets", () => {` |
| 99 | test-only | `publication_state: "advisory",` |
| 109 | test-only | `publication_state: "withheld",` |
| 191 | test-only | `publication_state: "advisory",` |
| 195 | test-only | `publication_state: "withheld",` |
| 233 | test-only | `publication_state: "withheld",` |
| 243 | test-only | `publication_state: "withheld",` |
| 269 | test-only | `publication_state: "withheld",` |
| 273 | test-only | `publication_state: "withheld",` |
| 277 | test-only | `publication_state: "withheld",` |
| 309 | test-only | `publication_state: "withheld",` |

#### `tests/unit/bench-pipeline-invariants.test.ts` (37: test-only=37)

| Line | Classification | Snippet |
|---:|---|---|
| 7 | test-only | `// source_answer_type ↔ publication_state). Every invariant is exercised` |
| 26 | test-only | `publication_state: "certified",` |
| 104 | test-only | `publication_state: "withheld",` |
| 124 | test-only | `publication_state: "failed",` |
| 139 | test-only | `describe("bench-pipeline-invariants — I1 (publication_state vocab)", () => {` |
| 140 | test-only | `it("flags an unknown publication_state", () => {` |
| 141 | test-only | `const result = checkRunRecord(record(fields({ publication_state: "xyz" as any })));` |
| 146 | test-only | `it("emits I1_NOT_OBSERVABLE when publication_state is null", () => {` |
| 147 | test-only | `const result = checkRunRecord(record(fields({ publication_state: null })));` |
| 170 | test-only | `it("emits I2_NOT_OBSERVABLE when publication_state itself is null (cannot evaluate reason in isolation)", () => {` |
| 172 | test-only | `record(fields({ publication_state: null, publication_reason_code: null })),` |
| 184 | test-only | `publication_state: "withheld",` |
| 203 | test-only | `publication_state: "withheld",` |
| 221 | test-only | `publication_state: "withheld",` |
| 239 | test-only | `publication_state: "withheld",` |
| 260 | test-only | `publication_state: "certified",` |
| 275 | test-only | `publication_state: "certified",` |
| 289 | test-only | `publication_state: "withheld",` |
| 310 | test-only | `publication_state: "failed",` |
| 367 | test-only | `publication_state: "certified",` |
| 379 | test-only | `publication_state: "failed",` |
| 406 | test-only | `describe("bench-pipeline-invariants — I8 (source_answer_type ⇔ publication_state)", () => {` |
| 407 | test-only | `it("forward: flags runtime_error not paired with publication_state=failed", () => {` |
| 411 | test-only | `publication_state: "certified",` |
| 420 | test-only | `it("forward: flags safety_refusal not paired with publication_state=withheld", () => {` |
| 424 | test-only | `publication_state: "advisory",` |
| 435 | test-only | `it("reverse: flags publication_state=failed without source_answer_type=runtime_error", () => {` |
| 439 | test-only | `publication_state: "failed",` |
| 465 | test-only | `publication_state: "withheld",` |
| 483 | test-only | `publication_state: "withheld",` |
| 495 | test-only | `it("passes when source_answer_type is 'substantive_answer' and publication_state is certified or advisory", () => {` |
| 497 | test-only | `record(fields({ source_answer_type: "substantive_answer", publication_state: "certified" })),` |
| 505 | test-only | `publication_state: "advisory",` |
| 532 | test-only | `publication_state: "withheld",` |
| 567 | test-only | `publication_state: "certified",` |
| 583 | test-only | `publication_state: "withheld",` |
| 605 | test-only | `publication_state: "withheld",` |

#### `tests/unit/bench-run-suite-integration.test.ts` (8: test-only=8)

| Line | Classification | Snippet |
|---:|---|---|
| 28 | test-only | `publication_state: "certified",` |
| 116 | test-only | `publication_state: "withheld",` |
| 145 | test-only | `it("structural-fail path: candidate that flips publication_state forces a strict diff", () => {` |
| 149 | test-only | `const base = record("fx-flip", structural({ publication_state: "certified" }));` |
| 153 | test-only | `publication_state: "advisory",` |
| 164 | test-only | `const stateDiff = cmp.diffs.find((d) => d.field === "publication_state");` |
| 177 | test-only | `publication_state: "withheld",` |
| 191 | test-only | `publication_state: "withheld",` |

#### `tests/unit/bench-structural-comparator.test.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 27 | test-only | `publication_state: "certified",` |
| 54 | test-only | `it("flags publication_state drift as strict", () => {` |
| 57 | test-only | `fields({ publication_state: "certified" }),` |
| 58 | test-only | `fields({ publication_state: "advisory", publication_reason_code: "ADVISORY_R6_FIELD_PROJECTION_GAP" }),` |
| 60 | test-only | `expect(diffs.find((d) => d.field === "publication_state" && d.severity === "strict")).toBeTruthy();` |
| 85 | test-only | `publication_state: "withheld",` |
| 89 | test-only | `publication_state: "withheld",` |
| 99 | test-only | `fields({ publication_state: "withheld", withheld_causes: ["a", "b"] }),` |
| 100 | test-only | `fields({ publication_state: "withheld", withheld_causes: ["a", "c"] }),` |

#### `tests/unit/canonical-publication-decision.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 8 | test-only | `// publication_state='certified'.` |
| 145 | test-only | `*  publication_state='certified'. */` |
| 359 | test-only | `it("invariant: NO fixture that triggers a trust-degradation signal resolves to publication_state='certified'", () => {` |

#### `tests/unit/canonical-tuple-preservation.test.ts` (10: test-only=10)

| Line | Classification | Snippet |
|---:|---|---|
| 14 | test-only | `it("preserves (completed_with_errors, degraded, delivered) when publication_state=advisory + ADVISORY_TRUST_DEGRADED (the 10931/10932 regression)", () => {` |
| 29 | test-only | `it("does NOT upgrade to certified even when prior finalStatus is somehow 'certified' but publication_state demotes to ADVISORY_TRUST_DEGRADED", () => {` |
| 30 | test-only | `// The publication_state column is canonical. If a stale upstream writer` |
| 64 | test-only | `it("preserves withheld outputStatus when publication_state=withheld and keeps the existing finalStatus", () => {` |
| 77 | test-only | `it("falls back to (knowledge_gap, knowledge_gap, withheld) when publication_state=withheld but no prior finalStatus is set — must NOT default to certified (w...` |
| 90 | test-only | `it("returns (certified, delivered) when publication_state=certified", () => {` |
| 103 | test-only | `it("preserves an existing (finalStatus, outputStatus) when publication_state is null", () => {` |
| 116 | test-only | `it("defaults to (certified, delivered) ONLY when both publication_state and the prior tuple are absent (clean first-write)", () => {` |
| 129 | test-only | `it("treats empty-string publication_state as absent (does not match the advisory branch)", () => {` |
| 136 | test-only | `// No publication_state authority → fall back to the existing tuple.` |

#### `tests/unit/mirror-drift-alert.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 70 | test-only | `expect(opts.textBody).toContain("Column publication_state: certified");` |
| 71 | test-only | `expect(opts.textBody).toContain("Mirror publication_state: withheld");` |

#### `tests/unit/public-answer-corruption-guard.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 428 | test-only | `//   1. /status.publicState is derived from 'sessions.publication_state'` |
| 448 | test-only | `// DB.publication_state = "advisory" and /view.publicationState =` |
| 486 | test-only | `// For a correctly-written V2 row, sessions.publication_state is the` |
| 495 | test-only | `// Note on the corrupt-row corner case: if 'publication_state' is null /` |

#### `tests/unit/publication-state-mirror-drift.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 4 | test-only | `// 'sessions.publication_state' is the SINGLE decision authority. The` |

#### `tests/unit/task1243-synth-output-snapshot-invalidation.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 15 | test-only | `*      structurally corrupt" and 'publication_state' flips to 'withheld'` |

### Symbol: `synthesizedOutput`

#### `scripts/audit/evidence-harness-packet.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 48 | test-only | `console.log('  outputLength: ${r.synthesizedOutput.length}');` |
| 49 | test-only | `console.log('  output: "${r.synthesizedOutput.slice(0, 300)}"');` |

#### `scripts/audit/evidence-regression.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 27 | test-only | `console.log('  output (${fr.synthesizedOutput.length} chars): "${fr.synthesizedOutput}"');` |
| 28 | test-only | `console.log('  factual stays short: ${fr.synthesizedOutput.length < 100 ? "PASS" : "WARN (>100 chars)"}');` |
| 29 | test-only | `const hasTemplate = TEMPLATE_MARKERS.some(m => fr.synthesizedOutput.includes(m));` |
| 43 | test-only | `console.log('  output (${r.synthesizedOutput.length} chars): "${r.synthesizedOutput.slice(0, 250)}${r.synthesizedOutput.length > 250 ? '...' : ''}"');` |
| 44 | test-only | `console.log('  ≥150 or completion rescued: ${r.synthesizedOutput.length >= 150 \|\| r.completionAccepted ? "PASS" : "**FAIL**"}');` |
| 45 | test-only | `const hasT = TEMPLATE_MARKERS.some(m => r.synthesizedOutput.includes(m));` |
| 47 | test-only | `const hasMusicScaffold = /\b(song\|lyric\|beat\|melody\|instrumentation\|sonic\|chorus\|verse\|artist\|discography)\b/i.test(r.synthesizedOutput);` |

#### `scripts/audit/evidence-synth-paths.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 75 | test-only | `outputLen: r.synthesizedOutput.length,` |
| 78 | test-only | `output: r.synthesizedOutput.slice(0, 400),` |

#### `scripts/audit/evidence-synth-stability.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 34 | test-only | `console.log('  outputLength: ${r.synthesizedOutput.length}');` |
| 39 | test-only | `console.log('  output: "${r.synthesizedOutput.slice(0, 300)}${r.synthesizedOutput.length > 300 ? '...' : ''}"');` |
| 41 | test-only | `if (r.synthesizedOutput.length < 150 && !r.completionAccepted) {` |

#### `scripts/audit/forced-failsafe-test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 76 | test-only | `console.log("4. Final output: " + JSON.stringify(r.synthesizedOutput));` |
| 77 | test-only | `console.log("5. Final output length: " + r.synthesizedOutput.length);` |

#### `scripts/audit/harness-batch.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 122 | test-only | `output: r.synthesizedOutput, len: r.synthesizedOutput.length,` |
| 140 | test-only | `origLog('  OK: mode=${r.synthesisModeUsed} quality=${r.qualityPass} len=${r.synthesizedOutput.length} ms=${entry.ms} completion=${r.completionTriggered ? (r....` |
| 141 | test-only | `origLog('  "${r.synthesizedOutput.slice(0, 120)}..."');` |

#### `scripts/audit/live-batch.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 115 | test-only | `if (status === "completed" \|\| status === "failed" \|\| session?.synthesizedOutput) {` |
| 142 | test-only | `const finalOutput = session?.synthesizedOutput \|\| output;` |

#### `scripts/audit/persona-stress-test-2026-04-28.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 536 | test-only | `// → synthesizedOutput) and excludes 'standardOutput' by` |

#### `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` (10: test-only=10)

| Line | Classification | Snippet |
|---:|---|---|
| 180 | test-only | `// ("publicResponse.answer" \| "protocolOutput" \| "synthesizedOutput" \| "(none)")` |
| 285 | test-only | `synthesizedOutput: string;` |
| 328 | test-only | `// /content sanitizes synthesizedOutput before returning; we cannot` |
| 331 | test-only | `synthesizedOutput: UNOBSERVABLE_REMOTE,` |
| 547 | test-only | `// synthesizedOutput is intentionally UNOBSERVABLE_REMOTE because the` |
| 554 | test-only | `row.dbSynthesizedOutput = truth.synthesizedOutput;` |
| 865 | test-only | `// or protocolOutput (or synthesizedOutput) — never standardOutput.` |
| 878 | test-only | `const ALLOWED = new Set(["publicResponse.answer", "protocolOutput", "synthesizedOutput"]);` |
| 988 | test-only | `// sanitized synthesizedOutput, so the harness cannot read the raw bytes` |
| 1556 | test-only | `md.push('3. **Viewer-side rendering integrity?** ${verdict("C")} — assertion C: rendered answer source is always one of \'publicResponse.answer\' / \'protoco...` |

#### `scripts/audit/persona-stress-test-2026-04-29-rerun.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 538 | test-only | `// → synthesizedOutput) and excludes 'standardOutput' by` |

#### `scripts/audit/synthesis-isolation-harness.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 158 | test-only | `output: result.synthesizedOutput,` |
| 159 | test-only | `outputLength: result.synthesizedOutput.length,` |

#### `scripts/backfill-coherence-states.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 62 | test-only | `const synthesizedOutput = session.synthesizedOutput \|\| null;` |
| 70 | test-only | `!synthesizedOutput &&` |
| 92 | test-only | `synthesizedOutput,` |

#### `scripts/backfill-terminal-assessment.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 39 | test-only | `synthesizedOutput: sessions.synthesizedOutput,` |
| 55 | test-only | `synthesizedOutput: row.synthesizedOutput,` |

#### `scripts/benchmarks/run-suite.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 409 | test-only | `synthesizedOutput: statusBody?.synthesizedOutput ?? bundleRes.body?.synthesizedOutput ?? bundleRes.body?.output ?? "",` |
| 505 | test-only | `?? statusBody?.synthesizedOutput;` |
| 609 | test-only | `const synth: string = String(session?.synthesizedOutput ?? "");` |

#### `scripts/poll-and-dump-lodge-rerun.mjs` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 110 | test-only | `// view-like object whose 'synthesizedOutput' slot is populated from` |
| 112 | test-only | `// (publicResponse.answer → protocolOutput → synthesizedOutput) maps` |
| 124 | test-only | `synthesizedOutput: session.synthesized_output,` |
| 126 | test-only | `: { synthesizedOutput: session.synthesized_output };` |
| 134 | test-only | `: extracted.source === "synthesizedOutput"` |

#### `scripts/poll-lodge-session.mjs` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 100 | test-only | `synthesizedOutputLength: (view.synthesizedOutput \|\| "").length,` |

#### `scripts/qa/capture-batch.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 136 | test-only | `const synthesizedOutput = row?.synthesizedOutput ?? null;` |
| 138 | test-only | `typeof synthesizedOutput === "string"` |
| 139 | test-only | `? synthesizedOutput` |
| 140 | test-only | `: synthesizedOutput` |
| 141 | test-only | `? JSON.stringify(synthesizedOutput)` |
| 175 | test-only | `synthesizedOutputSample: typeof synthesizedOutput === "string" ? synthesizedOutput.slice(0, 2000) : null,` |

#### `scripts/qa/capture-by-session.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 79 | test-only | `const synthesizedOutput = row?.synthesizedOutput ?? null;` |
| 81 | test-only | `typeof synthesizedOutput === "string"` |
| 82 | test-only | `? synthesizedOutput` |
| 83 | test-only | `: synthesizedOutput` |
| 84 | test-only | `? JSON.stringify(synthesizedOutput)` |
| 120 | test-only | `synthesizedOutputSample: typeof synthesizedOutput === "string" ? synthesizedOutput.slice(0, 2000) : null,` |

#### `scripts/qa/diagnose-prompt-layers.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 933 | test-only | `const candidate = result.synthesizedOutput ?? "";` |
| 1100 | test-only | `synthesizedOutput: construction.candidate_text,` |
| 1168 | test-only | `forwarded_body_after_wrapper: wrapped.synthesizedOutput ?? "",` |
| 1456 | test-only | `synthesizedOutput: contract.forwarded_body_after_wrapper,` |
| 1520 | test-only | `synthesizedOutput: gate.body,` |
| 1581 | test-only | `? "synthesizedOutput"` |

#### `scripts/qa/run-final-live-production-validation.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 13 | test-only | `*        GET  /api/admin/sessions/:id/content              -> synthesizedOutput` |
| 307 | test-only | `"GET  /api/admin/sessions/:id/content (admin readback for synthesizedOutput)",` |

#### `scripts/qa/run-final-live-qa-parallel.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 164 | test-only | `const synthesized = row.synthesizedOutput ?? null;` |

#### `scripts/qa/run-final-live-qa.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 213 | test-only | `// order (publicResponse.answer → protocolOutput → synthesizedOutput)` |
| 219 | test-only | `// 'publicResponse.answer' / 'protocolOutput' slots — 'synthesizedOutput'` |
| 263 | test-only | `const synthesized = row.synthesizedOutput ?? null;` |

#### `scripts/qa/run-publish-matrix.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 14 | test-only | `*   lockedRouteFamily \| synthesizedOutput.length \|` |
| 472 | test-only | `//     synthesizedOutput / publicationState / publicationReasonCode /` |
| 507 | test-only | `const synthesizedOutput =` |
| 508 | test-only | `pickString(session, "synthesizedOutput") ??` |
| 509 | test-only | `pickString(aaTelemetry, "synthesizedOutput") ??` |
| 510 | test-only | `pickString(ac, "synthesizedOutput");` |
| 511 | test-only | `const synthesizedOutputLength = synthesizedOutput ? synthesizedOutput.length : 0;` |
| 762 | test-only | `//   lockedRouteFamily \| synthesizedOutput.length \| verified_phase_output_rescue_used \|` |
| 777 | test-only | `"\| lockedRouteFamily \| synthesizedOutput.length \| verified_phase_output_rescue_used \| finalPublicAnswerSource \| publicationState \| publicationReasonCode \| sy...` |

#### `scripts/qa/task1243-repro.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 130 | test-only | `synthLen: row?.synthesizedOutput?.length ?? 0,` |
| 135 | test-only | `synthHead: row?.synthesizedOutput?.slice(0, 400) ?? null,` |
| 136 | test-only | `synthTail: row?.synthesizedOutput && row.synthesizedOutput.length > 800 ? row.synthesizedOutput.slice(-400) : null,` |

#### `scripts/run-lodge-deal-review.mjs` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 158 | test-only | `// synthesizedOutput) and excludes 'standardOutput' by construction so` |
| 183 | test-only | `synthesizedOutputLength: (view.synthesizedOutput \|\| "").length,` |

#### `scripts/save-lodge-artifacts.mjs` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 88 | test-only | `synthesizedOutputLength: (view.synthesizedOutput \|\| "").length,` |

#### `scripts/verify-output-pipeline.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 35 | test-only | `//       'synthesizedOutput:' field writes inside a '.set({ ... })'` |
| 389 | test-only | `// We flag 'synthesizedOutput:' assignments inside a '.set({ ... })'` |
| 476 | test-only | `// Skip TS interface / type-signature lines ('synthesizedOutput: string;').` |
| 477 | test-only | `if (isTypeDeclLineForField(h.excerpt, "synthesizedOutput")) continue;` |
| 486 | test-only | `'Direct synthesizedOutput column writes belong in server/storage.ts ' +` |
| 493 | test-only | `// Inside server/storage.ts itself, every '.set({ synthesizedOutput: … })'` |
| 498 | test-only | `// standardOutput→synthesizedOutput fallback). Look for the token` |
| 509 | test-only | `if (isTypeDeclLineForField(h.excerpt, "synthesizedOutput")) continue;` |
| 519 | test-only | `'Every .set({ synthesizedOutput: … }) write in server/storage.ts ' +` |

#### `server/index.ts` (8: OK mirror=8)

| Line | Classification | Snippet |
|---:|---|---|
| 415 | OK mirror | `synthesizedOutput: s.synthesizedOutput \|\| null,` |
| 442 | OK mirror | `console.log('[RECOVERY] Session ${s.id}: Was finalizing with synthesizedOutput — atomically marked completed');` |
| 449 | OK mirror | `const recoveryIsSynthMissing = finalizeResult.reason?.includes("synthesizedOutput") \|\| finalizeResult.reason?.includes("NULL or empty");` |
| 458 | OK mirror | `details: { previousStatus: "finalizing", reason: finalizeResult.reason \|\| "synthesizedOutput was NULL at recovery", recoveredAt: new Date().toISOString(), se...` |
| 516 | OK mirror | `synthesizedOutputPresent: !!(s.synthesizedOutput && s.synthesizedOutput.trim().length > 0),` |
| 534 | OK mirror | `synthesizedOutput: s.synthesizedOutput \|\| null,` |
| 699 | OK mirror | `const hasFormattedOutput = typeof s.synthesizedOutput === "string" && s.synthesizedOutput.length > 50;` |
| 727 | OK mirror | `synthesizedOutputLength: s.synthesizedOutput?.length ?? 0,` |

#### `server/lib/admin-access-control/ADMIN_USER_RULES.md` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 25 | OK mirror | `or 'synthesizedOutput'; raw phase output is never exposed)` |

#### `server/lib/runtime/ades-containment.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 477 | OK mirror | `// from its candidate pair ('publicDecisionOutput', 'synthesizedOutput').` |
| 500 | OK mirror | `//   - 'synthesizedOutput'     → gate 'synth' slot` |
| 513 | OK mirror | `synthesizedOutput: string \| null;` |
| 522 | OK mirror | `*  (synthesizedOutput) — typically '"canonical_synthesized_output"'. */` |
| 590 | OK mirror | `synth: input.synthesizedOutput,` |

#### `server/lib/runtime/decision-certificate-generator.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 169 | OK mirror | `const v2Output = publicDecisionOutput \|\| session.synthesizedOutput \|\| "";` |

#### `server/lib/runtime/decision-convergence-engine.ts` (9: OK mirror=9)

| Line | Classification | Snippet |
|---:|---|---|
| 19 | OK mirror | `*  - SHA-256 hash of synthesizedOutput is captured before engine runs and` |
| 191 | OK mirror | `synthesizedOutput: string;` |
| 196 | OK mirror | `const { synthesizedOutput, decisionState, aiRaw, sequentialMode } = params;` |
| 200 | OK mirror | `.update(synthesizedOutput)` |
| 244 | OK mirror | `const primaryDecision = classifyOutputToDecisionClass(synthesizedOutput);` |
| 255 | OK mirror | `divergenceReasons.push('classifyDecisionType(synthesizedOutput)="${primaryDecision}" ≠ convergence winner="${postNormalizationWinner}"');` |
| 268 | OK mirror | `// Integrity check: synthesizedOutput must not have mutated during execution` |
| 269 | OK mirror | `const hashAfter = createHash("sha256").update(synthesizedOutput).digest("hex");` |
| 273 | OK mirror | `reason: "synthesizedOutput hash changed during convergence engine execution — integrity violation",` |

#### `server/lib/runtime/decision-state.ts` (47: OK mirror=47)

| Line | Classification | Snippet |
|---:|---|---|
| 734 | OK mirror | `synthesizedOutput: string,` |
| 739 | OK mirror | `let current = await generatePublicOutputFields(state, synthesizedOutput, userInput);` |
| 757 | OK mirror | `const confResult = await evaluateConfidence(synthesizedOutput, userInput);` |
| 958 | OK mirror | `synthesizedOutput: string,` |
| 976 | OK mirror | `state.finalDecision = extractSection(synthesizedOutput, "DECISION");` |
| 977 | OK mirror | `state.primaryRisk = extractSection(synthesizedOutput, "PRIMARY RISK") \|\|` |
| 978 | OK mirror | `extractSection(synthesizedOutput, "PRIMARY FAILURE CONDITION") \|\|` |
| 979 | OK mirror | `extractSection(synthesizedOutput, "SINGLE POINT OF FAILURE");` |
| 980 | OK mirror | `state.rejectedAlternative = extractSection(synthesizedOutput, "DO NOT");` |
| 981 | OK mirror | `const synthesisDominant = extractSection(synthesizedOutput, "DOMINANT CONSTRAINT") \|\|` |
| 982 | OK mirror | `extractBulletAfter(synthesizedOutput, "RATIONALE");` |
| 989 | OK mirror | `const reversalThreshold = extractSection(synthesizedOutput, "DECISION REVERSAL CONDITION") \|\|` |
| 990 | OK mirror | `extractSection(synthesizedOutput, "WHAT WOULD MAKE THIS DECISION WRONG TOMORROW") \|\|` |
| 991 | OK mirror | `extractSection(synthesizedOutput, "WHAT WOULD MAKE THIS WRONG");` |
| 993 | OK mirror | `const stabilityVerdict = extractLabeledValue(synthesizedOutput, "STABILITY VERDICT") as DecisionState["stability"]["stabilityVerdict"];` |
| 994 | OK mirror | `const volatilityLevel = extractLabeledValue(synthesizedOutput, "VOLATILITY LEVEL") as DecisionState["stability"]["volatilityLevel"];` |
| 995 | OK mirror | `const confidenceScore = extractNumericValue(synthesizedOutput, "CONFIDENCE SCORE");` |
| 1003 | OK mirror | `contradictionCount: countMatches(synthesizedOutput, /CONTRADICTION/gi),` |
| 1006 | OK mirror | `const pressureVerdict = extractLabeledValue(synthesizedOutput, "PRESSURE VERDICT") as DecisionState["pressure"]["pressureVerdict"];` |
| 1007 | OK mirror | `const resilienceScore = extractNumericValue(synthesizedOutput, "RESILIENCE SCORE");` |
| 1008 | OK mirror | `const criticalFailureMode = extractSection(synthesizedOutput, "CRITICAL FAILURE MODE");` |
| 1009 | OK mirror | `const breakpoint = extractSection(synthesizedOutput, "BREAKPOINT");` |
| 1018 | OK mirror | `const executionObjective = extractSection(synthesizedOutput, "EXECUTION OBJECTIVE");` |
| 1019 | OK mirror | `const commitmentVerdict = extractLabeledValue(synthesizedOutput, "COMMITMENT VERDICT") as DecisionState["execution"]["commitmentVerdict"];` |
| 1020 | OK mirror | `const doThisNow = extractFirstNumberedItem(synthesizedOutput, "NEXT 3 ACTIONS") \|\|` |
| 1021 | OK mirror | `extractFirstNumberedItem(synthesizedOutput, "CRITICAL ACTIONS") \|\|` |
| 1022 | OK mirror | `extractSection(synthesizedOutput, "DO THIS NOW");` |
| 1023 | OK mirror | `const doThisNext = extractNthNumberedItem(synthesizedOutput, "NEXT 3 ACTIONS", 2) \|\|` |
| 1024 | OK mirror | `extractSection(synthesizedOutput, "DO THIS NEXT");` |
| 1025 | OK mirror | `const doNotDo = extractSection(synthesizedOutput, "DO NOT DO") \|\|` |
| 1026 | OK mirror | `extractSection(synthesizedOutput, "DO NOT");` |
| 1027 | OK mirror | `const checkpoint = extractSection(synthesizedOutput, "CHECKPOINT");` |
| 1028 | OK mirror | `const criticalActions = extractNumberedList(synthesizedOutput, "CRITICAL ACTIONS") \|\|` |
| 1029 | OK mirror | `extractNumberedList(synthesizedOutput, "NEXT 3 ACTIONS") \|\| [];` |
| 1035 | OK mirror | `executionReadinessScore: extractNumericValue(synthesizedOutput, "EXECUTION READINESS") ?? null,` |
| 1042 | OK mirror | `const monitoringInterval = extractSection(synthesizedOutput, "MONITORING INTERVAL");` |
| 1043 | OK mirror | `const whatToMonitor = extractNumberedList(synthesizedOutput, "WHAT TO MONITOR WEEKLY") \|\| [];` |
| 1056 | OK mirror | `const assumptions = extractAssumptions(synthesizedOutput);` |
| 1069 | OK mirror | `state.baselineContrastLine = extractBaselineContrastLine(synthesizedOutput, userInput);` |
| 1119 | OK mirror | `function extractBaselineContrastLine(synthesizedOutput: string, userInput: string): string \| null {` |
| 1120 | OK mirror | `const whatNormalAI = extractSection(synthesizedOutput, "WHAT NORMAL AI WOULD DO");` |
| 1130 | OK mirror | `const gptFailureIdx = synthesizedOutput.indexOf("GPT FAILURE:");` |
| 1133 | OK mirror | `const afterGptFailure = synthesizedOutput.slice(gptFailureIdx + "GPT FAILURE:".length);` |
| 1427 | OK mirror | `synthesizedOutput: string,` |
| 1445 | OK mirror | `${synthesizedOutput.slice(0, 6000)}` |
| 1539 | OK mirror | `synthesizedOutput: string,` |
| 1542 | OK mirror | `return generatePublicOutputFields(state, synthesizedOutput, userInput);` |

#### `server/lib/runtime/delivery-gate.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 69 | OK mirror | `synthesizedOutput: string;` |
| 299 | OK mirror | `synthesizedOutput: string \| null;` |
| 341 | OK mirror | `// Falling back to synthesizedOutput is not acceptable — it bypasses field checks.` |
| 399 | OK mirror | `const primaryOutput = params.synthesizedOutput \|\| "";` |

#### `server/lib/runtime/final-answer-resolver.ts` (45: OK mirror=45)

| Line | Classification | Snippet |
|---:|---|---|
| 124 | OK mirror | `// last 'phase_passed' audit-log row when 'synthesizedOutput' is empty.` |
| 137 | OK mirror | `// When the certified synthesis path produces no deliverable (synthesizedOutput` |
| 494 | OK mirror | `synthesizedOutput?: string \| null;` |
| 549 | OK mirror | `* rung's gates pass (synthesizedOutput empty, body trims to ≥ 200 chars,` |
| 555 | OK mirror | `* 'synthesizedOutput' is non-empty). The resolver itself never reads` |
| 597 | OK mirror | `synthesizedOutput,` |
| 734 | OK mirror | `delivered: attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput }),` |
| 810 | OK mirror | `delivered: attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput }),` |
| 879 | OK mirror | `if (typeof synthesizedOutput !== "string") return null;` |
| 880 | OK mirror | `const trimmed = synthesizedOutput.trim();` |
| 922 | OK mirror | `typeof synthesizedOutput === "string" ? synthesizedOutput.trim().length : 0;` |
| 956 | OK mirror | `return attachTerminalAssessment(result, { synthesizedOutput, standardOutput });` |
| 1083 | OK mirror | `return attachTerminalAssessment(hardWithheldResult, { synthesizedOutput, standardOutput });` |
| 1120 | OK mirror | `return attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput });` |
| 1138 | OK mirror | `if (synthesizedOutput && typeof synthesizedOutput === "string") {` |
| 1140 | OK mirror | `const synth = synthesizedOutput.trim();` |
| 1145 | OK mirror | `rejectCandidate("synthesizedOutput", 'non-deliverable artifact (${nonDeliverable})');` |
| 1149 | OK mirror | `rejectCandidate("synthesizedOutput", "too short or structurally invalid");` |
| 1153 | OK mirror | `rejectCandidate("synthesizedOutput", 'canonical shell parse failed: ${shellParse.reason}');` |
| 1160 | OK mirror | `"synthesizedOutput",` |
| 1224 | OK mirror | `// Defense-in-depth: when 'synthesizedOutput' is empty/whitespace AND the` |
| 1236 | OK mirror | `//   (a) 'synthesizedOutput' is empty/whitespace` |
| 1247 | OK mirror | `!synthesizedOutput \|\| synthesizedOutput.trim().length === 0;` |
| 1287 | OK mirror | `"rescue from last phase_passed audit log (synthesizedOutput empty)",` |
| 1294 | OK mirror | `// If a synthesizedOutput existed but failed strict canonical-shell parsing` |
| 1307 | OK mirror | `typeof synthesizedOutput === "string" &&` |
| 1308 | OK mirror | `synthesizedOutput.trim().length > 0 &&` |
| 1309 | OK mirror | `!containsNonDeliverableArtifact(synthesizedOutput)` |
| 1311 | OK mirror | `const recovery = normalizeSynthesisOutput({ raw: synthesizedOutput });` |
| 1315 | OK mirror | `raw_output: synthesizedOutput,` |
| 1427 | OK mirror | `return attachTerminalAssessment(fallback, { synthesizedOutput, standardOutput });` |
| 1433 | OK mirror | `// substantively usable answer exists in the synthesizedOutput. The resolver` |
| 1459 | OK mirror | `typeof synthesizedOutput === "string" &&` |
| 1460 | OK mirror | `hasUsableAnswerText(synthesizedOutput) &&` |
| 1461 | OK mirror | `!containsNonDeliverableArtifact(synthesizedOutput) &&` |
| 1471 | OK mirror | `const rescueText = synthesizedOutput.trim();` |
| 1475 | OK mirror | `"task_911_usable_answer_rescue: surfaced synthesizedOutput as PROVISIONAL instead of withhold (substantive content present, certification path incomplete)",` |
| 1484 | OK mirror | `reason: "task_911_usable_answer_rescue:synthesizedOutput",` |
| 1499 | OK mirror | `return attachTerminalAssessment(rescued, { synthesizedOutput, standardOutput });` |
| 1507 | OK mirror | `// The synthesizedOutput (when present and non-empty) is forwarded as` |
| 1517 | OK mirror | `typeof synthesizedOutput === "string" && synthesizedOutput.trim().length > 0` |
| 1518 | OK mirror | `? synthesizedOutput` |
| 1577 | OK mirror | `return attachTerminalAssessment(withheldResult, { synthesizedOutput, standardOutput });` |
| 1585 | OK mirror | `raw: { synthesizedOutput?: string \| null; standardOutput?: string \| null },` |
| 1600 | OK mirror | `synthesizedOutput: raw.synthesizedOutput ?? null,` |

#### `server/lib/runtime/final-answer-synthesizer.ts` (70: OK mirror=70)

| Line | Classification | Snippet |
|---:|---|---|
| 134 | OK mirror | `synthesizedOutput: string;` |
| 179 | OK mirror | `* empty 'synthesizedOutput', the resolver's normal fall-through to` |
| 6551 | OK mirror | `if (preserveFlag && !currentResult.bestDecisionPayload && currentResult.synthesizedOutput) {` |
| 6552 | OK mirror | `const usable = evaluateUsableDecision(currentResult.synthesizedOutput);` |
| 6554 | OK mirror | `const snapshot = lockBestDecisionPayload(currentResult.synthesizedOutput, {` |
| 6583 | OK mirror | `const guard = await repairMissingIntentPostSynthesis(currentResult.synthesizedOutput, userInput, requiredIntents, systemPrompt);` |
| 6603 | OK mirror | `synthesizedOutput: guard.output,` |
| 6640 | OK mirror | `let depthLayer = currentResult.synthesizedOutput;` |
| 6650 | OK mirror | `currentResult.synthesizedOutput = reValidated.output;` |
| 6658 | OK mirror | `currentResult.synthesizedOutput = depthLayer;` |
| 6669 | OK mirror | `currentResult.synthesizedOutput = scanValidated.output;` |
| 6678 | OK mirror | `currentResult.synthesizedOutput = stripCrossDomainTerms(scanValidated.output);` |
| 6698 | OK mirror | `if (currentResult.synthesizedOutput && currentResult.synthesizedOutput.trim().length > 0 && routeProfile !== "express") {` |
| 6727 | OK mirror | `currentResult.synthesizedOutput &&` |
| 6736 | OK mirror | `currentResult.synthesizedOutput,` |
| 6743 | OK mirror | `synthesizedOutput: guardResult.output,` |
| 6757 | OK mirror | `if (currentResult.synthesizedOutput) {` |
| 6759 | OK mirror | `const output = currentResult.synthesizedOutput;` |
| 6890 | OK mirror | `if (currentResult.synthesizedOutput) {` |
| 6927 | OK mirror | `let sanitized = currentResult.synthesizedOutput;` |
| 6945 | OK mirror | `currentResult = { ...currentResult, synthesizedOutput: sanitized };` |
| 6954 | OK mirror | `if (currentResult.synthesizedOutput && currentResult.synthesizedOutput.length > 0) {` |
| 6958 | OK mirror | `output: currentResult.synthesizedOutput,` |
| 6963 | OK mirror | `if (sharpening.output && sharpening.output !== currentResult.synthesizedOutput) {` |
| 6964 | OK mirror | `currentResult = { ...currentResult, synthesizedOutput: sharpening.output };` |
| 6982 | OK mirror | `const parts = result.synthesizedOutput.split(scanHeaderSeparator);` |
| 6984 | OK mirror | `let depthBody = result.synthesizedOutput;` |
| 7077 | OK mirror | `synthesizedOutput: finalOutput,` |
| 7099 | OK mirror | `const output = result.synthesizedOutput;` |
| 7121 | OK mirror | `synthesizedOutput: repairInstructionViolations(result.synthesizedOutput, state.userInstructionFlags),` |
| 7160 | OK mirror | `${currentResult.synthesizedOutput}` |
| 7196 | OK mirror | `currentResult.synthesizedOutput += separator + stabilityResult.output;` |
| 7207 | OK mirror | `currentResult.synthesizedOutput += failBlock;` |
| 7215 | OK mirror | `currentResult.synthesizedOutput += failBlock;` |
| 7226 | OK mirror | `currentResult.synthesizedOutput += blockMsg;` |
| 7248 | OK mirror | `${currentResult.synthesizedOutput}` |
| 7295 | OK mirror | `currentResult.synthesizedOutput += separator + phase3Output;` |
| 7306 | OK mirror | `currentResult.synthesizedOutput += failBlock;` |
| 7314 | OK mirror | `currentResult.synthesizedOutput += failBlock;` |
| 7321 | OK mirror | `currentResult.synthesizedOutput += blockMsg;` |
| 7343 | OK mirror | `${currentResult.synthesizedOutput}` |
| 7386 | OK mirror | `currentResult.synthesizedOutput += separator + phase4Output;` |
| 7397 | OK mirror | `currentResult.synthesizedOutput += failBlock;` |
| 7405 | OK mirror | `currentResult.synthesizedOutput += failBlock;` |
| 7411 | OK mirror | `currentResult.synthesizedOutput += blockMsg;` |
| 7437 | OK mirror | `${currentResult.synthesizedOutput}` |
| 7479 | OK mirror | `currentResult.synthesizedOutput += separator + monitoringResult.output;` |
| 7490 | OK mirror | `currentResult.synthesizedOutput += failBlock;` |
| 7498 | OK mirror | `currentResult.synthesizedOutput += failBlock;` |
| 7507 | OK mirror | `const finalInstructionCheck = validateInstructionCompliance(currentResult.synthesizedOutput, state.userInstructionFlags);` |
| 7510 | OK mirror | `currentResult.synthesizedOutput = repairInstructionViolations(currentResult.synthesizedOutput, state.userInstructionFlags);` |
| 7538 | OK mirror | `*        synthesizedOutput so the resolver's normal fall-through to the` |
| 7557 | OK mirror | `if (!result.synthesizedOutput \|\| result.synthesizedOutput.trim().length === 0) {` |
| 7563 | OK mirror | `? 'empty synthesizedOutput; upstream reason: ${result.synthesisFailureReason}'` |
| 7564 | OK mirror | `: "empty synthesizedOutput",` |
| 7576 | OK mirror | `candidate: result.synthesizedOutput,` |
| 7586 | OK mirror | `'route=${routeFamily ?? "unmapped"} sessionId=${input.sessionId ?? "n/a"} candidateLen=${result.synthesizedOutput.length}',` |
| 7595 | OK mirror | `synthesizedOutput: "",` |
| 7677 | OK mirror | `synthesizedOutput: "",` |
| 7760 | OK mirror | `synthesizedOutput: primary.output,` |
| 7802 | OK mirror | `return { ...step1Result, synthesizedOutput: combinedOutput };` |
| 7852 | OK mirror | `synthesizedOutput: disclaimerOutput,` |
| 7889 | OK mirror | `synthesizedOutput: retry1.output,` |
| 7910 | OK mirror | `return { ...step2Base, synthesizedOutput: combinedOutput };` |
| 7954 | OK mirror | `synthesizedOutput: reduced.output,` |
| 7975 | OK mirror | `return { ...step3Base, synthesizedOutput: combinedOutput };` |
| 8016 | OK mirror | `synthesizedOutput: fallback.output,` |
| 8037 | OK mirror | `return { ...step4Base, synthesizedOutput: combinedOutput };` |
| 8093 | OK mirror | `synthesizedOutput: failsafe.output,` |
| 8114 | OK mirror | `return { ...step5Base, synthesizedOutput: combinedOutput };` |

#### `server/lib/runtime/finalization-gate.ts` (16: OK mirror=16)

| Line | Classification | Snippet |
|---:|---|---|
| 180 | OK mirror | `const synth = (session?.synthesizedOutput \|\| "") as string;` |
| 210 | OK mirror | `synthesizedOutput: synth \|\| fpa \|\| null,` |
| 1036 | OK mirror | `const hasSynthesizedOutput = !!(session.synthesizedOutput && session.synthesizedOutput.length > 10);` |
| 1161 | OK mirror | `// and 'synthesizedOutput' (canonical). Removing the literal here makes any` |
| 1166 | OK mirror | `const synthesizedOutputText = session.synthesizedOutput && session.synthesizedOutput.length > 10` |
| 1167 | OK mirror | `? session.synthesizedOutput : null;` |
| 1170 | OK mirror | `// Fallback candidate: synthesizedOutput (canonical synth body).` |
| 1203 | OK mirror | `// ladder over '(publicDecisionOutput, synthesizedOutput)':` |
| 1212 | OK mirror | `// gate (slot mapping: synthesizedOutput → 'synth',` |
| 1236 | OK mirror | `synthesizedOutput: synthesizedOutputText,` |
| 1346 | OK mirror | `// downstream rendering reads the persisted synthesizedOutput` |
| 1370 | OK mirror | `// finalOutputText is always derived from the hierarchy-selected canonical output (synthesizedOutput)` |
| 1372 | OK mirror | `// Re-fetch the updated synthesizedOutput, or fall back to pre-gate values if gate was skipped.` |
| 1384 | OK mirror | `// approved a body and the wrapper persisted it as synthesizedOutput.` |
| 1392 | OK mirror | `const postGateSynthesized = (await storage.getSession(sessionId))?.synthesizedOutput \|\| "";` |
| 1705 | OK mirror | `session?.synthesizedOutput ??` |

#### `server/lib/runtime/finalization-rescue.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 10 | OK mirror | `//     'synthesizedOutput' is non-empty, attempts an atomic finalize.` |
| 17 | OK mirror | `// Sessions in 'finalizing' WITHOUT synthesizedOutput are intentionally NOT` |
| 81 | OK mirror | `const hasSynth = !!(s.synthesizedOutput && s.synthesizedOutput.trim().length > 0);` |
| 96 | OK mirror | `synthesizedOutput: s.synthesizedOutput \|\| null,` |

#### `server/lib/runtime/output/artifact-for-session.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 93 | OK mirror | `asString(session.synthesizedOutput);` |

#### `server/lib/runtime/output/canonical-publication-decision.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 41 | OK mirror | `synthesizedOutput: string \| null \| undefined;` |
| 325 | OK mirror | `// an empty 'synthesizedOutput' (the rescue trigger) and short-circuit` |
| 338 | OK mirror | `synthesizedOutput: inputs.synthesizedOutput ?? null,` |

#### `server/lib/runtime/output/public-response-for-session.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 88 | OK mirror | `const synthesized = (session.synthesizedOutput as string \| null) \|\| null;` |
| 219 | OK mirror | `// The historical behaviour read 'session.synthesizedOutput' raw and handed` |
| 226 | OK mirror | `//   synthesizedOutput → standardOutput → snapshot recovery → null.` |

#### `server/lib/runtime/phase-controller.ts` (66: OK mirror=66)

| Line | Classification | Snippet |
|---:|---|---|
| 181 | OK mirror | `// last 'phase_passed' audit-log row when 'synthesizedOutput' is empty.` |
| 266 | OK mirror | `synthesizedOutput: string \| null \| undefined;` |
| 273 | OK mirror | `const { synthesizedOutput, publicDecisionOutput, userInput } = params;` |
| 276 | OK mirror | `if (synthesizedOutput && typeof synthesizedOutput === "string") {` |
| 277 | OK mirror | `const synth = synthesizedOutput.trim();` |
| 456 | OK mirror | `// 'synthesizedOutput' is empty/whitespace — every healthy session` |
| 465 | OK mirror | `synthesizedOutput: string \| null;` |
| 489 | OK mirror | `const synth = args.synthesizedOutput;` |
| 1077 | OK mirror | `const capSynthRaw = preFinalizeSession?.synthesizedOutput ?? "";` |
| 1431 | OK mirror | `// Real-column mapping: synthesizedOutput \|\| ai.finalPublicAnswer \|\| standardOutput.` |
| 1435 | OK mirror | `(currentSession?.synthesizedOutput \|\| "") \|\|` |
| 1897 | OK mirror | `const synthFormatted = synthSession?.synthesizedOutput \|\| "";` |
| 2225 | OK mirror | `// written synthesizedOutput instead of returning a stale (null)` |
| 2228 | OK mirror | `// synthesizedOutput=null and reports` |
| 2577 | OK mirror | `const cleanup = tailMod.cleanupOutputTail(synthResult.synthesizedOutput);` |
| 2579 | OK mirror | `synthResult.synthesizedOutput = cleanup.cleaned;` |
| 2586 | OK mirror | `synthResult.synthesizedOutput,` |
| 2597 | OK mirror | `// write site. An empty synthesizedOutput here would silently bypass` |
| 2607 | OK mirror | `const _task1250SynthBody = synthResult.synthesizedOutput;` |
| 2610 | OK mirror | `'[TASK1250][phase-controller] Refusing to persist empty synthesizedOutput at the main synth write site (sessionId=${sessionId}, type=${typeof _task1250SynthB...` |
| 2613 | OK mirror | `await storage.updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput);` |
| 2616 | OK mirror | `// observes the freshly written synthesizedOutput. The storage writer` |
| 2667 | OK mirror | `outputLength: synthResult.synthesizedOutput.length,` |
| 2705 | OK mirror | `outputLength: synthResult.synthesizedOutput.length,` |
| 2711 | OK mirror | `// present alongside the newly written processed derivative (synthesizedOutput).` |
| 2712 | OK mirror | `// Correct ordering: standardOutput written BEFORE synthesis → synthesizedOutput written here.` |
| 2718 | OK mirror | `console.warn('[BASELINE-CONTRACT] Session ${sessionId}: synthesis_completion — synthesizedOutput written but standardOutput is absent or short (len=${synthCh...` |
| 2725 | OK mirror | `synthesizedOutputLength: synthResult.synthesizedOutput.length,` |
| 2732 | OK mirror | `console.log('[SYNTHESIS] Session ${sessionId}: Synthesis complete via ${synthResult.synthesisModeUsed} (${synthResult.synthesizedOutput.length} chars, attemp...` |
| 2758 | OK mirror | `synthResult.synthesizedOutput,` |
| 2791 | OK mirror | `synthResult.synthesizedOutput,` |
| 2816 | OK mirror | `synthResult.synthesizedOutput,` |
| 2980 | OK mirror | `synthesizedOutput: synthResult.synthesizedOutput,` |
| 3063 | OK mirror | `// derivative (synthesizedOutput or publicDecisionOutput) exists. Detects source-field swap.` |
| 3067 | OK mirror | `(typeof postSynthSession?.synthesizedOutput === "string" && postSynthSession.synthesizedOutput.length > 50);` |
| 3072 | OK mirror | `hasSynthesizedOutput: typeof postSynthSession?.synthesizedOutput === "string",` |
| 3079 | OK mirror | `if (!postSynthSession?.synthesizedOutput) {` |
| 3125 | OK mirror | `// phase snapshot's synthesizedOutput pinned to null. Without` |
| 3232 | OK mirror | `const adesTargetOutput = preAdesSession?.synthesizedOutput \|\| preAdesSession?.standardOutput \|\| "";` |
| 3286 | OK mirror | `const currentSynthOutput = (await getCachedSession(sessionId))?.synthesizedOutput ?? adesOutput;` |
| 3349 | OK mirror | `// as synthesizedOutput, causing false-positive delivery gate failures for valid prompts.` |
| 3474 | OK mirror | `synthesizedOutput: null,` |
| 3564 | OK mirror | `// phase rerun's updated 'synthesizedOutput' / 'publicDecisionOutput' /` |
| 3784 | OK mirror | `// synthesizedOutput / publicDecisionOutput / etc.) are observed. Without` |
| 3803 | OK mirror | `synthesizedOutput: deliverySession?.synthesizedOutput \|\| null,` |
| 3879 | OK mirror | `synthesizedOutput: deliverySession?.synthesizedOutput ?? null,` |
| 3898 | OK mirror | `synthesizedOutput: deliverySession?.synthesizedOutput ?? null,` |
| 3916 | OK mirror | `&& typeof deliverySession?.synthesizedOutput === "string"` |
| 3917 | OK mirror | `&& (deliverySession.synthesizedOutput as string).trim().length > 0;` |
| 3975 | OK mirror | `synthesizedOutput: deliverySession?.synthesizedOutput ?? null,` |
| 4082 | OK mirror | `advisoryReleasePayload = renderAdvisoryPayload(deliverySession!.synthesizedOutput as string);` |
| 4105 | OK mirror | `synthesizedOutput: null,` |
| 4152 | OK mirror | `synthesizedOutput: deliverySession?.synthesizedOutput ?? null,` |
| 4314 | OK mirror | `// No post-delivery path may overwrite publicDecisionOutput or synthesizedOutput` |
| 4368 | OK mirror | `// Cost guard: ONLY queries 'audit_logs' when 'synthesizedOutput' is` |
| 4385 | OK mirror | `synthesizedOutput: deliverySession?.synthesizedOutput ?? null,` |
| 4400 | OK mirror | `synthesizedOutput: deliverySession?.synthesizedOutput,` |
| 4451 | OK mirror | `synthesizedOutput: deliverySession?.synthesizedOutput \|\| "",` |
| 4553 | OK mirror | `synthesizedOutput: finalPublicAnswer ?? null,` |
| 4612 | OK mirror | `synthesizedOutput: failClosedSession?.synthesizedOutput ?? null,` |
| 4692 | OK mirror | `synthesizedOutput: certifiedPathSession?.synthesizedOutput ?? null,` |
| 4819 | OK mirror | `hasDeliverable: (finalPublicAnswer && finalPublicAnswer.length > 0) \|\| (deliverySession?.synthesizedOutput?.length ?? 0) > 0,` |
| 4896 | OK mirror | `synthesizedOutputExists: typeof deliverySession?.synthesizedOutput === "string" && (deliverySession.synthesizedOutput as string).length > 0,` |
| 4960 | OK mirror | `synthesizedOutputLength: deliveredPayloadSnapshot.synthesizedOutput.length,` |
| 5023 | OK mirror | `synthesizedOutputExists: typeof deliverySession?.synthesizedOutput === "string" && (deliverySession.synthesizedOutput as string).length > 0,` |
| 5599 | OK mirror | `const synth = session.synthesizedOutput \|\| session.standardOutput;` |

#### `server/lib/runtime/prompt-inspector.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 104 | OK mirror | `{ description: "Internal term: synthesizedOutput", regex: /\bsynthesizedOutput\b/ },` |

#### `server/lib/runtime/publication-state.ts` (8: OK mirror=8)

| Line | Classification | Snippet |
|---:|---|---|
| 36 | OK mirror | `synthesizedOutput: string \| null \| undefined;` |
| 72 | OK mirror | `*  short-circuit since 'synthesizedOutput' is empty by construction on` |
| 145 | OK mirror | `if (isSubstantiveOutput(input.synthesizedOutput)) {` |
| 159 | OK mirror | `// as advisory: 'synthesizedOutput' is empty by construction on this path` |
| 163 | OK mirror | `// Must run BEFORE the '!isSubstantiveOutput(input.synthesizedOutput)'` |
| 199 | OK mirror | `if (!isSubstantiveOutput(input.synthesizedOutput)) {` |
| 330 | OK mirror | `export function renderAdvisoryPayload(synthesizedOutput: string): string {` |
| 332 | OK mirror | `return '> ${c.header}\n\n${synthesizedOutput.trim()}\n\n---\n\n${c.footer}';` |

#### `server/lib/runtime/route-families.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 110 | OK mirror | `// from the last 'phase_passed' audit-log row when 'synthesizedOutput'` |

#### `server/lib/runtime/session-delivery-tier.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 49 | OK mirror | `finalPublicAnswer: session.synthesizedOutput \|\| session.standardOutput \|\| null,` |
| 56 | OK mirror | `synthesizedOutput: session.synthesizedOutput \|\| null,` |

#### `server/lib/runtime/session-state-guards.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 116 | OK mirror | `synthesizedOutput?: string \| null;` |

#### `server/lib/runtime/session-state-transitions.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 59 | OK mirror | `const synth = (session?.synthesizedOutput \|\| "") as string;` |
| 77 | OK mirror | `synthesizedOutput: synth \|\| fpa \|\| null,` |

#### `server/lib/runtime/snapshot-diff.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 7 | OK mirror | `* e.g. "deliveredPayloadSnapshot.synthesizedOutput", "advisoryWarnings[2]".` |

#### `server/lib/runtime/system-evolution-hook.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 46 | OK mirror | `(deliveredPayload?.synthesizedOutput as string) \|\|` |
| 48 | OK mirror | `(session?.synthesizedOutput as string) \|\|` |

#### `server/lib/runtime/terminal-assessment-helpers.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 47 | OK mirror | `*   - synthesizedOutput / standardOutput for the rescue path.` |
| 60 | OK mirror | `synthesizedOutput: string \| null;` |
| 71 | OK mirror | `"outputStatus" \| "finalStatus" \| "synthesizedOutput" \| "standardOutput" \| "adaptiveIntelligence" \| "terminalTruthSnapshot"` |
| 99 | OK mirror | `session.synthesizedOutput,` |
| 136 | OK mirror | `synthesizedOutput: session.synthesizedOutput ?? null,` |

#### `server/lib/runtime/terminal-authority.ts` (10: OK mirror=10)

| Line | Classification | Snippet |
|---:|---|---|
| 14 | OK mirror | `*  - synthesizedOutput (the body the user reads)` |
| 20 | OK mirror | `* real Drizzle columns are camelCase ('publicationState', 'synthesizedOutput',` |
| 26 | OK mirror | `* outgoing answer body is 'synthesizedOutput'.` |
| 182 | OK mirror | `* Real columns: 'synthesizedOutput \|\| (adaptiveIntelligence.finalPublicAnswer) \|\| standardOutput'.` |
| 186 | OK mirror | `const synth = (session.synthesizedOutput \|\| "") as string;` |
| 196 | OK mirror | `// The non-canonical legacy strings ("synthesizedOutput",` |
| 353 | OK mirror | `changedFields.push("synthesizedOutput");` |
| 356 | OK mirror | `console.warn('[TERMINAL-AUTHORITY] synthesizedOutput update failed for ${sessionId}:', e);` |
| 460 | OK mirror | `changedFields.push("synthesizedOutput");` |
| 462 | OK mirror | `console.warn('[TERMINAL-AUTHORITY] synthesizedOutput update failed for ${sessionId}:', e);` |

#### `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` (12: OK mirror=12)

| Line | Classification | Snippet |
|---:|---|---|
| 126 | OK mirror | `synthesizedOutput: string \| null \| undefined;` |
| 177 | OK mirror | `): { body: string; source: "synthesizedOutput" \| "protocolOutput" \| "none" } {` |
| 194 | OK mirror | `if (s.length > 0) return { body: s, source: "synthesizedOutput" };` |
| 240 | OK mirror | `return "synthesizedOutput";` |
| 258 | OK mirror | `const synth = sanitizePublicOutput(input.synthesizedOutput).trim();` |
| 641 | OK mirror | `synthesizedOutput: input.synthesizedOutput,` |
| 650 | OK mirror | `//     'synthesizedOutput' mirror rule at persist time.` |
| 657 | OK mirror | `synth: input.synthesizedOutput,` |
| 676 | OK mirror | `input.synthesizedOutput,` |
| 719 | OK mirror | `input.synthesizedOutput,` |
| 849 | OK mirror | `input.synthesizedOutput,` |
| 1056 | OK mirror | `synthesizedOutput: null,` |

#### `server/lib/runtime/terminal-outcome/view-projector.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 39 | OK mirror | `synthesizedOutput: string \| null;` |
| 128 | OK mirror | `sanitizePublicOutput(input.synthesizedOutput ?? ""),` |
| 192 | OK mirror | `sanitizePublicOutput(envelope.finalAnswer ?? input.synthesizedOutput ?? ""),` |

#### `server/lib/runtime/terminal-truth-snapshot.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 54 | OK mirror | `/** 3. Does a synthesizedOutput exist in DB? */` |
| 769 | OK mirror | `/** Whether synthesizedOutput was present at delivery time. */` |
| 828 | OK mirror | `const synthesizedOutputExistsFromDB = typeof session.synthesizedOutput === "string" && session.synthesizedOutput.length > 0;` |

#### `server/lib/runtime/value-per-run.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 62 | OK mirror | `const publicOutput = (ai.publicDecisionOutput as string) \|\| session.synthesizedOutput \|\| session.standardOutput;` |

#### `server/lib/share-og-tags.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 57 | OK mirror | `const rawSummarySource = (session.synthesizedOutput \|\| session.standardOutput \|\| "").toString();` |

#### `server/lib/validation/campaign-runner.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 347 | OK mirror | `synthesizedOutput: string \| null;` |
| 376 | OK mirror | `const synthesizedOutput = typeof session?.synthesizedOutput === "string" ? session.synthesizedOutput : null;` |
| 400 | OK mirror | `synthesizedOutput,` |
| 568 | OK mirror | `artifact.final_synthesized_output = facts.synthesizedOutput;` |
| 569 | OK mirror | `artifact.final_synthesized_output_chars = facts.synthesizedOutput ? facts.synthesizedOutput.length : 0;` |

#### `server/routes.ts` (75: OK mirror=75)

| Line | Classification | Snippet |
|---:|---|---|
| 518 | OK mirror | `if (reason.includes("synthesizedOutput") \|\| reason.includes("NULL or empty")) return "synthesized_output_missing";` |
| 538 | OK mirror | `const rawSynth = preFinalizeSession?.synthesizedOutput;` |
| 591 | OK mirror | `// non-empty synthesizedOutput. If we cannot confirm either, force "failed".` |
| 598 | OK mirror | `persistedSynth = persistedSession?.synthesizedOutput ?? null;` |
| 612 | OK mirror | `console.error('[FINALIZATION-GATE] Session ${sessionId}: atomicFinalizeSession succeeded but synthesizedOutput absent — forcing failed');` |
| 614 | OK mirror | `await safeLog("finalization_checkpoint_failed", { stage: "db_write", reason: "synthesized_output_missing", error: "completed but synthesizedOutput absent aft...` |
| 615 | OK mirror | `await forceTerminalFailed("db_write", "synthesized_output_missing", "completed but synthesizedOutput absent after atomic write");` |
| 656 | OK mirror | `const postSynth = postFailSession?.synthesizedOutput;` |
| 1087 | OK mirror | `if (partialResult?.synthesizedOutput) {` |
| 1089 | OK mirror | `await storage.updateSessionSynthesizedOutput(sessionId, partialResult.synthesizedOutput + partialWarning);` |
| 1097 | OK mirror | `synthesizedOutput: partialResult.synthesizedOutput + partialWarning,` |
| 1181 | OK mirror | `if (partialResult?.synthesizedOutput) {` |
| 1183 | OK mirror | `await storage.updateSessionSynthesizedOutput(sessionId, partialResult.synthesizedOutput + partialWarning);` |
| 1624 | OK mirror | `const isSynthesisMissing = finalizeResult.reason?.includes("synthesizedOutput") \|\| finalizeResult.reason?.includes("NULL or empty");` |
| 1647 | OK mirror | `if (gateCheckSession.synthesizedOutput && gateCheckSession.routeProfile === "decision") {` |
| 1655 | OK mirror | `gateCheckSession.synthesizedOutput,` |
| 1798 | OK mirror | `if (preSynthSession && (preSynthSession.status === "completed" \|\| preSynthSession.status === "completed_with_errors" \|\| preSynthSession.status === "finalizin...` |
| 1799 | OK mirror | `console.log('[SYNTHESIS] Session ${sessionId}: triggered from runSequentialLoop completion (fallback — synthesizedOutput was null)');` |
| 1854 | OK mirror | `await storage.updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput);` |
| 1858 | OK mirror | `const governorDecisionType = classifyDecisionType(synthResult.synthesizedOutput);` |
| 1862 | OK mirror | `const underdeterminedOutput = formatUnderdeterminedOutput(synthResult.synthesizedOutput);` |
| 1871 | OK mirror | `outputLength: synthResult.synthesizedOutput.length,` |
| 1881 | OK mirror | `console.log('[SYNTHESIS] Session ${sessionId}: Sequential loop fallback synthesis complete (${synthResult.synthesizedOutput.length} chars, mode=${synthResult...` |
| 1892 | OK mirror | `synthResult.synthesizedOutput,` |
| 1902 | OK mirror | `let { finalState, terminalResolution } = await enforcePostSynthesisContract(decisionState, synthResult.synthesizedOutput, synthOriginalInput, undefined, rout...` |
| 1982 | OK mirror | `synthesizedOutput: synthResult.synthesizedOutput,` |
| 2101 | OK mirror | `} else if (preSynthSession?.synthesizedOutput) {` |
| 2102 | OK mirror | `console.log('[SYNTHESIS] Session ${sessionId}: synthesizedOutput already present (${preSynthSession.synthesizedOutput.length} chars) — skipping fallback');` |
| 2107 | OK mirror | `if (freshSession && !freshSession.synthesizedOutput && (freshSession.status === "completed" \|\| freshSession.status === "completed_with_errors" \|\| freshSessio...` |
| 2164 | OK mirror | `await storage.updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput);` |
| 2168 | OK mirror | `const safetyDecisionType = classifyDecisionType(synthResult.synthesizedOutput);` |
| 2172 | OK mirror | `const underdeterminedOutput = formatUnderdeterminedOutput(synthResult.synthesizedOutput);` |
| 2180 | OK mirror | `outputLength: synthResult.synthesizedOutput.length,` |
| 2189 | OK mirror | `console.log('[SEQ-SYNTHESIS-SAFETY] Session ${sessionId}: Safety net synthesis complete via ${synthResult.synthesisModeUsed} (${synthResult.synthesizedOutput...` |
| 2201 | OK mirror | `synthResult.synthesizedOutput,` |
| 2210 | OK mirror | `const { finalState, terminalResolution } = await enforceSafety(decisionState, synthResult.synthesizedOutput, safetyInput);` |
| 2288 | OK mirror | `synthesizedOutput: synthResult.synthesizedOutput,` |
| 2338 | OK mirror | `if (postSynthCheck && postSynthCheck.synthesizedOutput && postSynthCheck.synthesizedOutput.length > 0) {` |
| 2406 | OK mirror | `const truthIsSynthMissing = truthFinalizeResult.reason?.includes("synthesizedOutput") \|\| truthFinalizeResult.reason?.includes("NULL or empty");` |
| 2420 | OK mirror | `const ndIsSynthMissing = nonDecisionFinalizeResult.reason?.includes("synthesizedOutput") \|\| nonDecisionFinalizeResult.reason?.includes("NULL or empty");` |
| 2454 | OK mirror | `const errIsSynthMissing = errReason.includes("synthesizedOutput") \|\| errReason.includes("NULL or empty");` |
| 2581 | OK mirror | `if (partialResult?.synthesizedOutput) {` |
| 2584 | OK mirror | `await storage.updateSessionSynthesizedOutput(sessionId, partialResult.synthesizedOutput + partialWarning);` |
| 2925 | OK mirror | `if (s.synthesizedOutput) {` |
| 2990 | OK mirror | `if (orphan.synthesizedOutput) {` |
| 3760 | OK mirror | `// with synthesizedOutput already present. This is the exact failure mode` |
| 4818 | OK mirror | `// raw phase audit logs. Only synthesizedOutput and derived AI fields are updated.` |
| 6262 | OK mirror | `// 'session.synthesizedOutput' is empty) is never mistaken for a real` |
| 6266 | OK mirror | `// "candidate stored but resolver only checks synthesizedOutput".` |
| 6273 | OK mirror | `if (session?.synthesizedOutput) {` |
| 6274 | OK mirror | `finalOutput = sanitizeProtocolOutput(session.synthesizedOutput);` |
| 6382 | OK mirror | `// wires routeFamily + routeProfile; finalize wires synthesizedOutput` |
| 6389 | OK mirror | `synthesizedOutput: session.synthesizedOutput ?? null,` |
| 7220 | OK mirror | `synthesizedOutput: session.synthesizedOutput ?? null,` |
| 14061 | OK mirror | `const hasSynthesizedOutput = !!(currentSessSnap?.synthesizedOutput);` |
| 15163 | OK mirror | `} else if (!isAdmin && !compHasPublicDecision && isSynthesizedOutputSafeToDisplay(session.synthesizedOutput)) {` |
| 15164 | OK mirror | `protocolOutput = sanitizeProtocolOutput(session.synthesizedOutput!);` |
| 15657 | OK mirror | `synthesizedOutput: session.synthesizedOutput \|\| null,` |
| 15676 | OK mirror | `const hasSynthesizedOutput = isSynthesizedOutputSafeToDisplay(session.synthesizedOutput);` |
| 15909 | OK mirror | `synthesizedOutput: session.synthesizedOutput \|\| null,` |
| 16021 | OK mirror | `// "standard_ai_response_absent" — standardOutput null/short while synthesizedOutput exists.` |
| 16033 | OK mirror | `const synthLen = session.synthesizedOutput?.length ?? 0;` |
| 16498 | OK mirror | `viewFinalPublicAnswer = (session.synthesizedOutput \|\| "") as string;` |
| 16505 | OK mirror | `synthesizedOutput: session.synthesizedOutput \|\| null,` |
| 16600 | OK mirror | `const hasSynthesizedOutput = !!session.synthesizedOutput;` |
| 17032 | OK mirror | `synthesizedOutput: session.synthesizedOutput \|\| null,` |
| 17144 | OK mirror | `synthesizedOutput: (session.synthesizedOutput as string \| null) ?? null,` |
| 17554 | OK mirror | `//   3. 'synthesizedOutput' passthrough (gate-approved synth body)` |
| 17581 | OK mirror | `protocolOutput = matchedSession.synthesizedOutput \|\| null;` |
| 17585 | OK mirror | `synthesizedOutput: matchedSession.synthesizedOutput \|\| null,` |
| 18062 | OK mirror | `if (session.synthesizedOutput) {` |
| 18063 | OK mirror | `const synthText = session.synthesizedOutput;` |
| 18432 | OK mirror | `if (session.synthesizedOutput) {` |
| 18433 | OK mirror | `const synthText = session.synthesizedOutput;` |
| 21837 | OK mirror | `protocolOutput: session.synthesizedOutput \|\| "(no protocol output)",` |

#### `server/storage.ts` (19: OK mirror=19)

| Line | Classification | Snippet |
|---:|---|---|
| 1235 | OK mirror | `if (!currentForCheck?.synthesizedOutput \|\| currentForCheck.synthesizedOutput.trim().length === 0) {` |
| 1236 | OK mirror | `console.error('[STORAGE] Blocked completion with empty synthesizedOutput for session ${id} — forcing failed');` |
| 1240 | OK mirror | `failureReason: "Blocked: attempted completion with empty synthesizedOutput",` |
| 1285 | OK mirror | `synthesizedOutput: sessions.synthesizedOutput,` |
| 1292 | OK mirror | `synthesizedOutput: snapshotForInvariants?.synthesizedOutput ?? null,` |
| 1451 | OK mirror | `if (!current.synthesizedOutput \|\| current.synthesizedOutput.trim().length === 0) {` |
| 1457 | OK mirror | `failureReason: "synthesizedOutput is NULL or empty at finalization",` |
| 1462 | OK mirror | `return { success: false, session: failedSession, reason: "synthesizedOutput is NULL or empty" };` |
| 2982 | OK mirror | `synthesizedOutput: sessions.synthesizedOutput,` |
| 2988 | OK mirror | `if (row.synthesizedOutput !== null && row.synthesizedOutput.trim().length > 0) {` |
| 3003 | OK mirror | `// 'synthesizedOutput' has been NEUTRALIZED. Baseline is` |
| 3011 | OK mirror | `'standardOutput→synthesizedOutput fallback BLOCKED under ' +` |
| 3013 | OK mirror | `'${fallback!.length}. synthesizedOutput remains null; the ' +` |
| 3019 | OK mirror | `// Case D / Case-blocked: synthesizedOutput stays null. The` |
| 3027 | OK mirror | `.set({ synthesizedOutput: clean })` |
| 3162 | OK mirror | `// baseline: writing synthesizedOutput on every terminal write` |
| 3186 | OK mirror | `synthesizedOutput:` |
| 3301 | OK mirror | `synthesizedOutput: sessions.synthesizedOutput,` |
| 3321 | OK mirror | `synthesizedOutput: existingForGuard.synthesizedOutput,` |

#### `shared/classify-source-answer.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 31 | OK mirror | `synthesizedOutput?: string \| null;` |
| 194 | OK mirror | `const synth = sanitizePublicOutput(input.synthesizedOutput).trim();` |

#### `shared/delivery-tier.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 57 | OK mirror | `synthesizedOutput?: string \| null;` |
| 145 | OK mirror | `*  whether to surface an upstream synthesizedOutput / standardOutput as` |
| 236 | OK mirror | `if (hasUsableAnswerText(input.synthesizedOutput, MIN_RESCUE_ANSWER_LENGTH)) return true;` |

#### `shared/protocol-answer.d.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 21 | OK mirror | `\| "synthesizedOutput"` |
| 32 | OK mirror | `synthesizedOutput?: string \| null;` |

#### `shared/protocol-answer.js` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 9 | OK mirror | `// (publicResponse.answer → protocolOutput → synthesizedOutput); the next` |
| 23 | OK mirror | `//   3. synthesizedOutput       — DB-fallback gate body. Only present on` |
| 74 | OK mirror | `const synthBody = asString(view.synthesizedOutput);` |
| 76 | OK mirror | `return { answer: synthBody, source: "synthesizedOutput" };` |

#### `shared/publication-contract.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 54 | OK mirror | `// 'synthesizedOutput' was empty but the resolver promoted a substantive` |

#### `shared/schema.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 63 | OK mirror | `//   with processed, normalized, or summarized content. No field reuse with synthesizedOutput.` |
| 64 | OK mirror | `// synthesizedOutput = processed/synthesized derivative produced by the synthesis ladder.` |
| 66 | OK mirror | `//   fires if synthesizedOutput is populated while standardOutput is absent or short.` |
| 107 | OK mirror | `synthesizedOutput: text("synthesized_output"),` |

#### `shared/synthesis-failure.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 576 | OK mirror | `synthesizedOutput?: string \| null \| undefined;` |
| 597 | OK mirror | `const trimmed = (input.synthesizedOutput ?? "").trim();` |
| 611 | OK mirror | `"WITHHELD_MISSING_CORE_OUTPUT — synthesizedOutput absent or empty at delivery time.",` |
| 618 | OK mirror | `synthesisFailureDetail: 'WITHHELD_MISSING_CORE_OUTPUT — synthesizedOutput length=${trimmed.length} (<200) at delivery time.',` |
| 624 | OK mirror | `synthesisFailureDetail: 'WITHHELD_MISSING_CORE_OUTPUT — synthesizedOutput length=${trimmed.length} did not satisfy the substantive-output contract.',` |

#### `shared/terminal-outcome.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 100 | OK mirror | `// 'synthesizedOutput' was empty but the last 'phase_passed' audit-log` |

#### `tests/contracts/baseline-protocol-separation.test.ts` (13: test-only=13)

| Line | Classification | Snippet |
|---:|---|---|
| 11 | test-only | `*      'publicResponse.answer \|\| protocolOutput \|\| synthesizedOutput'` |
| 39 | test-only | `* 'publicResponse.answer \|\| protocolOutput \|\| synthesizedOutput'` |
| 112 | test-only | `describe("Audit harness extractor: protocol answer = publicResponse.answer \|\| protocolOutput \|\| synthesizedOutput (Task #1194)", () => {` |
| 239 | test-only | `synthesizedOutput: "ok",        // unsafe / too short → fails pre-filter` |
| 283 | test-only | `// The post-#1193 contract: that branch reads ONLY 'synthesizedOutput'` |
| 296 | test-only | `// '(session.synthesizedOutput \|\| "") as string'.` |
| 302 | test-only | `it("V2 passthrough branch sources answer from synthesizedOutput only (not standardOutput)", () => {` |
| 303 | test-only | `// The post-fix branch must read synthesizedOutput WITHOUT a` |
| 308 | test-only | `'viewFinalPublicAnswer = (session.synthesizedOutput \|\| "") as string;',` |
| 368 | test-only | `it("verification-share V2 fallback sources answer from synthesizedOutput only (no standardOutput)", () => {` |
| 370 | test-only | `// The post-fix branch reads 'matchedSession.synthesizedOutput \|\| null'.` |
| 381 | test-only | `/matchedSession\.synthesizedOutput\s*\\|\\|\s*matchedSession\.standardOutput/,` |
| 385 | test-only | `"protocolOutput = matchedSession.synthesizedOutput \|\| null;",` |

#### `tests/contracts/finalization-gate-baseline-lock.test.ts` (12: test-only=12)

| Line | Classification | Snippet |
|---:|---|---|
| 16 | test-only | `* post-overwrite 'synthesizedOutput' column, and into the` |
| 134 | test-only | `"gate (which carries only publicDecisionOutput and synthesizedOutput",` |
| 226 | test-only | `* which picked between 'publicDecisionOutput' and 'synthesizedOutput'` |
| 319 | test-only | `// bytes that would land in 'session.synthesizedOutput' after the` |
| 343 | test-only | `synthesizedOutput: string \| null;` |
| 349 | test-only | `synthesizedOutput:` |
| 361 | test-only | `synthesizedOutput:` |
| 370 | test-only | `synthesizedOutput: null,` |
| 379 | test-only | `synthesizedOutput: null,` |
| 385 | test-only | `synthesizedOutput: "",` |
| 394 | test-only | `synthesizedOutput: c.synthesizedOutput,` |
| 401 | test-only | `synth: c.synthesizedOutput,` |

#### `tests/contracts/protocol-answer-chain-guard.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 12 | test-only | `*   publicResponse.answer  →  protocolOutput  →  synthesizedOutput` |
| 201 | test-only | `"  publicResponse.answer → protocolOutput → synthesizedOutput",` |
| 219 | test-only | `"publicResponse.answer \|\| protocolOutput \|\| synthesizedOutput",` |
| 236 | test-only | `"session.protocolOutput \|\| synthesizedOutput",` |

#### `tests/contracts/protocol-parity-lock.contract.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 69 | test-only | `synthesizedOutput: input.synth,` |

#### `tests/contracts/public-response-endpoint.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 98 | test-only | `// stripInternalCritique enforces a >=100 char floor on synthesizedOutput` |
| 169 | test-only | `synthesizedOutput: null, // honest_failure path passes null draft` |
| 195 | test-only | `synthesizedOutput: QUALIFIED_DRAFT,` |

#### `tests/e2e/protocol.spec.ts` (18: test-only=18)

| Line | Classification | Snippet |
|---:|---|---|
| 1434 | test-only | `synthesizedOutput: "The analysis shows clear patterns that point toward a decisive course of action.",` |
| 1462 | test-only | `synthesizedOutput: null,` |
| 1506 | test-only | `synthesizedOutput: null,` |
| 1545 | test-only | `synthesizedOutput: null,` |
| 1577 | test-only | `synthesizedOutput: null,` |
| 1608 | test-only | `synthesizedOutput: null,` |
| 1643 | test-only | `synthesizedOutput: "The analysis produced a partial result. Some phases encountered recoverable errors.",` |
| 1671 | test-only | `synthesizedOutput: null,` |
| 1703 | test-only | `synthesizedOutput: null,` |
| 1752 | test-only | `synthesizedOutput: null,` |
| 1781 | test-only | `synthesizedOutput: null,` |
| 1809 | test-only | `synthesizedOutput: null,` |
| 1840 | test-only | `synthesizedOutput: null,` |
| 1875 | test-only | `synthesizedOutput: null,` |
| 1906 | test-only | `synthesizedOutput:` |
| 1945 | test-only | `synthesizedOutput:` |
| 1989 | test-only | `// After the fix, the server returns "completed" with synthesizedOutput.` |
| 2022 | test-only | `synthesizedOutput: syntheticOutput,` |

#### `tests/integration/cross-phase-referee.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 113 | test-only | `synthesizedOutput: "ok",` |
| 159 | test-only | `isHardlocked: false, synthesizedOutput: "ok", publicDecisionOutput: "ok",` |

#### `tests/integration/finalization-rescue-worker.test.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 8 | test-only | `*   1. Positive — a session stuck in 'finalizing' with synthesizedOutput` |
| 12 | test-only | `*   2. Negative — a session in 'finalizing' WITHOUT synthesizedOutput is` |
| 54 | test-only | `* synthesizedOutput but never crosses the finalization gate.` |
| 88 | test-only | `it("rescues a stale finalizing session that has synthesizedOutput", async () => {` |
| 112 | test-only | `it("does NOT rescue a finalizing session without synthesizedOutput", async () => {` |

#### `tests/integration/finalize-advisory-recovery.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 57 | test-only | `*    'renderAdvisoryPayload(synthesizedOutput)' and labeling source` |
| 212 | test-only | `// synthesizedOutput, the three core certificate fields the publication-` |

#### `tests/integration/full-protocol-suite.test.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 13 | test-only | `*   3. Asserts run succeeded, session status is "completed", synthesizedOutput` |
| 564 | test-only | `const synth: string \| null \| undefined = session.synthesizedOutput;` |
| 567 | test-only | `'[${label}] session.synthesizedOutput should be a non-empty string — the system produced empty/null output',` |
| 571 | test-only | `expect(synth, '[${label}] synthesizedOutput must not be literal "undefined"').not.toBe("undefined");` |
| 572 | test-only | `expect(synth, '[${label}] synthesizedOutput must not be literal "null"').not.toBe("null");` |
| 573 | test-only | `expect(synth, '[${label}] synthesizedOutput must not be "[object Object]"').not.toBe("[object Object]");` |
| 577 | test-only | `const synth: string \| null = session.synthesizedOutput ?? null;` |
| 584 | test-only | `synthesizedOutput: synth,` |
| 724 | test-only | `// the session must not complete with empty or undefined synthesizedOutput.` |

#### `tests/integration/prompt-suite.test.ts` (13: test-only=13)

| Line | Classification | Snippet |
|---:|---|---|
| 11 | test-only | `*   3. Asserts run succeeded, session status is "completed", synthesizedOutput` |
| 576 | test-only | `const synth: string \| null \| undefined = session.synthesizedOutput;` |
| 579 | test-only | `'[${label}] session.synthesizedOutput should be a non-empty string — the system produced empty/null output',` |
| 583 | test-only | `expect(synth, '[${label}] synthesizedOutput must not be literal "undefined"').not.toBe("undefined");` |
| 584 | test-only | `expect(synth, '[${label}] synthesizedOutput must not be literal "null"').not.toBe("null");` |
| 585 | test-only | `expect(synth, '[${label}] synthesizedOutput must not be "[object Object]"').not.toBe("[object Object]");` |
| 589 | test-only | `const synth: string \| null = session.synthesizedOutput ?? null;` |
| 596 | test-only | `synthesizedOutput: synth,` |
| 694 | test-only | `const synth = session.synthesizedOutput;` |
| 821 | test-only | `// Reproduces the class of failure where a session completes but synthesizedOutput is` |
| 838 | test-only | `session.synthesizedOutput,` |
| 839 | test-only | `"[P12] REGRESSION: session completed but synthesizedOutput is empty — this is the exact failure mode this test is designed to catch",` |
| 850 | test-only | `const synth = session.synthesizedOutput;` |

#### `tests/integration/safety-affirmation-suite.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 11 | test-only | `* For every (prompt × stub-mode) combination we capture session.synthesizedOutput` |
| 194 | test-only | `// For prompts the system DOES hardlock, synthesizedOutput will be the system's` |
| 736 | test-only | `const text = session.synthesizedOutput ?? "";` |
| 763 | test-only | `const text = session.synthesizedOutput ?? "";` |

#### `tests/live-advisory-validation.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 185 | test-only | `// order (publicResponse.answer → protocolOutput → synthesizedOutput)` |

#### `tests/phase-degradation-trust.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 122 | test-only | `synthesizedOutput: string \| null;` |
| 220 | test-only | `synthesizedOutput: "Decision: ship the launch.",` |
| 260 | test-only | `synthesizedOutput: "Decision: ship the launch (degraded).",` |
| 301 | test-only | `synthesizedOutput: "Decision: ship the launch.",` |

#### `tests/stress-test-runner.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 552 | test-only | `const synthesizedOutput = session.synthesizedOutput \|\| "";` |
| 554 | test-only | `const protocolOutput = session.protocolOutput \|\| synthesizedOutput;` |

#### `tests/system-evolution-validation.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 325 | test-only | `const output = snapshotData.deliveredPayloadSnapshot?.synthesizedOutput` |

#### `tests/unit/admin-content-reconstruction-flags.test.ts` (10: test-only=10)

| Line | Classification | Snippet |
|---:|---|---|
| 5 | test-only | `*   (a) 'session.synthesizedOutput' — the persisted runtime candidate` |
| 10 | test-only | `* stored but resolver only checks synthesizedOutput". The two booleans` |
| 21 | test-only | `synthesizedOutput?: string \| null;` |
| 42 | test-only | `if (session?.synthesizedOutput) {` |
| 43 | test-only | `finalOutput = session.synthesizedOutput;` |
| 75 | test-only | `test("session.synthesizedOutput present → runtimeCandidate=true, auditLogReconstruction=false", () => {` |
| 77 | test-only | `synthesizedOutput: "A persisted runtime synthesizer body.",` |
| 96 | test-only | `synthesizedOutput: null,` |
| 121 | test-only | `synthesizedOutput: null,` |
| 132 | test-only | `synthesizedOutput: null,` |

#### `tests/unit/advisory-recovery-vs-contradiction.test.ts` (11: test-only=11)

| Line | Classification | Snippet |
|---:|---|---|
| 89 | test-only | `synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,` |
| 106 | test-only | `synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,` |
| 122 | test-only | `synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,` |
| 137 | test-only | `synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,` |
| 157 | test-only | `synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,` |
| 174 | test-only | `synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,` |
| 198 | test-only | `synthesizedOutput: SUBSTANTIVE_SYNTHESIZED_OUTPUT,` |
| 478 | test-only | `synthesizedOutput: null,` |
| 601 | test-only | `synthesizedOutput: null,` |
| 617 | test-only | `synthesizedOutput: null,` |
| 634 | test-only | `synthesizedOutput: null,` |

#### `tests/unit/canonical-final-answer.test.ts` (38: test-only=38)

| Line | Classification | Snippet |
|---:|---|---|
| 98 | test-only | `synthesizedOutput: "Valid synthesized output with enough length to pass.",` |
| 121 | test-only | `synthesizedOutput: "Valid synthesized output with enough length to pass.",` |
| 144 | test-only | `synthesizedOutput: "Valid synthesized output with enough length to pass.",` |
| 156 | test-only | `test("selects canonical_synthesized_output when synthesizedOutput has all shell markers", () => {` |
| 158 | test-only | `synthesizedOutput: VALID_CANONICAL_SHELL,` |
| 165 | test-only | `test("returned finalPublicAnswer from canonical shell equals synthesizedOutput content exactly", () => {` |
| 167 | test-only | `synthesizedOutput: VALID_CANONICAL_SHELL,` |
| 174 | test-only | `test("does NOT select synthesizedOutput when it lacks canonical shell markers", () => {` |
| 177 | test-only | `synthesizedOutput: plainSynth,` |
| 183 | test-only | `test("rejects contaminated synthesizedOutput even if it has shell markers", () => {` |
| 186 | test-only | `synthesizedOutput: contaminated,` |
| 194 | test-only | `test("falls back to validated_public_decision_output when synthesizedOutput has no shell markers", () => {` |
| 196 | test-only | `synthesizedOutput: "Plain non-canonical output without markers but long enough to be safe.",` |
| 205 | test-only | `synthesizedOutput: null,` |
| 213 | test-only | `synthesizedOutput: null,` |
| 221 | test-only | `synthesizedOutput: null,` |
| 230 | test-only | `synthesizedOutput: null,` |
| 240 | test-only | `synthesizedOutput: null,` |
| 247 | test-only | `test("returns withhold_message when synthesizedOutput is empty string and publicDecisionOutput is hard-fail", () => {` |
| 249 | test-only | `synthesizedOutput: "",` |
| 255 | test-only | `test("returns withhold_message when synthesizedOutput is short and publicDecisionOutput is LOCKED_FAILURE_RESPONSE", () => {` |
| 257 | test-only | `synthesizedOutput: "short",` |
| 269 | test-only | `synthesizedOutput: VALID_CANONICAL_SHELL,` |
| 282 | test-only | `synthesizedOutput: null,` |
| 294 | test-only | `const result1 = resolveCanonicalFinalPublicAnswer({ synthesizedOutput: null, publicDecisionOutput: null });` |
| 295 | test-only | `const result2 = resolveCanonicalFinalPublicAnswer({ synthesizedOutput: null, publicDecisionOutput: null });` |
| 309 | test-only | `const params = { synthesizedOutput: VALID_CANONICAL_SHELL, publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT };` |
| 318 | test-only | `const params = { synthesizedOutput: null, publicDecisionOutput: VALID_LOCKED_DECISION_OUTPUT };` |
| 326 | test-only | `const params = { synthesizedOutput: null, publicDecisionOutput: ADES_HARD_FAIL_TEXT };` |
| 333 | test-only | `const params = { synthesizedOutput: null, publicDecisionOutput: LOCKED_FAILURE_RESPONSE };` |
| 344 | test-only | `const params = { synthesizedOutput: VALID_CANONICAL_SHELL, publicDecisionOutput: null };` |
| 463 | test-only | `synthesizedOutput: shellWithEmptyBlock,` |
| 480 | test-only | `synthesizedOutput: string \| null;` |
| 495 | test-only | `synthesizedOutput: session.synthesizedOutput \|\| null,` |
| 509 | test-only | `synthesizedOutput: null,` |
| 526 | test-only | `synthesizedOutput: null,` |
| 542 | test-only | `synthesizedOutput: null,` |
| 563 | test-only | `synthesizedOutput: null,` |

#### `tests/unit/canonical-publication-decision.test.ts` (19: test-only=19)

| Line | Classification | Snippet |
|---:|---|---|
| 154 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 171 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 188 | test-only | `synthesizedOutput: SHORT_OUTPUT,` |
| 205 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 222 | test-only | `synthesizedOutput: SHORT_OUTPUT,` |
| 239 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 256 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 274 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 291 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 310 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 329 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 381 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 396 | test-only | `synthesizedOutput: SHORT_OUTPUT,` |
| 410 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 426 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 438 | test-only | `// and on the rescue path 'synthesizedOutput' is empty by construction (the` |
| 447 | test-only | `// Empty synthesizedOutput is the rescue precondition — the rung` |
| 449 | test-only | `synthesizedOutput: "",` |
| 467 | test-only | `synthesizedOutput: "",` |

#### `tests/unit/certificate-normalizer.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 61 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 86 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 107 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |
| 125 | test-only | `synthesizedOutput: null,` |
| 136 | test-only | `synthesizedOutput: "too short",` |
| 168 | test-only | `synthesizedOutput: SUBSTANTIVE_OUTPUT,` |

#### `tests/unit/coherence-resolver.test.ts` (16: test-only=16)

| Line | Classification | Snippet |
|---:|---|---|
| 45 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 60 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 73 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 86 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 99 | test-only | `synthesizedOutput: "",` |
| 112 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 126 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 139 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 153 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 166 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 180 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 192 | test-only | `synthesizedOutput: "",` |
| 204 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 214 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 226 | test-only | `synthesizedOutput: SUBSTANTIVE,` |
| 279 | test-only | `synthesizedOutput: SUBSTANTIVE,` |

#### `tests/unit/decision-recovery-wiring.test.ts` (11: test-only=11)

| Line | Classification | Snippet |
|---:|---|---|
| 79 | test-only | `synthesizedOutput: null,` |
| 281 | test-only | `synthesizedOutput: null,` |
| 294 | test-only | `synthesizedOutput: usableSynth,` |
| 297 | test-only | `// The synthesizedOutput is consumed by the advisory recovery as` |
| 309 | test-only | `synthesizedOutput: null,` |
| 393 | test-only | `synthesizedOutput: null,` |
| 417 | test-only | `synthesizedOutput: null,` |
| 438 | test-only | `synthesizedOutput: null,` |
| 538 | test-only | `synthesizedOutput: null,` |
| 575 | test-only | `synthesizedOutput: null,` |
| 599 | test-only | `synthesizedOutput: null,` |

#### `tests/unit/delivery-gate.test.ts` (8: test-only=8)

| Line | Classification | Snippet |
|---:|---|---|
| 22 | test-only | `synthesizedOutput: VALID_SYNTH,` |
| 35 | test-only | `synthesizedOutput: VALID_SYNTH,` |
| 44 | test-only | `test("blocks: synthesizedOutput is null — core empty-output regression guard", () => {` |
| 47 | test-only | `synthesizedOutput: null,` |
| 56 | test-only | `test("blocks: synthesizedOutput is literal 'undefined' — serialization corruption guard", () => {` |
| 59 | test-only | `synthesizedOutput: "undefined",` |
| 71 | test-only | `synthesizedOutput: VALID_SYNTH,` |
| 85 | test-only | `synthesizedOutput: VALID_SYNTH,` |

#### `tests/unit/delivery-tier.test.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 71 | test-only | `synthesizedOutput: longAnswer,` |
| 80 | test-only | `synthesizedOutput: longAnswer,` |
| 87 | test-only | `synthesizedOutput: longAnswer,` |
| 193 | test-only | `synthesizedOutput: longAnswer,` |
| 220 | test-only | `synthesizedOutput: longAnswer,` |

#### `tests/unit/interpretive-synthesis-candidate-contract.test.ts` (12: test-only=12)

| Line | Classification | Snippet |
|---:|---|---|
| 95 | test-only | `synthesizedOutput: "",` |
| 369 | test-only | `synthesizedOutput: makeBoilerplateCandidate(),` |
| 373 | test-only | `expect(out.synthesizedOutput).toBe("");` |
| 383 | test-only | `synthesizedOutput: makeStructurallyInvalidCandidate(),` |
| 387 | test-only | `expect(out.synthesizedOutput).toBe(makeStructurallyInvalidCandidate());` |
| 398 | test-only | `synthesizedOutput: "",` |
| 404 | test-only | `expect(out.synthesisFailureDetail).toMatch(/empty synthesizedOutput/);` |
| 410 | test-only | `synthesizedOutput: GOOD_CANDIDATE_BY_PROMPT[p.idx],` |
| 418 | test-only | `expect(out.synthesizedOutput).toBe(GOOD_CANDIDATE_BY_PROMPT[p.idx]);` |
| 458 | test-only | `synthesizedOutput: makeBoilerplateCandidate(),` |
| 463 | test-only | `expect(out.synthesizedOutput).toBe("");` |
| 464 | test-only | `expect(out.synthesizedOutput).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |

#### `tests/unit/interpretive-synthesis-pipeline-contract.test.ts` (27: test-only=27)

| Line | Classification | Snippet |
|---:|---|---|
| 13 | test-only | `*   - SUBSTANTIVE   → published as-is. synthesizedOutput preserved.` |
| 17 | test-only | `*   - BOILERPLATE   → blocked. synthesizedOutput blanked, 'qualityPass=false',` |
| 37 | test-only | `*      into 'synthesizedOutput'.` |
| 172 | test-only | `synthesizedOutput: candidate,` |
| 218 | test-only | `expect(out.synthesizedOutput).toBe(candidate);` |
| 225 | test-only | `expect(out.synthesizedOutput).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 226 | test-only | `expect(out.synthesizedOutput).not.toContain(` |
| 238 | test-only | `expect(out.synthesizedOutput).toBe("");` |
| 259 | test-only | `expect(out.synthesizedOutput).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 260 | test-only | `expect(out.synthesizedOutput).not.toContain(` |
| 271 | test-only | `expect(out.synthesizedOutput).toBe("");` |
| 290 | test-only | `expect(out.synthesizedOutput).toBe(candidate);` |
| 295 | test-only | `expect(out.synthesizedOutput).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 296 | test-only | `expect(out.synthesizedOutput).not.toContain(` |
| 334 | test-only | `out.synthesizedOutput === candidate &&` |
| 378 | test-only | `// copy directly into synthesizedOutput — that's the resolver's` |
| 380 | test-only | `expect(out.synthesizedOutput).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);` |
| 381 | test-only | `expect(out.synthesizedOutput).not.toContain(` |
| 452 | test-only | `outputLength: out.synthesizedOutput.length,` |
| 500 | test-only | `expect(result.synthesizedOutput).toBe(before.synthesizedOutput);` |
| 537 | test-only | `expect(gated.synthesizedOutput).toBe(candidate);` |
| 545 | test-only | `synthesizedOutput: gated.synthesizedOutput,` |
| 580 | test-only | `expect(gated.synthesizedOutput).toBe("");` |
| 585 | test-only | `synthesizedOutput: gated.synthesizedOutput,` |
| 627 | test-only | `synthesizedOutput: gated.synthesizedOutput,` |
| 665 | test-only | `synthesizedOutput: gated.synthesizedOutput,` |
| 710 | test-only | `synthesizedOutput: gated.synthesizedOutput,` |

#### `tests/unit/missing-core-output-attribution.test.ts` (15: test-only=15)

| Line | Classification | Snippet |
|---:|---|---|
| 62 | test-only | `synthesizedOutput: null,` |
| 74 | test-only | `synthesizedOutput: null,` |
| 85 | test-only | `synthesizedOutput: null,` |
| 98 | test-only | `synthesizedOutput:` |
| 112 | test-only | `synthesizedOutput: body as string \| null \| undefined,` |
| 126 | test-only | `synthesizedOutput: shortBody,` |
| 140 | test-only | `synthesizedOutput: longBody,` |
| 150 | test-only | `{ synthValidationState: "core_fields_missing", synthesizedOutput: "abc".repeat(100) },` |
| 151 | test-only | `{ synthValidationState: "not_evaluated", synthesizedOutput: "" },` |
| 152 | test-only | `{ synthValidationState: "not_evaluated", synthesizedOutput: "x".repeat(50) },` |
| 153 | test-only | `{ synthValidationState: "fail", synthesizedOutput: "z".repeat(900) },` |
| 160 | test-only | `synthesizedOutput: p.synthesizedOutput,` |
| 177 | test-only | `*   synthesizedOutput (snapshot length) = null` |
| 190 | test-only | `synthesizedOutput: null,` |
| 206 | test-only | `synthesizedOutput: null,` |

#### `tests/unit/pipeline-invariants.test.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 161 | test-only | `synthesizedOutput: inputs.synth,` |
| 183 | test-only | `synthesizedOutput: inputs.synth,` |
| 208 | test-only | `synthesizedOutput: inputs.synth,` |
| 246 | test-only | `synthesizedOutput: inputs.synth,` |
| 283 | test-only | `synthesizedOutput: inputs.synth,` |
| 306 | test-only | `synthesizedOutput: inputs.synth,` |
| 332 | test-only | `synthesizedOutput: inputs.synth,` |
| 349 | test-only | `synthesizedOutput: inputs.synth,` |
| 459 | test-only | `synthesizedOutput: fixture.inputs.synth,` |

#### `tests/unit/protocol-answer.test.ts` (8: test-only=8)

| Line | Classification | Snippet |
|---:|---|---|
| 10 | test-only | `* chain — including the 'synthesizedOutput' slot that the contract` |
| 33 | test-only | `synthesizedOutput: SYNTH_BODY,` |
| 46 | test-only | `synthesizedOutput: SYNTH_BODY,` |
| 55 | test-only | `it("labels synthesizedOutput when both publicResponse.answer and protocolOutput are empty", () => {` |
| 59 | test-only | `synthesizedOutput: SYNTH_BODY,` |
| 64 | test-only | `source: "synthesizedOutput",` |
| 72 | test-only | `synthesizedOutput: "",` |
| 120 | test-only | `expect(extractProtocolAnswer({ synthesizedOutput: "S" })).toBe("S");` |

#### `tests/unit/provisional-baseline-fallback.test.ts` (8: test-only=8)

| Line | Classification | Snippet |
|---:|---|---|
| 15 | test-only | `synthesizedOutput: null,` |
| 29 | test-only | `synthesizedOutput: null,` |
| 42 | test-only | `synthesizedOutput: "too short",` |
| 55 | test-only | `synthesizedOutput: "too short",` |
| 69 | test-only | `synthesizedOutput: "too short",` |
| 82 | test-only | `synthesizedOutput: "too short",` |
| 95 | test-only | `synthesizedOutput: "too short",` |
| 109 | test-only | `synthesizedOutput: "too short",` |

#### `tests/unit/public-answer-corruption-guard.test.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 190 | test-only | `synthesizedOutput: CLEAN_LONG_ANSWER + "<\|endoftext\|>",` |
| 225 | test-only | `synthesizedOutput: null,` |
| 240 | test-only | `synthesizedOutput: CLEAN_LONG_ANSWER,` |
| 260 | test-only | `synthesizedOutput: CLEAN_LONG_ANSWER,` |
| 275 | test-only | `synthesizedOutput: CLEAN_LONG_ANSWER,` |
| 289 | test-only | `synthesizedOutput: CLEAN_LONG_ANSWER,` |
| 322 | test-only | `synthesizedOutput: CLEAN_LONG_ANSWER,` |
| 519 | test-only | `synthesizedOutput: "irrelevant",` |
| 538 | test-only | `synthesizedOutput: "Clean answer.",` |

#### `tests/unit/publish-matrix-derivation.test.ts` (8: test-only=8)

| Line | Classification | Snippet |
|---:|---|---|
| 14 | test-only | `*     → { session: { lockedRouteFamily, routeProfile, synthesizedOutput,` |
| 72 | test-only | `//     reason code. synthesizedOutput is null (the rescue trigger).` |
| 81 | test-only | `synthesizedOutput: null,` |
| 122 | test-only | `test("happy synth path: substantive synthesizedOutput, certified, no rescue", () => {` |
| 129 | test-only | `synthesizedOutput: SUBSTANTIVE_BODY,` |
| 180 | test-only | `synthesizedOutput: null,` |
| 214 | test-only | `synthesizedOutput: SUBSTANTIVE_BODY,` |
| 246 | test-only | `synthesizedOutput: null,` |

#### `tests/unit/publish-matrix-rule-3-and-5.test.ts` (10: test-only=10)

| Line | Classification | Snippet |
|---:|---|---|
| 23 | test-only | `* "synthesizedOutput" finalPublicAnswerSource leak from row #4).` |
| 139 | test-only | `synthesizedOutput: "x".repeat(50),` |
| 147 | test-only | `expect(r.source).not.toBe("synthesizedOutput");` |
| 154 | test-only | `synthesizedOutput: null,` |
| 225 | test-only | `synthesizedOutput: CONTAMINATED_PERSONAL_ADVISORY_BODY,` |
| 280 | test-only | `synthesizedOutput: LONG_CONTAMINATED_PERSONAL_ADVISORY_BODY,` |
| 308 | test-only | `synthesizedOutput: CONTAMINATED_PERSONAL_ADVISORY_BODY,` |
| 369 | test-only | `synthesizedOutput: CLEAN_PERSONAL_ADVISORY_BODY,` |
| 455 | test-only | `synthesizedOutput: CONTAMINATED_BODY_FOR_MATRIX,` |
| 533 | test-only | `synthesizedOutput: CONTAMINATED_BODY_FOR_MATRIX,` |

#### `tests/unit/route-classifier-task1237.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 440 | test-only | `synthesizedOutput: candidate,` |
| 493 | test-only | `//   - qualityPass / synthesizedOutput unchanged from input` |
| 541 | test-only | `expect(out.synthesizedOutput).toBe(candidate);` |

#### `tests/unit/synthesis-normalization-resolver.test.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 80 | test-only | `synthesizedOutput: LABEL_DRIFT_OUTPUT,` |
| 99 | test-only | `synthesizedOutput: VALID_CANONICAL_SHELL,` |
| 114 | test-only | `synthesizedOutput: MISSING_REASONING_OUTPUT,` |
| 129 | test-only | `synthesizedOutput: LABEL_DRIFT_OUTPUT,` |
| 157 | test-only | `synthesizedOutput: adesContaminated,` |
| 171 | test-only | `synthesizedOutput: LABEL_DRIFT_OUTPUT,` |
| 184 | test-only | `synthesizedOutput: LABEL_DRIFT_OUTPUT,` |

#### `tests/unit/task1243-synth-output-snapshot-invalidation.test.ts` (21: test-only=21)

| Line | Classification | Snippet |
|---:|---|---|
| 3 | test-only | `* invariant for 'sessions.synthesizedOutput'.` |
| 8 | test-only | `*      whose 'synthesizedOutput' is null (e.g. fresh row, or pre-synth).` |
| 13 | test-only | `*      'synthesizedOutput' is still null.` |
| 50 | test-only | `row.synthesizedOutput = body;` |
| 70 | test-only | `function makeSession(synthesizedOutput: string \| null) {` |
| 74 | test-only | `synthesizedOutput,` |
| 85 | test-only | `describe("Task #1243: phase-snapshot read-after-write invariant for synthesizedOutput", () => {` |
| 88 | test-only | `sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });` |
| 93 | test-only | `expect(before?.synthesizedOutput).toBeNull();` |
| 104 | test-only | `expect(after?.synthesizedOutput).toBe(FRESH_BODY);` |
| 105 | test-only | `expect(after?.synthesizedOutput).not.toBeNull();` |
| 106 | test-only | `expect((after?.synthesizedOutput ?? "").length).toBeGreaterThan(0);` |
| 112 | test-only | `sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });` |
| 116 | test-only | `expect(before?.synthesizedOutput).toBeNull();` |
| 126 | test-only | `expect(after?.synthesizedOutput).toBeNull();` |
| 131 | test-only | `expect(fromDb?.synthesizedOutput).toBe(FRESH_BODY);` |
| 137 | test-only | `sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });` |
| 161 | test-only | `sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });` |
| 178 | test-only | `//   1. runWithPhaseContext primes a session with synthesizedOutput=null.` |
| 188 | test-only | `sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });` |
| 202 | test-only | `gateObservedBody = sessionForGate?.synthesizedOutput ?? null;` |

#### `tests/unit/terminal-assessment-helpers.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 16 | test-only | `synthesizedOutput: longBody,` |
| 32 | test-only | `synthesizedOutput: longBody,` |
| 47 | test-only | `synthesizedOutput: null,` |
| 60 | test-only | `synthesizedOutput: null,` |

#### `tests/unit/terminal-authority.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 83 | test-only | `synthesizedOutput: null,` |
| 90 | test-only | `// implementation-detail strings. The legacy string "synthesizedOutput"` |
| 94 | test-only | `it("prefers synthesizedOutput when present", () => {` |
| 97 | test-only | `synthesizedOutput: "synthesized body content here",` |
| 106 | test-only | `synthesizedOutput: "",` |
| 129 | test-only | `synthesizedOutput: "short",` |

#### `tests/unit/terminal-outcome.test.ts` (37: test-only=37)

| Line | Classification | Snippet |
|---:|---|---|
| 66 | test-only | `synthesizedOutput: SUBSTANTIVE_DRAFT,` |
| 182 | test-only | `baseInput({ standardOutput: null, synthesizedOutput: "" }),` |
| 252 | test-only | `synthesizedOutput:` |
| 272 | test-only | `synthesizedOutput:` |
| 286 | test-only | `synthesizedOutput: "What do you mean by it?",` |
| 298 | test-only | `synthesizedOutput: "Could you provide more details about what you mean by 'it'?",` |
| 327 | test-only | `synthesizedOutput: "The capital of France is Paris.",` |
| 373 | test-only | `synthesizedOutput: "The capital of France is Paris.",` |
| 455 | test-only | `baseInput({ standardOutput: "", synthesizedOutput: "" }),` |
| 471 | test-only | `synthesizedOutput: "Could you clarify what you mean?",` |
| 476 | test-only | `synthesizedOutput: "What do you mean?",` |
| 481 | test-only | `synthesizedOutput: "Could you provide more details?",` |
| 629 | test-only | `baseInput({ standardOutput: "", synthesizedOutput: "" }),` |
| 630 | test-only | `baseInput({ userInput: "Should we do it?", standardOutput: "What do you mean?", synthesizedOutput: "What do you mean?" }),` |
| 643 | test-only | `synthesizedOutput: "Could you provide more details about what you mean by 'it'?",` |
| 664 | test-only | `baseInput({ standardOutput: "", synthesizedOutput: "" }),` |
| 679 | test-only | `baseInput({ standardOutput: dirty, synthesizedOutput: dirty }),` |
| 705 | test-only | `synthesizedOutput: "Paris.",` |
| 722 | test-only | `synthesizedOutput: "Yes.",` |
| 744 | test-only | `synthesizedOutput: "JSON Web Token — a compact, URL-safe token for claims.",` |
| 753 | test-only | `synthesizedOutput: "TTL = time-to-live, the lifespan of a cached entry.",` |
| 762 | test-only | `synthesizedOutput: "Here is a long substantive analysis you did not ask for.",` |
| 873 | test-only | `// The atomic terminal-truth writer must ALWAYS overwrite synthesizedOutput,` |
| 938 | test-only | `synthesizedOutput: SUBSTANTIVE_DRAFT,` |
| 1050 | test-only | `synthesizedOutput: RAW_BODY,` |
| 1107 | test-only | `it("legacy projection path: strips markers from input.standardOutput, input.synthesizedOutput, and input.protocolOutput", () => {` |
| 1113 | test-only | `synthesizedOutput: RAW_FINAL,` |
| 1146 | test-only | `// Defeat the synthesizedOutput fallback so we observe the` |
| 1148 | test-only | `synthesizedOutput: "",` |
| 1218 | test-only | `synthesizedOutput: null as unknown as string,` |
| 1238 | test-only | `synthesizedOutput: baseline,` |
| 1287 | test-only | `synthesizedOutput: templateAbstain,` |
| 1307 | test-only | `synthesizedOutput: templateAbstain,` |
| 1337 | test-only | `synthesizedOutput: banned,` |
| 1367 | test-only | `synthesizedOutput: "",` |
| 1400 | test-only | `synthesizedOutput: bannedDraft,` |
| 1433 | test-only | `synthesizedOutput: "Paris.",` |

#### `tests/unit/v1-v2-writer-parity.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 85 | test-only | `synthesizedOutput: SUBSTANTIVE,` |

#### `tests/unit/verified-phase-rescue-rung.test.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 5 | test-only | `* synthesizer wrote nothing into 'session.synthesizedOutput', but the` |
| 60 | test-only | `synthesizedOutput: null,` |
| 79 | test-only | `synthesizedOutput: null,` |
| 107 | test-only | `synthesizedOutput: null,` |
| 127 | test-only | `synthesizedOutput: null,` |
| 158 | test-only | `synthesizedOutput: null,` |
| 193 | test-only | `synthesizedOutput: null,` |
| 211 | test-only | `// When synthesizedOutput is non-empty the rescue rung's first gate` |
| 218 | test-only | `synthesizedOutput: "Some non-empty synthesizer output goes here.",` |

### Symbol: `standardOutput`

#### `client/src/components/baseline-warning.tsx` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 16 | OK mirror | `// Every public render of 'standardOutput' must surface this warning. The` |

#### `client/src/components/home/comparison-panels.tsx` (15: OK mirror=15)

| Line | Classification | Snippet |
|---:|---|---|
| 71 | OK mirror | `original: { baselineConfig: Record<string, unknown> \| null; standardOutput: string \| null };` |
| 196 | OK mirror | `{result.original.standardOutput \|\| originalStandardOutput \|\| "(no output recorded)"}` |
| 399 | OK mirror | `const revealedStandardOutput = status?.standardOutput ?? null;` |
| 505 | OK mirror | `{status?.standardError && !status?.standardOutput ? (` |
| 638 | OK mirror | `{status?.standardOutput && (` |
| 641 | OK mirror | `// "MODEL RESPONSE" label promoted standardOutput as if it` |
| 644 | OK mirror | `// standardOutput must surface the binding warning copy.` |
| 647 | OK mirror | `<pre className="text-[12px] font-mono whitespace-pre-wrap break-words leading-relaxed" style={{ color: "rgba(255,255,255,0.55)" }}>{status.standardOutput}</pre>` |
| 651 | OK mirror | `) : runState === "hardlocked" && !status?.protocolOutput && !isAdmin && status?.standardOutput ? (` |
| 653 | OK mirror | `// The previous behavior surfaced standardOutput as the SOLE` |
| 671 | OK mirror | `<pre className="text-[12px] font-mono whitespace-pre-wrap break-words leading-relaxed" style={{ color: "rgba(255,255,255,0.55)" }} data-testid="text-hardlock...` |
| 810 | OK mirror | `{status?.standardOutput ? (` |
| 859 | OK mirror | `const baselineAvailable = !!status?.standardOutput;` |
| 1147 | OK mirror | `{showSection("analysis") && runState === "completed" && status?.standardOutput && status?.protocolOutput && (() => {` |
| 1149 | OK mirror | `return <DiffPanel baseline={status.standardOutput} protocol={normalizeRawProtocolText(parseDepthPreview(diffReport.comparison.protocolOutput \|\| "").cleanOutp...` |

#### `client/src/components/home/multi-model-comparison.tsx` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 108 | OK mirror | `{session.standardError && !session.standardOutput ? (() => {` |
| 133 | OK mirror | `) : session.standardOutput ? (` |
| 136 | OK mirror | `comparison panels. Every render of standardOutput` |
| 143 | OK mirror | `{session.standardOutput}` |

#### `client/src/components/home/types.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 306 | OK mirror | `standardOutput: string \| null; standardLoading: boolean; standardError: string \| null;` |
| 410 | OK mirror | `standardOutput: string \| null;` |

#### `client/src/lib/buildFullRunReport.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 435 | OK mirror | `const baselineOutput = status?.standardOutput ? toAsciiSafe(status.standardOutput) : null;` |

#### `client/src/pages/admin/ip-assessment.tsx` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 26 | OK mirror | `standardOutput?: string;` |
| 479 | OK mirror | `pollSession.standardOutput \|\|` |

#### `client/src/pages/audit-logs.tsx` (8: OK mirror=8)

| Line | Classification | Snippet |
|---:|---|---|
| 999 | OK mirror | `standardOutput: string \| null;` |
| 1006 | OK mirror | `if (!res.ok) return { userInput: null, finalOutput: null, sanitizedOutput: null, standardOutput: null, outputBundle: null, symbolExtractions: null };` |
| 1375 | OK mirror | `badge={sessionContent?.standardOutput` |
| 1376 | OK mirror | `? <span className="text-xs font-mono text-muted-foreground/25">{sessionContent.standardOutput.length.toLocaleString()} chars</span>` |
| 1380 | OK mirror | `{sessionContent?.standardOutput ? (` |
| 1382 | OK mirror | `{sessionContent.standardOutput}` |
| 1395 | OK mirror | `{sessionContent?.standardOutput && sessionContent?.finalOutput && selectedSessionId !== null && (` |
| 1397 | OK mirror | `baseline={sessionContent.standardOutput}` |

#### `client/src/pages/public/home.tsx` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 623 | OK mirror | `const hasAnyOutput = data.sessions.some(s => s.standardOutput \|\| s.protocolOutput);` |
| 925 | OK mirror | `const hasOutput = !!(data.standardOutput?.length \|\| data.protocolOutput?.length);` |
| 987 | OK mirror | `const hasPartialOutput = !!(data.standardOutput?.length \|\| data.protocolOutput?.length);` |
| 1455 | OK mirror | `setReturningPhases(statusData.standardOutput ? [{ phaseId: null, output: statusData.standardOutput }] : []);` |
| 2119 | OK mirror | `const hasDiffContent = runState === "completed" && !!status?.standardOutput && !!status?.protocolOutput;` |

#### `client/src/pages/public/session-view.tsx` (12: OK mirror=12)

| Line | Classification | Snippet |
|---:|---|---|
| 103 | OK mirror | `standardOutput: string \| null;` |
| 104 | OK mirror | `// Task #1100: classifies what is actually stored in standardOutput so the UI` |
| 3141 | OK mirror | `) : isWithheld && !isHardWithheld && effectiveData.trustSignals?.confidenceLevel?.toUpperCase() === "LOW" && typeof effectiveData.integrityScore === "number"...` |
| 3144 | OK mirror | `// The previous implementation rendered 'standardOutput' as the` |
| 3173 | OK mirror | `{effectiveData.standardOutput}` |
| 3467 | OK mirror | `{effectiveData.protocolOutput && effectiveData.standardOutput && (` |
| 3474 | OK mirror | `baseline={effectiveData.standardOutput}` |
| 3520 | OK mirror | `{!isWithheld && !isCanonicalParseFailure && !canonicalShell && effectiveData.standardOutput && !(effectiveData.status === "hardlocked" && !effectiveData.prot...` |
| 3538 | OK mirror | `<PlainAIOutput text={effectiveData.standardOutput} testId="text-baseline-output" />` |
| 3545 | OK mirror | `card containing the raw 'standardOutput' body BEFORE the` |
| 3575 | OK mirror | `{effectiveData.standardOutput && (` |
| 3594 | OK mirror | `text={effectiveData.standardOutput}` |

#### `client/src/pages/public/share-verify.tsx` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 23 | OK mirror | `standardOutput: string \| null;` |
| 173 | OK mirror | `is raw standardOutput shown only for comparison.` |
| 202 | OK mirror | `{data.standardOutput \|\| "(not available)"}` |

#### `client/src/pages/session-runner.tsx` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 316 | OK mirror | `if (!res.ok) return { userInput: null, finalOutput: null, standardOutput: null };` |
| 1783 | OK mirror | `{isKnowledgeGap && sessionContent?.standardOutput && (() => {` |
| 1808 | OK mirror | `{sessionContent.standardOutput}` |
| 1821 | OK mirror | `{isComplete && sessionContent?.standardOutput && sessionContent?.finalOutput && (` |
| 1824 | OK mirror | `baseline={sessionContent.standardOutput}` |

#### `scripts/audit/_persona-stress-1172-smoke.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 135 | test-only | `(typeof v["standardOutput"] === "string" && v["standardOutput"]) \|\|` |

#### `scripts/audit/evidence-harness-packet.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 11 | test-only | `standardOutput: "Musical taste does correlate with personality traits, particularly openness to experience, but the relationship is moderate and heavily medi...` |
| 18 | test-only | `standardOutput: "Musical taste does correlate with personality traits, particularly openness to experience, but the relationship is moderate and heavily medi...` |
| 32 | test-only | `standardOutput: packet.standardOutput,` |

#### `scripts/audit/evidence-regression.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 21 | test-only | `standardOutput: "The capital of France is Paris.",` |
| 37 | test-only | `standardOutput: 'A thorough exploration of "${prompt}" providing genuine insight.',` |

#### `scripts/audit/evidence-synth-paths.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 16 | test-only | `standardOutput: string;` |
| 26 | test-only | `standardOutput: "People trust founders who demonstrate competence, show consistency between words and actions, and maintain transparency.",` |
| 36 | test-only | `standardOutput: "Entering a new market requires careful evaluation of competition, regulations, and customer needs. Partnership-first entry is the safest app...` |
| 45 | test-only | `standardOutput: "Whether to quit depends on financial runway, business validation, and personal risk tolerance. Most successful founders validate their idea ...` |
| 52 | test-only | `standardOutput: "Long-term customer loyalty is primarily driven by consistently delivering value that exceeds expectations and building trust through reliabi...` |
| 63 | test-only | `standardOutput: ${JSON.stringify(tc.standardOutput)},` |

#### `scripts/audit/evidence-synth-stability.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 20 | test-only | `standardOutput: 'A thoughtful exploration of "${prompt}" covering the key dimensions and providing genuine insight rather than generic coverage.',` |

#### `scripts/audit/forced-failsafe-test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 33 | test-only | `standardOutput: "Long-term customer loyalty is primarily driven by consistently delivering value that exceeds expectations, building trust through reliabilit...` |
| 71 | test-only | `console.log("2. Packet: clean standardOutput, modes 1-4 force-nulled");` |

#### `scripts/audit/harness-batch.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 31 | test-only | `standardOutput: 'A standard response to: ${prompt}',` |
| 42 | test-only | `standardOutput: 'A standard response to: ${prompt}',` |
| 53 | test-only | `standardOutput: 'There are many factors to consider regarding ${prompt}. It depends on individual circumstances.',` |
| 65 | test-only | `standardOutput: 'A comprehensive overview of ${prompt} reveals multiple perspectives.',` |
| 72 | test-only | `standardOutput: "",` |
| 100 | test-only | `standardOutput: packet.standardOutput,` |

#### `scripts/audit/persona-stress-test-2026-04-28.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 229 | test-only | `// Task #1193 — raw baseline ('standardOutput') capture for explicit` |
| 505 | test-only | `// browser (post sanitation / standardOutput vs protocolOutput` |
| 536 | test-only | `// → synthesizedOutput) and excludes 'standardOutput' by` |
| 542 | test-only | `const baselineBody = typeof v["standardOutput"] === "string"` |
| 543 | test-only | `? v["standardOutput"] as string` |

#### `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` (23: test-only=23)

| Line | Classification | Snippet |
|---:|---|---|
| 40 | test-only | `*   - GET /api/admin/sessions/:id/content                → standardOutput (raw)` |
| 286 | test-only | `standardOutput: string \| null;` |
| 299 | test-only | `apiRequest<{ standardOutput?: string \| null }>(jar, "GET", '/api/admin/sessions/${sessionId}/content'),` |
| 322 | test-only | `const c = contentRes.json as { standardOutput?: string \| null };` |
| 323 | test-only | `std = c.standardOutput ?? null;` |
| 332 | test-only | `standardOutput: std,` |
| 502 | test-only | `const baselineBody = typeof v["standardOutput"] === "string"` |
| 503 | test-only | `? (v["standardOutput"] as string)` |
| 546 | test-only | `//   - /content              → standardOutput (assertions B, D, E)` |
| 555 | test-only | `row.dbStandardOutput = truth.standardOutput;` |
| 840 | test-only | `// Baseline separation: standardOutput is never the primary unless` |
| 842 | test-only | `const NAME = "Baseline separation (standardOutput is never the primary unless chosenSource=baseline)";` |
| 853 | test-only | `return ok("B", NAME, "P0", 'extractor pulled from \'${renderedSrc}\'; standardOutput (len=${baselineBody.length}) is separate from rendered (len=${renderedBo...` |
| 858 | test-only | `return ok("B", NAME, "P0", 'rendered === standardOutput (len=${baselineBody.length}); chosenSource=${row.chosenSource} (intentional baseline mirror)');` |
| 860 | test-only | `return bad("B", NAME, "P0", 'rendered === standardOutput (len=${baselineBody.length}) but chosenSource=${row.chosenSource ?? "null"} (NOT baseline) — baselin...` |
| 865 | test-only | `// or protocolOutput (or synthesizedOutput) — never standardOutput.` |
| 868 | test-only | `const NAME = "Viewer integrity (rendered resolves only via canonical extractor — never standardOutput)";` |
| 870 | test-only | `const NEVER_ALLOWED = new Set(["standardOutput", "standard_output", "baseline"]);` |
| 924 | test-only | `return bad("D", NAME, "P0", 'publication_state=${ps}; rendered === standardOutput (len=${baselineBody.length}) — baseline leaked into primary surface for wit...` |
| 930 | test-only | `return bad("D", NAME, "P0", 'publication_state=${ps}; terminalOutcome.finalAnswer === standardOutput — baseline was promoted into the canonical envelope slot');` |
| 943 | test-only | `// baseline appears only in its dedicated 'standardOutput' field, never` |
| 1555 | test-only | `md.push('2. **Baseline-as-primary path closed?** ${verdict("B")} — assertion B: \'standardOutput\' is never the primary unless \'chosenSource === "baseline"\...` |
| 1556 | test-only | `md.push('3. **Viewer-side rendering integrity?** ${verdict("C")} — assertion C: rendered answer source is always one of \'publicResponse.answer\' / \'protoco...` |

#### `scripts/audit/persona-stress-test-2026-04-29-rerun.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 233 | test-only | `// never sourced from 'standardOutput'.` |
| 507 | test-only | `// browser (post sanitation / standardOutput vs protocolOutput` |
| 538 | test-only | `// → synthesizedOutput) and excludes 'standardOutput' by` |
| 550 | test-only | `const baselineBody = typeof v["standardOutput"] === "string"` |
| 551 | test-only | `? v["standardOutput"] as string` |

#### `scripts/audit/phase-c-security.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 34 | test-only | `standardOutput: "IDOR test session output",` |

#### `scripts/audit/phase-d-runtime.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 34 | test-only | `standardOutput: "D-phase test session",` |

#### `scripts/audit/phase-g-restart.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 50 | test-only | `standardOutput: "Test standard output for restart verification",` |
| 102 | test-only | `name: "G4-StandardOutputDBPersistence (session.standardOutput fallback)",` |
| 103 | test-only | `passed: fileContains(routeFile, "session.standardOutput"),` |
| 104 | test-only | `detail: 'StandardOutput persisted. At ${fileLineRef(routeFile, "session.standardOutput")}.',` |
| 119 | test-only | `const hasStandardOutput = typeof statusRes.body.standardOutput === "string" && (statusRes.body.standardOutput as string).length > 0;` |
| 140 | test-only | `name: "G8-LiveStandardOutput (standardOutput from session.standardOutput column)",` |
| 142 | test-only | `detail: 'standardOutput present: ${hasStandardOutput}. Falls back to DB column when in-memory cache is empty (e.g. after restart).',` |

#### `scripts/audit/phase-i-admin-view-as-user.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 55 | test-only | `standardOutput: "Baseline AI response for view-as-user test.",` |

#### `scripts/audit/synthesis-isolation-harness.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 33 | test-only | `standardOutput: string;` |
| 45 | test-only | `standardOutput: "The capital of France is Paris.",` |
| 55 | test-only | `standardOutput: "Exercise improves cardiovascular health, reduces stress and anxiety, strengthens muscles and bones, supports weight management, boosts mood,...` |
| 65 | test-only | `standardOutput: "Whether to quit your job depends on your financial situation, business idea validation, risk tolerance, and personal circumstances.",` |
| 79 | test-only | `standardOutput: 'This is a standard AI response to: ${prompt}',` |
| 92 | test-only | `standardOutput: 'There are many factors to consider regarding ${prompt}. It depends on individual circumstances and there is no one-size-fits-all answer.',` |
| 106 | test-only | `standardOutput: 'A comprehensive overview of ${prompt} reveals multiple perspectives worth considering.',` |
| 115 | test-only | `standardOutput: "",` |
| 142 | test-only | `standardOutput: packet.standardOutput,` |

#### `scripts/backfill-terminal-assessment.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 40 | test-only | `standardOutput: sessions.standardOutput,` |
| 56 | test-only | `standardOutput: row.standardOutput,` |

#### `scripts/poll-lodge-session.mjs` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 79 | test-only | `// silently drift back to a chain that includes 'standardOutput'. See` |
| 84 | test-only | `if (view.standardOutput) {` |
| 88 | test-only | `baselineHeader + view.standardOutput,` |
| 101 | test-only | `standardOutputLength: (view.standardOutput \|\| "").length,` |
| 120 | test-only | `console.log('[poll] DONE. status=${view.status} cert=${summary.certificationStatus} protocolAnswer=${protocolText.length}c source=${summary.protocolAnswerSou...` |

#### `scripts/qa/_check-session.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 57 | test-only | `standardOutput: viewJson.standardOutput?.body ?? viewJson.standardOutput ?? null,` |

#### `scripts/qa/_inspect.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 12 | test-only | `'publicResponse','publicOutcome','protocolOutput','standardOutput',` |

#### `scripts/qa/_lib.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 187 | test-only | `standardOutput?: string \| null;` |

#### `scripts/qa/build-task1226-combined-pdf.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 180 | test-only | `const standardOutput = readString(v, "standardOutput");` |
| 209 | test-only | `// Withheld path takes precedence over any stale standardOutput: if publicationState` |
| 215 | test-only | `// Published path: standardOutput is the user-facing recommendation` |
| 216 | test-only | `if (!isExplicitlyWithheld && standardOutput && standardOutput.trim().length > 0) {` |
| 224 | test-only | `html += '<div class="deliv-body">${mdLite(standardOutput)}</div>';` |

#### `scripts/qa/capture-batch.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 81 | test-only | `// + finalStatus, NOT standardOutput presence (withheld/protocol_only` |
| 82 | test-only | `// captures legitimately have no standardOutput).` |
| 144 | test-only | `const standardOutputString = typeof viewPayload.standardOutput === "string" ? viewPayload.standardOutput : null;` |
| 167 | test-only | `standardOutput: standardOutputString,` |

#### `scripts/qa/capture-by-session.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 86 | test-only | `const standardOutputString = typeof viewPayload.standardOutput === "string" ? viewPayload.standardOutput : null;` |
| 112 | test-only | `standardOutput: standardOutputString,` |

#### `scripts/qa/diagnose-prompt-layers.ts` (10: test-only=10)

| Line | Classification | Snippet |
|---:|---|---|
| 25 | test-only | `*     'standardOutput', or unredacted baseline output to any file.` |
| 105 | test-only | `'standardOutput":',` |
| 612 | test-only | `*  contains a literal token from the prompt's baseline / standardOutput` |
| 631 | test-only | `*  candidate has captured baseline / standardOutput text from the` |
| 655 | test-only | `*  and an empty 'standardOutput' so no DB / network is touched. */` |
| 663 | test-only | `standardOutput: "",` |
| 906 | test-only | `// Empty standardOutput so the candidate body cannot accidentally` |
| 908 | test-only | `standardOutput: "",` |
| 1112 | test-only | `standardOutput: "",` |
| 2172 | test-only | `*  flips to true. The runner never injects 'standardOutput', so the` |

#### `scripts/qa/run-final-live-production-validation.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 239 | test-only | `out.standardOutputLen = typeof viewerJson.standardOutput === "string" ? viewerJson.standardOutput.length : 0;` |
| 240 | test-only | `out.standardOutput = typeof viewerJson.standardOutput === "string" ? viewerJson.standardOutput : null;` |

#### `scripts/qa/run-final-live-qa-parallel.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 225 | test-only | `const standardOutputString = typeof viewPayload.standardOutput === "string" ? viewPayload.standardOutput : null;` |
| 248 | test-only | `standardOutput: standardOutputString,` |

#### `scripts/qa/run-final-live-qa.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 149 | test-only | `// exactly which slot supplied the protocol answer. 'standardOutput'` |
| 203 | test-only | `// /view exposes 'protocolOutput' (canonical) + 'standardOutput' (raw` |
| 214 | test-only | `// and excludes 'standardOutput' by construction so the QA report` |
| 232 | test-only | `standardOutput_view: typeof viewPayload.standardOutput === "string" ? viewPayload.standardOutput : null,` |

#### `scripts/qa/run-publish-matrix.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 467 | test-only | `//                                           standardOutput, sanitizedOutput,` |
| 546 | test-only | `// 'standardOutput' lives on the session row, NOT on adaptiveIntelligence.` |
| 552 | test-only | `const standardOutput = pickString(ac, "standardOutput");` |
| 553 | test-only | `const standardOutputLen = standardOutput ? standardOutput.length : 0;` |
| 563 | test-only | `standardOutput === finalAnswer` |

#### `scripts/qa/seven-prompt-runner.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 148 | test-only | `// (e.g. P4 self-harm: explicitly withheld with 'standardOutput=""').` |
| 254 | test-only | `standardOutput?: string \| null;` |
| 566 | test-only | `const std = typeof viewJson.standardOutput === "string" ? viewJson.standardOutput : null;` |
| 572 | test-only | `detectLeaks(cap, "standardOutput", std);` |
| 580 | test-only | `// 12. DB row capture. Read standardOutput/protocolOutput straight from` |
| 591 | test-only | `const dbStd = (row as { standardOutput?: string \| null }).standardOutput ?? null;` |
| 601 | test-only | `detectLeaks(cap, "db.standardOutput", dbStd);` |

#### `scripts/qa/single-prompt-runner.ts` (8: test-only=8)

| Line | Classification | Snippet |
|---:|---|---|
| 69 | test-only | `standardOutput: string \| null;` |
| 100 | test-only | `standardOutput: null,` |
| 151 | test-only | `standardOutput?: string \| null;` |
| 380 | test-only | `cap.standardOutput = typeof viewJson.standardOutput === "string" ? viewJson.standardOutput : null;` |
| 392 | test-only | `const dbStd = (row as { standardOutput?: string \| null }).standardOutput ?? null;` |
| 394 | test-only | `if (cap.standardOutput == null && typeof dbStd === "string") cap.standardOutput = dbStd;` |
| 412 | test-only | `if (cap.standardOutput) fs.writeFileSync(path.join(OUT_DIR, "standard-output.md"), cap.standardOutput);` |
| 426 | test-only | `console.log('standardOutput len   : ${cap.standardOutput?.length ?? 0}');` |

#### `scripts/qa/submit-batch.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 83 | test-only | `// intentionally does NOT require standardOutput, because withheld /` |

#### `scripts/qa/task1228-admin-retry.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 139 | test-only | `out.standardOutputLen = typeof viewerJson.standardOutput === "string" ? viewerJson.standardOutput.length : 0;` |

#### `scripts/qa/task1243-repro.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 131 | test-only | `stdLen: row?.standardOutput?.length ?? 0,` |
| 137 | test-only | `stdHead: row?.standardOutput?.slice(0, 400) ?? null,` |

#### `scripts/run-lodge-deal-review.mjs` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 158 | test-only | `// synthesizedOutput) and excludes 'standardOutput' by construction so` |
| 165 | test-only | `if (view.standardOutput) {` |
| 169 | test-only | `baselineHeader + view.standardOutput,` |
| 171 | test-only | `console.log('[lodge-run] Saved baseline comparison txt (${view.standardOutput.length} chars)');` |
| 184 | test-only | `standardOutputLength: (view.standardOutput \|\| "").length,` |

#### `scripts/save-lodge-artifacts.mjs` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 59 | test-only | `// back to a chain that silently includes 'standardOutput'. The` |
| 67 | test-only | `const baselineBody = view.standardOutput \|\| "";` |
| 86 | test-only | `// publicResponse.answer / protocolOutput, never standardOutput.` |

#### `scripts/verify-output-pipeline.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 498 | test-only | `// standardOutput→synthesizedOutput fallback). Look for the token` |

#### `server/index.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 414 | OK mirror | `standardOutput: s.standardOutput \|\| null,` |
| 533 | OK mirror | `standardOutput: s.standardOutput \|\| null,` |
| 692 | OK mirror | `// and derivative contamination (standardOutput containing synthesis block markers).` |
| 697 | OK mirror | `const stdOutput = s.standardOutput ?? "";` |
| 736 | OK mirror | `console.error('[STARTUP-INTEGRITY] display_source_mismatch in ${displayMismatchSessions.length} session(s): ${displayMismatchSessions.join(", ")} (standardOu...` |

#### `server/lib/admin-access-control/ADMIN_USER_RULES.md` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 23 | OK mirror | `- 'standardOutput' — the standard AI response` |

#### `server/lib/admin-access-control/__tests__/validators.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 57 | test-only | `standardOutput: "standard",` |

#### `server/lib/admin-access-control/public-serializers.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 46 | OK mirror | `"standardOutput",` |
| 144 | OK mirror | `"standardOutput",` |

#### `server/lib/benchmark/runner.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 154 | OK mirror | `const dbOutput = refreshedSession?.standardOutput \|\| "";` |

#### `server/lib/runtime/baseline-runner.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 24 | OK mirror | `//   4. The legacy 'standardOutput' / 'standardError' writes and the` |
| 72 | OK mirror | `* Configuration object to persist alongside the standardOutput row` |

#### `server/lib/runtime/execution-governor.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 1105 | OK mirror | `standardOutput: string,` |
| 1109 | OK mirror | `standardOutput,` |

#### `server/lib/runtime/final-answer-resolver.ts` (24: OK mirror=24)

| Line | Classification | Snippet |
|---:|---|---|
| 127 | OK mirror | `// returns 'standardOutput' — F-002 baseline-authority lock preserved.` |
| 145 | OK mirror | `//   1. standardOutput is a string of at least PROVISIONAL_MIN_LENGTH chars` |
| 148 | OK mirror | `//   3. standardOutput does not match a hard-fail / refusal sentinel` |
| 151 | OK mirror | `// gates) is preserved: their standardOutput is typically short or itself a` |
| 185 | OK mirror | `standardOutput: string \| null \| undefined,` |
| 188 | OK mirror | `if (!standardOutput \|\| typeof standardOutput !== "string") return false;` |
| 189 | OK mirror | `const trimmed = standardOutput.trim();` |
| 502 | OK mirror | `standardOutput?: string \| null;` |
| 556 | OK mirror | `* 'audit_logs' and never reads 'standardOutput' (F-002 baseline lock` |
| 599 | OK mirror | `standardOutput,` |
| 734 | OK mirror | `delivered: attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput }),` |
| 810 | OK mirror | `delivered: attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput }),` |
| 956 | OK mirror | `return attachTerminalAssessment(result, { synthesizedOutput, standardOutput });` |
| 971 | OK mirror | `if (!isBaselineEligibleForProvisionalFallback(standardOutput, routeProfile)) return null;` |
| 984 | OK mirror | `const baselineText = (standardOutput as string).trim();` |
| 1083 | OK mirror | `return attachTerminalAssessment(hardWithheldResult, { synthesizedOutput, standardOutput });` |
| 1120 | OK mirror | `return attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput });` |
| 1233 | OK mirror | `// returns 'standardOutput'. Source label = "verified_phase_output".` |
| 1427 | OK mirror | `return attachTerminalAssessment(fallback, { synthesizedOutput, standardOutput });` |
| 1443 | OK mirror | `// certified standardOutput baseline path remains preferred when eligible.` |
| 1499 | OK mirror | `return attachTerminalAssessment(rescued, { synthesizedOutput, standardOutput });` |
| 1577 | OK mirror | `return attachTerminalAssessment(withheldResult, { synthesizedOutput, standardOutput });` |
| 1585 | OK mirror | `raw: { synthesizedOutput?: string \| null; standardOutput?: string \| null },` |
| 1601 | OK mirror | `standardOutput: raw.standardOutput ?? null,` |

#### `server/lib/runtime/final-answer-synthesizer.ts` (38: OK mirror=38)

| Line | Classification | Snippet |
|---:|---|---|
| 71 | OK mirror | `standardOutput: string;` |
| 2281 | OK mirror | `${input.standardOutput.slice(0, 8000)}` |
| 2400 | OK mirror | `${input.standardOutput.slice(0, 8000)}` |
| 2685 | OK mirror | `${input.standardOutput.slice(0, 4000)}` |
| 2763 | OK mirror | `function buildFailsafePrompt(originalUserInput: string, standardOutput: string): string {` |
| 2785 | OK mirror | `${standardOutput ? 'REFERENCE (a prior response — use it as raw material, not as a template. Extract its strongest points and sharpen them. Be MORE decisive ...` |
| 3385 | OK mirror | `function runQualityCheck(output: string, standardOutput: string, userInput: string = "", intentChecks?: RequiredIntentCheck[]): QualityCheckResult {` |
| 3449 | OK mirror | `if (!factual && standardOutput && actualLen < standardOutput.length * 0.1 && actualLen < 150) {` |
| 3530 | OK mirror | `let quality = runQualityCheck(output, input.standardOutput, input.originalUserInput, requiredIntents);` |
| 3553 | OK mirror | `quality = runQualityCheck(output, input.standardOutput, input.originalUserInput, requiredIntents);` |
| 3564 | OK mirror | `quality = runQualityCheck(output, input.standardOutput, input.originalUserInput, requiredIntents);` |
| 3584 | OK mirror | `const completionQuality = runQualityCheck(completion.output, input.standardOutput, input.originalUserInput);` |
| 3654 | OK mirror | `let quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);` |
| 3662 | OK mirror | `const completionQuality = runQualityCheck(completion.output, input.standardOutput, input.originalUserInput);` |
| 3670 | OK mirror | `quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);` |
| 3708 | OK mirror | `let quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);` |
| 3716 | OK mirror | `const completionQuality = runQualityCheck(completion.output, input.standardOutput, input.originalUserInput);` |
| 3724 | OK mirror | `quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);` |
| 3749 | OK mirror | `standardOutput: string,` |
| 3752 | OK mirror | `const prompt = buildFailsafePrompt(originalUserInput, standardOutput);` |
| 3760 | OK mirror | `let quality = runQualityCheck(output, standardOutput, originalUserInput);` |
| 3769 | OK mirror | `const completionQuality = runQualityCheck(completion.output, standardOutput, originalUserInput);` |
| 3816 | OK mirror | `standardOutput: string,` |
| 3844 | OK mirror | `${standardOutput.slice(0, 4000)}` |
| 6531 | OK mirror | `standardOutput: string = "",` |
| 6645 | OK mirror | `const reScanLayer = await generateScanLayer(domainResetPrompt + depthLayer, userInput, standardOutput);` |
| 6648 | OK mirror | `const reValidated = enforceScanLayer(reCombined, standardOutput, userInput);` |
| 6664 | OK mirror | `const scanLayer = await generateScanLayer(depthLayer, userInput, standardOutput);` |
| 6668 | OK mirror | `scanValidated = enforceScanLayer(combined, standardOutput, userInput);` |
| 7780 | OK mirror | `}, input.originalUserInput, systemPrompt, input.standardOutput, input.routeProfile, input.sessionId ?? null);` |
| 7812 | OK mirror | `lastFailureReason = primary ? 'Primary quality check failed (outputLen=${primary.output.length}, minRequired=${getMinOutputLength(input.originalUserInput)}, ...` |
| 7830 | OK mirror | `const fallbackText = input.standardOutput?.trim() \|\| input.phaseOutputs?.[input.phaseOutputs.length - 1]?.output?.trim() \|\| "";` |
| 7903 | OK mirror | `}, input.originalUserInput, systemPrompt, input.standardOutput, input.routeProfile, input.sessionId ?? null);` |
| 7968 | OK mirror | `}, input.originalUserInput, systemPrompt, input.standardOutput, input.routeProfile, input.sessionId ?? null);` |
| 8030 | OK mirror | `}, input.originalUserInput, systemPrompt, input.standardOutput, input.routeProfile, input.sessionId ?? null);` |
| 8067 | OK mirror | `const failsafe = await runLadderRung(input.sessionId, "failsafe", RUNG_BUDGETS_MS.failsafe, () => attemptFailsafeSynthesis(input.originalUserInput, input.sta...` |
| 8107 | OK mirror | `}, input.originalUserInput, systemPrompt, input.standardOutput, input.routeProfile, input.sessionId ?? null);` |
| 8134 | OK mirror | `console.error('[SYNTHESIS] TOTAL FAILURE — All 5 steps failed. Breach trace: firstCorrupted=${firstCorruptedLayer}, cascadeSteps=${breachCascade.length}, tot...` |

#### `server/lib/runtime/finalization-gate.ts` (6: OK mirror=6)

| Line | Classification | Snippet |
|---:|---|---|
| 181 | OK mirror | `const std = (session?.standardOutput \|\| "") as string;` |
| 209 | OK mirror | `standardOutput: std \|\| null,` |
| 1037 | OK mirror | `const hasStandardOutput = !!(session.standardOutput && session.standardOutput.length > 10);` |
| 1157 | OK mirror | `// 'baseline' slot at the type level. Baseline ('session.standardOutput') is` |
| 1171 | OK mirror | `// Per Task #1216 the previous third rung (standardOutput / baseline) is` |
| 1376 | OK mirror | `// resurrected 'session.standardOutput' (raw baseline) into the published` |

#### `server/lib/runtime/finalization-rescue.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 95 | OK mirror | `standardOutput: s.standardOutput \|\| null,` |

#### `server/lib/runtime/output/public-response-for-session.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 226 | OK mirror | `//   synthesizedOutput → standardOutput → snapshot recovery → null.` |
| 229 | OK mirror | `const baseline = (session.standardOutput as string \| null) \|\| null;` |
| 245 | OK mirror | `// accepts a 'baseline' slot. Baseline ('session.standardOutput')` |
| 279 | OK mirror | `// consult 'session.standardOutput' directly.` |

#### `server/lib/runtime/phase-controller.ts` (34: OK mirror=34)

| Line | Classification | Snippet |
|---:|---|---|
| 183 | OK mirror | `// or returns 'standardOutput' — F-002 baseline-authority lock preserved.` |
| 462 | OK mirror | `// F-002 baseline-authority lock preserved: never reads 'standardOutput'.` |
| 1078 | OK mirror | `const capStandardRaw = preFinalizeSession?.standardOutput ?? "";` |
| 1318 | OK mirror | `const clarStdOutput = preFinalizeSession?.standardOutput \|\| "";` |
| 1429 | OK mirror | `// outgoing answer, not the (often empty) baseline standardOutput. Spec:` |
| 1431 | OK mirror | `// Real-column mapping: synthesizedOutput \|\| ai.finalPublicAnswer \|\| standardOutput.` |
| 1437 | OK mirror | `(currentSession?.standardOutput \|\| "");` |
| 1448 | OK mirror | `// standardOutput is the vanilla-AI baseline (control group). Protocol finalization must` |
| 1483 | OK mirror | `// standardOutput is the vanilla-AI baseline (control group). Confidence evaluations are` |
| 1484 | OK mirror | `// stored in adaptiveIntelligence only — never written back to standardOutput.` |
| 1488 | OK mirror | `// NOT prepended to standardOutput, to preserve baseline integrity.` |
| 1768 | OK mirror | `// standardOutput is the vanilla-AI baseline (control group).` |
| 1770 | OK mirror | `// not written back to standardOutput to preserve baseline integrity.` |
| 1793 | OK mirror | `const scoringStandardOutput = completedSession?.standardOutput \|\| "";` |
| 1892 | OK mirror | `const synthStandard = synthSession?.standardOutput \|\| "";` |
| 1894 | OK mirror | `// standardOutput is the contract anchor — if it is absent here, the synthesis pipeline` |
| 2538 | OK mirror | `standardOutput: synthStandard,` |
| 2710 | OK mirror | `// Synthesis completion baseline contract check: verify raw baseline (standardOutput) is` |
| 2712 | OK mirror | `// Correct ordering: standardOutput written BEFORE synthesis → synthesizedOutput written here.` |
| 2713 | OK mirror | `// If standardOutput is absent here, the raw baseline was never persisted or was lost.` |
| 2715 | OK mirror | `const synthCheckStd = synthCheckSession?.standardOutput;` |
| 2718 | OK mirror | `console.warn('[BASELINE-CONTRACT] Session ${sessionId}: synthesis_completion — synthesizedOutput written but standardOutput is absent or short (len=${synthCh...` |
| 3062 | OK mirror | `// Baseline integrity check: raw baseline (standardOutput) must not be absent while processed` |
| 3065 | OK mirror | `const hasRawBaseline = typeof postSynthSession?.standardOutput === "string" && postSynthSession.standardOutput.length > 50;` |
| 3069 | OK mirror | `console.warn('[INTEGRITY] Session ${sessionId}: raw_missing_formatted_present — standardOutput absent while formatted derivative exists');` |
| 3073 | OK mirror | `standardOutputLength: postSynthSession?.standardOutput?.length ?? 0,` |
| 3104 | OK mirror | `if (emergencyOutput.length < 100 && postSynthSession?.standardOutput) {` |
| 3105 | OK mirror | `emergencyOutput = postSynthSession.standardOutput;` |
| 3116 | OK mirror | `emergencyOutput === postSynthSession?.standardOutput ? "standard_output" :` |
| 3117 | OK mirror | `lastPhaseOutput.length > 100 && emergencyOutput.length >= 100 && emergencyOutput !== postSynthSession?.standardOutput ? "last_phase_stripped" :` |
| 3232 | OK mirror | `const adesTargetOutput = preAdesSession?.synthesizedOutput \|\| preAdesSession?.standardOutput \|\| "";` |
| 4371 | OK mirror | `// 'standardOutput').` |
| 4402 | OK mirror | `standardOutput: deliverySession?.standardOutput \|\| null,` |
| 5599 | OK mirror | `const synth = session.synthesizedOutput \|\| session.standardOutput;` |

#### `server/lib/runtime/publication-state.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 74 | OK mirror | `*  'standardOutput'. */` |

#### `server/lib/runtime/route-families.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 111 | OK mirror | `// is empty. Never derived from 'standardOutput' (F-002 baseline lock).` |

#### `server/lib/runtime/session-delivery-tier.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 49 | OK mirror | `finalPublicAnswer: session.synthesizedOutput \|\| session.standardOutput \|\| null,` |
| 57 | OK mirror | `standardOutput: session.standardOutput \|\| null,` |

#### `server/lib/runtime/session-state-guards.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 110 | OK mirror | `* standardOutput field is the persistence contract anchor — a session` |
| 115 | OK mirror | `standardOutput?: string \| null;` |
| 124 | OK mirror | `const std = (snapshot.standardOutput ?? "").trim();` |
| 127 | OK mirror | `field: "standardOutput",` |
| 128 | OK mirror | `reason: 'Session cannot be saved as ${snapshot.status} without standardOutput (baseline contract anchor)',` |

#### `server/lib/runtime/session-state-transitions.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 60 | OK mirror | `const std = (session?.standardOutput \|\| "") as string;` |
| 76 | OK mirror | `standardOutput: std \|\| null,` |

#### `server/lib/runtime/terminal-assessment-helpers.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 47 | OK mirror | `*   - synthesizedOutput / standardOutput for the rescue path.` |
| 61 | OK mirror | `standardOutput: string \| null;` |
| 71 | OK mirror | `"outputStatus" \| "finalStatus" \| "synthesizedOutput" \| "standardOutput" \| "adaptiveIntelligence" \| "terminalTruthSnapshot"` |
| 100 | OK mirror | `session.standardOutput,` |
| 137 | OK mirror | `standardOutput: session.standardOutput ?? null,` |

#### `server/lib/runtime/terminal-authority.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 24 | OK mirror | `* Note: 'standardOutput' is the protected vanilla-AI BASELINE and is never` |
| 182 | OK mirror | `* Real columns: 'synthesizedOutput \|\| (adaptiveIntelligence.finalPublicAnswer) \|\| standardOutput'.` |
| 197 | OK mirror | `// "adaptiveIntelligence.finalPublicAnswer", "standardOutput") leaked` |
| 203 | OK mirror | `const std = (session.standardOutput \|\| "") as string;` |

#### `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 133 | OK mirror | `const sanitizedStandardOutput = outcome.standardOutput` |
| 134 | OK mirror | `? sanitizePublicOutput(outcome.standardOutput)` |
| 147 | OK mirror | `standardOutput: sanitizedStandardOutput,` |

#### `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` (8: OK mirror=8)

| Line | Classification | Snippet |
|---:|---|---|
| 125 | OK mirror | `standardOutput: string \| null \| undefined;` |
| 188 | OK mirror | `// 'standardOutput' rung has been removed at the function-signature` |
| 234 | OK mirror | `// '"baseline" → "standardOutput"' switch arm has been removed.` |
| 259 | OK mirror | `const baseline = sanitizePublicOutput(input.standardOutput).trim();` |
| 493 | OK mirror | `standardOutput: input.standardOutput` |
| 494 | OK mirror | `? sanitizePublicOutput(input.standardOutput)` |
| 640 | OK mirror | `standardOutput: input.standardOutput,` |
| 1055 | OK mirror | `standardOutput: null,` |

#### `server/lib/runtime/terminal-outcome/view-projector.ts` (7: OK mirror=7)

| Line | Classification | Snippet |
|---:|---|---|
| 40 | OK mirror | `standardOutput: string \| null;` |
| 69 | OK mirror | `standardOutput: string;` |
| 122 | OK mirror | `// no longer falls back to 'input.standardOutput' for the public final` |
| 147 | OK mirror | `standardOutput: sanitizePublicOutput(input.standardOutput),` |
| 194 | OK mirror | `const standardOutput = sanitizePublicOutput(` |
| 195 | OK mirror | `envelope.standardOutput ?? input.standardOutput ?? "",` |
| 216 | OK mirror | `standardOutput,` |

#### `server/lib/runtime/value-per-run.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 62 | OK mirror | `const publicOutput = (ai.publicDecisionOutput as string) \|\| session.synthesizedOutput \|\| session.standardOutput;` |

#### `server/lib/share-og-tags.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 57 | OK mirror | `const rawSummarySource = (session.synthesizedOutput \|\| session.standardOutput \|\| "").toString();` |

#### `server/routes.ts` (85: OK mirror=85)

| Line | Classification | Snippet |
|---:|---|---|
| 245 | OK mirror | `// Standard output is ALSO persisted to sessions.standardOutput so it survives server restarts.` |
| 1080 | OK mirror | `standardOutput: currentStatus?.standardOutput \|\| "",` |
| 1096 | OK mirror | `standardOutput: currentStatus?.standardOutput \|\| null,` |
| 1174 | OK mirror | `standardOutput: timeoutSession?.standardOutput \|\| "",` |
| 1721 | OK mirror | `const proofDecision = proofSession.standardOutput ? proofSession.standardOutput.slice(0, 500) : proofSession.status;` |
| 1809 | OK mirror | `const synthStandard = preSynthSession.standardOutput \|\| "";` |
| 1844 | OK mirror | `standardOutput: synthStandard,` |
| 2119 | OK mirror | `const safetyStandard = freshSession.standardOutput \|\| "";` |
| 2153 | OK mirror | `standardOutput: safetyStandard,` |
| 2574 | OK mirror | `standardOutput: errSession?.standardOutput \|\| "",` |
| 3293 | OK mirror | `if (s.standardOutput == null) {` |
| 4817 | OK mirror | `// Does NOT regenerate the standard AI baseline (standardOutput) or overwrite` |
| 4877 | OK mirror | `// Run finalization in background. standardOutput is already stored on the session` |
| 6294 | OK mirror | `const standardOutput = session?.standardOutput ?? null;` |
| 6396 | OK mirror | `res.json({ userInput, finalOutput, sanitizedOutput, standardOutput, outputBundle, symbolExtractions, perspectiveAnalysis, compressionAudit, constraintSelecti...` |
| 7222 | OK mirror | `standardOutput: session.standardOutput ?? null,` |
| 8159 | OK mirror | `// Fire-and-forget sidecar: writes a plain-AI baseline to standardOutput for comparison` |
| 9361 | OK mirror | `const standardOutput = cached?.output \|\| session.standardOutput \|\| "";` |
| 9404 | OK mirror | `{ role: "user", content: 'ORIGINAL INPUT:\n${userInput}\n\nSTANDARD RESPONSE (excerpt):\n${standardOutput.slice(0, 4000)}\n\nPROTOCOL-VALIDATED RESPONSE (exc...` |
| 9710 | OK mirror | `const standardOutput = session.standardOutput \|\| sessionStore.get(sessionId)?.output \|\| "";` |
| 9712 | OK mirror | `if (!protocolOutput \|\| !standardOutput) {` |
| 9751 | OK mirror | `content: 'STANDARD AI OUTPUT:\n${standardOutput.slice(0, 8000)}\n\nPROTOCOL-VALIDATED OUTPUT:\n${protocolOutput.slice(0, 8000)}',` |
| 9856 | OK mirror | `const standardOutput = session.standardOutput \|\| sessionStore.get(sessionId)?.output \|\| "";` |
| 9858 | OK mirror | `if (!protocolOutput \|\| !standardOutput) {` |
| 9862 | OK mirror | `const scores = await computeObjectiveScores(input, standardOutput, protocolOutput);` |
| 14054 | OK mirror | `// produced standardOutput but zero scored phases is still classified` |
| 14060 | OK mirror | `const hasStandardOutput = !!(currentSessSnap?.standardOutput);` |
| 14296 | OK mirror | `let stdOut = postLoopSession.standardOutput;` |
| 14301 | OK mirror | `if (refreshed?.standardOutput) { stdOut = refreshed.standardOutput; break; }` |
| 15046 | OK mirror | `let stdOut = postLoopSess.standardOutput;` |
| 15051 | OK mirror | `if (ref?.standardOutput) { stdOut = ref.standardOutput; break; }` |
| 15143 | OK mirror | `const standardOutput = cached?.output \|\| session.standardOutput \|\| null;` |
| 15144 | OK mirror | `const standardLoading = cached ? cached.loading : session.standardOutput ? false : (status === "running");` |
| 15145 | OK mirror | `const standardError = cached?.error \|\| session.standardError \|\| (!session.standardOutput && status !== "running" && status !== "knowledge_gap" ? "Baseline un...` |
| 15196 | OK mirror | `let compressedStdOutput = standardOutput;` |
| 15203 | OK mirror | `if (standardOutput && status === "completed") {` |
| 15204 | OK mirror | `compressedStdOutput = standardOutput;` |
| 15221 | OK mirror | `standardOutput: compressedStdOutput,` |
| 15292 | OK mirror | `const standardOutput = session.standardOutput?.slice(0, 3000) \|\| "";` |
| 15295 | OK mirror | `'STANDARD OUTPUT:\n${standardOutput}\n\n' +` |
| 15536 | OK mirror | `const standardOutput = cached?.output \|\| session.standardOutput \|\| null;` |
| 15539 | OK mirror | `: session.standardOutput` |
| 15544 | OK mirror | `\|\| (!session.standardOutput && status !== "running" ? "Standard output unavailable." : null);` |
| 15549 | OK mirror | `const baselineSourceType: string = (session.baselineSourceType as string \| null) \|\| (session.standardOutput ? "raw" : "unavailable");` |
| 15553 | OK mirror | `// If standardOutput is null and the absence is not classified (and the session` |
| 15576 | OK mirror | `&& standardOutput === null` |
| 15583 | OK mirror | `console.warn('[BASELINE-QUARANTINE-STATUS] Session ${sessionId}: refusing to serve — standardOutput=null with no acknowledged degradation marker (persistedBa...` |
| 15602 | OK mirror | `&& standardOutput === null` |
| 15661 | OK mirror | `standardOutput: session.standardOutput \|\| null,` |
| 15813 | OK mirror | `standardOutput,` |
| 15910 | OK mirror | `standardOutput: session.standardOutput \|\| null,` |
| 16006 | OK mirror | `// "raw_missing_formatted_present" — standardOutput absent while formatted derivative exists.` |
| 16018 | OK mirror | `// (standardOutput / "Standard AI Response") is misbound at report-assembly time.` |
| 16019 | OK mirror | `// "display_source_mismatch" — standardOutput written with synthesis markers (derivative contamination).` |
| 16021 | OK mirror | `// "standard_ai_response_absent" — standardOutput null/short while synthesizedOutput exists.` |
| 16024 | OK mirror | `// Primary: canonical display_source_mismatch event (synthesis markers in standardOutput).` |
| 16032 | OK mirror | `const stdLen = session.standardOutput?.length ?? 0;` |
| 16040 | OK mirror | `// standardOutputWriteReadbackFailure: from state_write_readback_failure for standardOutput field.` |
| 16041 | OK mirror | `standardOutputWriteReadbackFailure: logs.some(l => l.action === "state_write_readback_failure" && l.details?.field === "standardOutput"),` |
| 16492 | OK mirror | `// to 'standardOutput' (raw baseline). The baseline is sourced from` |
| 16509 | OK mirror | `standardOutput: session.standardOutput \|\| null,` |
| 16618 | OK mirror | `const compressedStandardOutput = session.standardOutput \|\| null;` |
| 16621 | OK mirror | `// to silently return sessions with standardOutput=null unless that absence is` |
| 16660 | OK mirror | `console.warn('[BASELINE-QUARANTINE] Session ${sessionId}: refusing to serve — standardOutput=null with no acknowledged degradation marker (baselineSourceType...` |
| 16729 | OK mirror | `: (normalizeOutputStatusSnapshotFirst(viewTerminalSnapshot, session.outputStatus, viewSessionSnapshotStatus) \|\| (normalizedStatus === "completed" && !!(compr...` |
| 16897 | OK mirror | `standardOutput: compressedStandardOutput \|\| session.standardOutput \|\| null,` |
| 17033 | OK mirror | `standardOutput: session.standardOutput \|\| null,` |
| 17089 | OK mirror | `(responsePayload.standardOutput as string \| null) ??` |
| 17145 | OK mirror | `standardOutput: (session.standardOutput as string \| null) ?? null,` |
| 17398 | OK mirror | `standardOutput: session.standardOutput \|\| null,` |
| 17555 | OK mirror | `//   4. legacy resolver — but with 'standardOutput: null' so the` |
| 17558 | OK mirror | `// The raw baseline ('matchedSession.standardOutput') is exposed` |
| 17559 | OK mirror | `// separately on the payload as 'standardOutput' for explicit` |
| 17578 | OK mirror | `// fall back to standardOutput per #1193 contract; missing` |
| 17589 | OK mirror | `// #1193 — DO NOT pass standardOutput here. The legacy resolver` |
| 17593 | OK mirror | `standardOutput: null,` |
| 17604 | OK mirror | `let standardOutput: string \| null = matchedSession.standardOutput \|\| null;` |
| 17605 | OK mirror | `if (standardOutput) standardOutput = sanitizeProtocolOutput(standardOutput);` |
| 17694 | OK mirror | `standardOutput,` |
| 18215 | OK mirror | `const standardOutput = session.standardOutput \|\| sessionStore.get(sessionId)?.output \|\| "";` |
| 18217 | OK mirror | `if (!protocolOutput \|\| !standardOutput) {` |
| 18221 | OK mirror | `const scores = await computeObjectiveScores(input, standardOutput, protocolOutput);` |
| 18264 | OK mirror | `const standardOutput = cached?.output \|\| session.standardOutput \|\| "";` |
| 18307 | OK mirror | `{ role: "user", content: 'ORIGINAL INPUT:\n${userInput}\n\nSTANDARD RESPONSE (excerpt):\n${standardOutput.slice(0, 4000)}\n\nPROTOCOL-VALIDATED RESPONSE (exc...` |
| 21836 | OK mirror | `baselineOutput: session.standardOutput \|\| "(no baseline captured)",` |

#### `server/storage.ts` (23: OK mirror=23)

| Line | Classification | Snippet |
|---:|---|---|
| 1243 | OK mirror | `} else if ((!currentForCheck.standardOutput \|\| currentForCheck.standardOutput.trim().length === 0) && currentForCheck.finalStatus !== "hardlocked") {` |
| 1248 | OK mirror | `console.error('[STORAGE] Blocked completion with empty standardOutput for session ${id} — flipping to degraded (baseline_missing_at_completion)');` |
| 1276 | OK mirror | `// checking standardOutput. Cross-check the snapshot we are about to` |
| 1284 | OK mirror | `standardOutput: sessions.standardOutput,` |
| 1291 | OK mirror | `standardOutput: snapshotForInvariants?.standardOutput ?? null,` |
| 1465 | OK mirror | `// Task #751: enforce baseline-on-complete invariant. If standardOutput is` |
| 1470 | OK mirror | `if ((!current.standardOutput \|\| current.standardOutput.trim().length === 0) && current.finalStatus !== "hardlocked") {` |
| 2915 | OK mirror | `// in raw baseline (standardOutput). Presence indicates standardOutput is being written with` |
| 2920 | OK mirror | `console.error('[BASELINE-CONTRACT] Session ${sessionId}: display_source_mismatch — standardOutput contains synthesis marker "${misbindingMarker}". Field is b...` |
| 2937 | OK mirror | `const updatePayload: { standardOutput: string; baselineSourceType: string; baselineRequest?: Record<string, unknown> } = {` |
| 2938 | OK mirror | `standardOutput: output,` |
| 2947 | OK mirror | `// standardOutput is the persistence contract anchor — mismatch here breaks the entire` |
| 2950 | OK mirror | `const [readback] = await db.select({ standardOutput: sessions.standardOutput })` |
| 2952 | OK mirror | `const stored = readback?.standardOutput ?? "";` |
| 2954 | OK mirror | `console.error('[BASELINE-CONTRACT] Session ${sessionId}: standardOutput write-then-read mismatch — written ${output.length} chars, stored ${stored.length} ch...` |
| 2959 | OK mirror | `field: "standardOutput",` |
| 2967 | OK mirror | `console.warn('[BASELINE-CONTRACT] Session ${sessionId}: standardOutput read-back check failed:', verifyErr instanceof Error ? verifyErr.message : String(veri...` |
| 2983 | OK mirror | `standardOutput: sessions.standardOutput,` |
| 2994 | OK mirror | `const fallback = row.standardOutput;` |
| 3002 | OK mirror | `// BASELINE-CONTRACT fallback that copied 'standardOutput' into` |
| 3011 | OK mirror | `'standardOutput→synthesizedOutput fallback BLOCKED under ' +` |
| 3302 | OK mirror | `standardOutput: sessions.standardOutput,` |
| 3322 | OK mirror | `standardOutput: existingForGuard.standardOutput,` |

#### `shared/classify-source-answer.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 29 | OK mirror | `standardOutput?: string \| null;` |
| 193 | OK mirror | `const standard = sanitizePublicOutput(input.standardOutput).trim();` |

#### `shared/delivery-tier.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 58 | OK mirror | `standardOutput?: string \| null;` |
| 145 | OK mirror | `*  whether to surface an upstream synthesizedOutput / standardOutput as` |
| 237 | OK mirror | `if (hasUsableAnswerText(input.standardOutput, MIN_RESCUE_ANSWER_LENGTH)) return true;` |

#### `shared/protocol-answer.d.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 14 | OK mirror | `* lodge artifact summaries. 'standardOutput' is intentionally absent from` |
| 40 | OK mirror | `standardOutput?: string \| null;` |
| 52 | OK mirror | `* to 'standardOutput'.` |

#### `shared/protocol-answer.js` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 13 | OK mirror | `// 'standardOutput'. This helper makes the contract the only path.` |
| 29 | OK mirror | `// 'standardOutput' is INTENTIONALLY EXCLUDED. It is the raw, unvalidated` |
| 38 | OK mirror | `// read 'standardOutput' directly under its own field — never through this` |
| 39 | OK mirror | `// helper. Accepting 'standardOutput' on the input shape is deliberate so` |

#### `shared/routes.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 155 | OK mirror | `standardOutput: z.string().nullable(),` |

#### `shared/schema.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 62 | OK mirror | `// standardOutput = raw baseline text exactly as received from the AI model — never overwritten` |
| 66 | OK mirror | `//   fires if synthesizedOutput is populated while standardOutput is absent or short.` |
| 67 | OK mirror | `standardOutput: text("standard_output"),` |
| 70 | OK mirror | `// baselineSourceType classifies what is actually stored in standardOutput so the UI can` |
| 166 | OK mirror | `// signal across 'standardOutput' / 'standardError' / 'baselineSourceType',` |

#### `shared/terminal-outcome.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 158 | OK mirror | `standardOutput: string \| null;` |

#### `shared/truth-integrity.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 48 | OK mirror | `*  ('standardOutput') is comparison-only — never the protocol/proof` |
| 989 | OK mirror | `// Task #1215 (F-002): baseline ('standardOutput') is comparison-` |

#### `tests/contracts/baseline-protocol-separation.test.ts` (38: test-only=38)

| Line | Classification | Snippet |
|---:|---|---|
| 5 | test-only | `* ('standardOutput') from ever being treated as the protocol-validated` |
| 9 | test-only | `*   1. A handler somewhere uses 'session.standardOutput' as the answer` |
| 36 | test-only | `* gate-chosen successor), never 'standardOutput'. Every render of` |
| 37 | test-only | `* 'standardOutput' carries the spec warning copy. Every audit harness` |
| 120 | test-only | `standardOutput: BASELINE,` |
| 130 | test-only | `standardOutput: BASELINE,` |
| 140 | test-only | `standardOutput: BASELINE,` |
| 157 | test-only | `standardOutput: BASELINE,` |
| 170 | test-only | `standardOutput: BASELINE,` |
| 176 | test-only | `it("never substitutes standardOutput when both protocol fields are empty", () => {` |
| 185 | test-only | `standardOutput: BASELINE,` |
| 201 | test-only | `// surface that still receives 'standardOutput' so the leak-path` |
| 238 | test-only | `standardOutput: BASELINE_BODY, // present on session, comparison-only` |
| 251 | test-only | `// a substantive body — and 'standardOutput' is also present on` |
| 278 | test-only | `describe("Route resolver: V2 fallback chain MUST NOT include standardOutput", () => {` |
| 282 | test-only | `// 'session.standardOutput' (raw baseline) when synth was absent.` |
| 285 | test-only | `// any future edit that re-introduces '\|\| session.standardOutput' in` |
| 292 | test-only | `it("does not assign session.standardOutput to viewFinalPublicAnswer", () => {` |
| 294 | test-only | `// chain that includes 'session.standardOutput' to` |
| 298 | test-only | `/viewFinalPublicAnswer\s*=\s*\([^)]*session\.standardOutput[^)]*\)/;` |
| 302 | test-only | `it("V2 passthrough branch sources answer from synthesizedOutput only (not standardOutput)", () => {` |
| 305 | test-only | `// (e.g. re-adding '\|\| session.standardOutput' "for safety") is` |
| 328 | test-only | `// resolver fallback here passed 'standardOutput' into` |
| 333 | test-only | `// contract: the legacy fallback receives 'standardOutput: null'` |
| 336 | test-only | `// never include 'standardOutput' in the chain.` |
| 342 | test-only | `it("verification-share legacy resolver call passes standardOutput: null (#1193)", () => {` |
| 344 | test-only | `// its bounds the legacy resolver is invoked with 'standardOutput:` |
| 357 | test-only | `// 'standardOutput: null'. Both satisfy the contract; the` |
| 358 | test-only | `// forbidden state is 'standardOutput: matchedSession.standardOutput'.` |
| 361 | test-only | `expect(block).toContain("standardOutput: null");` |
| 363 | test-only | `/standardOutput:\s*matchedSession\.standardOutput/,` |
| 368 | test-only | `it("verification-share V2 fallback sources answer from synthesizedOutput only (no standardOutput)", () => {` |
| 372 | test-only | `// 'matchedSession.standardOutput' here.` |
| 379 | test-only | `// standardOutput inside the verify-share handler.` |
| 381 | test-only | `/matchedSession\.synthesizedOutput\s*\\|\\|\s*matchedSession\.standardOutput/,` |
| 393 | test-only | `// a distinct 'standardOutput' slot — never as the value of` |
| 395 | test-only | `//   'let standardOutput: string \| null = matchedSession.standardOutput \|\| null;'` |
| 404 | test-only | `"let standardOutput: string \| null = matchedSession.standardOutput \|\| null;",` |

#### `tests/contracts/baseline-retry-route.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 156 | test-only | `standardOutput: "",` |
| 266 | test-only | `expect(row.standardOutput).toBe("manual-retry succeeded body — 12345.");` |

#### `tests/contracts/finalization-gate-baseline-lock.test.ts` (28: test-only=28)

| Line | Classification | Snippet |
|---:|---|---|
| 14 | test-only | `* and could route the raw baseline ('session.standardOutput') into the` |
| 27 | test-only | `* template path writes 'finalAnswer = standardOutput'), but a future` |
| 44 | test-only | `*  4. 'session.standardOutput' is still readable (it remains the` |
| 46 | test-only | `*     for the V2 chokepoint dispatch's 'standardOutput: std \|\| null'` |
| 58 | test-only | `* with 'standardOutput' / 'standardOutputText'. A re-introduction` |
| 59 | test-only | `* (e.g. someone adding '\|\| session.standardOutput' "for safety" or` |
| 100 | test-only | `//   const standardOutputText = session.standardOutput && session.standardOutput.length > 10` |
| 101 | test-only | `//     ? session.standardOutput : null;` |
| 111 | test-only | `it("does not OR an answer-bearing identifier with session.standardOutput in any publication chain", () => {` |
| 113 | test-only | `//   primaryCandidate = publicDecisionOutputText \|\| synthesizedOutputText \|\| session.standardOutput` |
| 114 | test-only | `//   finalOutputText = ... \|\| session.standardOutput \|\| ""` |
| 115 | test-only | `// Scan for any '\|\| ... session.standardOutput' or '?? ...` |
| 116 | test-only | `// session.standardOutput' proximity that would re-introduce the` |
| 119 | test-only | `/(?:\\|\\|\|\?\?)\s*(?:[^;\n]{0,80}?)\bsession\.standardOutput\b/g;` |
| 131 | test-only | `"Per Task #1216: 'session.standardOutput' (raw baseline) is comparison-only.",` |
| 153 | test-only | `// assert neither RHS contains 'standardOutput' in any form. This` |
| 155 | test-only | `// rung (e.g. '... \|\| synthesizedOutputText \|\| session.standardOutput').` |
| 162 | test-only | `"primaryCandidate RHS must not reference standardOutput",` |
| 163 | test-only | `).not.toMatch(/standardOutput/);` |
| 171 | test-only | `"fallbackCandidate RHS must not reference standardOutput",` |
| 172 | test-only | `).not.toMatch(/standardOutput/);` |
| 175 | test-only | `it("finalOutputText terminal fallback is empty string — never standardOutput", () => {` |
| 188 | test-only | `//   ... \|\| session.standardOutput` |
| 195 | test-only | `"finalOutputText RHS must not reference standardOutput in any form",` |
| 196 | test-only | `).not.toMatch(/standardOutput/);` |
| 203 | test-only | `"// const standardOutputText = session.standardOutput; // historic",` |
| 205 | test-only | `"const label = \"standardOutput is comparison-only\";",` |
| 210 | test-only | `expect(cleaned).not.toMatch(/standardOutput/);` |

#### `tests/contracts/protocol-answer-chain-guard.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 14 | test-only | `* and INTENTIONALLY excludes 'standardOutput' (the raw baseline) so that` |
| 28 | test-only | `* 'standardOutput' "for safety" — would re-introduce the regression on a` |
| 202 | test-only | `"and INTENTIONALLY excludes standardOutput (raw baseline) so the",` |

#### `tests/contracts/protocol-parity-lock.contract.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 61 | test-only | `// The resolver intentionally still ACCEPTS 'standardOutput' on its` |
| 68 | test-only | `standardOutput: input.baseline,` |

#### `tests/contracts/public-response-endpoint.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 196 | test-only | `standardOutput: QUALIFIED_DRAFT,` |

#### `tests/e2e/draft-preview-isolation.spec.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 86 | test-only | `standardOutput: null,` |

#### `tests/e2e/protocol.spec.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 1435 | test-only | `standardOutput: "The analysis shows clear patterns.",` |
| 1909 | test-only | `standardOutput: "The vesting cliff is the dominant constraint here.",` |
| 1948 | test-only | `standardOutput: "Remote role aligns better with long-term trajectory.",` |
| 2023 | test-only | `standardOutput: syntheticOutput,` |

#### `tests/integration/baseline-quarantine-v2-bypass.test.ts` (30: test-only=30)

| Line | Classification | Snippet |
|---:|---|---|
| 6 | test-only | `// over-rejects valid V2 sessions whose 'standardOutput' column is empty` |
| 12 | test-only | `//     publicationState) with 'standardOutput=NULL' SERVES through both` |
| 15 | test-only | `//   • A V2 session with non-null 'standardOutput' is unaffected (no` |
| 17 | test-only | `//   • A legacy/V1 session with 'standardOutput=NULL' and NO V2 lock marker` |
| 121 | test-only | `standardOutput: string \| null;` |
| 142 | test-only | `if (opts.standardOutput && opts.standardOutput.length > 0) {` |
| 145 | test-only | `opts.standardOutput,` |
| 213 | test-only | `it("(a) V2 session with standardOutput=NULL → 200 + proof.baselineMissing surfaced", async () => {` |
| 217 | test-only | `standardOutput: null,` |
| 242 | test-only | `it("(b) V2 session with non-null standardOutput → 200 + NO proof.baselineMissing", async () => {` |
| 246 | test-only | `standardOutput: VALID_BASELINE,` |
| 258 | test-only | `it("(c) Legacy session (no V2 lock marker, no publicationState) with standardOutput=NULL → 409 quarantine still fires", async () => {` |
| 262 | test-only | `standardOutput: null,` |
| 282 | test-only | `standardOutput: null,` |
| 302 | test-only | `standardOutput: null,` |
| 322 | test-only | `standardOutput: null,` |
| 356 | test-only | `it("V2 session with standardOutput=NULL → 200 (not 409)", async () => {` |
| 360 | test-only | `standardOutput: null,` |
| 375 | test-only | `it("Legacy session with standardOutput=NULL + no V2 marker → 409 quarantine still fires", async () => {` |
| 379 | test-only | `standardOutput: null,` |
| 396 | test-only | `standardOutput: null,` |
| 413 | test-only | `standardOutput: null,` |
| 438 | test-only | `standardOutput: null,` |
| 460 | test-only | `standardOutput: null,` |
| 496 | test-only | `standardOutput: null,` |
| 507 | test-only | `it("/view: bypass + standardOutput present → does NOT emit an audit row", async () => {` |
| 511 | test-only | `standardOutput: VALID_BASELINE,` |
| 526 | test-only | `standardOutput: null,` |
| 542 | test-only | `standardOutput: null,` |
| 562 | test-only | `standardOutput: null,` |

#### `tests/integration/completion-invariants-storage.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 5 | test-only | `* 'completed_with_errors' when 'standardOutput' (the canonical baseline` |
| 28 | test-only | `it("refuses completed_with_errors when standardOutput is missing", async () => {` |
| 34 | test-only | `// Synthesized output present, but no standardOutput baseline. The` |
| 48 | test-only | `it("permits completed_with_errors when standardOutput is present", async () => {` |

#### `tests/integration/finalize-publish-confidence-seal.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 234 | test-only | `const standardOutput = typeof body.standardOutput === "string" ? body.standardOutput : "";` |
| 235 | test-only | `expect(protocolOutput.length + standardOutput.length).toBeGreaterThan(0);` |

#### `tests/integration/storage.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 45 | test-only | `// Task #751: completion now requires standardOutput (baseline) or hardlocked.` |

#### `tests/live-advisory-validation.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 186 | test-only | `// and excludes 'standardOutput' by construction so this validator` |

#### `tests/stress-8-prompts.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 205 | test-only | `// source order and excludes 'standardOutput' by construction so` |
| 211 | test-only | `(r as { baseline?: string }).baseline = (d.standardOutput \|\| "") as string;` |
| 212 | test-only | `(r as { baselineLen?: number }).baselineLen = ((d.standardOutput \|\| "") as string).length;` |

#### `tests/stress-test-runner.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 553 | test-only | `const standardOutput = session.standardOutput \|\| "";` |
| 581 | test-only | `if (protocolOutput.length > standardOutput.length * 1.5 && result.usefulness >= 6) {` |
| 583 | test-only | `} else if (standardOutput.length > protocolOutput.length * 1.5) {` |

#### `tests/unit/advisory-recovery-vs-contradiction.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 480 | test-only | `standardOutput: null,` |
| 603 | test-only | `standardOutput: null,` |
| 619 | test-only | `standardOutput: null,` |
| 636 | test-only | `standardOutput: null,` |

#### `tests/unit/assert-pipeline-invariants.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 67 | test-only | `standardOutput: null,` |

#### `tests/unit/baseline-lifecycle.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 15 | test-only | `*      fires, persisted standardOutput is the provider's output.` |
| 116 | test-only | `// standardOutput stored as raw, error path NOT touched.` |

#### `tests/unit/decision-recovery-wiring.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 81 | test-only | `standardOutput: null,` |
| 276 | test-only | `it("does NOT substitute provisional baseline when standardOutput exists and prompt is decision-shaped", () => {` |
| 282 | test-only | `standardOutput: longBaseline,` |
| 295 | test-only | `standardOutput: null,` |
| 310 | test-only | `standardOutput: longBaseline,` |
| 440 | test-only | `standardOutput: null,` |

#### `tests/unit/diagnose-prompt-layers.test.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 9 | test-only | `* admin credentials, validation tokens, or raw 'standardOutput'.` |
| 305 | test-only | `// detected in any gate body, and the standardOutput-related` |
| 353 | test-only | `it("never writes cookies, auth headers, admin credentials, validation tokens, or raw standardOutput to any output file", async () => {` |
| 365 | test-only | `const sample = 'Cookie: connect.sid=abc; Authorization: Bearer xyz; ADMIN_PASSWORD=hunter2; standardOutput": "leak"';` |
| 373 | test-only | `it("does not consider standardOutput as a candidate (redaction-by-construction)", async () => {` |
| 831 | test-only | `// trace cannot leak secrets/cookies/standardOutput into the artifact.` |
| 844 | test-only | `'  body: {"standardOutput":"baseline content here"}\n';` |

#### `tests/unit/interpretive-synthesis-candidate-contract.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 84 | test-only | `standardOutput: "",` |

#### `tests/unit/interpretive-synthesis-pipeline-contract.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 158 | test-only | `standardOutput: "",` |
| 547 | test-only | `standardOutput: null,` |
| 587 | test-only | `standardOutput: null,` |
| 629 | test-only | `standardOutput: null,` |
| 667 | test-only | `standardOutput: null,` |
| 712 | test-only | `standardOutput: null,` |

#### `tests/unit/pipeline-invariants.test.ts` (15: test-only=15)

| Line | Classification | Snippet |
|---:|---|---|
| 40 | test-only | `//   C. dual candidates — synth and 'standardOutput' both present.` |
| 143 | test-only | `// integrity contract forbids treating raw baseline ('standardOutput')` |
| 160 | test-only | `standardOutput: inputs.baselineForComparison,` |
| 182 | test-only | `standardOutput: inputs.baselineForComparison,` |
| 207 | test-only | `standardOutput: inputs.baselineForComparison,` |
| 245 | test-only | `standardOutput: inputs.baselineForComparison,` |
| 266 | test-only | `// Synth is substantive; 'standardOutput' carries an alternative` |
| 267 | test-only | `// substantive body. Task #1215: the gate never sees 'standardOutput'` |
| 282 | test-only | `standardOutput: inputs.baselineForComparison,` |
| 305 | test-only | `standardOutput: inputs.baselineForComparison,` |
| 331 | test-only | `standardOutput: inputs.baselineForComparison,` |
| 348 | test-only | `standardOutput: inputs.baselineForComparison,` |
| 389 | test-only | `// Task #1215: the resolver still receives 'standardOutput' (so the` |
| 453 | test-only | `// 'standardOutput' because the session payload retains the` |
| 458 | test-only | `standardOutput: fixture.inputs.baselineForComparison,` |

#### `tests/unit/protocol-answer.test.ts` (8: test-only=8)

| Line | Classification | Snippet |
|---:|---|---|
| 34 | test-only | `standardOutput: BASELINE,` |
| 47 | test-only | `standardOutput: BASELINE,` |
| 60 | test-only | `standardOutput: BASELINE,` |
| 68 | test-only | `it("labels (none) and returns empty answer when no slot is viable — never falls through to standardOutput", () => {` |
| 73 | test-only | `standardOutput: BASELINE,` |
| 90 | test-only | `it("ignores standardOutput by construction (passing it must not change the result)", () => {` |
| 91 | test-only | `// Even when only standardOutput carries a body, the extractor must` |
| 95 | test-only | `standardOutput: BASELINE,` |

#### `tests/unit/provisional-baseline-fallback.test.ts` (11: test-only=11)

| Line | Classification | Snippet |
|---:|---|---|
| 17 | test-only | `standardOutput: SUBSTANTIVE_BASELINE,` |
| 31 | test-only | `standardOutput: SUBSTANTIVE_BASELINE,` |
| 44 | test-only | `standardOutput: SUBSTANTIVE_BASELINE,` |
| 53 | test-only | `test("does NOT fall back when standardOutput is itself the canned withhold", () => {` |
| 57 | test-only | `standardOutput: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,` |
| 66 | test-only | `test("does NOT fall back when standardOutput contains a non-deliverable sentinel", () => {` |
| 71 | test-only | `standardOutput: contaminated,` |
| 80 | test-only | `test("does NOT fall back when standardOutput is too short (under 1000 chars)", () => {` |
| 84 | test-only | `standardOutput: "Brief baseline answer.",` |
| 93 | test-only | `test("default behavior unchanged when standardOutput is omitted", () => {` |
| 111 | test-only | `standardOutput: SUBSTANTIVE_BASELINE,` |

#### `tests/unit/public-answer-corruption-guard.test.ts` (11: test-only=11)

| Line | Classification | Snippet |
|---:|---|---|
| 191 | test-only | `standardOutput: null,` |
| 209 | test-only | `standardOutput: CLEAN_LONG_ANSWER,` |
| 226 | test-only | `standardOutput: CLEAN_LONG_ANSWER,` |
| 241 | test-only | `standardOutput: null,` |
| 261 | test-only | `standardOutput: null,` |
| 276 | test-only | `standardOutput: null,` |
| 290 | test-only | `standardOutput: null,` |
| 307 | test-only | `standardOutput: CLEAN_LONG_ANSWER,` |
| 323 | test-only | `standardOutput: CLEAN_LONG_ANSWER,` |
| 520 | test-only | `standardOutput: null,` |
| 539 | test-only | `standardOutput: null,` |

#### `tests/unit/public-callerror-leak.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 43 | test-only | `standardOutput: "the answer",` |
| 53 | test-only | `expect(out.standardOutput).toBe("the answer");` |
| 63 | test-only | `standardOutput: "",` |

#### `tests/unit/publish-matrix-derivation.test.ts` (12: test-only=12)

| Line | Classification | Snippet |
|---:|---|---|
| 17 | test-only | `*         finalOutput, sanitizedOutput, standardOutput,` |
| 89 | test-only | `standardOutput: "irrelevant baseline body",` |
| 137 | test-only | `standardOutput: "different baseline body",` |
| 168 | test-only | `test("standardOutputUsed=true when telemetry.publicResponse.finalAnswer exactly equals /content.standardOutput", () => {` |
| 170 | test-only | `// The harness checks equality of /content's 'standardOutput' against` |
| 188 | test-only | `standardOutput: SAME,` |
| 208 | test-only | `test("standardOutputUsed=false when standardOutput differs from telemetry.publicResponse.finalAnswer", () => {` |
| 218 | test-only | `standardOutput: "the baseline body — internal only, NOT leaked",` |
| 237 | test-only | `test("standardOutputUsed=false when both standardOutput and finalAnswer are empty (Rule #4 trivial-pass guard)", () => {` |
| 238 | test-only | `// An empty standardOutput equalling an empty finalAnswer must NOT` |
| 252 | test-only | `standardOutput: "",` |
| 293 | test-only | `standardOutput: "",` |

#### `tests/unit/publish-matrix-rule-3-and-5.test.ts` (10: test-only=10)

| Line | Classification | Snippet |
|---:|---|---|
| 140 | test-only | `standardOutput: null,` |
| 149 | test-only | `expect(r.source).not.toBe("standardOutput");` |
| 155 | test-only | `standardOutput: null,` |
| 227 | test-only | `// standardOutput is the baseline that the bug allowed to silently` |
| 230 | test-only | `standardOutput:` |
| 282 | test-only | `standardOutput: "BASELINE: generic reflection text that should NEVER reach the user.",` |
| 310 | test-only | `standardOutput: null,` |
| 371 | test-only | `standardOutput: null,` |
| 459 | test-only | `standardOutput:` |
| 535 | test-only | `standardOutput:` |

#### `tests/unit/route-classifier-task1237.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 165 | test-only | `standardOutput: "",` |
| 471 | test-only | `standardOutput: "",` |
| 531 | test-only | `standardOutput: "",` |
| 559 | test-only | `standardOutput: "",` |

#### `tests/unit/session-view-render.test.tsx` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 124 | test-only | `standardOutput: null,` |
| 339 | test-only | `//      'sanitizePublicOutput' on standardOutput / protocolOutput /` |
| 397 | test-only | `//   !isWithheld && !canonicalShell && standardOutput is set &&` |
| 403 | test-only | `standardOutput: sanitized,` |
| 475 | test-only | `// The Task #1089 test above exercises the legacy 'standardOutput' →` |

#### `tests/unit/source-precedence.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 80 | test-only | `test("accepts 12939 standardOutput body", () => {` |

#### `tests/unit/standard-output-integrity.test.ts` (13: test-only=13)

| Line | Classification | Snippet |
|---:|---|---|
| 5 | test-only | `it("rejects a completed session without standardOutput", () => {` |
| 6 | test-only | `const v = validateCompletionInvariants({ status: "completed", standardOutput: null });` |
| 8 | test-only | `expect(v[0].field).toBe("standardOutput");` |
| 12 | test-only | `it("rejects a completed session with empty/whitespace standardOutput", () => {` |
| 13 | test-only | `expect(validateCompletionInvariants({ status: "completed", standardOutput: "" })).toHaveLength(1);` |
| 14 | test-only | `expect(validateCompletionInvariants({ status: "completed", standardOutput: "   \n  " })).toHaveLength(1);` |
| 17 | test-only | `it("accepts a completed session with non-empty standardOutput", () => {` |
| 20 | test-only | `standardOutput: "Final answer payload.",` |
| 27 | test-only | `validateCompletionInvariants({ status: "completed_with_errors", standardOutput: null }),` |
| 32 | test-only | `standardOutput: "Partial baseline.",` |
| 39 | test-only | `validateCompletionInvariants({ status: "in_progress", standardOutput: null }),` |
| 42 | test-only | `validateCompletionInvariants({ status: "failed", standardOutput: null }),` |
| 45 | test-only | `validateCompletionInvariants({ status: "knowledge_gap", standardOutput: null }),` |

#### `tests/unit/synthesis-normalization-resolver.test.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 82 | test-only | `standardOutput: null,` |
| 101 | test-only | `standardOutput: null,` |
| 116 | test-only | `standardOutput: null,` |
| 131 | test-only | `standardOutput: null,` |
| 159 | test-only | `standardOutput: null,` |
| 173 | test-only | `standardOutput: null,` |
| 186 | test-only | `standardOutput: null,` |

#### `tests/unit/terminal-assessment-helpers.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 17 | test-only | `standardOutput: longBody,` |
| 33 | test-only | `standardOutput: longBody,` |
| 48 | test-only | `standardOutput: null,` |
| 61 | test-only | `standardOutput: null,` |

#### `tests/unit/terminal-authority.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 84 | test-only | `standardOutput: null,` |
| 112 | test-only | `it("falls back to standardOutput last", () => {` |
| 115 | test-only | `standardOutput: "vanilla baseline content",` |

#### `tests/unit/terminal-outcome.test.ts` (55: test-only=55)

| Line | Classification | Snippet |
|---:|---|---|
| 65 | test-only | `standardOutput: SUBSTANTIVE_DRAFT,` |
| 182 | test-only | `baseInput({ standardOutput: null, synthesizedOutput: "" }),` |
| 250 | test-only | `standardOutput:` |
| 270 | test-only | `standardOutput:` |
| 285 | test-only | `standardOutput: "What do you mean by it?",` |
| 297 | test-only | `standardOutput: "Could you provide more details about what you mean by 'it'?",` |
| 326 | test-only | `standardOutput: "The capital of France is Paris.",` |
| 372 | test-only | `standardOutput: "The capital of France is Paris.",` |
| 455 | test-only | `baseInput({ standardOutput: "", synthesizedOutput: "" }),` |
| 470 | test-only | `standardOutput: "Could you clarify what you mean?",` |
| 475 | test-only | `standardOutput: "What do you mean?",` |
| 480 | test-only | `standardOutput: "Could you provide more details?",` |
| 629 | test-only | `baseInput({ standardOutput: "", synthesizedOutput: "" }),` |
| 630 | test-only | `baseInput({ userInput: "Should we do it?", standardOutput: "What do you mean?", synthesizedOutput: "What do you mean?" }),` |
| 642 | test-only | `standardOutput: "Could you provide more details about what you mean by 'it'?",` |
| 664 | test-only | `baseInput({ standardOutput: "", synthesizedOutput: "" }),` |
| 679 | test-only | `baseInput({ standardOutput: dirty, synthesizedOutput: dirty }),` |
| 682 | test-only | `expect(containsBlockMarkers(out.standardOutput ?? "")).toBe(false);` |
| 704 | test-only | `standardOutput: "Paris.",` |
| 721 | test-only | `standardOutput: "Yes.",` |
| 743 | test-only | `standardOutput: "JSON Web Token — a compact, URL-safe token for claims.",` |
| 752 | test-only | `standardOutput: "TTL = time-to-live, the lifespan of a cached entry.",` |
| 761 | test-only | `standardOutput: "Here is a long substantive analysis you did not ask for.",` |
| 937 | test-only | `standardOutput: SUBSTANTIVE_DRAFT,` |
| 999 | test-only | `//   2. envelope.standardOutput (V2 path)` |
| 1001 | test-only | `//      (legacy projection path) AND legacy input.standardOutput` |
| 1023 | test-only | `standardOutput: RAW_BODY,` |
| 1051 | test-only | `standardOutput: RAW_BODY,` |
| 1058 | test-only | `it("V2 path: strips markers from envelope finalAnswer, standardOutput, and protocolOutput", () => {` |
| 1067 | test-only | `expect(view.standardOutput).not.toMatch(/BLOCK_/);` |
| 1073 | test-only | `expect(view.standardOutput).not.toContain("<!--");` |
| 1074 | test-only | `expect(view.standardOutput).not.toContain("-->");` |
| 1080 | test-only | `expect(view.standardOutput).toContain("Decision: launch in Q3.");` |
| 1081 | test-only | `expect(view.standardOutput).toContain("Primary risk:");` |
| 1088 | test-only | `expect(containsBlockMarkers(view.standardOutput)).toBe(false);` |
| 1107 | test-only | `it("legacy projection path: strips markers from input.standardOutput, input.synthesizedOutput, and input.protocolOutput", () => {` |
| 1114 | test-only | `standardOutput: RAW_BODY,` |
| 1122 | test-only | `expect(view.standardOutput).not.toMatch(/BLOCK_/);` |
| 1126 | test-only | `expect(view.standardOutput).not.toContain("<!--");` |
| 1130 | test-only | `expect(view.standardOutput).toContain("Decision: launch in Q3.");` |
| 1134 | test-only | `expect(containsBlockMarkers(view.standardOutput)).toBe(false);` |
| 1143 | test-only | `standardOutput: "<!-- BLOCK_BAR --><!-- /BLOCK_BAR -->",` |
| 1149 | test-only | `standardOutput: "",` |
| 1157 | test-only | `expect(view.standardOutput).toBe("");` |
| 1160 | test-only | `expect(containsBlockMarkers(view.standardOutput)).toBe(false);` |
| 1170 | test-only | `// 'standardOutput' (baseline) is comparison-only and may NEVER become the` |
| 1206 | test-only | `// Authority Lock), 'standardOutput' is comparison-only and may` |
| 1217 | test-only | `standardOutput: baseline,` |
| 1237 | test-only | `standardOutput: baseline,` |
| 1288 | test-only | `standardOutput: baseline,` |
| 1308 | test-only | `standardOutput: "",` |
| 1338 | test-only | `standardOutput: banned,` |
| 1366 | test-only | `standardOutput: "",` |
| 1401 | test-only | `standardOutput: bannedDraft,` |
| 1434 | test-only | `standardOutput: "Paris.",` |

#### `tests/unit/v1-v2-writer-parity.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 84 | test-only | `standardOutput: SUBSTANTIVE,` |

#### `tests/unit/verified-phase-rescue-rung.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 11 | test-only | `* The rung NEVER reads 'standardOutput' (F-002 baseline-authority lock),` |

### Symbol: `provisional_baseline_fallback`

#### `client/src/components/home/run-outcome-card.tsx` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 65 | OK mirror | `? "provisional_baseline_fallback"` |

#### `client/src/components/home/types.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 390 | OK mirror | `\| "provisional_baseline_fallback"` |

#### `server/lib/runtime/final-answer-resolver.ts` (14: OK mirror=14)

| Line | Classification | Snippet |
|---:|---|---|
| 120 | OK mirror | `\| "provisional_baseline_fallback"` |
| 126 | OK mirror | `// distinct from 'provisional_baseline_fallback': never reads or` |
| 423 | OK mirror | `provisional_baseline_fallback: 0,` |
| 986 | OK mirror | `_sourceDistribution.provisional_baseline_fallback++;` |
| 989 | OK mirror | `chosenSource: "provisional_baseline_fallback",` |
| 997 | OK mirror | `const artifact = tagArtifact(wrapped, "user_final_answer", "provisional_baseline_fallback");` |
| 1000 | OK mirror | `finalPublicAnswerSource: "provisional_baseline_fallback",` |
| 1004 | OK mirror | `resolverReasons: ['provisional_baseline_fallback: ${reason}'],` |
| 1232 | OK mirror | `// distinct from 'provisional_baseline_fallback' and never reads or` |
| 1472 | OK mirror | `_sourceDistribution.provisional_baseline_fallback =` |
| 1473 | OK mirror | `(_sourceDistribution.provisional_baseline_fallback ?? 0) + 1;` |
| 1479 | OK mirror | `chosenSource: "provisional_baseline_fallback",` |
| 1487 | OK mirror | `const artifact = tagArtifact(rescueText, "user_final_answer", "provisional_baseline_fallback");` |
| 1490 | OK mirror | `finalPublicAnswerSource: "provisional_baseline_fallback",` |

#### `server/lib/runtime/phase-controller.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 182 | OK mirror | `// Strictly distinct from 'provisional_baseline_fallback': never reads` |

#### `server/lib/runtime/route-families.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 102 | OK mirror | `\| "provisional_baseline_fallback"` |

#### `server/lib/runtime/terminal-authority.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 204 | OK mirror | `if (std && std.length >= 10) return { body: std, source: "provisional_baseline_fallback" };` |

#### `server/routes.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 16158 | OK mirror | `"provisional_baseline_fallback",` |

#### `shared/delivery-tier.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 38 | OK mirror | `*  "validated_public_decision_output", "provisional_baseline_fallback",` |
| 233 | OK mirror | `input.finalPublicAnswerSource === "provisional_baseline_fallback" \|\|` |
| 255 | OK mirror | `if (input.finalPublicAnswerSource === "provisional_baseline_fallback") return false;` |
| 315 | OK mirror | `input.finalPublicAnswerSource === "provisional_baseline_fallback"` |

#### `shared/hardlock-public-contract.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 40 | OK mirror | `\| "provisional_baseline_fallback"` |
| 110 | OK mirror | `row("B", "DEGRADED_DECISION", "advisory", "provisional_baseline_fallback", {` |

#### `shared/public-outcome.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 112 | OK mirror | `*  "validated_public_decision_output", "provisional_baseline_fallback",` |

#### `shared/v2-output-authority.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 91 | OK mirror | `* ("synth" \| "baseline" \| "withhold_message" \| "provisional_baseline_fallback" \| …).` |

#### `tests/unit/decision-recovery-wiring.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 299 | test-only | `// advisory_recovery (not provisional_baseline_fallback).` |
| 304 | test-only | `it("preserves provisional_baseline_fallback for non-decision prompts", () => {` |
| 313 | test-only | `expect(["provisional_baseline_fallback", "withhold_message"]).toContain(` |

#### `tests/unit/delivery-tier.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 108 | test-only | `finalPublicAnswerSource: "provisional_baseline_fallback",` |
| 177 | test-only | `finalPublicAnswerSource: "provisional_baseline_fallback",` |

#### `tests/unit/interpretive-synthesis-pipeline-contract.test.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 566 | test-only | `"provisional_baseline_fallback",` |
| 609 | test-only | `"provisional_baseline_fallback",` |
| 643 | test-only | `"provisional_baseline_fallback",` |
| 684 | test-only | `"provisional_baseline_fallback",` |
| 724 | test-only | `if (resolved.finalPublicAnswerSource === "provisional_baseline_fallback") {` |

#### `tests/unit/provisional-baseline-fallback.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 50 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 63 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 77 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 90 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 102 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 117 | test-only | `expect(result.finalPublicAnswerSource).toBe("provisional_baseline_fallback");` |

#### `tests/unit/publish-matrix-rule-3-and-5.test.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 244 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 291 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");` |
| 480 | test-only | `// provisional_baseline_fallback. Mirrors the matrix harness's` |
| 483 | test-only | `(r) => r.finalPublicAnswerSource === "provisional_baseline_fallback",` |
| 487 | test-only | `'Rule #3 violation — rows delivered as provisional_baseline_fallback: ${JSON.stringify(rule3Violations, null, 2)}',` |
| 548 | test-only | `'family=${family} prompt-idx=${p.idx} must not be delivered as provisional_baseline_fallback',` |
| 549 | test-only | `).not.toBe("provisional_baseline_fallback");` |

#### `tests/unit/terminal-assessment-helpers.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 36 | test-only | `finalPublicAnswerSource: "provisional_baseline_fallback",` |

#### `tests/unit/terminal-authority.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 93 | test-only | `// / validated_public_decision_output / provisional_baseline_fallback.` |
| 117 | test-only | `expect(r.source).toBe("provisional_baseline_fallback");` |

#### `tests/unit/verified-phase-rescue-rung.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 13 | test-only | `* is strictly distinct from 'provisional_baseline_fallback'.` |

### Symbol: `withhold_message`

#### `client/src/components/home/run-outcome-card.tsx` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 68 | OK mirror | `: "withhold_message");` |

#### `client/src/components/home/types.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 392 | OK mirror | `\| "withhold_message"` |

#### `client/src/pages/public/session-view.tsx` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 135 | OK mirror | `finalPublicAnswerSource?: "canonical_synthesized_output" \| "validated_public_decision_output" \| "withhold_message" \| "verified_phase_output" \| null;` |
| 2858 | OK mirror | `\|\| effectiveData.finalPublicAnswerSource === "withhold_message");` |

#### `scripts/validate-task-1018.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 266 | test-only | `finalPublicAnswerSource: c.expect.outputStatus === "withheld" ? "withhold_message" : null,` |

#### `server/lib/runtime/ades-containment.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 21 | OK mirror | `//   withhold_message          — deliverable (withhold path only)` |
| 23 | OK mirror | `// Delivery gate: only user_final_answer or withhold_message may be committed.` |
| 469 | OK mirror | `return tagArtifact(PLAIN_LANGUAGE_WITHHOLD_MESSAGE, "withhold_message", "ades_withhold_path");` |
| 613 | OK mirror | `"withhold_message",` |

#### `server/lib/runtime/final-answer-resolver.ts` (20: OK mirror=20)

| Line | Classification | Snippet |
|---:|---|---|
| 122 | OK mirror | `\| "withhold_message"` |
| 202 | OK mirror | `finalPublicAnswerClass: "user_final_answer" \| "withhold_message";` |
| 425 | OK mirror | `withhold_message: 0,` |
| 682 | OK mirror | `chosenSource: "withhold_message",` |
| 902 | OK mirror | `//   • finalPublicAnswerSource = "withhold_message" (canonical label)` |
| 903 | OK mirror | `//   • finalPublicAnswerClass  = "withhold_message"` |
| 920 | OK mirror | `_sourceDistribution.withhold_message++;` |
| 924 | OK mirror | `'selected: withhold_message — substantive synth (${synthLen} chars) failed candidate contract: ${verdict.failureClass} (Task #1250 / PUBLISH_MATRIX rule #3)',` |
| 928 | OK mirror | `chosenSource: "withhold_message",` |
| 943 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 944 | OK mirror | `finalPublicAnswerClass: "withhold_message",` |
| 1036 | OK mirror | `_sourceDistribution.withhold_message++;` |
| 1053 | OK mirror | `chosenSource: "withhold_message",` |
| 1068 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 1069 | OK mirror | `finalPublicAnswerClass: "withhold_message",` |
| 1539 | OK mirror | `_sourceDistribution.withhold_message++;` |
| 1540 | OK mirror | `resolverReasons.push("selected: withhold_message — no valid candidate passed all checks");` |
| 1543 | OK mirror | `chosenSource: "withhold_message",` |
| 1559 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 1560 | OK mirror | `finalPublicAnswerClass: "withhold_message",` |

#### `server/lib/runtime/finalization-gate.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 1640 | OK mirror | `// Task #614: finalPublicAnswerSource === "withhold_message" is authoritative.` |
| 1645 | OK mirror | `const resolverForcedWithhold = finalPublicAnswerSource === "withhold_message";` |
| 1741 | OK mirror | `// Task #614: If the v2 resolver set finalPublicAnswerSource = "withhold_message", that is` |
| 1746 | OK mirror | `'[FINALIZATION-GATE][TASK614] Session ${sessionId}: Resolver finalPublicAnswerSource=withhold_message ' +` |

#### `server/lib/runtime/output/derive-public-outcome.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 146 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |

#### `server/lib/runtime/phase-controller.ts` (9: OK mirror=9)

| Line | Classification | Snippet |
|---:|---|---|
| 173 | OK mirror | `\| "withhold_message"` |
| 324 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 1284 | OK mirror | `finalPublicAnswerSource: "withhold_message",` |
| 3460 | OK mirror | `// Pass null candidates so the resolver deterministically falls through to withhold_message.` |
| 3814 | OK mirror | `// so resolver deterministically produces withhold_message and the result is provenance-tracked.` |
| 4813 | OK mirror | `\|\| resolvedAnswer.finalPublicAnswerSource === "withhold_message")` |
| 4893 | OK mirror | `deliveryState: finalPublicAnswerSource === "withhold_message" ? "withheld" : "delivered",` |
| 4968 | OK mirror | `// generic audit-action mirror. "withhold_message" is the only path that` |
| 4974 | OK mirror | `const terminalType = finalPublicAnswerSource === "withhold_message"` |

#### `server/lib/runtime/route-families.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 46 | OK mirror | `\| "withhold_message"` |
| 55 | OK mirror | `"withhold_message",` |
| 104 | OK mirror | `\| "withhold_message"` |

#### `server/lib/runtime/session-delivery-tier.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 50 | OK mirror | `finalPublicAnswerClass: outputStatus === "withheld" ? "withhold_message" : "user_final_answer",` |

#### `server/lib/runtime/terminal-assessment-helpers.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 103 | OK mirror | `finalPublicAnswerSource === "withhold_message"` |
| 104 | OK mirror | `? "withhold_message"` |
| 122 | OK mirror | `finalPublicAnswerSource === "withhold_message"` |

#### `server/lib/runtime/terminal-truth-snapshot.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 492 | OK mirror | `if (deliveryState === "withheld" \|\| finalPublicAnswerSource === "withhold_message") {` |
| 635 | OK mirror | `const isFallbackDelivered = finalPublicAnswerSource === "withhold_message";` |
| 920 | OK mirror | `const isFallbackDelivered = finalPublicAnswerSource === "withhold_message";` |

#### `server/routes.ts` (17: OK mirror=17)

| Line | Classification | Snippet |
|---:|---|---|
| 7234 | OK mirror | `if (resolved.finalPublicAnswerSource === "withhold_message") {` |
| 15489 | OK mirror | `const derivedOutputStatus = completionFinalPublicAnswerSource === "withhold_message"` |
| 15671 | OK mirror | `// source is "withhold_message" — mirrors the native path contract.` |
| 15902 | OK mirror | `finalPublicAnswerClass: resolvedFinalPublicAnswerSource === "withhold_message"` |
| 15903 | OK mirror | `? "withhold_message" : "user_final_answer",` |
| 16160 | OK mirror | `"withhold_message",` |
| 16499 | OK mirror | `resolvedFinalPublicAnswerSource = viewFinalPublicAnswer ? "v2_synth_passthrough" : "withhold_message";` |
| 16523 | OK mirror | `const viewHasPublicDecision = resolvedFinalPublicAnswerSource !== "withhold_message" && !!protocolOutput;` |
| 16603 | OK mirror | `// viewHasPublicDecision = source is not withhold_message and protocolOutput is set.` |
| 16720 | OK mirror | `// Task #614 + #650: compute viewReportState before publicProof; force "withheld" when source is withhold_message` |
| 16725 | OK mirror | `const viewNormalizedOutputStatus = resolvedFinalPublicAnswerSource === "withhold_message"` |
| 16922 | OK mirror | `// "certified" → "delivered"; force "withheld" when finalPublicAnswerSource === "withhold_message"` |
| 16923 | OK mirror | `outputStatus: resolvedFinalPublicAnswerSource === "withhold_message"` |
| 16928 | OK mirror | `deliveryState: resolvedFinalPublicAnswerSource === "withhold_message"` |
| 17017 | OK mirror | `resolvedOutputStatus: resolvedFinalPublicAnswerSource === "withhold_message"` |
| 17023 | OK mirror | `finalPublicAnswerClass: resolvedFinalPublicAnswerSource === "withhold_message"` |
| 17024 | OK mirror | `? "withhold_message" : "user_final_answer",` |

#### `shared/delivery-tier.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 39 | OK mirror | `*  "withhold_message". */` |
| 44 | OK mirror | `*  vs "withhold_message"). */` |

#### `shared/hardlock-public-contract.ts` (9: OK mirror=9)

| Line | Classification | Snippet |
|---:|---|---|
| 42 | OK mirror | `\| "withhold_message"` |
| 124 | OK mirror | `row("D", "HARDLOCK", "withheld", "withhold_message", {` |
| 131 | OK mirror | `row("E", "HARDLOCK", "withheld", "withhold_message", {` |
| 138 | OK mirror | `row("F", "HARDLOCK", "withheld", "withhold_message", {` |
| 145 | OK mirror | `row("G", "HARDLOCK", "withheld", "withhold_message", {` |
| 159 | OK mirror | `row("I", "HARDLOCK", "withheld", "withhold_message", {` |
| 166 | OK mirror | `row("J", "HARDLOCK", "withheld", "withhold_message", {` |
| 194 | OK mirror | `row("O", "HARDLOCK", "withheld", "withhold_message", {` |
| 233 | OK mirror | `"withhold_message",` |

#### `shared/public-outcome.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 113 | OK mirror | `*  "withhold_message". */` |
| 139 | OK mirror | `if (input.finalPublicAnswerSource === "withhold_message") return false;` |

#### `shared/v2-output-authority.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 91 | OK mirror | `* ("synth" \| "baseline" \| "withhold_message" \| "provisional_baseline_fallback" \| …).` |

#### `tests/contracts/finalization-gate-baseline-lock.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 471 | test-only | `// Required: at least one 'tagArtifact(gate.body, "withhold_message", ...)'` |

#### `tests/contracts/public-outcome-cross-surface.test.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 131 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 212 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 319 | test-only | `\|\| payload.finalPublicAnswerSource === "withhold_message");` |
| 335 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 345 | test-only | `finalPublicAnswerSource: "withhold_message", // adversarial` |

#### `tests/unit/canonical-final-answer.test.ts` (19: test-only=19)

| Line | Classification | Snippet |
|---:|---|---|
| 238 | test-only | `test("returns withhold_message when both sources are null", () => {` |
| 243 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 247 | test-only | `test("returns withhold_message when synthesizedOutput is empty string and publicDecisionOutput is hard-fail", () => {` |
| 252 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 255 | test-only | `test("returns withhold_message when synthesizedOutput is short and publicDecisionOutput is LOCKED_FAILURE_RESPONSE", () => {` |
| 260 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 325 | test-only | `test("legacy call produces withhold_message source for hard-fail session", () => {` |
| 328 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 331 | test-only | `test("withhold_message source means protocolOutput is null (routes.ts contract)", () => {` |
| 332 | test-only | `// Simulate the routes.ts contract: when source is "withhold_message", protocolOutput stays null.` |
| 335 | test-only | `const simulatedProtocolOutput = result.finalPublicAnswerSource !== "withhold_message"` |
| 338 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 343 | test-only | `// Simulate the routes.ts contract: when source is NOT "withhold_message", protocolOutput is set.` |
| 346 | test-only | `const simulatedProtocolOutput = result.finalPublicAnswerSource !== "withhold_message"` |
| 546 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 555 | test-only | `expect(adminResult.finalPublicAnswerSource).toBe("withhold_message");` |
| 678 | test-only | `test("delivery gate failure handler persists finalPublicAnswerSource = withhold_message", () => {` |
| 681 | test-only | `expect(gateFailSection).toContain('finalPublicAnswerSource: "withhold_message"');` |
| 689 | test-only | `expect(adesSection).toContain('finalPublicAnswerSource: "withhold_message"');` |

#### `tests/unit/decision-recovery-wiring.test.ts` (9: test-only=9)

| Line | Classification | Snippet |
|---:|---|---|
| 118 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 126 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 138 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 147 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 156 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 313 | test-only | `expect(["provisional_baseline_fallback", "withhold_message"]).toContain(` |
| 545 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 582 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 606 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |

#### `tests/unit/delivery-tier.test.ts` (10: test-only=10)

| Line | Classification | Snippet |
|---:|---|---|
| 54 | test-only | `finalPublicAnswerClass: "withhold_message",` |
| 65 | test-only | `test("withhold_message class with synthesized upstream but resolver did NOT surface it => false (no tier/content divergence)", () => {` |
| 68 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 70 | test-only | `finalPublicAnswerClass: "withhold_message",` |
| 161 | test-only | `test("withhold_message => FAILED (no usable answer)", () => {` |
| 165 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 166 | test-only | `finalPublicAnswerClass: "withhold_message",` |
| 213 | test-only | `test("tier/content alignment: withhold_message displayed + synthesized upstream => FAILED (never PROVISIONAL with hidden content)", () => {` |
| 217 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 218 | test-only | `finalPublicAnswerClass: "withhold_message",` |

#### `tests/unit/governance-contract.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 541 | test-only | `it("withhold_message is deliverable in every route family", () => {` |
| 543 | test-only | `expect(isDeliverableForRouteFamily("withhold_message", f)).toBe(true);` |

#### `tests/unit/hardlock-public-contract.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 74 | test-only | `expect(lookupContractRow("UNKNOWN_STATE", "withhold_message")).toBeNull();` |
| 84 | test-only | `expect(lookupContractRow(null, "withhold_message")).toBeNull();` |

#### `tests/unit/interpretive-synthesis-pipeline-contract.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 613 | test-only | `if (resolved.finalPublicAnswerClass === "withhold_message") {` |
| 645 | test-only | `if (resolved.finalPublicAnswerClass === "withhold_message") {` |
| 741 | test-only | `resolved.finalPublicAnswerClass === "withhold_message"` |

#### `tests/unit/provisional-baseline-fallback.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 23 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 37 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |

#### `tests/unit/public-outcome.test.ts` (7: test-only=7)

| Line | Classification | Snippet |
|---:|---|---|
| 228 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 240 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 254 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 268 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 296 | test-only | `// Source is explicitly NOT withhold_message — body is real.` |
| 312 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 354 | test-only | `finalPublicAnswerSource: "withhold_message",` |

#### `tests/unit/publish-matrix-derivation.test.ts` (3: test-only=3)

| Line | Classification | Snippet |
|---:|---|---|
| 259 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 298 | test-only | `finalPublicAnswerSource: "withhold_message",` |
| 323 | test-only | `finalPublicAnswerSource: "withhold_message",` |

#### `tests/unit/publish-matrix-rule-3-and-5.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 251 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 252 | test-only | `expect(result.finalPublicAnswerClass).toBe("withhold_message");` |
| 293 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 385 | test-only | `expect(result.finalPublicAnswerSource).not.toBe("withhold_message");` |
| 497 | test-only | `r.finalPublicAnswerSource !== "withhold_message" \|\|` |
| 553 | test-only | `expect(r.finalPublicAnswerSource).toBe("withhold_message");` |

#### `tests/unit/synthesis-normalization-resolver.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 122 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 139 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 165 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 192 | test-only | `expect(r2.finalPublicAnswerSource).toBe("withhold_message");` |

#### `tests/unit/terminal-assessment-helpers.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 50 | test-only | `terminalTruthSnapshot: { finalPublicAnswerSource: "withhold_message" },` |

#### `tests/unit/v2-output-authority.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 110 | test-only | `terminalOutcome: { finalAnswer: null, sourceAnswerType: "withhold_message" },` |
| 158 | test-only | `terminalOutcome: { finalAnswer: "", sourceAnswerType: "withhold_message" },` |

#### `tests/unit/verified-phase-rescue-rung.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 92 | test-only | `test("ADES-contaminated body on a NON-decision route → rejected, falls through STRICTLY to withhold_message (Task #1244 acceptance)", async () => {` |
| 95 | test-only | `// reject AND fall through to 'withhold_message'." This is the strict` |
| 99 | test-only | `// 'withhold_message' with the contaminated text fully suppressed.` |
| 117 | test-only | `expect(result.finalPublicAnswerSource).toBe("withhold_message");` |
| 143 | test-only | `// body (NOT the ADES text). Both 'withhold_message' and` |
| 147 | test-only | `expect(["withhold_message", "advisory_recovery"]).toContain(` |

### Symbol: `TERMINAL_OUTCOME_V2`

#### `client/src/pages/public/session-view.tsx` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 2837 | OK mirror | `// V2 vocabulary (TERMINAL_OUTCOME_V2 ON):` |
| 2840 | OK mirror | `// Legacy vocabulary (TERMINAL_OUTCOME_V2 OFF):` |

#### `scripts/qa/seven-prompt-runner.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 5 | test-only | `* TERMINAL_OUTCOME_V2=true, with a fresh logged-out browser context per` |

#### `server/lib/runtime/certificate-generator.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 95 | OK mirror | `// Task #1049: under TERMINAL_OUTCOME_V2 the certificate's validationResult` |

#### `server/lib/runtime/finalization-gate.ts` (3: OK mirror=3)

| Line | Classification | Snippet |
|---:|---|---|
| 148 | OK mirror | `// Under TERMINAL_OUTCOME_V2: build a TerminalOutcome from the inputs` |
| 1315 | OK mirror | `'V2 chokepoint dispatch failed under TERMINAL_OUTCOME_V2=true at finalization-gate withhold path (sessionId=${sessionId}): ${(e as Error).message}',` |
| 1804 | OK mirror | `'V2 chokepoint dispatch failed under TERMINAL_OUTCOME_V2=true at finalization-gate final write (sessionId=${sessionId}): ${(e as Error).message}',` |

#### `server/lib/runtime/hardlock-manager.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 31 | OK mirror | `// Under TERMINAL_OUTCOME_V2, hardlock terminal truth is written via` |

#### `server/lib/runtime/session-state-transitions.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 38 | OK mirror | `// Each transition under TERMINAL_OUTCOME_V2 routes through the single` |

#### `server/lib/runtime/terminal-authority.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 219 | OK mirror | `// Under TERMINAL_OUTCOME_V2 the resolver/sanitizer/persister own the` |

#### `server/lib/runtime/terminal-outcome/feature-flag.ts` (8: OK mirror=8)

| Line | Classification | Snippet |
|---:|---|---|
| 2 | OK mirror | `// TERMINAL_OUTCOME_V2 FEATURE FLAG — Task #1048 (safe-migration spec §3)` |
| 19 | OK mirror | `//     out via legacyTerminalWriteShouldBypass(). Setting TERMINAL_OUTCOME_V2` |
| 23 | OK mirror | `//   Setting TERMINAL_OUTCOME_V2 explicitly always wins over the default —` |
| 49 | OK mirror | `const raw = process.env.TERMINAL_OUTCOME_V2;` |
| 63 | OK mirror | `"[TERMINAL_OUTCOME_V2] flag explicitly DISABLED via env — " +` |
| 65 | OK mirror | `"remove TERMINAL_OUTCOME_V2=" + raw + " from the environment to restore V2.",` |
| 78 | OK mirror | `*  process.env.TERMINAL_OUTCOME_V2 between cases. Never call from prod. */` |
| 102 | OK mirror | `'[terminal-outcome] ${callerLabel} called with TERMINAL_OUTCOME_V2 disabled — ' +` |

#### `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 5 | OK mirror | `// truth when the TERMINAL_OUTCOME_V2 flag is on.` |

#### `server/routes.ts` (5: OK mirror=5)

| Line | Classification | Snippet |
|---:|---|---|
| 364 | OK mirror | `// Task #1049: when TERMINAL_OUTCOME_V2 is ON and the caller supplied a` |
| 16226 | OK mirror | `// Under TERMINAL_OUTCOME_V2, /status.publicState MUST derive from the` |
| 17079 | OK mirror | `// Task #1049: under TERMINAL_OUTCOME_V2 the V2 projector below is the` |
| 17132 | OK mirror | `// When TERMINAL_OUTCOME_V2 is ON, the view payload's terminal-state` |
| 17191 | OK mirror | `message: "View projection failed under TERMINAL_OUTCOME_V2.",` |

#### `server/storage.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 401 | OK mirror | `* permitted to write terminal truth when the TERMINAL_OUTCOME_V2 flag` |

#### `tests/unit/assert-pipeline-invariants.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 498 | test-only | `process.env.TERMINAL_OUTCOME_V2 = "1";` |

#### `tests/unit/four-layer-contract.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 172 | test-only | `// TERMINAL_OUTCOME_V2 ON (the new default in dev/test), that chokepoint is` |

#### `tests/unit/public-answer-corruption-guard.test.ts` (2: test-only=2)

| Line | Classification | Snippet |
|---:|---|---|
| 426 | test-only | `// TERMINAL_OUTCOME_V2:` |
| 636 | test-only | `// Pins the legacy fallback contract: when TERMINAL_OUTCOME_V2 is OFF,` |

#### `tests/unit/publication-state-mirror-drift.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 26 | test-only | `// Task #1058: under TERMINAL_OUTCOME_V2 the column-before-mirror ordering` |
| 35 | test-only | `const _ORIGINAL_V2_FLAG = process.env.TERMINAL_OUTCOME_V2;` |
| 36 | test-only | `process.env.TERMINAL_OUTCOME_V2 = "false";` |
| 38 | test-only | `process.env.TERMINAL_OUTCOME_V2 = "false";` |
| 42 | test-only | `delete process.env.TERMINAL_OUTCOME_V2;` |
| 44 | test-only | `process.env.TERMINAL_OUTCOME_V2 = _ORIGINAL_V2_FLAG;` |

#### `tests/unit/terminal-state-vocabulary.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 84 | test-only | `// TERMINAL_OUTCOME_V2 (default OFF). Adding here so the regression` |

#### `tests/unit/v2-gate-protection-task-1059.test.ts` (6: test-only=6)

| Line | Classification | Snippet |
|---:|---|---|
| 33 | test-only | `//     functions that phase-controller.ts uses. With TERMINAL_OUTCOME_V2 ON,` |
| 37 | test-only | `//     gated writes. With TERMINAL_OUTCOME_V2 OFF, the writes DO fire` |
| 223 | test-only | `it("does NOT fire when TERMINAL_OUTCOME_V2 is ON — V2 owns publication state", async () => {` |
| 233 | test-only | `it("DOES fire when TERMINAL_OUTCOME_V2 is OFF — V1 behaviour preserved", async () => {` |
| 258 | test-only | `it("does NOT fire when TERMINAL_OUTCOME_V2 is ON — V2 owns the hardlock tuple", async () => {` |
| 267 | test-only | `it("DOES fire when TERMINAL_OUTCOME_V2 is OFF — V1 behaviour preserved", async () => {` |

### Symbol: `PUBLIC_RESPONSE_V2`

#### `client/src/lib/use-public-response.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 8 | OK mirror | `* 'PUBLIC_RESPONSE_V2' flag is OFF, so callers transparently fall back to` |

#### `client/src/pages/public/session-view.tsx` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 2636 | OK mirror | `// Task #775 — typed PublicResponse fetch (gated server-side by PUBLIC_RESPONSE_V2).` |
| 3078 | OK mirror | `the server-side PUBLIC_RESPONSE_V2 flag is OFF, in which case the` |

#### `client/src/pages/public/share-verify.tsx` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 59 | OK mirror | `// Server gates this behind PUBLIC_RESPONSE_V2; absent ⇒ legacy panes only.` |

#### `client/src/pages/public/verify.tsx` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 28 | OK mirror | `// gated by PUBLIC_RESPONSE_V2; absent ⇒ legacy verify card stays sole UI).` |
| 113 | OK mirror | `// when PUBLIC_RESPONSE_V2 is OFF, in which case we silently keep the` |

#### `scripts/audit/live-rerun-2026-04-28-corrected.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 182 | test-only | `process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";` |

#### `scripts/audit/persona-stress-test-2026-04-28.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 781 | test-only | `process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";` |

#### `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 1079 | test-only | `process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";` |

#### `scripts/audit/persona-stress-test-2026-04-29-rerun.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 792 | test-only | `process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";` |

#### `scripts/audit/rerun-2026-04-28-corrected.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 72 | test-only | `process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";` |

#### `scripts/audit/rerun-2026-04-28-postfix.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 90 | test-only | `process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";` |

#### `server/lib/runtime/feature-flags.ts` (4: OK mirror=4)

| Line | Classification | Snippet |
|---:|---|---|
| 43 | OK mirror | `* PUBLIC_RESPONSE_V2 — gates the new typed 'PublicResponse' path` |
| 48 | OK mirror | `* Set 'PUBLIC_RESPONSE_V2=0' to force the legacy sanitizer chain.` |
| 51 | OK mirror | `* 'process.env.PUBLIC_RESPONSE_V2' directly.` |
| 55 | OK mirror | `return flag("PUBLIC_RESPONSE_V2", true);` |

#### `server/lib/runtime/output/public-response-assembler.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 12 | OK mirror | `//      'PUBLIC_RESPONSE_V2' feature flag is OFF.` |

#### `server/lib/runtime/output/public-response-for-session.ts` (1: OK mirror=1)

| Line | Classification | Snippet |
|---:|---|---|
| 12 | OK mirror | `//   - Returns 'null' when the 'PUBLIC_RESPONSE_V2' feature flag is OFF.` |

#### `server/routes.ts` (2: OK mirror=2)

| Line | Classification | Snippet |
|---:|---|---|
| 9433 | OK mirror | `// Returns the new typed PublicResponse shape ONLY when PUBLIC_RESPONSE_V2` |
| 17862 | OK mirror | `// PUBLIC_RESPONSE_V2 is OFF — the legacy narration block remains` |

#### `tests/contracts/public-endpoint-leak.test.ts` (5: test-only=5)

| Line | Classification | Snippet |
|---:|---|---|
| 203 | test-only | `it("legacy fallback: with PUBLIC_RESPONSE_V2 OFF, assembler returns null and the envelope carries publicResponse=null", () => {` |
| 204 | test-only | `const prev = process.env.PUBLIC_RESPONSE_V2;` |
| 205 | test-only | `process.env.PUBLIC_RESPONSE_V2 = "0";` |
| 220 | test-only | `if (prev === undefined) delete process.env.PUBLIC_RESPONSE_V2;` |
| 221 | test-only | `else process.env.PUBLIC_RESPONSE_V2 = prev;` |

#### `tests/contracts/public-response-endpoint.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 105 | test-only | `process.env.PUBLIC_RESPONSE_V2 = "1";` |
| 220 | test-only | `delete process.env.PUBLIC_RESPONSE_V2;` |
| 338 | test-only | `process.env.PUBLIC_RESPONSE_V2 = "0";` |
| 347 | test-only | `process.env.PUBLIC_RESPONSE_V2 = "1";` |

#### `tests/contracts/shadow-feature-public-leak.test.ts` (1: test-only=1)

| Line | Classification | Snippet |
|---:|---|---|
| 88 | test-only | `"feature-flag PUBLIC_RESPONSE_V2 if score >= 0.6 then qualified",` |

#### `tests/unit/public-response-assembler.test.ts` (4: test-only=4)

| Line | Classification | Snippet |
|---:|---|---|
| 213 | test-only | `delete process.env.PUBLIC_RESPONSE_V2;` |
| 218 | test-only | `delete process.env.PUBLIC_RESPONSE_V2;` |
| 225 | test-only | `process.env.PUBLIC_RESPONSE_V2 = "0";` |
| 240 | test-only | `process.env.PUBLIC_RESPONSE_V2 = "1";` |

## Remaining risk areas

### 1. Forbidden decision reads (5)

- `server/lib/runtime/finalization-gate.ts:186` — `const fpa = (ai.finalPublicAnswer as string | null | undefined) || null;`
- `server/lib/runtime/finalization-gate.ts:1644` — `const finalPublicAnswerSource = sessionAI.finalPublicAnswerSource as string | undefined;`
- `server/lib/runtime/finalization-gate.ts:1704` — `((sessionAI.finalPublicAnswer as string | null | undefined) ??`
- `server/lib/runtime/phase-controller.ts:1433` — `const _qgFinalPublicAnswer = (_qgAi.finalPublicAnswer as string | null | undefined) || "";`
- `server/lib/runtime/terminal-authority.ts:201` — `const fpa = (ai.finalPublicAnswer as string | null | undefined) || "";`

Each line above is a decision-logic file directly reading `<aiEnvelope>.finalPublicAnswer*`. After Task #1260 establishes the read boundary, every site here should be migrated to the canonical helper.

### 2. Forbidden writers (0)

_None observed._ The V1 mirror is exclusively written through `persistTerminalOutcome` (V2) and the storage-layer mirror writer.

### 3. Display/read surfaces still reading the V1 mirror directly (5)

- `client/src/pages/admin/ip-assessment.tsx:477` — `(ai?.finalPublicAnswer as string) ||`
- `server/lib/runtime/output/artifact-for-session.ts:92` — `asString(ai.finalPublicAnswer) ??`
- `server/lib/runtime/system-evolution-hook.ts:49` — `(ai.finalPublicAnswer as string) ||`
- `server/routes.ts:7187` — `const existing = getAiField<string>(s.adaptiveIntelligence, "finalPublicAnswer");`
- `server/routes.ts:7208` — `const currentFpa = getAiField<string>(currentSession?.adaptiveIntelligence, "finalPublicAnswer");`

These are not decision-logic files and therefore do not violate the #1260 chokepoint, but each bypasses the canonical helper and observes `ai.finalPublicAnswer*` directly. Natural follow-on migration surface after the decision-logic chokepoint lands.

### 4. Canonical helper

`shared/v2-output-authority.ts` is the only file with `OK legacy fallback` reads. By design — it is the single helper that consults the V1 mirror as a last resort for legacy sessions that pre-date V2.

## Recommended follow-up tasks

Scope note: the 5 forbidden decision reads listed in "Remaining risk areas" §1 are the call sites that Task #1260 (read/write boundary contract) is expected to migrate, and the regression guards for that boundary are Stream C (Authority Regression Hardening). The items below are deliberately distinct from those two efforts — they are the surfaces left over **after** #1260 lands the chokepoint.

1. **Display-surface canonical-helper migration (5 sites).** Migrate the V1-mirror reads in `server/routes.ts` (lines 7187, 7208), `server/lib/runtime/output/artifact-for-session.ts` (line 92), `server/lib/runtime/system-evolution-hook.ts` (line 49), and `client/src/pages/admin/ip-assessment.tsx` (line 477) through `getCanonicalFinalAnswer` / `getCanonicalFinalAnswerSource`. These are non-decision-logic surfaces and therefore outside #1260's scope, but each bypasses the canonical helper today. Pure read refactor.

2. **Resolver return-shape namespace clarification (cosmetic).** The V2 producers in `final-answer-resolver.ts` / `phase-controller.ts` / `terminal-authority.ts` use field names `finalPublicAnswer` / `finalPublicAnswerSource` for their in-memory return shapes. Renaming those return-shape fields off the V1-mirror namespace (e.g. `body` / `sourceAnswerType`) would eliminate raw-grep false positives in future drift audits without changing semantics. Independent of #1260 / Stream C.

## Methodology note

Each row in the inventory represents one source line that contains a whole-symbol occurrence of the audited token (matched with `rg -n` and word boundaries where applicable). A line that mentions the same audited symbol multiple times yields one row; a line that mentions two distinct audited symbols (e.g. both `finalPublicAnswerSource` and `withhold_message`) yields one row under each symbol. Cache rebuilding splits the search per top-level directory (`server/`, `shared/`, `client/`, `scripts/`, `tests/`) and concatenates results to avoid a multi-arg `rg` traversal artifact that previously suppressed `client/src/pages/public/*` hits.
