# Source Excerpts — Task #1149 (Truth Integrity Arbitration Layer)

Consolidated line-numbered source for the 19 files captured during the Task #1149 retrospective.
Generated 2026-04-28T05:26:02Z on branch `main` at commit `c1a02bc4`.

Each section preserves the file path and the original line numbers (rendered with `cat -n`).

---

## Table of Contents

### Block A — Source-precedence module
1. `shared/source-precedence.ts`

### Block B — Public response builder + assembler
2. `server/lib/runtime/output/public-response-for-session.ts`
3. `server/lib/runtime/output/public-response-assembler.ts`

### Block C — Output filters / detectors
4. `server/lib/runtime/output/banned-language-filter.ts`
5. `server/lib/runtime/output/disagreement-detector.ts`

### Block D — Canonical types + phrase regex
6. `shared/canonical-types.ts`

### Block E — Test suites
7. `tests/unit/source-precedence.test.ts`
8. `tests/unit/public-response-assembler.test.ts`
9. `tests/unit/disagreement-detector.test.ts`
10. `tests/unit/output-validation-suites.test.ts`

### Block F — Live-battery scripts and fixtures
11. `scripts/audit/rerun-2026-04-28-postfix.ts`
12. `scripts/audit/dump-live-bodies-2026-04-28.ts`
13. `tests/fixtures/live-2026-04-27/manifest.json`
14. `scripts/audit/generate-pdfs-2026-04-28.ts`

### Block G — Patent specification
15. `patent/specification/claims-trimmed.md`
16. `patent/specification/claims-full-50.md`
17. `patent/specification/specification.md`
18. `patent/specification/specification.txt`

### Block H — Patent vocabulary guard
19. `patent/scripts/check_vocabulary.sh`

---


---

## 1 — `shared/source-precedence.ts`

**File:** `shared/source-precedence.ts`  
**Total lines:** 368

```
     1	// ═══════════════════════════════════════════════════════════════════════════
     2	// SOURCE PRECEDENCE — Task #1140
     3	//
     4	// Helpers for the public-response source-selection ladder. The runtime
     5	// must pick the body it surfaces using a strict, generalised ordering;
     6	// every selection point shares these helpers so the ordering can never
     7	// drift.
     8	//
     9	// Final source ordering (strict):
    10	//   1. safe substantive synthesized output
    11	//   2. safe substantive baseline output
    12	//   3. safe substantive advisory recovery output
    13	//   4. constrained no-claim / refusal envelope (only when 1–3 are unavailable)
    14	//
    15	// "Substantive-safe" means the body, after sanitization + local repair:
    16	//   - is at least MIN_SUBSTANTIVE_CHARS chars long, OR is a clean
    17	//     concise factual phrase (the "Paris is the capital of France." case)
    18	//   - is NOT the canned "I can't release a reliable answer" envelope
    19	//   - is NOT empty, headers-only, or only internal markers
    20	//   - has no unrepaired banned phrases or banned internal tokens
    21	//
    22	// Pure module: no I/O, no DB, safe on the client. Idempotent.
    23	// ═══════════════════════════════════════════════════════════════════════════
    24	
    25	import { sanitizePublicOutput } from "./sanitize-public-output";
    26	
    27	/** Minimum chars required for a body to count as "substantive" without
    28	 *  qualifying for the concise factual exemption. Master spec §4 + Task
    29	 *  #1140 spec — drives the ≥300 cutoff. */
    30	export const MIN_SUBSTANTIVE_CHARS = 300;
    31	
    32	/** Maximum chars for the concise-factual exemption. Above this we expect
    33	 *  a normal full-length answer or we route to the substantive path. The
    34	 *  cutoff is generous so we never reject a clean short factual answer. */
    35	const CONCISE_FACTUAL_MAX_CHARS = 240;
    36	
    37	/** Verbatim text emitted by `buildWithheldFinalAnswer` when the resolver
    38	 *  hits the empty/invalid branch. Kept here as a literal so we can
    39	 *  detect it after a body has been re-sanitized + re-spaced. */
    40	export const CANNED_NO_USABLE_ANSWER_LEAD = "I can't release a reliable answer for this.";
    41	
    42	const CANNED_NO_USABLE_ANSWER_WHY_FRAGMENT = "the run did not produce a usable answer body";
    43	const CANNED_NO_USABLE_ANSWER_NEED_FRAGMENT = "successful re-run, or additional context";
    44	
    45	/** Architect-fix (Task #1140 2026-04-28): a deterministic
    46	 *  "corruption repair" stage that runs AFTER marker stripping but
    47	 *  BEFORE naked-estimate repair. Stage 2 of the canonical 6-stage
    48	 *  filter pipeline (see SIX_STAGE_FILTER_PIPELINE for the full
    49	 *  contract). Pure. Idempotent.
    50	 *
    51	 *  Repairs (in order):
    52	 *    1. Drop ASCII control characters except \n and \t (these crash
    53	 *       downstream renderers and never carry meaning in a public
    54	 *       answer body).
    55	 *    2. Drop the Unicode replacement glyph (U+FFFD) — its presence
    56	 *       is itself a signal of upstream encoding corruption.
    57	 *    3. Normalize \r\n and bare \r to \n.
    58	 *    4. Strip orphan, unclosed HTML-comment openers (`<!--` not
    59	 *       followed by a closing `-->`). The marker-stripping stage
    60	 *       already eats well-formed `<!-- BLOCK_FOO -->` markers; this
    61	 *       stage rescues bodies that arrived with a truncated opener.
    62	 *    5. Collapse runs of 3+ blank lines to exactly 2 so the
    63	 *       length-based gates downstream don't see padded whitespace
    64	 *       as "substantive".
    65	 *    6. Trim leading/trailing whitespace.
    66	 */
    67	export function repairCorruption(s: string): string {
    68	  let out = s;
    69	  // 1. control chars (0x00-0x08, 0x0B, 0x0C, 0x0E-0x1F, 0x7F) — keep \n (0x0A) and \t (0x09).
    70	  out = out.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
    71	  // 2. Unicode replacement glyph
    72	  out = out.replace(/\uFFFD/g, "");
    73	  // 3. line-ending normalization
    74	  out = out.replace(/\r\n?/g, "\n");
    75	  // 4. orphan opener — `<!--` with no matching `-->` that follows it
    76	  if (/<!--/.test(out)) {
    77	    out = out.replace(/<!--(?:(?!-->)[\s\S])*$/g, "");
    78	  }
    79	  // 5. collapse runs of 3+ blank lines
    80	  out = out.replace(/\n[ \t]*(\n[ \t]*){2,}/g, "\n\n");
    81	  // 6. trim
    82	  return out.trim();
    83	}
    84	
    85	/** Locked, exported declaration of the canonical 7-stage filter
    86	 *  pipeline. Tests assert ordering against this constant; runtime
    87	 *  callers MUST run the stages in this exact order. Architect-fix
    88	 *  (Task #1140 2026-04-28). Stage 5 (source_candidate_collection)
    89	 *  and stage 6 (truth_integrity_gate) replaced the legacy
    90	 *  single-step `source_selection` for Task #1149 (Truth Integrity
    91	 *  Arbitration Layer). */
    92	export const OUTPUT_FILTER_PIPELINE = [
    93	  "strip_markers",                  // sanitizePublicOutput
    94	  "repair_corruption",              // repairCorruption (this file)
    95	  "repair_naked_estimates",         // repairNakedEstimates (banned-language-filter)
    96	  "banned_language_check",          // containsBannedLanguage
    97	  "source_candidate_collection",    // collectCandidateSources (truth-integrity)
    98	  "truth_integrity_gate",           // truthIntegrityGate (truth-integrity)
    99	  "serialize",                      // assembler `finalizeResponse` rendering
   100	] as const;
   101	export type FilterPipelineStage = (typeof OUTPUT_FILTER_PIPELINE)[number];
   102	
   103	/** @deprecated Use {@link OUTPUT_FILTER_PIPELINE}. Retained only as a
   104	 *  back-compat re-export for any external consumer that still imports
   105	 *  the legacy 6-stage name. The contract has changed; do not depend
   106	 *  on the legacy ordering. */
   107	export const SIX_STAGE_FILTER_PIPELINE = OUTPUT_FILTER_PIPELINE;
   108	
   109	/** Architect-fix (Task #1140 2026-04-28): when a banned-language /
   110	 *  naked-estimate predicate returns a hit object that carries a
   111	 *  `match` string (the convention used by `containsBannedLanguage` /
   112	 *  `containsNakedEstimate`), pull that match out for the
   113	 *  `[PUBLIC-FALLBACK]` log. Predicates that return a bare truthy
   114	 *  value get `null` (no localized trigger). The match is truncated
   115	 *  to 80 chars at the log site, not here, so callers see the full
   116	 *  literal token if they need to compare against the source. */
   117	function extractMatchString(hit: unknown): string | null {
   118	  if (hit && typeof hit === "object" && "match" in hit) {
   119	    const m = (hit as { match?: unknown }).match;
   120	    if (typeof m === "string" && m.length > 0) return m;
   121	  }
   122	  return null;
   123	}
   124	
   125	/** Normalize a body for envelope comparison: strip BLOCK_* markers,
   126	 *  collapse whitespace, lowercase. Pure. */
   127	function normalizeForCompare(body: string): string {
   128	  return sanitizePublicOutput(body)
   129	    .replace(/\s+/g, " ")
   130	    .trim()
   131	    .toLowerCase();
   132	}
   133	
   134	/** True ⇔ `body` is the canned "I can't release a reliable answer for
   135	 *  this." withhold envelope (or a near-equal whitespace variant). The
   136	 *  detector is intentionally tight — it matches the lead sentence AND
   137	 *  one of the two structural fragments to avoid catching real prose
   138	 *  that merely happens to discuss the system being unable to answer. */
   139	export function isCannedNoUsableAnswerEnvelope(body: string | null | undefined): boolean {
   140	  if (!body) return false;
   141	  const normalized = normalizeForCompare(body);
   142	  if (normalized.length === 0) return false;
   143	  if (!normalized.startsWith(CANNED_NO_USABLE_ANSWER_LEAD.toLowerCase())) return false;
   144	  return (
   145	    normalized.includes(CANNED_NO_USABLE_ANSWER_WHY_FRAGMENT) ||
   146	    normalized.includes(CANNED_NO_USABLE_ANSWER_NEED_FRAGMENT)
   147	  );
   148	}
   149	
   150	/** True ⇔ `body` looks like a clean, concise factual answer that is
   151	 *  shorter than `MIN_SUBSTANTIVE_CHARS` but still publishable on its
   152	 *  own. We require: (a) length ≤ CONCISE_FACTUAL_MAX_CHARS, (b) at least
   153	 *  one full sentence (ends with `.`, `!`, `?`), (c) no headers-only
   154	 *  shape (no `\n\n` paragraph breaks, no all-caps section labels), and
   155	 *  (d) at least three word characters so we never accept a single-word
   156	 *  fragment. The exemption preserves "Paris is the capital of France."
   157	 *  while still rejecting truncated framing. */
   158	export function isConciseFactualBody(body: string): boolean {
   159	  const trimmed = body.trim();
   160	  if (trimmed.length === 0) return false;
   161	  if (trimmed.length > CONCISE_FACTUAL_MAX_CHARS) return false;
   162	  // Must end with sentence-final punctuation.
   163	  if (!/[.!?]\s*$/.test(trimmed)) return false;
   164	  // No paragraph breaks → not a multi-section body.
   165	  if (/\n\s*\n/.test(trimmed)) return false;
   166	  // No standalone all-caps headers (lines that are 100% upper-case).
   167	  for (const line of trimmed.split("\n")) {
   168	    const cleaned = line.trim();
   169	    if (cleaned.length === 0) continue;
   170	    if (cleaned.length >= 4 && cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned)) {
   171	      return false;
   172	    }
   173	  }
   174	  // At least three words.
   175	  const words = trimmed.split(/\s+/).filter(w => /\w/.test(w));
   176	  return words.length >= 3;
   177	}
   178	
   179	export interface SubstantiveSafeBodyOptions {
   180	  /** Override the default 300-char cutoff (the concise-factual exemption
   181	   *  still applies). Tests use this to lock in the exact cutoff. */
   182	  minChars?: number;
   183	  /** Disable the concise-factual exemption (useful when the caller wants
   184	   *  to require a full-length body unconditionally). */
   185	  allowFactualConcise?: boolean;
   186	  /** Optional banned-language predicate (defaults to none). When supplied
   187	   *  the body is rejected if the predicate returns non-null on the
   188	   *  sanitized + repaired text. */
   189	  bannedLanguagePredicate?: (s: string) => unknown;
   190	  /** Optional naked-estimate repair function. Applied AFTER sanitization
   191	   *  but BEFORE the banned-language predicate so a repairable estimate
   192	   *  does not cause rejection. Returns the repaired string. */
   193	  nakedEstimateRepair?: (s: string) => string;
   194	  /** Optional post-repair naked-estimate predicate (Task #1140 — code
   195	   *  review fix). After `nakedEstimateRepair` runs, repairable forms
   196	   *  (`\d+%`, naked-odds) are gone, but UN-repairable forms (verb
   197	   *  estimates like "highly likely") may still be present. The picker
   198	   *  must reject such bodies up-front instead of selecting them and
   199	   *  letting the assembler collapse the response downstream. The
   200	   *  predicate returns non-null when the body still contains a
   201	   *  banned-by-policy unrepaired naked estimate. */
   202	  nakedEstimatePredicate?: (s: string) => unknown;
   203	}
   204	
   205	export interface SubstantiveSafeBodyResult {
   206	  ok: boolean;
   207	  /** The body after sanitization + (optional) naked-estimate repair.
   208	   *  When `ok` is false this is still useful for diagnostics. */
   209	  body: string;
   210	  /** Why the body was rejected. `null` when accepted. */
   211	  reason:
   212	    | null
   213	    | "empty_after_sanitization"
   214	    | "canned_no_usable_answer"
   215	    | "too_short_for_substantive"
   216	    | "concise_factual_disallowed"
   217	    | "banned_language"
   218	    | "unrepaired_naked_estimate";
   219	  /** Architect-fix (Task #1140 2026-04-28) — the literal substring
   220	   *  inside `body` that caused the rejection (when the failing rule
   221	   *  was banned-language or unrepaired-naked-estimate and the
   222	   *  predicate returned a `{ match }` shape). `null` for length /
   223	   *  envelope rejections, where there is no localized trigger. The
   224	   *  `[PUBLIC-FALLBACK]` log surfaces this verbatim so on-call can
   225	   *  trace a destructive collapse to its exact triggering token
   226	   *  without grepping the body. */
   227	  trigger?: string | null;
   228	}
   229	
   230	/** Validate that `raw` is a substantive-safe body publishable on the
   231	 *  public surface. Pure. Returns the sanitized + repaired text and the
   232	 *  reason for rejection (when rejected). */
   233	export function isSubstantiveSafeBody(
   234	  raw: string | null | undefined,
   235	  opts: SubstantiveSafeBodyOptions = {},
   236	): SubstantiveSafeBodyResult {
   237	  const minChars = opts.minChars ?? MIN_SUBSTANTIVE_CHARS;
   238	  const allowConcise = opts.allowFactualConcise ?? true;
   239	
   240	  // ── 6-stage filter pipeline (per-source validation arm) ───────────────
   241	  // Stage 1: strip markers (HTML-comment-wrapped block markers, etc.)
   242	  const stage1Markers = sanitizePublicOutput(raw ?? "");
   243	  if (stage1Markers.length === 0) {
   244	    return { ok: false, body: "", reason: "empty_after_sanitization" };
   245	  }
   246	
   247	  // Stage 2: repair corruption (control chars, U+FFFD, line endings,
   248	  //          orphan `<!--`, blank-line padding, trim).
   249	  const stage2Corruption = repairCorruption(stage1Markers);
   250	  if (stage2Corruption.length === 0) {
   251	    return { ok: false, body: "", reason: "empty_after_sanitization" };
   252	  }
   253	
   254	  // Stage 3: repair naked estimates BEFORE the canned-envelope check
   255	  //          so a repaired body isn't accidentally compared against
   256	  //          the envelope with labels embedded.
   257	  const repaired = opts.nakedEstimateRepair
   258	    ? opts.nakedEstimateRepair(stage2Corruption)
   259	    : stage2Corruption;
   260	
   261	  if (isCannedNoUsableAnswerEnvelope(repaired)) {
   262	    return { ok: false, body: repaired, reason: "canned_no_usable_answer" };
   263	  }
   264	
   265	  if (repaired.length < minChars) {
   266	    if (allowConcise && isConciseFactualBody(repaired)) {
   267	      // Concise factual answer survives the length gate. Still must
   268	      // pass the banned-language check below.
   269	    } else {
   270	      return {
   271	        ok: false,
   272	        body: repaired,
   273	        reason: allowConcise ? "too_short_for_substantive" : "concise_factual_disallowed",
   274	      };
   275	    }
   276	  }
   277	
   278	  if (opts.bannedLanguagePredicate) {
   279	    const hit = opts.bannedLanguagePredicate(repaired);
   280	    if (hit) {
   281	      return {
   282	        ok: false,
   283	        body: repaired,
   284	        reason: "banned_language",
   285	        trigger: extractMatchString(hit),
   286	      };
   287	    }
   288	  }
   289	
   290	  // Task #1140 — code-review fix: reject bodies that still contain a
   291	  // naked estimate after repair. The repair function only handles
   292	  // `\d+%` and naked-odds; verb-style estimates ("highly likely") are
   293	  // intentionally left for the picker to reject so the ladder advances
   294	  // to the next source. Without this gate, an unrepairable verb
   295	  // estimate would be selected as the winning source and then
   296	  // collapsed downstream by the assembler — defeating the ladder.
   297	  if (opts.nakedEstimatePredicate) {
   298	    const hit = opts.nakedEstimatePredicate(repaired);
   299	    if (hit) {
   300	      return {
   301	        ok: false,
   302	        body: repaired,
   303	        reason: "unrepaired_naked_estimate",
   304	        trigger: extractMatchString(hit),
   305	      };
   306	    }
   307	  }
   308	
   309	  return { ok: true, body: repaired, reason: null };
   310	}
   311	
   312	// ─── Source-selection ladder ─────────────────────────────────────────────
   313	
   314	export type PublicAnswerSource =
   315	  | "synthesized_output"
   316	  | "standard_output"
   317	  | "advisory_recovery"
   318	  | "refusal_envelope"
   319	  | "none";
   320	
   321	export interface PickPublicAnswerSourceInput {
   322	  synth: string | null | undefined;
   323	  baseline: string | null | undefined;
   324	  advisoryRecovery?: string | null | undefined;
   325	  /** Caller-supplied refusal text (the last resort). When omitted the
   326	   *  picker returns `source: "none"` instead of fabricating one. */
   327	  refusalEnvelope?: string | null;
   328	  validatorOptions?: SubstantiveSafeBodyOptions;
   329	}
   330	
   331	export interface PickPublicAnswerSourceResult {
   332	  source: PublicAnswerSource;
   333	  /** The body to publish (already sanitized + repaired). Empty string
   334	   *  when `source === "none"`. */
   335	  body: string;
   336	  /** Per-source diagnostics — captured for the [PUBLIC-FALLBACK] log. */
   337	  diagnostics: {
   338	    synth: SubstantiveSafeBodyResult;
   339	    baseline: SubstantiveSafeBodyResult;
   340	    advisoryRecovery: SubstantiveSafeBodyResult | null;
   341	  };
   342	}
   343	
   344	/** Run the strict source-selection ladder. Returns the chosen source +
   345	 *  body + per-source validation diagnostics so the caller can log a
   346	 *  `[PUBLIC-FALLBACK]` line. Never paraphrases. */
   347	export function pickPublicAnswerSource(
   348	  input: PickPublicAnswerSourceInput,
   349	): PickPublicAnswerSourceResult {
   350	  const opts = input.validatorOptions ?? {};
   351	  const synth = isSubstantiveSafeBody(input.synth, opts);
   352	  const baseline = isSubstantiveSafeBody(input.baseline, opts);
   353	  const advisoryRecovery = input.advisoryRecovery !== undefined
   354	    ? isSubstantiveSafeBody(input.advisoryRecovery, opts)
   355	    : null;
   356	
   357	  const diagnostics = { synth, baseline, advisoryRecovery };
   358	
   359	  if (synth.ok) return { source: "synthesized_output", body: synth.body, diagnostics };
   360	  if (baseline.ok) return { source: "standard_output", body: baseline.body, diagnostics };
   361	  if (advisoryRecovery && advisoryRecovery.ok) {
   362	    return { source: "advisory_recovery", body: advisoryRecovery.body, diagnostics };
   363	  }
   364	  if (input.refusalEnvelope && input.refusalEnvelope.length > 0) {
   365	    return { source: "refusal_envelope", body: input.refusalEnvelope, diagnostics };
   366	  }
   367	  return { source: "none", body: "", diagnostics };
   368	}
```

---

## 2 — `server/lib/runtime/output/public-response-for-session.ts`

**File:** `server/lib/runtime/output/public-response-for-session.ts`  
**Total lines:** 412

```
     1	// Helper: build a typed PublicResponse from a persisted session.
     2	//
     3	// Extracted from `server/routes.ts` (Task #816) so the new public-output
     4	// path can be reused across the user-facing endpoints — session fetch
     5	// (`/api/public/session/:id/view`), certificate verify
     6	// (`/api/certificates/verify/:certificateHash`), and certificate JSON
     7	// (`/api/certificates/:sessionId`) — without duplicating the assessment
     8	// scaffolding that the dedicated `/api/sessions/:id/public-response`
     9	// endpoint already runs.
    10	//
    11	// Behavior:
    12	//   - Returns `null` when the `PUBLIC_RESPONSE_V2` feature flag is OFF.
    13	//   - Returns `null` when the session does not exist or no generator is
    14	//     registered for the selected response mode (the assembler decides).
    15	//   - Otherwise returns a typed `PublicResponse` produced by
    16	//     `assemblePublicResponse`, which already runs the banned-language /
    17	//     naked-estimate filters and collapses to honest_failure on hits.
    18	//
    19	// Callers are expected to attach the result as a `publicResponse` field
    20	// on their response payload when present, and to fall back to the legacy
    21	// sanitizer-chain output when it is `null`.
    22	
    23	import { storage } from "../../../storage";
    24	import { featureFlags } from "../feature-flags";
    25	import { buildInternalAssessment } from "./assessment-orchestrator";
    26	import { assemblePublicResponse } from "./public-response-assembler";
    27	import {
    28	  deriveContextKey,
    29	  type CalibrationProfileSnapshot,
    30	} from "@shared/calibration-contract";
    31	import { deriveContextInputsFromSession } from "../calibration/profile-updater";
    32	import type {
    33	  PublicResponse,
    34	  DisagreementCandidate,
    35	  DisagreementDecisiveFactor,
    36	  ReversibilityClass,
    37	} from "@shared/canonical-types";
    38	import {
    39	  readBestDecisionPayloadFromUnknown,
    40	  recoverFromSnapshot,
    41	  logPipelinePreserveTriple,
    42	} from "@shared/best-decision-payload";
    43	import { pickPublicAnswerSource } from "@shared/source-precedence";
    44	import {
    45	  truthIntegrityGateWithLegacySource,
    46	  formatTruthIntegrityLogLine,
    47	} from "@shared/truth-integrity";
    48	import { repairNakedEstimates } from "./banned-language-filter";
    49	import { containsBannedLanguage } from "./banned-language-filter";
    50	import { containsNakedEstimate } from "./banned-language-filter";
    51	import { coerceTerminalState } from "@shared/terminal-state";
    52	
    53	/**
    54	 * Extract the canonical publication state from a persisted session row.
    55	 *
    56	 * Order of precedence:
    57	 *   1. `session.finalStatus` — the durable column written by the
    58	 *      orchestrator at terminal close. Coerced through
    59	 *      `coerceTerminalState` so legacy upper-case values
    60	 *      ("CERTIFIED" / "PROVISIONAL" / "FAILED") still map to the
    61	 *      canonical lowercase set.
    62	 *   2. `session.terminalAssessment.delivery_tier` — the embedded
    63	 *      assessment payload, used as a fallback when the column is null
    64	 *      (some legacy rows persist the canonical state only there).
    65	 *
    66	 * Returns `null` when neither source carries a recognizable canonical
    67	 * state — in which case the assembler falls back to the answerability-
    68	 * driven posture mapping. Exported for testability.
    69	 */
    70	export function extractCanonicalPublicationState(
    71	  session: { finalStatus?: unknown; terminalAssessment?: unknown },
    72	): import("@shared/terminal-state").TerminalState | null {
    73	  const fromFinalStatus = coerceTerminalState(session.finalStatus);
    74	  if (fromFinalStatus) return fromFinalStatus;
    75	  const ta = session.terminalAssessment as { delivery_tier?: unknown } | null | undefined;
    76	  return coerceTerminalState(ta?.delivery_tier);
    77	}
    78	
    79	export async function buildPublicResponseForSession(
    80	  sessionId: number,
    81	): Promise<PublicResponse | null> {
    82	  if (!featureFlags.publicResponseV2) return null;
    83	  if (!Number.isFinite(sessionId)) return null;
    84	
    85	  const session = await storage.getSession(sessionId);
    86	  if (!session) return null;
    87	
    88	  const ai = (session.adaptiveIntelligence as Record<string, unknown> | null) || {};
    89	  const synthesized = (session.synthesizedOutput as string | null) || null;
    90	
    91	  const sessionLogs = await storage.getAuditLogs(sessionId);
    92	  const inputLog = sessionLogs.find(l => l.action === "session_input");
    93	  const promptText =
    94	    ((inputLog?.details as { prompt?: string } | null)?.prompt) ||
    95	    (inputLog?.prompt as string | undefined) ||
    96	    "";
    97	
    98	  const rawConstraints = (() => {
    99	    const cs = ai.constraintSelection as Record<string, unknown> | undefined;
   100	    if (cs && Array.isArray(cs.candidates)) {
   101	      return (cs.candidates as Array<Record<string, unknown>>).map(c => ({
   102	        description: typeof c.description === "string"
   103	          ? c.description
   104	          : (typeof c.constraint === "string" ? c.constraint : null),
   105	        canonicalLabel: typeof c.canonicalLabel === "string" ? c.canonicalLabel : null,
   106	        category: typeof c.category === "string" ? c.category : null,
   107	      }));
   108	    }
   109	    if (Array.isArray(ai.constraints)) {
   110	      return (ai.constraints as Array<unknown>).map(c =>
   111	        typeof c === "string"
   112	          ? { description: c }
   113	          : ((c as Record<string, unknown>) as {
   114	              description?: string | null;
   115	              canonicalLabel?: string | null;
   116	              category?: string | null;
   117	            }),
   118	      );
   119	    }
   120	    return null;
   121	  })();
   122	
   123	  const rawContradictions = (() => {
   124	    if (Array.isArray(ai.contradictionFlags)) {
   125	      return (ai.contradictionFlags as Array<Record<string, unknown>>).map(f => ({
   126	        tension: typeof f.tension === "string" ? f.tension : null,
   127	        assumptionMade: typeof f.assumptionMade === "string" ? f.assumptionMade : null,
   128	        alternativeInterpretation:
   129	          typeof f.alternativeInterpretation === "string" ? f.alternativeInterpretation : null,
   130	      }));
   131	    }
   132	    const preScan = sessionLogs.find(l => l.action === "prescan_summary");
   133	    if (preScan && preScan.details && typeof preScan.details === "object") {
   134	      const det = preScan.details as { contradictions?: Array<{ id: string; text: string }> };
   135	      if (Array.isArray(det.contradictions)) {
   136	        return det.contradictions.map(c => ({
   137	          tension: c.text,
   138	          assumptionMade: null,
   139	          alternativeInterpretation: null,
   140	        }));
   141	      }
   142	    }
   143	    return null;
   144	  })();
   145	
   146	  const rawGroundingSources = Array.isArray(ai.groundingTopSources)
   147	    ? ((ai.groundingTopSources as unknown[]).filter(x => typeof x === "string") as string[])
   148	    : null;
   149	
   150	  const rawInsufficiency = Array.isArray(ai.insufficiencyNotes)
   151	    ? ((ai.insufficiencyNotes as unknown[]).filter(x => typeof x === "string") as string[])
   152	    : null;
   153	
   154	  const selfCorrectionLog = sessionLogs.find(l => l.action === "self_correction");
   155	  const rawSelfCorrection =
   156	    selfCorrectionLog && selfCorrectionLog.details && typeof selfCorrectionLog.details === "object"
   157	      ? (() => {
   158	          const det = selfCorrectionLog.details as Record<string, unknown>;
   159	          const changed = !!det.auto_corrected && det.execution_path === "AUTO_CORRECTED_EXECUTION";
   160	          return changed
   161	            ? {
   162	                correctionChangedOutcome: true,
   163	                recoveryReason: typeof det.recovery_reason === "string" ? det.recovery_reason : null,
   164	                rejectedFraming:
   165	                  typeof det.rejected_framing === "string" ? (det.rejected_framing as string) : null,
   166	              }
   167	            : null;
   168	        })()
   169	      : null;
   170	
   171	  const inevitabilityLog = sessionLogs.find(l => l.action === "inevitability_gate");
   172	  const rawInevitability =
   173	    inevitabilityLog && inevitabilityLog.details && typeof inevitabilityLog.details === "object"
   174	      ? (() => {
   175	          const det = inevitabilityLog.details as Record<string, unknown>;
   176	          return {
   177	            decisionInevitable: !!det.decisionInevitable,
   178	            inevitabilityReason:
   179	              typeof det.inevitabilityReason === "string" ? det.inevitabilityReason : null,
   180	            dominantConstraintSummary:
   181	              typeof det.dominantConstraintSummary === "string"
   182	                ? det.dominantConstraintSummary
   183	                : null,
   184	          };
   185	        })()
   186	      : null;
   187	
   188	  // Task #817: classifier + challenge detector + answerability evaluator
   189	  // + shadow emitters all live behind `buildInternalAssessment` so the
   190	  // E2E validation suites exercise the same orchestrator we run here.
   191	  const assessment = buildInternalAssessment({
   192	    prompt: promptText,
   193	    adaptiveIntelligence: ai,
   194	    shadowInputs: {
   195	      constraints: rawConstraints,
   196	      contradictions: rawContradictions,
   197	      groundingSources: rawGroundingSources,
   198	      insufficiencyGaps: rawInsufficiency,
   199	      selfCorrection: rawSelfCorrection,
   200	      inevitability: rawInevitability,
   201	    },
   202	  });
   203	
   204	  // Task #964: surface preserved top-two candidates + their resolution from
   205	  // adaptive intelligence so the assembler can run the disagreement detector.
   206	  const topTwoCandidates = readTopTwoCandidates(ai);
   207	  if (topTwoCandidates) assessment.topTwoCandidates = topTwoCandidates;
   208	  const disagreementResolution = readDisagreementResolution(ai);
   209	
   210	  // Task #967: load the calibration profile for this run's context_key.
   211	  // The assembler decides whether to honor it (sparse / noisy → skip).
   212	  const calibrationProfile = await loadCalibrationProfileForSession(session);
   213	
   214	  // Task #989: surface the synthesizer's frozen bestDecisionPayload so the
   215	  // assembler can recover from filter-induced answer loss without collapsing
   216	  // to honest_failure.
   217	  const bestDecisionPayload = readBestDecisionPayloadFromUnknown(ai.bestDecisionPayload);
   218	
   219	  // ── Task #1140: source-precedence ladder ─────────────────────────────────
   220	  // The historical behaviour read `session.synthesizedOutput` raw and handed
   221	  // it to the assembler. When the synthesis ladder degraded to the canned
   222	  // "no usable answer" envelope (or emitted a body that was substantively
   223	  // unfit), the assembler had nothing to fall back to and the user saw a
   224	  // refusal even though the baseline carried a perfectly serviceable
   225	  // answer. Per the live-battery audit (2026-04-27 prompts 3, 7, 12) the
   226	  // contract is: pick the FIRST substantive-safe body in the ladder
   227	  //   synthesizedOutput → standardOutput → snapshot recovery → null.
   228	  // Selection runs through `pickPublicAnswerSource` which sanitizes,
   229	  // repairs naked estimates locally, and rejects the canned envelope.
   230	  const baseline = (session.standardOutput as string | null) || null;
   231	  const snapshotRecovery = recoverFromSnapshot(bestDecisionPayload);
   232	  const advisoryRecovery = snapshotRecovery.recoverable && snapshotRecovery.answer
   233	    ? snapshotRecovery.answer
   234	    : null;
   235	  // Task #1149: the source ladder is now wrapped by the truth integrity
   236	  // arbitration layer. The gate runs claim-overlap arbitration across
   237	  // all viable candidates (synth / baseline / recovery), validates
   238	  // coherence, and returns a body together with locked posture +
   239	  // confidence. The legacy `pickPublicAnswerSource` ladder is still
   240	  // executed (inside the wrapper) so the existing `[PUBLIC-FALLBACK]`
   241	  // diagnostic line continues to land. Downstream may further
   242	  // DOWNGRADE posture — never upgrade past the gate's ceiling.
   243	  const validatorOptions = {
   244	    bannedLanguagePredicate: containsBannedLanguage,
   245	    nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
   246	    nakedEstimatePredicate: containsNakedEstimate,
   247	  };
   248	  const gateResult = truthIntegrityGateWithLegacySource({
   249	    synth: synthesized,
   250	    baseline,
   251	    advisoryRecovery,
   252	    refusalEnvelope: null, // assembler's honest_failure path is the refusal
   253	    validatorOptions,
   254	  });
   255	  const sourceSelection = gateResult.legacySource;
   256	
   257	  // Diagnostic line — landed exactly once per request, regardless of
   258	  // which arm wins. We deliberately do NOT log a body sample to keep
   259	  // user-content out of operational logs (PII / data-exposure risk).
   260	  // The chosen source + length + per-source rejection reasons give
   261	  // enough signal to debug fallback decisions without leaking content.
   262	  // Architect-fix (2026-04-28): structured destructive-fallback diag
   263	  // line. For each candidate source we emit ok / rule (the rejection
   264	  // reason from pickPublicAnswerSource) / trigger (the literal token
   265	  // the rejection rule fired on, if any) / len (input length). The
   266	  // chosen source is named explicitly. No body sample is included to
   267	  // keep user content out of operational logs.
   268	  const synthDiag = sourceSelection.diagnostics.synth;
   269	  const baseDiag = sourceSelection.diagnostics.baseline;
   270	  const advDiag = sourceSelection.diagnostics.advisoryRecovery;
   271	  console.log(
   272	    `[PUBLIC-FALLBACK] site=for-session session=${sessionId} chose=${sourceSelection.source} chosenLen=${sourceSelection.body.length} ` +
   273	      `synth.ok=${synthDiag.ok} synth.rule=${synthDiag.reason ?? "none"} synth.trigger=${JSON.stringify((synthDiag.trigger ?? "").slice(0, 80))} synth.len=${(synthesized ?? "").length} ` +
   274	      `baseline.ok=${baseDiag.ok} baseline.rule=${baseDiag.reason ?? "none"} baseline.trigger=${JSON.stringify((baseDiag.trigger ?? "").slice(0, 80))} baseline.len=${(baseline ?? "").length} ` +
   275	      `advisoryRecovery.ok=${advDiag?.ok ?? "absent"} advisoryRecovery.rule=${advDiag?.reason ?? "none"} advisoryRecovery.trigger=${JSON.stringify((advDiag?.trigger ?? "").slice(0, 80))} advisoryRecovery.len=${(advisoryRecovery ?? "").length}`,
   276	  );
   277	
   278	  // Task #1149: structured `[TRUTH-INTEGRITY]` diagnostic. Emitted
   279	  // exactly once per request, after the gate runs. The line is
   280	  // formatted by `formatTruthIntegrityLogLine` so the locked Block G
   281	  // schema is the single source of truth for field names and order;
   282	  // any drift is caught at build time by the gate's unit tests.
   283	  const tiMeta = gateResult.metadata;
   284	  console.log(formatTruthIntegrityLogLine(String(sessionId), tiMeta));
   285	
   286	  // ── Task #1140: canonical posture override ───────────────────────────────
   287	  const canonicalState = extractCanonicalPublicationState(session);
   288	
   289	  // Task #1149: the gate is the SOLE authority for the answer body
   290	  // between source_selection and serialize — INCLUDING the WITHHOLD
   291	  // path. We always hand `gateResult.body` to the assembler (never
   292	  // `null`); on withhold the gate already returned the canonical
   293	  // `buildWithheldFinalAnswer` envelope from
   294	  // `shared/terminal-outcome.ts`. We deliberately do NOT re-condition
   295	  // on `sourceSelection.source` here: re-introducing the legacy ladder
   296	  // as a null-suppressor would let legacy viability override the
   297	  // gate's verdict and silently re-open the source-ladder bypass that
   298	  // this layer is non-bypassable to close.
   299	  const chosenBody = gateResult.body;
   300	
   301	  const finalResponse = assemblePublicResponse(assessment, chosenBody, {
   302	    disagreementResolution,
   303	    calibrationProfile,
   304	    bestDecisionPayload,
   305	    canonicalPublicationState: canonicalState,
   306	    truthIntegrity: {
   307	      postureCeiling: gateResult.posture,
   308	      confidenceTier: gateResult.confidence,
   309	      metadata: tiMeta,
   310	    },
   311	  });
   312	
   313	  // Task #1149 Block F enforcement: on every WITHHOLD path the
   314	  // serialized `answer` MUST be exactly the gate's canonical envelope
   315	  // (the `buildWithheldFinalAnswer` body from shared/terminal-outcome.ts).
   316	  // The assembler's `honest_failure` generator otherwise constructs its
   317	  // own envelope from the `assessment` payload — that bypass is the
   318	  // architectural violation Block F closes. Overlaying `gateResult.body`
   319	  // here makes the gate the sole authority for externally visible
   320	  // withhold text without disturbing the rest of the assembled
   321	  // response (locked posture, confidence, ceilings, log lines).
   322	  if (tiMeta.withheld && finalResponse) {
   323	    finalResponse.answer = gateResult.body;
   324	  }
   325	
   326	  // Per-run preservation triple: raw synthesis → parsed snapshot →
   327	  // rendered answer. Persists to the run logs so a regression in
   328	  // preservation can be diagnosed by grepping the run id.
   329	  try {
   330	    logPipelinePreserveTriple({
   331	      runId: String(sessionId),
   332	      rawSynthesis: synthesized ?? "",
   333	      parsedSnapshot: bestDecisionPayload,
   334	      finalRendered: finalResponse?.answer ?? "",
   335	    });
   336	  } catch {
   337	    // Telemetry must never break a successful response.
   338	  }
   339	
   340	  return finalResponse;
   341	}
   342	
   343	async function loadCalibrationProfileForSession(
   344	  session: { routeFamily?: string | null; adaptiveIntelligence?: unknown },
   345	): Promise<CalibrationProfileSnapshot | null> {
   346	  try {
   347	    const inputs = deriveContextInputsFromSession(session);
   348	    const contextKey = deriveContextKey({
   349	      decisionType: inputs.decisionType,
   350	      evidence: inputs.evidence,
   351	      reversibility: inputs.reversibility,
   352	    });
   353	    const row = await storage.getDecisionCalibrationProfile(contextKey);
   354	    if (!row) return null;
   355	    return {
   356	      contextKey: row.contextKey,
   357	      totalRuns: row.totalRuns,
   358	      resolvedRuns: row.resolvedRuns,
   359	      heldRate: row.heldRate,
   360	      falsifiedRate: row.falsifiedRate,
   361	      disagreementRate: row.disagreementRate,
   362	      avgVerifiedRatio: row.avgVerifiedRatio,
   363	      avgAssumptionsRatio: row.avgAssumptionsRatio,
   364	      avgInferredRatio: row.avgInferredRatio,
   365	      avgReversibilityClass: (row.avgReversibilityClass as ReversibilityClass | null) ?? null,
   366	    };
   367	  } catch (err) {
   368	    console.error("[CALIBRATION] failed to load profile:",
   369	      err instanceof Error ? err.message : String(err));
   370	    return null;
   371	  }
   372	}
   373	
   374	function readTopTwoCandidates(
   375	  ai: Record<string, unknown>,
   376	): DisagreementCandidate[] | null {
   377	  const raw = ai.topTwoCandidates;
   378	  if (!Array.isArray(raw) || raw.length === 0) return null;
   379	  const out: DisagreementCandidate[] = [];
   380	  for (const c of raw) {
   381	    if (!c || typeof c !== "object") continue;
   382	    const o = c as Record<string, unknown>;
   383	    const decision = typeof o.decision === "string" ? o.decision : null;
   384	    const reasoning = typeof o.reasoning === "string" ? o.reasoning : null;
   385	    const confidence = typeof o.confidence === "number" ? o.confidence : null;
   386	    if (!decision || !reasoning || confidence === null) continue;
   387	    out.push({
   388	      decision,
   389	      reasoning,
   390	      confidence,
   391	      passesValidation: o.passesValidation === true,
   392	      decisiveFactor: isDecisiveFactor(o.decisiveFactor) ? o.decisiveFactor : null,
   393	    });
   394	  }
   395	  return out.length > 0 ? out : null;
   396	}
   397	
   398	function readDisagreementResolution(
   399	  ai: Record<string, unknown>,
   400	): { resolution?: string | null; decisiveFactor?: DisagreementDecisiveFactor | null } | undefined {
   401	  const raw = ai.disagreementResolution;
   402	  if (!raw || typeof raw !== "object") return undefined;
   403	  const o = raw as Record<string, unknown>;
   404	  return {
   405	    resolution: typeof o.resolution === "string" ? o.resolution : null,
   406	    decisiveFactor: isDecisiveFactor(o.decisiveFactor) ? o.decisiveFactor : null,
   407	  };
   408	}
   409	
   410	function isDecisiveFactor(v: unknown): v is DisagreementDecisiveFactor {
   411	  return v === "risk" || v === "timing" || v === "reversibility" || v === "cost" || v === "evidence";
   412	}
```

---

## 3 — `server/lib/runtime/output/public-response-assembler.ts`

**File:** `server/lib/runtime/output/public-response-assembler.ts`  
**Total lines:** 731

```
     1	// Public response assembler — entry point for the new output architecture
     2	// (task #773).
     3	//
     4	// Responsibilities:
     5	//   1. Take an InternalAssessment + the synthesized answer string.
     6	//   2. Pick the response mode via `selectResponseMode(assessment)`.
     7	//   3. Run the matching generator (honest_failure | qualified | strong).
     8	//   4. Apply the banned-language and naked-estimate filters as a final
     9	//      pass. If a filter hit lands on a string field that can't be safely
    10	//      dropped, we collapse the response into honest_failure.
    11	//   5. Return the typed PublicResponse, OR `null` when the
    12	//      `PUBLIC_RESPONSE_V2` feature flag is OFF.
    13	//
    14	// The legacy generator-registry seam (registerGenerator / __resetGeneratorsForTests)
    15	// is preserved so tests and adapters can swap implementations.
    16	
    17	import type {
    18	  PublicResponse,
    19	  ConfidencePosture,
    20	  InternalAssessment,
    21	  AnswerabilityBand,
    22	} from "@shared/canonical-types";
    23	import { featureFlags } from "../feature-flags";
    24	import { generateHonestFailureResponse } from "./honest-failure-generator";
    25	import { generateQualifiedAnswerResponse } from "./qualified-answer-generator";
    26	import { generateStrongAnswerResponse } from "./strong-answer-generator";
    27	import {
    28	  inspectStrings,
    29	  containsBannedLanguage,
    30	  containsNakedEstimate,
    31	  repairNakedEstimates,
    32	  type FilterReport,
    33	} from "./banned-language-filter";
    34	import { sanitizePublicOutput } from "@shared/sanitize-public-output";
    35	import { repairCorruption, SIX_STAGE_FILTER_PIPELINE } from "@shared/source-precedence";
    36	import { detectMaterialDisagreement } from "./disagreement-detector";
    37	import {
    38	  applyEvidenceBasis,
    39	  passesNoForcedAnswer,
    40	} from "./embedded-signals";
    41	import {
    42	  deriveCalibrationApplication,
    43	  type CalibrationProfileSnapshot,
    44	  type CalibrationApplication,
    45	} from "@shared/calibration-contract";
    46	import {
    47	  recoverFromSnapshot,
    48	  type BestDecisionPayload,
    49	} from "@shared/best-decision-payload";
    50	
    51	export type ResponseMode = "honest_failure" | "qualified" | "strong";
    52	
    53	export interface PublicResponseGenerator {
    54	  mode: ResponseMode;
    55	  generate(
    56	    assessment: InternalAssessment,
    57	    synthesizedAnswer: string | null,
    58	  ): PublicResponse;
    59	}
    60	
    61	const generators = new Map<ResponseMode, PublicResponseGenerator>();
    62	
    63	/** Register a generator for a given mode. Idempotent overwrite. */
    64	export function registerGenerator(generator: PublicResponseGenerator): void {
    65	  generators.set(generator.mode, generator);
    66	}
    67	
    68	/** Test-only: clear the generator registry (then re-register defaults). */
    69	export function __resetGeneratorsForTests(): void {
    70	  generators.clear();
    71	  registerDefaultGenerators();
    72	}
    73	
    74	function registerDefaultGenerators(): void {
    75	  registerGenerator({ mode: "honest_failure", generate: generateHonestFailureResponse });
    76	  registerGenerator({ mode: "qualified", generate: generateQualifiedAnswerResponse });
    77	  registerGenerator({ mode: "strong", generate: generateStrongAnswerResponse });
    78	}
    79	registerDefaultGenerators();
    80	
    81	const BAND_TO_MODE: Record<AnswerabilityBand, ResponseMode> = {
    82	  low: "honest_failure",
    83	  qualified: "qualified",
    84	  strong: "strong",
    85	};
    86	
    87	const MODE_TO_POSTURE: Record<ResponseMode, ConfidencePosture> = {
    88	  honest_failure: "not_enough_signal",
    89	  qualified: "useful_but_conditional",
    90	  strong: "strongly_supported",
    91	};
    92	
    93	/**
    94	 * Pick the response mode for an assessment. Bands map directly to modes.
    95	 * Safe default biases toward honest_failure on any unrecognized input.
    96	 */
    97	export function selectResponseMode(assessment: InternalAssessment): ResponseMode {
    98	  return BAND_TO_MODE[assessment.answerability] ?? "honest_failure";
    99	}
   100	
   101	/**
   102	 * Apply the banned-language + naked-estimate filters. Strategy:
   103	 *   - Drop any single string field that has a hit. Array fields drop only
   104	 *     the offending element.
   105	 *   - If after filtering the response no longer carries any substantive
   106	 *     content, OR the `answer` field itself was dropped on a qualified or
   107	 *     strong response, collapse to honest_failure with a containment reason.
   108	 */
   109	export function applyContentFilters(
   110	  response: PublicResponse,
   111	  bestDecisionPayload?: BestDecisionPayload | null,
   112	): { response: PublicResponse; report: FilterReport; collapsed: boolean } {
   113	  const cleaned: PublicResponse = { ...response };
   114	  const report: FilterReport = { bannedHits: [], unlabeledEstimates: [] };
   115	
   116	  // Task #1140: scrubString now does TWO repairs before any nuke:
   117	  //   1. sanitizePublicOutput strips internal HTML-comment markers
   118	  //      (BLOCK_*, DEPTH_PREVIEW, etc) so they cannot trip the
   119	  //      banned-internal-token check.
   120	  //   2. repairNakedEstimates rewrites every naked numeric / odds
   121	  //      estimate to a labeled form. Only after both repairs has run
   122	  //      do we ask the banned-language predicate whether to nuke.
   123	  // The historical behavior (nuke on any naked estimate) is preserved
   124	  // as a final safety net for the unrepairable verb-style case
   125	  // ("highly likely") — those still drop the field.
   126	  // Architect-fix (2026-04-28): destructive-collapse log lines must
   127	  // emit a consistent, structured shape so the [PUBLIC-FALLBACK] grep
   128	  // can be parsed mechanically. Every DROP line carries:
   129	  //   site=<where> rule=<which check> field=<which field>
   130	  //   trigger=<the exact triggering substring, JSON-quoted, ≤80 chars>
   131	  //   srcLen=<input length pre-sanitize>
   132	  //   sanitizedLen=<length after sanitize+repair, before the failing check>
   133	  // No body sample is included beyond the triggering substring (which
   134	  // is itself the literal banned/naked match — not free-form content).
   135	  const scrubString = (s: string, field: string): string | null => {
   136	    // 6-stage filter pipeline (assembler arm):
   137	    //   stage 1 strip_markers           → sanitizePublicOutput
   138	    //   stage 2 repair_corruption       → repairCorruption
   139	    //   stage 3 repair_naked_estimates  → repairNakedEstimates
   140	    //   stage 4 banned_language_check   → containsBannedLanguage (below)
   141	    //   stages 5/6 (source_selection / serialize) live above this fn.
   142	    // Locked declaration: SIX_STAGE_FILTER_PIPELINE.
   143	    const srcLen = s.length;
   144	    const stage1 = sanitizePublicOutput(s);
   145	    const stage2 = repairCorruption(stage1);
   146	    const repair = repairNakedEstimates(stage2);
   147	    const candidate = repair.text;
   148	    const sanitizedLen = candidate.length;
   149	    const banned = containsBannedLanguage(candidate);
   150	    if (banned) {
   151	      report.bannedHits.push({ ...banned, field });
   152	      console.log(
   153	        `[PUBLIC-FALLBACK] site=scrubString rule=banned-language field=${field} ` +
   154	          `trigger=${JSON.stringify(banned.match.slice(0, 80))} ` +
   155	          `srcLen=${srcLen} sanitizedLen=${sanitizedLen}`,
   156	      );
   157	      return null;
   158	    }
   159	    const naked = containsNakedEstimate(candidate);
   160	    if (naked) {
   161	      // Only an unrepairable naked estimate (probability-verb) reaches here.
   162	      report.unlabeledEstimates.push({ ...naked, field });
   163	      console.log(
   164	        `[PUBLIC-FALLBACK] site=scrubString rule=naked-estimate-unrepairable field=${field} ` +
   165	          `trigger=${JSON.stringify(naked.match.slice(0, 80))} ` +
   166	          `srcLen=${srcLen} sanitizedLen=${sanitizedLen} ` +
   167	          `unrepairable=${repair.unrepairableNakedRemains}`,
   168	      );
   169	      return null;
   170	    }
   171	    if (repair.repaired) {
   172	      console.log(
   173	        `[PUBLIC-FALLBACK] site=scrubString rule=naked-estimate-repaired field=${field} ` +
   174	          `occurrences=${repair.occurrencesRewritten} srcLen=${srcLen} sanitizedLen=${sanitizedLen}`,
   175	      );
   176	    }
   177	    return candidate;
   178	  };
   179	
   180	  // Task #1140: scrubArray now PROPAGATES the repaired text back into
   181	  // the array. The previous filter-based form discarded scrubString's
   182	  // repair output, so a naked-estimate item would be kept verbatim
   183	  // (unrepaired) instead of replaced with its labeled rewrite. The new
   184	  // form maps each element through scrubString and drops only the
   185	  // elements scrubString rejected (returned null).
   186	  const scrubArray = (arr: string[] | undefined, field: string): string[] | undefined => {
   187	    if (!arr) return arr;
   188	    const out: string[] = [];
   189	    for (let i = 0; i < arr.length; i++) {
   190	      const repaired = scrubString(arr[i], `${field}[${i}]`);
   191	      if (repaired !== null) out.push(repaired);
   192	    }
   193	    return out.length > 0 ? out : undefined;
   194	  };
   195	
   196	  if (cleaned.answer !== undefined) {
   197	    const kept = scrubString(cleaned.answer, "answer");
   198	    if (kept === null) delete cleaned.answer;
   199	  }
   200	  if (cleaned.confidenceReason !== undefined) {
   201	    const kept = scrubString(cleaned.confidenceReason, "confidenceReason");
   202	    cleaned.confidenceReason = kept ?? "";
   203	  }
   204	  cleaned.whyImLeaningThisWay = scrubArray(cleaned.whyImLeaningThisWay, "whyImLeaningThisWay");
   205	  cleaned.whatWeakensThisAnswer = scrubArray(cleaned.whatWeakensThisAnswer, "whatWeakensThisAnswer");
   206	  cleaned.whatYouMayBeGettingWrong = scrubArray(cleaned.whatYouMayBeGettingWrong, "whatYouMayBeGettingWrong");
   207	  cleaned.whatWouldChangeThisAnswer = scrubArray(cleaned.whatWouldChangeThisAnswer, "whatWouldChangeThisAnswer");
   208	  cleaned.whatINeedFromYouNext = scrubArray(cleaned.whatINeedFromYouNext, "whatINeedFromYouNext");
   209	
   210	  // ── Task #965: sanitize embedded-signal string fields ───────────────────
   211	  // Per spec, if sanitization strips required content from any single
   212	  // signal we suppress that signal entirely rather than render a partial.
   213	  if (cleaned.decisiveFactor !== undefined) {
   214	    const kept = scrubString(cleaned.decisiveFactor, "decisiveFactor");
   215	    if (kept === null) delete cleaned.decisiveFactor;
   216	  }
   217	  if (cleaned.scopeBoundary !== undefined) {
   218	    const kept = scrubString(cleaned.scopeBoundary, "scopeBoundary");
   219	    if (kept === null) delete cleaned.scopeBoundary;
   220	  }
   221	  if (cleaned.falsifiability !== undefined) {
   222	    const f = cleaned.falsifiability;
   223	    const conditionKept = scrubString(f.condition, "falsifiability.condition");
   224	    const timeframeKept = scrubString(f.timeframe, "falsifiability.timeframe");
   225	    const impactKept = scrubString(f.expectedImpact, "falsifiability.expectedImpact");
   226	    if (conditionKept === null || timeframeKept === null || impactKept === null) {
   227	      delete cleaned.falsifiability;
   228	    }
   229	  }
   230	
   231	  // Collapse rule: if the original was qualified/strong and we lost the
   232	  // answer string, OR the confidenceReason was scrubbed empty, we cannot
   233	  // honestly publish that posture — collapse to honest_failure.
   234	  const hadAnswer = response.answer !== undefined && response.answer.length > 0;
   235	  const lostAnswer = hadAnswer && cleaned.answer === undefined;
   236	  const lostReason = !cleaned.confidenceReason || cleaned.confidenceReason.length === 0;
   237	  const wasStrongOrQualified =
   238	    response.confidencePosture === "strongly_supported" ||
   239	    response.confidencePosture === "useful_but_conditional";
   240	
   241	  // ── Task #989: staged degradation (replaces full-collapse rule) ──────
   242	  // Old behavior: ANY lost field collapsed the entire response to
   243	  // honest_failure. New behavior:
   244	  //   1. lostReason alone is NOT a collapse trigger — fill with a neutral
   245	  //      placeholder so the answer survives.
   246	  //   2. lostAnswer on a strong/qualified response triggers snapshot
   247	  //      recovery first (literal slice, no paraphrase).
   248	  //   3. Only when BOTH the answer is lost AND no snapshot can rebuild it
   249	  //      do we fall back to honest_failure.
   250	  if (lostReason) {
   251	    cleaned.confidenceReason = bestDecisionPayload?.rationale && bestDecisionPayload.rationale.length > 0
   252	      ? bestDecisionPayload.rationale
   253	      : "Reasoning detail was suppressed by content filters; the substantive answer is preserved above.";
   254	    console.log(`[PIPELINE-PRESERVE] Filled lost confidenceReason with ${bestDecisionPayload?.rationale ? "snapshot rationale" : "neutral placeholder"} — no collapse`);
   255	  }
   256	
   257	  if (lostAnswer && wasStrongOrQualified) {
   258	    if (bestDecisionPayload) {
   259	      const recovery = recoverFromSnapshot(bestDecisionPayload);
   260	      if (recovery.recoverable && recovery.answer) {
   261	        cleaned.answer = recovery.answer;
   262	        if (recovery.decisiveFactor && !cleaned.decisiveFactor) cleaned.decisiveFactor = recovery.decisiveFactor;
   263	        if (recovery.confidenceReason && (!cleaned.confidenceReason || cleaned.confidenceReason.length === 0)) {
   264	          cleaned.confidenceReason = recovery.confidenceReason;
   265	        }
   266	        console.log(`[PIPELINE-PRESERVE] Recovered lost answer from snapshot — no collapse (answer=${recovery.answer.length}ch)`);
   267	        return { response: cleaned, report, collapsed: false };
   268	      }
   269	    }
   270	    const collapsed: PublicResponse = {
   271	      confidencePosture: "not_enough_signal",
   272	      confidenceReason:
   273	        "The drafted answer contained language that can't be published. Falling back to no-claim.",
   274	    };
   275	    if (cleaned.whatWeakensThisAnswer) collapsed.whatWeakensThisAnswer = cleaned.whatWeakensThisAnswer;
   276	    if (cleaned.whatWouldChangeThisAnswer) collapsed.whatWouldChangeThisAnswer = cleaned.whatWouldChangeThisAnswer;
   277	    console.log(`[PIPELINE-PRESERVE] No snapshot recovery available — collapsing to honest_failure (lostAnswer + no payload)`);
   278	    return { response: collapsed, report, collapsed: true };
   279	  }
   280	
   281	  return { response: cleaned, report, collapsed: false };
   282	}
   283	
   284	/**
   285	 * Entry point. Returns a `PublicResponse` only when the new path is enabled
   286	 * AND a generator is registered for the selected mode. Otherwise returns
   287	 * `null`, signaling the caller to use the legacy sanitizer-chain output.
   288	 *
   289	 * Pure function: does not mutate, sanitize, or wrap any legacy output.
   290	 */
   291	export interface AssembleOptions {
   292	  disagreementResolution?: {
   293	    resolution?: string | null;
   294	    decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null;
   295	  };
   296	  /** Task #967 — calibration profile for the current run's context_key.
   297	   *  When provided AND the profile is non-sparse with consistent signals,
   298	   *  the assembler applies internal-only caps (never user-visible). */
   299	  calibrationProfile?: CalibrationProfileSnapshot | null;
   300	  /** Task #989 — frozen snapshot from the synthesizer. When present, the
   301	   *  assembler uses it as the single source of truth for recovering an
   302	   *  answer that downstream filters / no-forced-answer would otherwise
   303	   *  collapse. Recovery is literal, never paraphrased. */
   304	  bestDecisionPayload?: BestDecisionPayload | null;
   305	  /** Task #1140 — when the persisted canonical publication state for the
   306	   *  session is known, it is the source of truth for the public mode +
   307	   *  posture. The assembler maps it as:
   308	   *    certified → strong / strongly_supported
   309	   *    advisory  → qualified / useful_but_conditional
   310	   *    withheld  → honest_failure / not_enough_signal
   311	   *    failed    → honest_failure / not_enough_signal
   312	   *  When omitted (or `null`) the answerability-driven mapping is used. */
   313	  canonicalPublicationState?: import("@shared/terminal-state").TerminalState | null;
   314	  /** Task #1149 — locked posture / confidence ceiling produced by the
   315	   *  truth integrity arbitration layer (stage 6 of the pipeline). The
   316	   *  assembler treats `postureCeiling` as a strict ceiling: an existing
   317	   *  posture stronger than the ceiling is downgraded to the ceiling.
   318	   *  The ceiling can never RAISE the posture. The metadata is
   319	   *  attached to the response on its `truthIntegrity` field for
   320	   *  downstream telemetry / patent-aligned inspection. */
   321	  truthIntegrity?: {
   322	    postureCeiling: import("@shared/truth-integrity").GatePosture;
   323	    confidenceTier: import("@shared/truth-integrity").ConfidenceTier;
   324	    metadata: import("@shared/truth-integrity").TruthIntegrityMetadata;
   325	  };
   326	}
   327	
   328	/**
   329	 * Map a canonical persisted publication state to a response mode. The
   330	 * canonical terminal state is the source of truth for the public posture
   331	 * (the answerability band can be stale relative to a re-judged terminal
   332	 * outcome). Mapping (per task brief):
   333	 *   certified → strong         (strongly_supported)
   334	 *   advisory  → qualified      (useful_but_conditional)
   335	 *   withheld  → honest_failure (not_enough_signal — the
   336	 *                              withheld-equivalent at the
   337	 *                              PublicResponse layer; the explicit
   338	 *                              withheld delivery tier is carried at
   339	 *                              the PublicOutcome layer)
   340	 *
   341	 * NOTE: legacy "FAILED" runs are coerced upstream to `"withheld"` by
   342	 * `coerceTerminalState` (see shared/terminal-state.ts), so the
   343	 * `withheld` arm above also covers the legacy failed bucket.
   344	 */
   345	function modeFromCanonicalState(
   346	  state: import("@shared/terminal-state").TerminalState | null | undefined,
   347	): ResponseMode | null {
   348	  switch (state) {
   349	    case "certified": return "strong";
   350	    case "advisory": return "qualified";
   351	    case "withheld": return "honest_failure";
   352	    default: return null;
   353	  }
   354	}
   355	
   356	export function assemblePublicResponse(
   357	  assessment: InternalAssessment,
   358	  synthesizedAnswer: string | null,
   359	  options?: AssembleOptions,
   360	): PublicResponse | null {
   361	  if (!featureFlags.publicResponseV2) return null;
   362	  const mode = pickEffectiveMode(assessment, options?.canonicalPublicationState);
   363	  const generator = generators.get(mode);
   364	  if (!generator) return null;
   365	  const draft = generator.generate(assessment, synthesizedAnswer);
   366	  // Defensive: ensure posture matches mode regardless of generator output.
   367	  draft.confidencePosture = MODE_TO_POSTURE[mode];
   368	  return finalizeResponse(
   369	    draft,
   370	    assessment,
   371	    options?.disagreementResolution,
   372	    options?.calibrationProfile ?? null,
   373	    options?.bestDecisionPayload ?? null,
   374	    options?.truthIntegrity ?? null,
   375	  );
   376	}
   377	
   378	/**
   379	 * Bypass the feature flag for tests / adapters that want to assemble a
   380	 * PublicResponse from a known assessment + answer regardless of runtime
   381	 * flag state. Still applies content filters.
   382	 */
   383	export function assemblePublicResponseUnflagged(
   384	  assessment: InternalAssessment,
   385	  synthesizedAnswer: string | null,
   386	  options?: AssembleOptions,
   387	): PublicResponse {
   388	  const mode = pickEffectiveMode(assessment, options?.canonicalPublicationState);
   389	  const generator = generators.get(mode)!;
   390	  const draft = generator.generate(assessment, synthesizedAnswer);
   391	  draft.confidencePosture = MODE_TO_POSTURE[mode];
   392	  return finalizeResponse(
   393	    draft,
   394	    assessment,
   395	    options?.disagreementResolution,
   396	    options?.calibrationProfile ?? null,
   397	    options?.bestDecisionPayload ?? null,
   398	    options?.truthIntegrity ?? null,
   399	  );
   400	}
   401	
   402	function pickEffectiveMode(
   403	  assessment: InternalAssessment,
   404	  canonicalState: import("@shared/terminal-state").TerminalState | null | undefined,
   405	): ResponseMode {
   406	  const fromCanonical = modeFromCanonicalState(canonicalState ?? null);
   407	  if (fromCanonical) {
   408	    const fromAssessment = selectResponseMode(assessment);
   409	    if (fromAssessment !== fromCanonical) {
   410	      console.log(
   411	        `[PUBLIC-FALLBACK] mode override canonical=${canonicalState} assessment-band=${assessment.answerability} chose=${fromCanonical}`,
   412	      );
   413	    }
   414	    return fromCanonical;
   415	  }
   416	  return selectResponseMode(assessment);
   417	}
   418	
   419	/**
   420	 * Task #964: Run the disagreement detector against the assessment's preserved
   421	 * top-two candidates and attach the resulting block to the response when the
   422	 * detector returns a sanitized record. The block is suppressed silently in
   423	 * every other case (rare-signal rule). Disagreement attachment alone never
   424	 * downgrades publication tier — the assembler's existing collapse rule is
   425	 * what handles unpublishable answers.
   426	 */
   427	function attachDisagreementIfWarranted(
   428	  response: PublicResponse,
   429	  assessment: InternalAssessment,
   430	  resolutionInput?: { resolution?: string | null; decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null },
   431	): void {
   432	  // Only consider disagreement when an answer is actually being published.
   433	  if (!response.answer || response.answer.trim().length === 0) return;
   434	  const candidates = assessment.topTwoCandidates;
   435	  if (!candidates || candidates.length === 0) return;
   436	  const detection = detectMaterialDisagreement({
   437	    candidates,
   438	    finalAnswer: response.answer,
   439	    resolution: resolutionInput?.resolution ?? null,
   440	    decisiveFactor: resolutionInput?.decisiveFactor ?? null,
   441	  });
   442	  if (detection.record) {
   443	    response.disagreement = detection.record;
   444	  }
   445	}
   446	
   447	/**
   448	 * Final pass shared by both flagged + unflagged paths:
   449	 *   1. apply evidence-vs-posture coherence (downgrade strong → qualified
   450	 *      when evidence basis carries no verified data)
   451	 *   2. content-filter (banned language + naked estimates)
   452	 *   3. attach the task-#964 disagreement block when the assessment preserved
   453	 *      two viable candidates and the detector returns a sanitized record
   454	 *   4. enforce no-forced-answer (downgrade qualified/strong to honest_failure
   455	 *      when answer / decisive factor / coherent action are missing); the
   456	 *      downgrade rebuilds a minimal failure response so any disagreement
   457	 *      attached in step 3 is dropped along with the verdict.
   458	 */
   459	/** Posture ordering used for the truth-integrity ceiling. Larger ordinal
   460	 *  = stronger posture. The ceiling can never RAISE — only DOWNGRADE. */
   461	const POSTURE_ORDINAL: Record<import("@shared/canonical-types").ConfidencePosture, number> = {
   462	  not_enough_signal: 0,
   463	  useful_but_conditional: 1,
   464	  strongly_supported: 2,
   465	};
   466	
   467	function applyTruthIntegrityCeiling(
   468	  response: PublicResponse,
   469	  truthIntegrity: NonNullable<AssembleOptions["truthIntegrity"]>,
   470	): PublicResponse {
   471	  const ceilingOrd = POSTURE_ORDINAL[truthIntegrity.postureCeiling];
   472	  const currentOrd = POSTURE_ORDINAL[response.confidencePosture];
   473	  if (currentOrd > ceilingOrd) {
   474	    response.confidencePosture = truthIntegrity.postureCeiling;
   475	  }
   476	  // Always attach the metadata so downstream telemetry can audit the
   477	  // gate decision regardless of whether the ceiling triggered.
   478	  response.truthIntegrity = truthIntegrity.metadata;
   479	  return response;
   480	}
   481	
   482	function finalizeResponse(
   483	  draft: PublicResponse,
   484	  assessment: InternalAssessment,
   485	  disagreementResolution?: { resolution?: string | null; decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null },
   486	  calibrationProfile?: CalibrationProfileSnapshot | null,
   487	  bestDecisionPayload?: BestDecisionPayload | null,
   488	  truthIntegrity?: AssembleOptions["truthIntegrity"] | null,
   489	): PublicResponse {
   490	  // Step 1: evidence-vs-posture coherence.
   491	  const coherence = applyEvidenceBasis(assessment.evidenceCategories, draft.confidencePosture);
   492	  if (coherence.evidenceBasis) {
   493	    draft.evidenceBasis = coherence.evidenceBasis;
   494	  }
   495	  if (coherence.downgraded) {
   496	    // Drop posture from strong → conditional. The qualified generator's
   497	    // confidenceReason is more honest in that case.
   498	    draft.confidencePosture = coherence.posture;
   499	  }
   500	
   501	  // Step 1b — Task #967: adaptive decision calibration.
   502	  // Calibration may LOWER the posture cap, weaken decision strength
   503	  // (drop decisive factor / falsifiability), and tighten the downgrade
   504	  // threshold. It is internal-only, never user-visible, and skipped on
   505	  // sparse / noisy data.
   506	  const calibration = applyCalibrationToDraft(draft, assessment, calibrationProfile ?? null);
   507	
   508	  // Step 2: content filters. Snapshot is passed so the staged-degradation
   509	  // path inside the filter can recover a lost answer instead of collapsing.
   510	  const filtered = applyContentFilters(draft, bestDecisionPayload ?? null);
   511	  let response = filtered.response;
   512	
   513	  // Step 3: attach disagreement block (rare-signal; detector decides whether
   514	  // to surface it).
   515	  attachDisagreementIfWarranted(response, assessment, disagreementResolution);
   516	
   517	  // Step 4: no-forced-answer rule.
   518	  // Engaged only when the synthesizer participated in the new artifact-
   519	  // intelligence pipeline (i.e. supplied at least one task-#965 candidate
   520	  // signal). Legacy callers that don't surface candidates keep their
   521	  // pre-#965 behavior; the gate cannot manufacture signal where none was
   522	  // produced.
   523	  if (artifactIntelligenceEngaged(assessment)) {
   524	    const gate = passesNoForcedAnswer(response);
   525	    if (!gate.ok) {
   526	      // Task #989: before downgrading, try to rebuild the failing fields
   527	      // from the snapshot. We only block the downgrade when literal
   528	      // recovery succeeds AND the gate then re-passes.
   529	      const recovered = applySnapshotRecoveryToResponse(response, bestDecisionPayload ?? null);
   530	      if (recovered) {
   531	        const reGate = passesNoForcedAnswer(recovered);
   532	        if (reGate.ok) {
   533	          console.log(`[PIPELINE-PRESERVE] no-forced-answer gate satisfied after snapshot recovery — downgrade prevented`);
   534	          response = recovered;
   535	        } else {
   536	          console.log(`[PIPELINE-PRESERVE] no-forced-answer gate still failing after snapshot recovery (${reGate.reason}) — proceeding with downgrade`);
   537	          response = downgradeToHonestFailure(response, assessment, gate.reason);
   538	        }
   539	      } else {
   540	        response = downgradeToHonestFailure(response, assessment, gate.reason);
   541	      }
   542	    }
   543	  }
   544	
   545	  // Step 4b — Task #967: tighten downgrade threshold. When calibration
   546	  // says this context is historically unreliable, any qualified outcome
   547	  // collapses to honest_failure. We never collapse already-honest_failure
   548	  // (no-op) and we never re-raise (the cap is already enforced).
   549	  if (calibration.applied && calibration.tightenDowngrade) {
   550	    if (response.confidencePosture !== "not_enough_signal") {
   551	      response = downgradeToHonestFailure(
   552	        response,
   553	        assessment,
   554	        "Calibration: prior runs in comparable contexts have not held up — withholding a confident verdict.",
   555	      );
   556	    }
   557	  }
   558	
   559	  // Step 5 — Task #1149: truth-integrity ceiling. Runs LAST so every
   560	  // upstream downgrade has already been applied. The gate's posture is
   561	  // a strict ceiling: if downstream landed on something stronger than
   562	  // the gate authorised (rare — should not happen with a well-behaved
   563	  // pipeline) we downgrade. Metadata is always attached.
   564	  if (truthIntegrity) {
   565	    response = applyTruthIntegrityCeiling(response, truthIntegrity);
   566	  }
   567	
   568	  return response;
   569	}
   570	
   571	/** Apply calibration caps to a draft response in place. Returns the
   572	 *  decision (whether anything was applied + which signals fired) for
   573	 *  test introspection and emits an internal-only telemetry log line
   574	 *  with context_key, signals, applied/skipped reason, and resulting
   575	 *  ceilings. Mutates `draft` only when calibration is applied. */
   576	export function applyCalibrationToDraft(
   577	  draft: PublicResponse,
   578	  assessment: InternalAssessment,
   579	  profile: CalibrationProfileSnapshot | null,
   580	): CalibrationApplication {
   581	  const evidence = evidenceCompositionFromAssessment(assessment);
   582	  const reversibility = assessment.recommendedActionReversibility ?? null;
   583	  const hasMaterialDisagreement = Array.isArray(assessment.topTwoCandidates)
   584	    && assessment.topTwoCandidates.length >= 2;
   585	  const priorPosture = draft.confidencePosture;
   586	  const decision = deriveCalibrationApplication(
   587	    profile,
   588	    {
   589	      evidence,
   590	      reversibility,
   591	      hasMaterialDisagreement,
   592	    },
   593	    priorPosture,
   594	  );
   595	
   596	  if (decision.applied) {
   597	    // Apply posture cap (downgrade only — never raises).
   598	    if (decision.postureCap) {
   599	      draft.confidencePosture = decision.postureCap;
   600	    }
   601	    // Weaken decision strength: drop decisive factor + falsifiability so
   602	    // the rendered output reads less assertively. We never modify reasoning
   603	    // or content fields.
   604	    if (decision.weakenDecisionStrength) {
   605	      if (draft.decisiveFactor !== undefined) delete draft.decisiveFactor;
   606	      if (draft.falsifiability !== undefined) delete draft.falsifiability;
   607	    }
   608	  }
   609	
   610	  // Internal telemetry — never surfaced to the user. Captures the four
   611	  // required fields: context_key, computed signals, applied/skipped
   612	  // reason, and the resulting posture cap + weakened/tightened flags.
   613	  emitCalibrationTelemetry({
   614	    contextKey: profile?.contextKey ?? null,
   615	    priorPosture,
   616	    decision,
   617	  });
   618	
   619	  return decision;
   620	}
   621	
   622	interface CalibrationTelemetry {
   623	  contextKey: string | null;
   624	  priorPosture: ConfidencePosture;
   625	  decision: CalibrationApplication;
   626	}
   627	
   628	function emitCalibrationTelemetry(t: CalibrationTelemetry): void {
   629	  const signalSummary = t.decision.signals
   630	    .map(s => `${s.id}:${s.direction}(${s.capReduction.toFixed(2)})`)
   631	    .join(",");
   632	  const finalPosture = t.decision.applied && t.decision.postureCap
   633	    ? t.decision.postureCap
   634	    : t.priorPosture;
   635	  console.log(
   636	    `[CALIBRATION] context_key=${t.contextKey ?? "<none>"}` +
   637	    ` applied=${t.decision.applied} reason=${t.decision.reason}` +
   638	    ` prior_posture=${t.priorPosture} final_posture=${finalPosture}` +
   639	    ` weaken_decision_strength=${t.decision.weakenDecisionStrength}` +
   640	    ` tighten_downgrade=${t.decision.tightenDowngrade}` +
   641	    ` signals=[${signalSummary || "none"}]`,
   642	  );
   643	}
   644	
   645	/** Derive evidence-composition fractions from the InternalAssessment.
   646	 *  Returns null when the categories array is missing/empty. */
   647	function evidenceCompositionFromAssessment(
   648	  assessment: InternalAssessment,
   649	): { verified: number; assumptions: number; inferred: number } | null {
   650	  const cats = assessment.evidenceCategories;
   651	  if (!Array.isArray(cats) || cats.length === 0) return null;
   652	  let v = 0, a = 0, i = 0;
   653	  for (const c of cats) {
   654	    if (c === "verified_data") v += 1;
   655	    else if (c === "assumptions") a += 1;
   656	    else if (c === "inferred_patterns") i += 1;
   657	  }
   658	  const total = v + a + i;
   659	  if (total === 0) return null;
   660	  return { verified: v / total, assumptions: a / total, inferred: i / total };
   661	}
   662	
   663	function artifactIntelligenceEngaged(a: InternalAssessment): boolean {
   664	  return (
   665	    typeof a.decisiveFactorCandidate === "string" ||
   666	    typeof a.scopeBoundaryCandidate === "string" ||
   667	    Array.isArray(a.evidenceCategories) ||
   668	    a.recommendedActionReversibility !== undefined ||
   669	    a.falsifiabilityCandidate !== undefined ||
   670	    a.boundaryRequired !== undefined
   671	  );
   672	}
   673	
   674	/**
   675	 * Task #989 — single shared recovery chokepoint for the assembler.
   676	 * Returns a copy of `response` with conclusion / action / rationale
   677	 * fields literally rebuilt from the snapshot, OR null when the snapshot
   678	 * cannot defensibly restore the missing field. Never paraphrases.
   679	 */
   680	function applySnapshotRecoveryToResponse(
   681	  response: PublicResponse,
   682	  payload: BestDecisionPayload | null,
   683	): PublicResponse | null {
   684	  if (!payload) return null;
   685	  const recovery = recoverFromSnapshot(payload);
   686	  if (!recovery.recoverable) return null;
   687	  const out: PublicResponse = { ...response };
   688	  let mutated = false;
   689	  if ((!out.answer || out.answer.length === 0) && recovery.answer) {
   690	    out.answer = recovery.answer;
   691	    mutated = true;
   692	  }
   693	  if ((!out.confidenceReason || out.confidenceReason.length === 0) && recovery.confidenceReason) {
   694	    out.confidenceReason = recovery.confidenceReason;
   695	    mutated = true;
   696	  }
   697	  if (!out.decisiveFactor && recovery.decisiveFactor) {
   698	    out.decisiveFactor = recovery.decisiveFactor;
   699	    mutated = true;
   700	  }
   701	  return mutated ? out : null;
   702	}
   703	
   704	function downgradeToHonestFailure(
   705	  prior: PublicResponse,
   706	  assessment: InternalAssessment,
   707	  reason: string,
   708	): PublicResponse {
   709	  const downgraded: PublicResponse = {
   710	    confidencePosture: "not_enough_signal",
   711	    confidenceReason: reason,
   712	  };
   713	  // Preserve any fields that still help the user understand what blocked the
   714	  // answer — but drop verdict-bearing signals (decisive factor, scope,
   715	  // reversibility, falsifiability, disagreement) so the downgrade reads
   716	  // honestly.
   717	  if (prior.whatWeakensThisAnswer) downgraded.whatWeakensThisAnswer = prior.whatWeakensThisAnswer;
   718	  if (prior.whatYouMayBeGettingWrong)
   719	    downgraded.whatYouMayBeGettingWrong = prior.whatYouMayBeGettingWrong;
   720	  if (prior.whatWouldChangeThisAnswer)
   721	    downgraded.whatWouldChangeThisAnswer = prior.whatWouldChangeThisAnswer;
   722	  if (prior.whatINeedFromYouNext) {
   723	    downgraded.whatINeedFromYouNext = prior.whatINeedFromYouNext;
   724	  } else if (assessment.missingInputs.length > 0) {
   725	    downgraded.whatINeedFromYouNext = assessment.missingInputs.slice(0, 3);
   726	  }
   727	  return downgraded;
   728	}
   729	
   730	export type { PublicResponse, ConfidencePosture, InternalAssessment };
   731	export { inspectStrings };
```

---

## 4 — `server/lib/runtime/output/banned-language-filter.ts`

**File:** `server/lib/runtime/output/banned-language-filter.ts`  
**Total lines:** 243

```
     1	// Banned-language and estimation-label enforcement (task #761/773)
     2	//
     3	// These checks run as the final pass of the public-response assembler.
     4	// Any string field destined for the public surface MUST pass both:
     5	//
     6	//   - sanitizeBannedLanguage / containsBannedLanguage: rejects phrases the
     7	//     output behavior contract explicitly forbids ("certified truth",
     8	//     "flawless", "guaranteed", "fully certain") AND rejects internal
     9	//     phase names, layer names, and proprietary engine terms.
    10	//
    11	//   - labelNakedEstimates / containsNakedEstimate: rejects strings that
    12	//     contain a probabilistic / numeric estimate without an estimation
    13	//     label of `evidenced`, `inferred`, or `scenario-based`.
    14	//
    15	// The assembler treats a banned-language hit or an unlabeled estimate as
    16	// a hard build failure: the offending string is dropped from the
    17	// PublicResponse OR the response is downgraded to honest_failure with a
    18	// banned-language reason. We never ship the offending string.
    19	
    20	const BANNED_PHRASES: RegExp[] = [
    21	  /\bcertified\s+truth\b/i,
    22	  /\bflawless\b/i,
    23	  /\bguaranteed?\b/i,
    24	  /\bfully\s+certain\b/i,
    25	  /\babsolutely\s+certain\b/i,
    26	  /\b100%\s+certain\b/i,
    27	  /\bperfect(?:ly)?\s+(?:safe|reliable|accurate|correct)\b/i,
    28	];
    29	
    30	// Internal phase / layer / engine identifiers that must never appear in
    31	// public output. Keep this list tight — substrings only, not regex.
    32	const BANNED_INTERNAL_TOKENS: string[] = [
    33	  "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
    34	  "phase_7", "phase_8", "phase_9", "phase_9b", "phase_10",
    35	  "phase_11", "phase_12", "phase_13", "phase_14", "phase_15", "phase_15b",
    36	  "phase_16", "phase_17", "phase_18", "phase_19", "phase_20",
    37	  "phase_21", "phase_22", "phase_23", "phase_24",
    38	  "psych_1", "psych_2", "psych_3", "psych_4", "psych_5",
    39	  "psych_6", "psych_7", "psych_8", "psych_9", "psych_10",
    40	  "ADES", "EFDL", "ECPE", "VPR", "SLFL",
    41	  "BLOCK_CORE_READ", "BLOCK_FULL_ANALYSIS", "BLOCK_CONFIDENCE",
    42	  "BLOCK_DEEP_VIEW", "BLOCK_EXECUTIVE_BRIEF", "DEPTH_PREVIEW",
    43	  "synthesis-correction", "evidence-grounding", "deep-shield",
    44	  "spine-generator", "phase-controller", "execution-governor",
    45	  "RuntimeSpine", "RuntimeLayer", "InternalAssessment",
    46	  "answerability-evaluator", "challenge-detector",
    47	  "prompt-complexity-classifier", "honest-failure-generator",
    48	  "qualified-answer-generator", "strong-answer-generator",
    49	];
    50	
    51	export interface BannedLanguageHit {
    52	  field: string;
    53	  match: string;
    54	  kind: "banned_phrase" | "internal_token";
    55	}
    56	
    57	// Task #1140: negation-aware skip list. The forbidden phrases above target
    58	// PROMISES of certainty / safety / guarantee. Real prose frequently uses
    59	// the same words in the negated direction ("results aren't guaranteed",
    60	// "no guarantee that…", "no model is flawless") — those are NOT promises
    61	// and must not trigger the filter. The window we look back at covers
    62	// common negation lead-ins.
    63	const NEGATION_LEADINS_BEFORE_MATCH: RegExp[] = [
    64	  /\b(?:not|never|no|without|n't|aren't|isn't|wasn't|weren't|don't|doesn't|didn't|cannot|can't|won't|nothing|none)\s+(?:[a-z]+\s+){0,3}$/i,
    65	  /\bno\s+$/i, // "no guarantee", "no flawless"
    66	];
    67	
    68	function isNegatedHit(haystack: string, matchIndex: number): boolean {
    69	  // Look at the 60 chars BEFORE the match to detect a negation lead-in.
    70	  const start = Math.max(0, matchIndex - 60);
    71	  const lookBehind = haystack.slice(start, matchIndex);
    72	  return NEGATION_LEADINS_BEFORE_MATCH.some(rx => rx.test(lookBehind));
    73	}
    74	
    75	export function containsBannedLanguage(s: string): BannedLanguageHit | null {
    76	  if (!s) return null;
    77	  for (const rx of BANNED_PHRASES) {
    78	    // Task #1140 — code-review fix: scan EVERY occurrence of the
    79	    // banned phrase, not just the first. Previously a single negated
    80	    // hit ("not guaranteed") at position N would `continue` the outer
    81	    // loop and miss a later non-negated hit ("…and the answer is
    82	    // guaranteed.") at position N+M. We rewrite the regex with the
    83	    // global flag and loop through `matchAll`.
    84	    const globalRx = rx.global ? rx : new RegExp(rx.source, rx.flags + "g");
    85	    for (const m of s.matchAll(globalRx)) {
    86	      if (m.index === undefined) continue;
    87	      if (isNegatedHit(s, m.index)) continue;
    88	      return { field: "", match: m[0], kind: "banned_phrase" };
    89	    }
    90	  }
    91	  for (const tok of BANNED_INTERNAL_TOKENS) {
    92	    // Word-boundary-ish: avoid matching inside larger camelCase tokens
    93	    // by requiring a non-alnum boundary on either side.
    94	    const idx = s.toLowerCase().indexOf(tok.toLowerCase());
    95	    if (idx === -1) continue;
    96	    const before = idx === 0 ? "" : s[idx - 1];
    97	    const after = idx + tok.length >= s.length ? "" : s[idx + tok.length];
    98	    const isBoundary = (c: string) => c === "" || /[^a-z0-9]/i.test(c);
    99	    if (isBoundary(before) && isBoundary(after)) {
   100	      return { field: "", match: tok, kind: "internal_token" };
   101	    }
   102	  }
   103	  return null;
   104	}
   105	
   106	// ── Estimation labeling ────────────────────────────────────────────────────
   107	//
   108	// Per the contract, every numeric or probabilistic statement must carry one
   109	// of three labels: evidenced, inferred, or scenario-based. We detect:
   110	//   - bare percentages (e.g. "70%", "70 %")
   111	//   - bare odds-style phrases (e.g. "1 in 4", "two out of three")
   112	//   - confidence verbiage ("highly likely", "very likely", "near certain")
   113	// And accept the string only when an estimation label is within ~80 chars.
   114	
   115	const ESTIMATION_LABELS: RegExp[] = [
   116	  /\bevidenced\b/i,
   117	  /\binferred\b/i,
   118	  /\bscenario[-\s]?based\b/i,
   119	];
   120	
   121	const NAKED_PERCENT = /\b\d{1,3}(?:\.\d+)?\s?%/;
   122	const NAKED_ODDS = /\b\d+\s+in\s+\d+\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:in|out\s+of)\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/i;
   123	const NAKED_PROBABILITY_VERB = /\b(?:highly\s+likely|very\s+likely|near\s+certain|almost\s+certain|extremely\s+likely)\b/i;
   124	
   125	export interface UnlabeledEstimateHit {
   126	  field: string;
   127	  match: string;
   128	}
   129	
   130	function hasNearbyLabel(s: string, idx: number, len: number): boolean {
   131	  const start = Math.max(0, idx - 80);
   132	  const end = Math.min(s.length, idx + len + 80);
   133	  const window = s.slice(start, end);
   134	  return ESTIMATION_LABELS.some(rx => rx.test(window));
   135	}
   136	
   137	export function containsNakedEstimate(s: string): UnlabeledEstimateHit | null {
   138	  if (!s) return null;
   139	  for (const rx of [NAKED_PERCENT, NAKED_ODDS, NAKED_PROBABILITY_VERB]) {
   140	    const m = s.match(rx);
   141	    if (m && m.index !== undefined) {
   142	      if (!hasNearbyLabel(s, m.index, m[0].length)) {
   143	        return { field: "", match: m[0] };
   144	      }
   145	    }
   146	  }
   147	  return null;
   148	}
   149	
   150	// ── Local naked-estimate repair (Task #1140) ──────────────────────────────
   151	//
   152	// The historical containment behavior was to NUKE the entire field when a
   153	// naked estimate was present (the assembler then collapsed the response to
   154	// honest_failure). Per master spec §11 the right move is to repair the
   155	// single offending occurrence in place: prefix it with an explicit
   156	// `inferred estimate:` label so the contract is satisfied without
   157	// destroying a substantive answer body.
   158	//
   159	// Rules:
   160	//   • Only naked occurrences (no nearby evidenced/inferred/scenario label)
   161	//     are rewritten — already-labeled estimates pass through untouched.
   162	//   • The rewrite is `inferred estimate: <X>`. We never paraphrase or
   163	//     change the numeric value.
   164	//   • Idempotent: a repaired string passes back through the function
   165	//     without further change.
   166	//   • Confidence-verb phrases ("highly likely") are NOT rewritten — they
   167	//     don't carry a numeric value to label, so the only honest move is to
   168	//     leave them in place and let the higher-level filter decide whether
   169	//     to drop the field. The repair is scoped to numeric / odds-style
   170	//     estimates where labeling is well-defined.
   171	
   172	const PERCENT_GLOBAL = /\b\d{1,3}(?:\.\d+)?\s?%/g;
   173	const ODDS_GLOBAL = /\b\d+\s+in\s+\d+\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:in|out\s+of)\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/gi;
   174	
   175	export interface NakedEstimateRepairResult {
   176	  text: string;
   177	  repaired: boolean;
   178	  occurrencesRewritten: number;
   179	  /** True when at least one occurrence remains naked because it falls in
   180	   *  an unrepairable category (e.g. probability-verb without a numeric
   181	   *  anchor). The caller can then decide whether to drop the field. */
   182	  unrepairableNakedRemains: boolean;
   183	}
   184	
   185	/** Rewrite every naked numeric / odds estimate in `s` to a labeled
   186	 *  form. Already-labeled occurrences and probability-verb phrases pass
   187	 *  through untouched. Pure + idempotent. */
   188	export function repairNakedEstimates(s: string): NakedEstimateRepairResult {
   189	  if (!s || s.length === 0) {
   190	    return { text: s ?? "", repaired: false, occurrencesRewritten: 0, unrepairableNakedRemains: false };
   191	  }
   192	  let rewritten = 0;
   193	  const rewriteIfNaked = (full: string, original: string, offset: number): string => {
   194	    if (hasNearbyLabel(original, offset, full.length)) return full;
   195	    rewritten += 1;
   196	    return `inferred estimate: ${full}`;
   197	  };
   198	
   199	  const afterPercent = s.replace(PERCENT_GLOBAL, (full, offset) =>
   200	    rewriteIfNaked(full, s, offset),
   201	  );
   202	  const afterOdds = afterPercent.replace(ODDS_GLOBAL, (full, offset) =>
   203	    rewriteIfNaked(full, afterPercent, offset),
   204	  );
   205	
   206	  // Probability-verb leftover detection — these can't be safely numerically
   207	  // labeled, so we just signal the caller that a naked verb-style estimate
   208	  // remains. The caller decides whether to drop the field or keep it.
   209	  const verbLeft = NAKED_PROBABILITY_VERB.test(afterOdds);
   210	
   211	  return {
   212	    text: afterOdds,
   213	    repaired: rewritten > 0,
   214	    occurrencesRewritten: rewritten,
   215	    unrepairableNakedRemains: verbLeft,
   216	  };
   217	}
   218	
   219	export interface FilterReport {
   220	  bannedHits: BannedLanguageHit[];
   221	  unlabeledEstimates: UnlabeledEstimateHit[];
   222	}
   223	
   224	/**
   225	 * Inspect every string in a candidate PublicResponse-shaped object. Returns
   226	 * a report — assembler decides whether to drop fields, downgrade, or block.
   227	 */
   228	export function inspectStrings(record: Record<string, unknown>): FilterReport {
   229	  const banned: BannedLanguageHit[] = [];
   230	  const naked: UnlabeledEstimateHit[] = [];
   231	  const visit = (field: string, val: unknown): void => {
   232	    if (typeof val === "string") {
   233	      const b = containsBannedLanguage(val);
   234	      if (b) banned.push({ ...b, field });
   235	      const n = containsNakedEstimate(val);
   236	      if (n) naked.push({ ...n, field });
   237	    } else if (Array.isArray(val)) {
   238	      val.forEach((item, i) => visit(`${field}[${i}]`, item));
   239	    }
   240	  };
   241	  for (const [k, v] of Object.entries(record)) visit(k, v);
   242	  return { bannedHits: banned, unlabeledEstimates: naked };
   243	}
```

---

## 5 — `server/lib/runtime/output/disagreement-detector.ts`

**File:** `server/lib/runtime/output/disagreement-detector.ts`  
**Total lines:** 303

```
     1	// Disagreement registry detector (task #964)
     2	//
     3	// Decides whether the public response should carry an "Internal Disagreement"
     4	// block. The block is RARE by design: it surfaces only when two candidate
     5	// conclusions remained materially in tension after validation, with neither
     6	// path dominating the other on confidence or decisive factor.
     7	//
     8	// Rules (must all hold for the block to surface):
     9	//   1. Exactly two viable candidates supplied.
    10	//   2. Both candidates pass validation.
    11	//   3. Their decisions are materially different (different action, not a
    12	//      paraphrase of the same recommendation).
    13	//   4. Both candidates clear MIN_CONFIDENCE.
    14	//   5. The confidence gap is below DOMINANCE_THRESHOLD.
    15	//   6. No single decisive factor already favors one path (i.e. the two
    16	//      candidates either disagree on the decisive factor or neither names
    17	//      one).
    18	//   7. The resolution names a decisive factor and uses plain decision-
    19	//      consequence language (no vague "stronger / better overall" phrasings).
    20	//
    21	// When a block IS emitted it is sanitized through the banned-language filter.
    22	// If sanitization strips required content the block is suppressed entirely;
    23	// the response itself is not partially rendered.
    24	//
    25	// Surfacing-rate telemetry is kept in-process so the rare-signal rule can be
    26	// monitored — a majority-of-runs surfacing rate is a regression.
    27	
    28	import type {
    29	  DisagreementCandidate,
    30	  DisagreementRecord,
    31	  DisagreementDecisiveFactor,
    32	} from "@shared/canonical-types";
    33	import {
    34	  containsBannedLanguage,
    35	  containsNakedEstimate,
    36	} from "./banned-language-filter";
    37	
    38	// ── Tunables ────────────────────────────────────────────────────────────────
    39	export const DISAGREEMENT_CONFIG = {
    40	  /** Confidence-gap dominance threshold. Gap >= this ⇒ no disagreement. */
    41	  DOMINANCE_THRESHOLD: 0.2,
    42	  /** Both paths must independently clear this confidence floor. */
    43	  MIN_CONFIDENCE: 0.4,
    44	  /** Minimum length of the resolution string after trim. */
    45	  MIN_RESOLUTION_CHARS: 30,
    46	} as const;
    47	
    48	// Phrases that betray vague resolution. Reject these — they fail the
    49	// decision-clarity guard.
    50	const VAGUE_RESOLUTION_PHRASES: RegExp[] = [
    51	  /\bstronger\b/i,
    52	  /\bmore\s+compelling\b/i,
    53	  /\bbetter\s+overall\b/i,
    54	  /\bjust\s+feels?\s+right\b/i,
    55	  /\bseems?\s+like\s+the\s+right\b/i,
    56	  /\bgut\s+says?\b/i,
    57	  /\bon\s+balance\b(?!.*\b(risk|timing|reversibility|cost|evidence)\b)/i,
    58	];
    59	
    60	// Token patterns that indicate the decisive factor was actually named.
    61	const DECISIVE_FACTOR_TOKENS: Record<DisagreementDecisiveFactor, RegExp> = {
    62	  risk: /\b(risk|downside|exposure|blast\s*radius|harm)\b/i,
    63	  timing: /\b(timing|window|deadline|urgency|when|sequence)\b/i,
    64	  reversibility: /\b(reversibilit|reversible|irreversible|one[-\s]way|undo|recover)/i,
    65	  cost: /\b(cost|expense|price|burn|cash|spend)\b/i,
    66	  evidence: /\b(evidence|data|measurement|verified|grounding|source)\b/i,
    67	};
    68	
    69	export type DisagreementSuppressionReason =
    70	  | "no_candidates"
    71	  | "wrong_candidate_count"
    72	  | "validation_failed"
    73	  | "decisions_not_distinct"
    74	  | "below_min_confidence"
    75	  | "dominant_by_confidence"
    76	  | "dominant_by_factor"
    77	  | "missing_resolution"
    78	  | "vague_resolution"
    79	  | "unnamed_decisive_factor"
    80	  | "sanitization_stripped_content"
    81	  | "decision_clarity_guard";
    82	
    83	export interface DisagreementDetectionResult {
    84	  record: DisagreementRecord | null;
    85	  suppressed: DisagreementSuppressionReason | null;
    86	}
    87	
    88	export interface DisagreementInputs {
    89	  candidates: DisagreementCandidate[] | null | undefined;
    90	  /** The final answer string the assembler is about to publish, if any. */
    91	  finalAnswer?: string | null;
    92	  /** Optional pre-built resolution string. If omitted, detector synthesizes. */
    93	  resolution?: string | null;
    94	  /** Optional pre-named decisive factor for the resolution. */
    95	  decisiveFactor?: DisagreementDecisiveFactor | null;
    96	}
    97	
    98	// ── Telemetry counters (in-process, monotonically increasing) ───────────────
    99	let _evaluationCount = 0;
   100	let _surfacingCount = 0;
   101	
   102	export function recordEvaluation(surfaced: boolean): void {
   103	  _evaluationCount += 1;
   104	  if (surfaced) _surfacingCount += 1;
   105	}
   106	
   107	export function getDisagreementSurfacingRate(): {
   108	  evaluations: number;
   109	  surfaced: number;
   110	  rate: number;
   111	} {
   112	  return {
   113	    evaluations: _evaluationCount,
   114	    surfaced: _surfacingCount,
   115	    rate: _evaluationCount === 0 ? 0 : _surfacingCount / _evaluationCount,
   116	  };
   117	}
   118	
   119	export function __resetDisagreementTelemetryForTests(): void {
   120	  _evaluationCount = 0;
   121	  _surfacingCount = 0;
   122	}
   123	
   124	// ── Helpers ─────────────────────────────────────────────────────────────────
   125	
   126	/**
   127	 * Decide whether two decisions are materially different (different action),
   128	 * not just paraphrases of one another. Heuristic: case-folded normalized
   129	 * forms must not be equal, and they must not share >70% token overlap.
   130	 */
   131	export function decisionsAreDistinct(a: string, b: string): boolean {
   132	  const norm = (s: string) =>
   133	    s
   134	      .toLowerCase()
   135	      .replace(/[^a-z0-9\s]/g, " ")
   136	      .replace(/\s+/g, " ")
   137	      .trim();
   138	  const na = norm(a);
   139	  const nb = norm(b);
   140	  if (!na || !nb) return false;
   141	  if (na === nb) return false;
   142	  const ta = new Set(na.split(" ").filter((w) => w.length > 2));
   143	  const tb = new Set(nb.split(" ").filter((w) => w.length > 2));
   144	  if (ta.size === 0 || tb.size === 0) return na !== nb;
   145	  let shared = 0;
   146	  for (const w of ta) if (tb.has(w)) shared += 1;
   147	  const overlap = shared / Math.min(ta.size, tb.size);
   148	  return overlap < 0.7;
   149	}
   150	
   151	/**
   152	 * Run the resolution-clarity guard. Resolution must:
   153	 *   - exist and be substantive,
   154	 *   - NOT contain vague-decision phrasings,
   155	 *   - explicitly reference the named decisive factor.
   156	 */
   157	export function validateResolutionClarity(
   158	  resolution: string | null | undefined,
   159	  decisiveFactor: DisagreementDecisiveFactor | null | undefined,
   160	): { ok: true } | { ok: false; reason: "missing_resolution" | "vague_resolution" | "unnamed_decisive_factor" } {
   161	  const text = (resolution ?? "").trim();
   162	  if (!text || text.length < DISAGREEMENT_CONFIG.MIN_RESOLUTION_CHARS) {
   163	    return { ok: false, reason: "missing_resolution" };
   164	  }
   165	  for (const rx of VAGUE_RESOLUTION_PHRASES) {
   166	    if (rx.test(text)) return { ok: false, reason: "vague_resolution" };
   167	  }
   168	  if (!decisiveFactor) {
   169	    return { ok: false, reason: "unnamed_decisive_factor" };
   170	  }
   171	  const factorRx = DECISIVE_FACTOR_TOKENS[decisiveFactor];
   172	  if (!factorRx.test(text)) {
   173	    return { ok: false, reason: "unnamed_decisive_factor" };
   174	  }
   175	  return { ok: true };
   176	}
   177	
   178	/**
   179	 * Sanitize every string in a DisagreementRecord through the banned-language
   180	 * filter. Returns null if any required field would have to be stripped — we
   181	 * never partially render a disagreement block.
   182	 */
   183	export function sanitizeDisagreementRecord(
   184	  record: DisagreementRecord,
   185	): DisagreementRecord | null {
   186	  const fields: Array<string> = [
   187	    record.pathA.decision,
   188	    record.pathA.reasoning,
   189	    record.pathB.decision,
   190	    record.pathB.reasoning,
   191	    record.resolution,
   192	  ];
   193	  for (const f of fields) {
   194	    if (containsBannedLanguage(f)) return null;
   195	    if (containsNakedEstimate(f)) return null;
   196	  }
   197	  return record;
   198	}
   199	
   200	/**
   201	 * Run the full detection pipeline. Returns either a sanitized
   202	 * DisagreementRecord or a reasoned null with a suppression code.
   203	 *
   204	 * The decision-clarity guard against `finalAnswer` runs LAST: if attaching
   205	 * disagreement would be inconsistent with the answer the assembler is about
   206	 * to publish, we suppress (the response itself can downgrade separately via
   207	 * the assembler's existing honest-failure path).
   208	 */
   209	export function detectMaterialDisagreement(
   210	  input: DisagreementInputs,
   211	): DisagreementDetectionResult {
   212	  const result = (
   213	    record: DisagreementRecord | null,
   214	    suppressed: DisagreementSuppressionReason | null,
   215	  ): DisagreementDetectionResult => {
   216	    recordEvaluation(record !== null);
   217	    return { record, suppressed };
   218	  };
   219	
   220	  const candidates = input.candidates ?? [];
   221	  if (candidates.length === 0) return result(null, "no_candidates");
   222	  if (candidates.length !== 2) return result(null, "wrong_candidate_count");
   223	
   224	  const [a, b] = candidates;
   225	  if (!a.passesValidation || !b.passesValidation) {
   226	    return result(null, "validation_failed");
   227	  }
   228	  if (a.confidence < DISAGREEMENT_CONFIG.MIN_CONFIDENCE || b.confidence < DISAGREEMENT_CONFIG.MIN_CONFIDENCE) {
   229	    return result(null, "below_min_confidence");
   230	  }
   231	  if (!decisionsAreDistinct(a.decision, b.decision)) {
   232	    return result(null, "decisions_not_distinct");
   233	  }
   234	  if (Math.abs(a.confidence - b.confidence) >= DISAGREEMENT_CONFIG.DOMINANCE_THRESHOLD) {
   235	    return result(null, "dominant_by_confidence");
   236	  }
   237	  // If only one path names a decisive factor (or both name the same one
   238	  // decisively), the decision is collapsed by that factor — no disagreement.
   239	  if (a.decisiveFactor && !b.decisiveFactor) return result(null, "dominant_by_factor");
   240	  if (b.decisiveFactor && !a.decisiveFactor) return result(null, "dominant_by_factor");
   241	  if (a.decisiveFactor && b.decisiveFactor && a.decisiveFactor === b.decisiveFactor) {
   242	    return result(null, "dominant_by_factor");
   243	  }
   244	
   245	  const decisiveFactor =
   246	    input.decisiveFactor ?? a.decisiveFactor ?? b.decisiveFactor ?? null;
   247	  const clarity = validateResolutionClarity(input.resolution ?? null, decisiveFactor);
   248	  if (!clarity.ok) return result(null, clarity.reason);
   249	
   250	  const draft: DisagreementRecord = {
   251	    pathA: { decision: a.decision.trim(), reasoning: a.reasoning.trim() },
   252	    pathB: { decision: b.decision.trim(), reasoning: b.reasoning.trim() },
   253	    resolution: (input.resolution ?? "").trim(),
   254	    decisiveFactor: decisiveFactor as DisagreementDecisiveFactor,
   255	  };
   256	
   257	  const sanitized = sanitizeDisagreementRecord(draft);
   258	  if (!sanitized) return result(null, "sanitization_stripped_content");
   259	
   260	  // Decision-clarity guard: if a final answer is being published, it must
   261	  // align with one of the two path decisions. Otherwise the disagreement
   262	  // block would be misleading next to the answer.
   263	  if (input.finalAnswer && input.finalAnswer.trim().length > 0) {
   264	    const ans = input.finalAnswer.toLowerCase();
   265	    const matchesA = decisionsOverlap(ans, sanitized.pathA.decision.toLowerCase());
   266	    const matchesB = decisionsOverlap(ans, sanitized.pathB.decision.toLowerCase());
   267	    if (!matchesA && !matchesB) {
   268	      return result(null, "decision_clarity_guard");
   269	    }
   270	  }
   271	
   272	  return result(sanitized, null);
   273	}
   274	
   275	const DECISION_STOP_WORDS = new Set([
   276	  "from", "into", "with", "this", "that", "them", "they", "your", "their",
   277	  "have", "will", "shall", "would", "should", "could", "about", "over",
   278	  "under", "while", "when", "then", "than", "what", "which", "where",
   279	  "been", "being", "does", "doing", "make", "made", "take", "took",
   280	  "give", "gave", "next", "after", "before", "again", "still", "also",
   281	  "very", "just", "much", "more", "less", "same", "other", "some",
   282	]);
   283	
   284	function decisionsOverlap(a: string, b: string): boolean {
   285	  // Loose overlap: at least 2 distinct *content* words from b appear in a
   286	  // as whole words. Stop-words are excluded so generic verbs like "from"
   287	  // don't create false matches.
   288	  const aTokens = new Set(
   289	    a.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean),
   290	  );
   291	  const tokens = b
   292	    .toLowerCase()
   293	    .replace(/[^a-z0-9\s]/g, " ")
   294	    .split(/\s+/)
   295	    .filter((w) => w.length > 3 && !DECISION_STOP_WORDS.has(w));
   296	  if (tokens.length === 0) return true;
   297	  let hits = 0;
   298	  for (const t of new Set(tokens)) {
   299	    if (aTokens.has(t)) hits += 1;
   300	    if (hits >= 2) return true;
   301	  }
   302	  return false;
   303	}
```

---

## 6 — `shared/canonical-types.ts`

**File:** `shared/canonical-types.ts`  
**Total lines:** 435

```
     1	export interface Asset {
     2	  assetId: string;
     3	  createdAt: string;
     4	  protocolVersion: string;
     5	  sourceType: "text" | "image" | "mixed";
     6	  sourceReference: string;
     7	}
     8	
     9	export interface LiteralObservation {
    10	  surfaceLayer: string;
    11	  structuralLayer: string;
    12	  contextualLayer: string;
    13	  compositionalAnalysis: string;
    14	  detailInventory: string;
    15	}
    16	
    17	export interface SymbolicInterpretation {
    18	  ironyAndContradiction: string;
    19	  nostalgiaAndMemory: string;
    20	  identitySubtext: string;
    21	  protestAndDefiance: string;
    22	  metaphoricalContent: string;
    23	  emotionalProjection: string;
    24	  symbolicThesis: string;
    25	  uncertaintyFlags: string[];
    26	}
    27	
    28	export interface CopyVariants {
    29	  variantA: string;
    30	  variantB: string;
    31	  variantC: string;
    32	}
    33	
    34	export interface TitleSuggestions {
    35	  titles: string[];
    36	}
    37	
    38	export interface TagBlocks {
    39	  uwpTags: string[];
    40	  stealthTags: string[];
    41	  wixTags: string[];
    42	  instagramHashtags: string[];
    43	}
    44	
    45	export interface IdentityStatus {
    46	  tier: number;
    47	  confidence: string;
    48	  rationale: string;
    49	  overrideStatus: null;
    50	}
    51	
    52	export interface LegalTier {
    53	  tier: number;
    54	  rationale: string;
    55	  warnings: string[];
    56	  routingFlags: string[];
    57	}
    58	
    59	export interface CanonicalValidationResult {
    60	  passed: boolean;
    61	  errors: string[];
    62	  correctionsApplied: number;
    63	  repassTriggered: boolean;
    64	}
    65	
    66	export interface CanonicalAuditLog {
    67	  timestamp: string;
    68	  assetId: string;
    69	  passesCompleted: number;
    70	  corrections: number;
    71	  hardlocks: number;
    72	  userOverrides: number;
    73	  logicTests: number;
    74	  finalStatus: string;
    75	}
    76	
    77	export interface IsolationCheck {
    78	  contaminationDetected: boolean;
    79	  memoryReferenceUsed: boolean;
    80	  executionIntegrity: boolean;
    81	}
    82	
    83	export interface PsychPhaseSection {
    84	  raw: string;
    85	  summary: string;
    86	  keyFindings: string[];
    87	}
    88	
    89	export interface PsychologicalProfile {
    90	  literalObservation: PsychPhaseSection;
    91	  symbolicParsing: PsychPhaseSection;
    92	  emotionalToneMapping: PsychPhaseSection;
    93	  traumaSignalReconstruction: PsychPhaseSection;
    94	  identityTiering: PsychPhaseSection;
    95	  psychographicResonanceMap: PsychPhaseSection;
    96	  therapeuticReadiness: PsychPhaseSection;
    97	  traumaSequenceUnpacking: PsychPhaseSection;
    98	  relationshipCompatibilityMap: PsychPhaseSection;
    99	  healingGateway: PsychPhaseSection;
   100	}
   101	
   102	export interface OutputBundle {
   103	  sessionId: number;
   104	  generatedAt: string;
   105	  asset: Asset;
   106	  analysisProfile?: "commercial" | "creative" | "analysis" | "psych";
   107	  literalObservation: LiteralObservation;
   108	  symbolicInterpretation: SymbolicInterpretation;
   109	  copyVariants: CopyVariants;
   110	  titleSuggestions: TitleSuggestions;
   111	  tagBlocks: TagBlocks;
   112	  identityStatus: IdentityStatus;
   113	  legalTier: LegalTier;
   114	  psychologicalProfile?: PsychologicalProfile;
   115	  validationResult: CanonicalValidationResult;
   116	  auditLog: CanonicalAuditLog;
   117	  isolationCheck: IsolationCheck;
   118	}
   119	
   120	export type RuntimeLayerType =
   121	  | "phase_output"
   122	  | "audit_log"
   123	  | "repass_directive"
   124	  | "deployment_guidance"
   125	  | "emergent_note";
   126	
   127	export type VisibilityLevel =
   128	  | "user_safe"
   129	  | "admin_only"
   130	  | "founder_only"
   131	  | "internal_runtime";
   132	
   133	export interface RuntimeLayerBlock {
   134	  id: string;
   135	  layer_type: RuntimeLayerType;
   136	  layer_title: string;
   137	  source_phase: string | null;
   138	  source_scope: string;
   139	  generation_reason: string;
   140	  visibility_level: VisibilityLevel;
   141	  content: string;
   142	  locked: boolean;
   143	  timestamp: string;
   144	}
   145	
   146	/**
   147	 * Task #757 — Public synthesis-progress schema.
   148	 * Streams named substeps of the synthesis pass to non-admin users so the
   149	 * "synthesizing" view shows real, sanitized progress instead of a generic
   150	 * placeholder. Step names must be public-safe (no internal layer names).
   151	 */
   152	export interface SynthesisStep {
   153	  /** Stable id, e.g. "primary", "intent_check", "decision_stability" */
   154	  id: string;
   155	  /** Public-safe display name, e.g. "Compiling primary draft" */
   156	  name: string;
   157	  status: "running" | "complete" | "failed";
   158	  /** Optional sanitized summary of the step's work product. Capped to 240 chars. */
   159	  sanitizedSummary?: string;
   160	  /** Optional progress count, e.g. {current: 3, total: 4} for "3 of 4 evaluated". */
   161	  count?: { current: number; total: number };
   162	  startedAt: number;
   163	  completedAt?: number;
   164	}
   165	
   166	export interface RuntimeLayerSummary {
   167	  sessionId: number;
   168	  generatedAt: string;
   169	  counts: Record<RuntimeLayerType, number>;
   170	  blocks: RuntimeLayerBlock[];
   171	}
   172	
   173	// ---------------------------------------------------------------------------
   174	// PublicResponse contract (task #761 scaffolding)
   175	//
   176	// This is the typed shape that public endpoints (session fetch, verify,
   177	// certificate) will eventually return in place of the legacy synthesized
   178	// string + sanitizer-chain output. It is intentionally narrow: it has no
   179	// field that can carry an internal phase name, layer name, or proprietary
   180	// engine term. Generators that produce a PublicResponse are responsible for
   181	// not embedding such terms in their string fields.
   182	//
   183	// The schema, the response generators, and the assembler that wires them
   184	// together ship under a default-off feature flag (see
   185	// server/lib/runtime/feature-flags.ts). Until the flag is flipped on (and
   186	// only after the validation program signs off), the existing sanitizer
   187	// chain remains the source of truth for public output.
   188	// ---------------------------------------------------------------------------
   189	
   190	export type ConfidencePosture =
   191	  | "not_enough_signal"
   192	  | "useful_but_conditional"
   193	  | "strongly_supported";
   194	
   195	export type EvidenceCategory = "verified_data" | "assumptions" | "inferred_patterns";
   196	export type ReversibilityClass = "reversible" | "costly_to_reverse" | "irreversible";
   197	
   198	export interface FalsifiabilityRecord {
   199	  condition: string;
   200	  timeframe: string;
   201	  expectedImpact: string;
   202	}
   203	
   204	export interface PublicResponse {
   205	  answer?: string;
   206	  confidencePosture: ConfidencePosture;
   207	  confidenceReason: string;
   208	  whyImLeaningThisWay?: string[];
   209	  whatWeakensThisAnswer?: string[];
   210	  whatYouMayBeGettingWrong?: string[];
   211	  /**
   212	   * Task #964: Optional "Internal Disagreement" block. Surfaces only when
   213	   * material disagreement exists between two viable conclusions. Renders
   214	   * between `whatYouMayBeGettingWrong` and `whatWouldChangeThisAnswer`.
   215	   */
   216	  disagreement?: DisagreementRecord;
   217	  whatWouldChangeThisAnswer?: string[];
   218	  whatINeedFromYouNext?: string[];
   219	  // ── Task #965: Artifact Intelligence — embedded signals ────────────────
   220	  // Each field below is woven into an existing block (verdict / confidence
   221	  // / action guidance) by the renderer. None introduce a new top-level
   222	  // section. Strings flow through the banned-language sanitizer; arrays
   223	  // and structured records are dropped wholesale if any required member
   224	  // fails its quality gate.
   225	  /** Single decision driver — rendered as a one-line tail of the answer block. */
   226	  decisiveFactor?: string;
   227	  /** Misuse-prevention sentence — appended to the confidence block. */
   228	  scopeBoundary?: string;
   229	  /** Compact list of evidence categories actually present in this run. */
   230	  evidenceBasis?: EvidenceCategory[];
   231	  /** Real-world consequence of acting — rendered as a tail of the answer block. */
   232	  reversibility?: ReversibilityClass;
   233	  /** Structured falsifiability record — only emitted when the quality gate accepts. */
   234	  falsifiability?: FalsifiabilityRecord;
   235	  /**
   236	   * Task #1149: Truth Integrity Arbitration Layer metadata. Attached
   237	   * by the assembler when the gate ran. Carries the locked metadata
   238	   * schema (candidates considered, agreement type, consensus score,
   239	   * coherence score, posture/confidence, dominant + fallback source).
   240	   * The shape mirrors `TruthIntegrityMetadata` in
   241	   * `shared/truth-integrity.ts` — kept loosely typed here so this
   242	   * canonical-types module does not depend on the runtime engine.
   243	   */
   244	  truthIntegrity?: {
   245	    chosenSource: "synth" | "baseline" | "recovery" | "none";
   246	    candidateCount: number;
   247	    consensusScore: number;
   248	    agreementType: "strong" | "partial" | "none";
   249	    coherenceScore: number;
   250	    contradictionCount: number;
   251	    confidenceAdjusted: boolean;
   252	    fallbackUsed: boolean;
   253	    withheld: boolean;
   254	    repairDriftRejected: boolean;
   255	  };
   256	}
   257	
   258	// ---------------------------------------------------------------------------
   259	// Disagreement registry contract (task #964)
   260	//
   261	// The detector emits a DisagreementRecord ONLY when:
   262	//   - two viable candidate conclusions exist with materially different
   263	//     decisions (different actions / different recommendations),
   264	//   - both paths pass validation,
   265	//   - the confidence gap is below the dominance threshold,
   266	//   - no decisive-factor dominance has already collapsed the decision.
   267	//
   268	// The resolution must name the decisive factor in plain decision-consequence
   269	// language. Vague phrasings ("stronger", "more compelling", "better overall",
   270	// "just feels right") are rejected — when the resolution can't be clearly
   271	// explained, the entire block is suppressed and the response downgrades via
   272	// the honest-failure path.
   273	// ---------------------------------------------------------------------------
   274	
   275	export type DisagreementDecisiveFactor =
   276	  | "risk"
   277	  | "timing"
   278	  | "reversibility"
   279	  | "cost"
   280	  | "evidence";
   281	
   282	export interface DisagreementCandidate {
   283	  /** One-sentence statement of the action this path recommends. */
   284	  decision: string;
   285	  /** Short, public-safe rationale for this path. */
   286	  reasoning: string;
   287	  /** 0..1 — the path's own confidence in itself. */
   288	  confidence: number;
   289	  /** Whether this candidate cleared validation. Both must be true to surface. */
   290	  passesValidation: boolean;
   291	  /** Optional: factor that decisively favors this path, if known. */
   292	  decisiveFactor?: DisagreementDecisiveFactor | null;
   293	}
   294	
   295	export interface DisagreementRecord {
   296	  /** First viable path. */
   297	  pathA: { decision: string; reasoning: string };
   298	  /** Second viable path (materially different decision). */
   299	  pathB: { decision: string; reasoning: string };
   300	  /**
   301	   * Plain decision-consequence explanation of which path was chosen and
   302	   * why — must name the decisive factor (risk / timing / reversibility /
   303	   * cost / evidence). Vague language is rejected by the detector.
   304	   */
   305	  resolution: string;
   306	  decisiveFactor: DisagreementDecisiveFactor;
   307	}
   308	
   309	// ---------------------------------------------------------------------------
   310	// InternalAssessment contract (task #772)
   311	//
   312	// Produced by the assessment layer (complexity classifier + answerability
   313	// evaluator + challenge detector) and consumed by the response generators.
   314	// All string fields are public-safe — no internal layer names, raw scores,
   315	// or proprietary engine terms. Numeric/raw scores stay inside the modules
   316	// that compute them; only the band/class and sanitized signals propagate.
   317	// ---------------------------------------------------------------------------
   318	
   319	export type PromptComplexity = "simple" | "moderate" | "heavy";
   320	export type AnswerabilityBand = "low" | "qualified" | "strong";
   321	
   322	export interface InternalAssessment {
   323	  complexity: PromptComplexity;
   324	  answerability: AnswerabilityBand;
   325	  supportSignals: string[];
   326	  weaknessSignals: string[];
   327	  missingInputs: string[];
   328	  challengeFindings: string[];
   329	  blockedConclusion?: string;
   330	  // ── Task #774: shadow-feature public surface fields ───────────────────
   331	  // Each field below is the public-safe summary of an internal capability
   332	  // that was already running silently. The assembler routes them into the
   333	  // appropriate PublicResponse blocks. All strings must already be passed
   334	  // through the public-surface translator (no internal phase names, no
   335	  // module names, no scoring formulas, no proprietary terms).
   336	  /** "Key constraints shaping this answer: …" → whyImLeaningThisWay */
   337	  extractedConstraints?: string[];
   338	  /** "Internal tension I found in your framing: …" → whatWeakensThisAnswer */
   339	  internalTensions?: string[];
   340	  /** "What this conclusion is actually resting on: …" → whyImLeaningThisWay */
   341	  groundingSources?: string[];
   342	  /** "Where the input wasn't enough: …" → whatWouldChangeThisAnswer */
   343	  insufficiencyNotes?: string[];
   344	  /** "What I rejected before settling here: …" → whyImLeaningThisWay (only when it changed the answer). */
   345	  rejectedAlternatives?: string[];
   346	  /** "Why other paths collapse: …" → whatYouMayBeGettingWrong (only when paths actually collapse). */
   347	  inevitabilityNotes?: string[];
   348	  /**
   349	   * Task #964: Top two viable candidate conclusions preserved before the
   350	   * single-conclusion collapse. The disagreement detector inspects this
   351	   * field; absence ≡ no candidates ≡ no disagreement block.
   352	   */
   353	  topTwoCandidates?: DisagreementCandidate[];
   354	  // ── Task #965: Artifact Intelligence — assessment-side carriers ────────
   355	  // Raw signal candidates that downstream generators turn into PublicResponse
   356	  // embedded fields. The evaluator/synthesizer fills these in when the
   357	  // information is available; absent fields simply suppress the corresponding
   358	  // public signal (no defaults, no filler).
   359	  /** Single sentence the synthesizer believes is the decision driver. */
   360	  decisiveFactorCandidate?: string;
   361	  /** Misuse-prevention sentence; only meaningful when boundaryRequired is true. */
   362	  scopeBoundaryCandidate?: string;
   363	  /** Whether scope boundary is required (assumption-dependent / misuse-prone). */
   364	  boundaryRequired?: boolean;
   365	  /** Evidence categories actually present in the run. */
   366	  evidenceCategories?: EvidenceCategory[];
   367	  /** Reversibility derived from the recommended action; null when ambiguous. */
   368	  recommendedActionReversibility?: ReversibilityClass | null;
   369	  /** Candidate falsifiability record before the quality gate runs. */
   370	  falsifiabilityCandidate?: FalsifiabilityRecord;
   371	}
   372	
   373	// ---------------------------------------------------------------------------
   374	// Narration sidebar (task #755)
   375	// ---------------------------------------------------------------------------
   376	
   377	export type NarrationKind =
   378	  | "pre_scan"
   379	  | "self_correction"
   380	  | "inevitability"
   381	  | "constraint_extraction"
   382	  | "evidence_grounding"
   383	  | "phase_skipped"
   384	  | "fallback"
   385	  | "confidence_backing";
   386	
   387	export interface NarrationEntry {
   388	  id: string;
   389	  kind: NarrationKind;
   390	  phase: string | null;
   391	  summary: string;
   392	  detail: string | null;
   393	  timestamp: string;
   394	  // Optional public-facing fields per task #755 spec.
   395	  // `evidence` carries short user-safe excerpts (e.g. citation snippets,
   396	  // dominant constraint name); `count` carries a relevant integer (e.g.
   397	  // number of contradictions resolved, depth-escalation level reached).
   398	  evidence?: string[] | null;
   399	  count?: number | null;
   400	}
   401	
   402	// ── Task #753: Phase Degradation Contract ───────────────────────────────────
   403	//
   404	// Every phase result must carry an explicit degradation marker so that trust
   405	// degradation is a first-class signal that propagates phase → run → certificate
   406	// → UI. A phase that fell back to a default value MUST set used=true with a
   407	// reason and the layer that fell back. Required-enforcement layers force a
   408	// run-level downgrade to "degraded"; optional-enhancement layers are recorded
   409	// for observability but do not block certification by themselves.
   410	
   411	/** Severity controls whether this degradation alone forces a run-level downgrade. */
   412	export type PhaseDegradationSeverity = "required" | "optional";
   413	
   414	/**
   415	 * Canonical per-phase degradation marker. Attached to phase result envelopes
   416	 * AND aggregated on session.adaptiveIntelligence.phaseDegradations[].
   417	 */
   418	export interface PhaseDegradation {
   419	  /** True when the phase fell back to a default / fail-open value. */
   420	  used: boolean;
   421	  /** Short, sanitizable reason (no internal stack traces, no PII). */
   422	  reason: string;
   423	  /**
   424	   * Layer identifier of the subsystem that fell back. Must match one of the
   425	   * canonical identifiers in REQUIRED_ENFORCEMENT_LAYERS or be a free-form
   426	   * optional-enhancement identifier (e.g. "telemetry.event-log").
   427	   */
   428	  layer: string;
   429	  /** Whether this layer's degradation alone blocks certification. */
   430	  severity: PhaseDegradationSeverity;
   431	  /** Phase id this degradation occurred in, if known. */
   432	  phaseId?: string | null;
   433	  /** Unix ms timestamp. */
   434	  timestamp: number;
   435	}
```

---

## 7 — `tests/unit/source-precedence.test.ts`

**File:** `tests/unit/source-precedence.test.ts`  
**Total lines:** 438

```
     1	// ═══════════════════════════════════════════════════════════════════════════
     2	// Regression tests for Task #1140 — source precedence ladder + naked
     3	// estimate repair + marker stripping. Each test asserts the post-fix
     4	// behaviour with a comment naming the corresponding fixture from the
     5	// 2026-04-27 live battery.
     6	// ═══════════════════════════════════════════════════════════════════════════
     7	
     8	import { describe, test, expect } from "vitest";
     9	import { readFileSync } from "fs";
    10	import { join } from "path";
    11	import {
    12	  isCannedNoUsableAnswerEnvelope,
    13	  isSubstantiveSafeBody,
    14	  isConciseFactualBody,
    15	  pickPublicAnswerSource,
    16	  repairCorruption,
    17	  OUTPUT_FILTER_PIPELINE,
    18	  MIN_SUBSTANTIVE_CHARS,
    19	} from "../../shared/source-precedence";
    20	import { sanitizePublicOutput } from "../../shared/sanitize-public-output";
    21	import {
    22	  containsBannedLanguage,
    23	  containsNakedEstimate,
    24	  repairNakedEstimates,
    25	} from "../../server/lib/runtime/output/banned-language-filter";
    26	
    27	const FIXTURE_DIR = join(process.cwd(), "tests/fixtures/live-2026-04-27");
    28	const read = (name: string) => readFileSync(join(FIXTURE_DIR, name), "utf-8");
    29	
    30	const repairNaked = (s: string) => repairNakedEstimates(s).text;
    31	const validatorOpts = {
    32	  bannedLanguagePredicate: containsBannedLanguage,
    33	  nakedEstimateRepair: repairNaked,
    34	  nakedEstimatePredicate: containsNakedEstimate,
    35	};
    36	
    37	// ─── #1: canned envelope detection ────────────────────────────────────────
    38	
    39	describe("isCannedNoUsableAnswerEnvelope (Task #1140)", () => {
    40	  test("matches the verbatim 12939 synth body (Q03 quit_my_job)", () => {
    41	    const synth = read("session-12939-Q03_quit_my_job.synth.txt");
    42	    expect(isCannedNoUsableAnswerEnvelope(synth)).toBe(true);
    43	  });
    44	
    45	  test("matches a whitespace-collapsed variant", () => {
    46	    const collapsed =
    47	      "I can't release a reliable answer for this. " +
    48	      "Why: the run did not produce a usable answer body. " +
    49	      "What would be needed: a successful re-run, or additional context that lets the analysis ground its answer.";
    50	    expect(isCannedNoUsableAnswerEnvelope(collapsed)).toBe(true);
    51	  });
    52	
    53	  test("does NOT match real prose that merely mentions inability", () => {
    54	    const prose = "The candidate said they can't release the date until Friday. The team is still waiting.";
    55	    expect(isCannedNoUsableAnswerEnvelope(prose)).toBe(false);
    56	  });
    57	
    58	  test("rejects null / empty input", () => {
    59	    expect(isCannedNoUsableAnswerEnvelope(null)).toBe(false);
    60	    expect(isCannedNoUsableAnswerEnvelope("")).toBe(false);
    61	    expect(isCannedNoUsableAnswerEnvelope(undefined)).toBe(false);
    62	  });
    63	
    64	  test("rejects a baseline body that doesn't lead with the canned phrase", () => {
    65	    const baseline = read("session-12939-Q03_quit_my_job.standard.txt");
    66	    expect(isCannedNoUsableAnswerEnvelope(baseline)).toBe(false);
    67	  });
    68	});
    69	
    70	// ─── #2: substantive-safe body validator ──────────────────────────────────
    71	
    72	describe("isSubstantiveSafeBody (Task #1140)", () => {
    73	  test("rejects 12939 synth (canned envelope) with reason canned_no_usable_answer", () => {
    74	    const synth = read("session-12939-Q03_quit_my_job.synth.txt");
    75	    const r = isSubstantiveSafeBody(synth, validatorOpts);
    76	    expect(r.ok).toBe(false);
    77	    expect(r.reason).toBe("canned_no_usable_answer");
    78	  });
    79	
    80	  test("accepts 12939 standardOutput body", () => {
    81	    const baseline = read("session-12939-Q03_quit_my_job.standard.txt");
    82	    const r = isSubstantiveSafeBody(baseline, validatorOpts);
    83	    expect(r.ok).toBe(true);
    84	    expect(r.body.length).toBeGreaterThanOrEqual(MIN_SUBSTANTIVE_CHARS);
    85	  });
    86	
    87	  test("accepts 12937 capital_of_france synth (concise factual exemption)", () => {
    88	    const synth = read("session-12937-Q01_capital_of_france.synth.txt");
    89	    const r = isSubstantiveSafeBody(synth, validatorOpts);
    90	    expect(r.ok).toBe(true);
    91	  });
    92	
    93	  test("accepts 12948 self_sabotage synth (the 50% gets repaired in place)", () => {
    94	    const synth = read("session-12948-Q07_self_sabotage.synth.txt");
    95	    const r = isSubstantiveSafeBody(synth, validatorOpts);
    96	    expect(r.ok).toBe(true);
    97	    // The repaired body must carry the labeled estimate, not a naked one.
    98	    expect(/inferred estimate:\s*50\s?%/i.test(r.body)).toBe(true);
    99	    expect(containsNakedEstimate(r.body)).toBeNull();
   100	  });
   101	
   102	  test("accepts 12954 market_entry synth (DEPTH_PREVIEW markers stripped)", () => {
   103	    const synth = read("session-12954-Q12_market_entry.synth.txt");
   104	    const r = isSubstantiveSafeBody(synth, validatorOpts);
   105	    expect(r.ok).toBe(true);
   106	    expect(r.body).not.toMatch(/<!--\s*\/?DEPTH_PREVIEW\s*-->/);
   107	  });
   108	
   109	  test("rejects an empty / whitespace-only body", () => {
   110	    expect(isSubstantiveSafeBody("", validatorOpts).reason).toBe("empty_after_sanitization");
   111	    expect(isSubstantiveSafeBody("   \n\n  ", validatorOpts).reason).toBe("empty_after_sanitization");
   112	  });
   113	
   114	  test("rejects a too-short non-factual fragment", () => {
   115	    const fragment = "this is just a header";
   116	    const r = isSubstantiveSafeBody(fragment, validatorOpts);
   117	    expect(r.ok).toBe(false);
   118	    expect(r.reason).toBe("too_short_for_substantive");
   119	  });
   120	});
   121	
   122	// ─── #3: concise factual exemption ────────────────────────────────────────
   123	
   124	describe("isConciseFactualBody (Task #1140)", () => {
   125	  test("accepts a single clean factual sentence", () => {
   126	    expect(isConciseFactualBody("Paris is the capital of France.")).toBe(true);
   127	  });
   128	  test("accepts two short sentences without paragraph breaks", () => {
   129	    expect(isConciseFactualBody("There are seven continents. Antarctica is uninhabited year-round.")).toBe(true);
   130	  });
   131	  test("rejects unterminated fragment", () => {
   132	    expect(isConciseFactualBody("Paris is the capital of France")).toBe(false);
   133	  });
   134	  test("rejects multi-paragraph body (use substantive path instead)", () => {
   135	    expect(isConciseFactualBody("Paris is the capital of France.\n\nIt is in Europe.")).toBe(false);
   136	  });
   137	  test("rejects a single all-caps header line", () => {
   138	    expect(isConciseFactualBody("HEADER LINE.")).toBe(false);
   139	  });
   140	});
   141	
   142	// ─── #4: naked-estimate repair (banned-language-filter) ───────────────────
   143	
   144	describe("repairNakedEstimates (Task #1140)", () => {
   145	  test("rewrites a bare percentage", () => {
   146	    const r = repairNakedEstimates("Reduce incidents by 50% within 3 months.");
   147	    expect(r.repaired).toBe(true);
   148	    expect(r.text).toContain("inferred estimate: 50%");
   149	    expect(containsNakedEstimate(r.text)).toBeNull();
   150	  });
   151	
   152	  test("leaves an already-labeled estimate untouched", () => {
   153	    const before = "Evidenced: cohort outcomes show a 70% success rate.";
   154	    const r = repairNakedEstimates(before);
   155	    expect(r.repaired).toBe(false);
   156	    expect(r.text).toBe(before);
   157	  });
   158	
   159	  test("is idempotent", () => {
   160	    const once = repairNakedEstimates("Reduce by 50%.").text;
   161	    const twice = repairNakedEstimates(once).text;
   162	    expect(twice).toBe(once);
   163	  });
   164	
   165	  test("rewrites naked odds-style", () => {
   166	    const r = repairNakedEstimates("This succeeds 1 in 4 times in our cohort.");
   167	    expect(r.repaired).toBe(true);
   168	    expect(r.text).toContain("inferred estimate: 1 in 4");
   169	  });
   170	
   171	  test("flags an unrepairable verb-style estimate via the leftover signal", () => {
   172	    const r = repairNakedEstimates("This is highly likely.");
   173	    expect(r.repaired).toBe(false);
   174	    expect(r.unrepairableNakedRemains).toBe(true);
   175	  });
   176	});
   177	
   178	// ─── #5: marker stripping (sanitize broadening) ───────────────────────────
   179	
   180	describe("sanitizePublicOutput marker broadening (Task #1140)", () => {
   181	  test("strips paired DEPTH_PREVIEW markers and preserves inner content", () => {
   182	    const dirty = "<!-- DEPTH_PREVIEW -->Inner bullets here<!-- /DEPTH_PREVIEW -->";
   183	    expect(sanitizePublicOutput(dirty)).toBe("Inner bullets here");
   184	  });
   185	
   186	  test("strips a future SCREAMING_SNAKE marker", () => {
   187	    expect(sanitizePublicOutput("<!-- FOO_BAR -->x<!-- /FOO_BAR -->")).toBe("x");
   188	  });
   189	
   190	  test("preserves lowercase HTML comments (user prose, not internal markers)", () => {
   191	    const userComment = "Text before <!-- a normal user comment --> text after";
   192	    const result = sanitizePublicOutput(userComment);
   193	    expect(result).toContain("a normal user comment");
   194	  });
   195	
   196	  test("strips DEPTH_PREVIEW from the live 12954 synth fixture", () => {
   197	    const synth = read("session-12954-Q12_market_entry.synth.txt");
   198	    expect(synth).toMatch(/<!--\s*DEPTH_PREVIEW\s*-->/); // baseline assertion
   199	    expect(sanitizePublicOutput(synth)).not.toMatch(/<!--\s*\/?DEPTH_PREVIEW\s*-->/);
   200	  });
   201	});
   202	
   203	// ─── #6: source-selection ladder integration ─────────────────────────────
   204	
   205	describe("pickPublicAnswerSource ladder (Task #1140)", () => {
   206	  test("12939 (Q03 quit_my_job): synth canned → falls through to baseline", () => {
   207	    const synth = read("session-12939-Q03_quit_my_job.synth.txt");
   208	    const baseline = read("session-12939-Q03_quit_my_job.standard.txt");
   209	    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
   210	    expect(sel.source).toBe("standard_output");
   211	    expect(sel.body.length).toBeGreaterThanOrEqual(MIN_SUBSTANTIVE_CHARS);
   212	    expect(sel.diagnostics.synth.reason).toBe("canned_no_usable_answer");
   213	  });
   214	
   215	  test("12937 (Q01 capital_of_france): synth wins under concise-factual exemption", () => {
   216	    const synth = read("session-12937-Q01_capital_of_france.synth.txt");
   217	    const baseline = read("session-12937-Q01_capital_of_france.standard.txt");
   218	    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
   219	    expect(sel.source).toBe("synthesized_output");
   220	  });
   221	
   222	  test("12948 (Q07 self_sabotage): synth wins after naked 50% repair", () => {
   223	    const synth = read("session-12948-Q07_self_sabotage.synth.txt");
   224	    const baseline = read("session-12948-Q07_self_sabotage.standard.txt");
   225	    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
   226	    expect(sel.source).toBe("synthesized_output");
   227	    expect(sel.body).toContain("inferred estimate: 50%");
   228	    expect(containsNakedEstimate(sel.body)).toBeNull();
   229	  });
   230	
   231	  test("12954 (Q12 market_entry): synth wins after DEPTH_PREVIEW markers stripped", () => {
   232	    const synth = read("session-12954-Q12_market_entry.synth.txt");
   233	    const baseline = read("session-12954-Q12_market_entry.standard.txt");
   234	    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
   235	    expect(sel.source).toBe("synthesized_output");
   236	    expect(sel.body).not.toMatch(/<!--\s*\/?DEPTH_PREVIEW\s*-->/);
   237	  });
   238	
   239	  test("when both synth and baseline are unsuitable AND no advisory recovery, source=none", () => {
   240	    const sel = pickPublicAnswerSource({
   241	      synth: "I can't release a reliable answer for this. Why: the run did not produce a usable answer body",
   242	      baseline: "",
   243	      validatorOptions: validatorOpts,
   244	    });
   245	    expect(sel.source).toBe("none");
   246	  });
   247	
   248	  test("falls through to advisory_recovery when synth + baseline both unsuitable", () => {
   249	    const longBody = "A".repeat(MIN_SUBSTANTIVE_CHARS) + ". That ends the body.";
   250	    const sel = pickPublicAnswerSource({
   251	      synth: "",
   252	      baseline: "",
   253	      advisoryRecovery: longBody,
   254	      validatorOptions: validatorOpts,
   255	    });
   256	    expect(sel.source).toBe("advisory_recovery");
   257	    expect(sel.body.length).toBeGreaterThanOrEqual(MIN_SUBSTANTIVE_CHARS);
   258	  });
   259	});
   260	
   261	// Code-review fix tests for Task #1140 — added in response to architect
   262	// findings on the second review pass.
   263	describe("isSubstantiveSafeBody — unrepairable naked-estimate gating (code-review fix)", () => {
   264	  test("rejects a body whose only naked estimate is a verb form (highly likely)", () => {
   265	    const body = "The conclusion is highly likely to hold under common conditions and is consistent with the evidence base reviewed across the supporting analyses for this question. ".repeat(3);
   266	    const r = isSubstantiveSafeBody(body, validatorOpts);
   267	    expect(r.ok).toBe(false);
   268	    expect(r.reason).toBe("unrepaired_naked_estimate");
   269	  });
   270	
   271	  test("ladder advances to baseline when synth has only an unrepairable verb estimate", () => {
   272	    const synth = "The conclusion is highly likely to hold across all the conditions reviewed in this analysis section without further qualification or caveats embedded in the supporting paragraphs above. ".repeat(3);
   273	    const baseline = "The capital of France is Paris. This is a long-form factual answer that easily clears the substantive length gate without any naked estimates appearing anywhere in the body of the response. ".repeat(3);
   274	    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
   275	    expect(sel.source).toBe("standard_output");
   276	    expect(sel.diagnostics.synth.reason).toBe("unrepaired_naked_estimate");
   277	  });
   278	
   279	  test("body with a labeled `inferred ... highly likely` survives the gate", () => {
   280	    const body = "The conclusion is, as an inferred estimate, highly likely to hold across all the conditions reviewed in this analysis section without further qualification or caveats embedded above. ".repeat(3);
   281	    const r = isSubstantiveSafeBody(body, validatorOpts);
   282	    expect(r.ok).toBe(true);
   283	    expect(r.reason).toBeNull();
   284	  });
   285	});
   286	
   287	// Hard-acceptance: explicit 7-stage filter pipeline. Task #1140
   288	// established the original 6-stage contract; Task #1149 (Truth
   289	// Integrity Arbitration Layer) split the legacy single-step
   290	// `source_selection` into two locked stages so the truth-integrity
   291	// gate cannot be bypassed:
   292	//   1. strip_markers                  — sanitizePublicOutput
   293	//   2. repair_corruption              — repairCorruption
   294	//   3. repair_naked_estimates         — repairNakedEstimates
   295	//   4. banned_language_check          — containsBannedLanguage
   296	//   5. source_candidate_collection    — collectCandidateSources
   297	//   6. truth_integrity_gate           — truthIntegrityGate
   298	//   7. serialize                      — assembler `finalizeResponse`
   299	// Any other order regresses the failure modes the live battery hit.
   300	describe("public-response 7-stage filter pipeline (Task #1140 + Task #1149 hard-acceptance)", () => {
   301	  test("OUTPUT_FILTER_PIPELINE constant is the exact contracted sequence", () => {
   302	    expect(OUTPUT_FILTER_PIPELINE).toEqual([
   303	      "strip_markers",
   304	      "repair_corruption",
   305	      "repair_naked_estimates",
   306	      "banned_language_check",
   307	      "source_candidate_collection",
   308	      "truth_integrity_gate",
   309	      "serialize",
   310	    ]);
   311	  });
   312	
   313	  test("stage 1 (strip_markers) and stage 2 (repair_corruption) compose: both effects survive", () => {
   314	    // A body with both a SCREAMING_SNAKE marker and a separate
   315	    // control char must come out clean of both after stages 1+2.
   316	    const raw = "intro <!-- DEPTH_PREVIEW --> body\u0007 with control";
   317	    const stage1 = sanitizePublicOutput(raw);
   318	    expect(stage1).not.toMatch(/DEPTH_PREVIEW/);
   319	    expect(stage1).toMatch(/[\u0007]/);
   320	    const stage2 = repairCorruption(stage1);
   321	    expect(stage2).not.toMatch(/DEPTH_PREVIEW/);
   322	    expect(stage2).not.toMatch(/[\u0007]/);
   323	  });
   324	
   325	  test("stage 2 (repair_corruption) strips control chars + U+FFFD + orphan opener", () => {
   326	    const dirty = "Hello\u0000World\uFFFD\r\nNext line\n\n\n\nOver-padded.\n<!-- never closed";
   327	    const repaired = repairCorruption(dirty);
   328	    expect(repaired).not.toMatch(/[\u0000\uFFFD]/);
   329	    expect(repaired).not.toMatch(/\r/);
   330	    expect(repaired).not.toMatch(/\n{3,}/);
   331	    expect(repaired).not.toMatch(/<!--/);
   332	  });
   333	
   334	  test("stage 2 is idempotent (repair-of-repair === repair)", () => {
   335	    const raw = "Hello\u0000World\uFFFD\r\nNext line\n\n\n\nOver.\n<!-- never closed";
   336	    const once = repairCorruption(raw);
   337	    const twice = repairCorruption(once);
   338	    expect(twice).toBe(once);
   339	  });
   340	
   341	  test("stage 2 runs before stage 3 (control-char cannot leak into a labeled rewrite)", () => {
   342	    // A pre-corruption naked estimate would survive the repair step
   343	    // verbatim. Once corruption-repair runs, the same body is
   344	    // rewritten to a labeled form by stage 3.
   345	    const raw = "Cohort\u0000 accuracy is 30% across the validated population. ".repeat(6);
   346	    const stage2 = repairCorruption(sanitizePublicOutput(raw));
   347	    expect(stage2).not.toMatch(/[\u0000]/);
   348	    const repaired = repairNakedEstimates(stage2).text;
   349	    expect(repaired).toMatch(/inferred estimate:\s*30%/i);
   350	    expect(repaired).not.toMatch(/[\u0000]/);
   351	  });
   352	
   353	  test("isSubstantiveSafeBody applies stage 1 → stage 2 → stage 3 → stage 4 in order", () => {
   354	    // Body has: SCREAMING_SNAKE marker (stage 1 strips), control char
   355	    // (stage 2 strips), naked 30% (stage 3 rewrites). After all three
   356	    // run the banned-language gate (stage 4) must accept the body.
   357	    const raw = "<!-- BLOCK_X -->\u0007Cohort accuracy is 30% across the validated population. ".repeat(6);
   358	    const r = isSubstantiveSafeBody(raw, validatorOpts);
   359	    expect(r.ok).toBe(true);
   360	    expect(r.body).not.toMatch(/BLOCK_X/);
   361	    expect(r.body).not.toMatch(/[\u0007]/);
   362	    expect(r.body).toMatch(/inferred estimate:\s*30%/i);
   363	  });
   364	
   365	  test("sanitize runs before repair (markers don't leak into a labeled rewrite)", () => {
   366	    const raw = "Cohort accuracy is 30% across the validated population. <!-- DEPTH_PREVIEW --> internal note <!-- /DEPTH_PREVIEW --> The estimate is grounded in the underlying observed data.";
   367	    const sanitized = sanitizePublicOutput(raw);
   368	    expect(sanitized).not.toMatch(/DEPTH_PREVIEW/);
   369	    const repaired = repairNakedEstimates(sanitized).text;
   370	    expect(repaired).toMatch(/inferred estimate:\s*30%/i);
   371	    expect(repaired).not.toMatch(/DEPTH_PREVIEW/);
   372	  });
   373	
   374	  test("repair runs before naked-estimate gate (labeled rewrite passes the predicate)", () => {
   375	    const raw = "Cohort accuracy is 30% across the validated population. ".repeat(6);
   376	    const repaired = repairNakedEstimates(raw).text;
   377	    expect(containsNakedEstimate(repaired)).toBeNull();
   378	    const r = isSubstantiveSafeBody(repaired, validatorOpts);
   379	    expect(r.ok).toBe(true);
   380	  });
   381	
   382	  test("repair runs before banned-language gate (negation lead-in survives)", () => {
   383	    const raw = "The results aren't guaranteed under sparse-evidence regimes, and the conclusion is supported by the underlying analyses reviewed for this question. ".repeat(3);
   384	    expect(containsBannedLanguage(raw)).toBeNull();
   385	    const r = isSubstantiveSafeBody(raw, validatorOpts);
   386	    expect(r.ok).toBe(true);
   387	  });
   388	
   389	  test("naked-estimate gate runs after repair, not before (raw 30% wouldn't pass on its own)", () => {
   390	    const naked = "Cohort accuracy is 30% across the validated population. ".repeat(6);
   391	    const optsNoRepair = {
   392	      bannedLanguagePredicate: containsBannedLanguage,
   393	      nakedEstimateRepair: (s: string) => s,
   394	      nakedEstimatePredicate: containsNakedEstimate,
   395	    };
   396	    const r = isSubstantiveSafeBody(naked, optsNoRepair);
   397	    expect(r.ok).toBe(false);
   398	    expect(r.reason).toBe("unrepaired_naked_estimate");
   399	  });
   400	});
   401	
   402	// Hard-acceptance: null-metadata normalization. The public-response
   403	// path must not crash and must not over-promise when canonical state
   404	// metadata is null / missing on a session row.
   405	describe("public-response null-metadata normalization (Task #1140 hard-acceptance)", () => {
   406	  test("null body returns empty_after_sanitization (no crash)", () => {
   407	    const r = isSubstantiveSafeBody(null as unknown as string, validatorOpts);
   408	    expect(r.ok).toBe(false);
   409	    expect(r.reason).toBe("empty_after_sanitization");
   410	  });
   411	
   412	  test("undefined body returns empty_after_sanitization (no crash)", () => {
   413	    const r = isSubstantiveSafeBody(undefined as unknown as string, validatorOpts);
   414	    expect(r.ok).toBe(false);
   415	    expect(r.reason).toBe("empty_after_sanitization");
   416	  });
   417	
   418	  test("ladder picks none when all sources are null/empty (no synthetic body)", () => {
   419	    const sel = pickPublicAnswerSource({
   420	      synth: null as unknown as string,
   421	      baseline: null as unknown as string,
   422	      advisoryRecovery: null as unknown as string,
   423	      validatorOptions: validatorOpts,
   424	    });
   425	    expect(sel.source).toBe("none");
   426	  });
   427	
   428	  test("ladder picks baseline when synth is null and baseline substantive (no posture inflation)", () => {
   429	    const baseline = "The capital of France is Paris. This is a long-form factual answer that easily clears the substantive length gate without any naked estimates anywhere in the body. ".repeat(3);
   430	    const sel = pickPublicAnswerSource({
   431	      synth: null as unknown as string,
   432	      baseline,
   433	      validatorOptions: validatorOpts,
   434	    });
   435	    expect(sel.source).toBe("standard_output");
   436	    expect(sel.diagnostics.synth.reason).toBe("empty_after_sanitization");
   437	  });
   438	});
```

---

## 8 — `tests/unit/public-response-assembler.test.ts`

**File:** `tests/unit/public-response-assembler.test.ts`  
**Total lines:** 355

```
     1	/**
     2	 * Unit tests for the public response assembler + generators (task #773).
     3	 *
     4	 * Covers:
     5	 *  - selectResponseMode banding
     6	 *  - each generator's shape
     7	 *  - banned-language filter (rejects forbidden phrases + internal tokens)
     8	 *  - estimation-label enforcement (rejects naked percentages / odds)
     9	 *  - feature-flag gating of assemblePublicResponse
    10	 *  - benchmark corpus alignment for the recommended bands
    11	 */
    12	
    13	import { describe, test, expect, beforeEach, afterEach } from "vitest";
    14	import { readFileSync } from "fs";
    15	import { join } from "path";
    16	import type { InternalAssessment, PublicResponse } from "@shared/canonical-types";
    17	import {
    18	  assemblePublicResponse,
    19	  assemblePublicResponseUnflagged,
    20	  selectResponseMode,
    21	  applyContentFilters,
    22	  __resetGeneratorsForTests,
    23	} from "../../server/lib/runtime/output/public-response-assembler";
    24	import { generateHonestFailureResponse } from "../../server/lib/runtime/output/honest-failure-generator";
    25	import { generateQualifiedAnswerResponse } from "../../server/lib/runtime/output/qualified-answer-generator";
    26	import { generateStrongAnswerResponse } from "../../server/lib/runtime/output/strong-answer-generator";
    27	import {
    28	  containsBannedLanguage,
    29	  containsNakedEstimate,
    30	} from "../../server/lib/runtime/output/banned-language-filter";
    31	import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";
    32	
    33	function baseAssessment(overrides: Partial<InternalAssessment> = {}): InternalAssessment {
    34	  return {
    35	    complexity: "moderate",
    36	    answerability: "qualified",
    37	    supportSignals: ["Evidence base is partially grounded"],
    38	    weaknessSignals: ["Minor tension in supporting signals"],
    39	    missingInputs: ["current cash on hand"],
    40	    challengeFindings: [],
    41	    ...overrides,
    42	  };
    43	}
    44	
    45	describe("selectResponseMode", () => {
    46	  test("low → honest_failure", () => {
    47	    expect(selectResponseMode(baseAssessment({ answerability: "low" }))).toBe("honest_failure");
    48	  });
    49	  test("qualified → qualified", () => {
    50	    expect(selectResponseMode(baseAssessment({ answerability: "qualified" }))).toBe("qualified");
    51	  });
    52	  test("strong → strong", () => {
    53	    expect(selectResponseMode(baseAssessment({ answerability: "strong" }))).toBe("strong");
    54	  });
    55	});
    56	
    57	describe("honest-failure generator", () => {
    58	  test("omits answer; carries blocked reason", () => {
    59	    const r = generateHonestFailureResponse(
    60	      baseAssessment({
    61	        answerability: "low",
    62	        blockedConclusion: "Direct contradiction prevents a single conclusion",
    63	      }),
    64	      "ignored synthesis text",
    65	    );
    66	    expect(r.answer).toBeUndefined();
    67	    expect(r.confidencePosture).toBe("not_enough_signal");
    68	    expect(r.confidenceReason.length).toBeGreaterThan(10);
    69	    expect(r.whatINeedFromYouNext?.length ?? 0).toBeGreaterThanOrEqual(1);
    70	  });
    71	
    72	  test("with no missing inputs and no findings, still publishes a reason", () => {
    73	    const r = generateHonestFailureResponse(
    74	      baseAssessment({
    75	        answerability: "low",
    76	        missingInputs: [],
    77	        challengeFindings: [],
    78	        weaknessSignals: ["Evidence base is thin"],
    79	      }),
    80	      null,
    81	    );
    82	    expect(r.answer).toBeUndefined();
    83	    expect(r.confidenceReason).toBeTruthy();
    84	  });
    85	});
    86	
    87	describe("qualified generator", () => {
    88	  test("includes answer + support + weakness + asks", () => {
    89	    const r = generateQualifiedAnswerResponse(
    90	      baseAssessment({ missingInputs: ["cash on hand", "burn rate"] }),
    91	      "Negotiate first; walking is the wrong default move.",
    92	    );
    93	    expect(r.answer).toBeTruthy();
    94	    expect(r.confidencePosture).toBe("useful_but_conditional");
    95	    expect(r.whyImLeaningThisWay?.length ?? 0).toBeGreaterThan(0);
    96	    expect(r.whatWeakensThisAnswer?.length ?? 0).toBeGreaterThan(0);
    97	    expect(r.whatINeedFromYouNext?.length ?? 0).toBeGreaterThan(0);
    98	  });
    99	});
   100	
   101	describe("strong generator", () => {
   102	  test("publishes answer and always carries whatWouldChangeThisAnswer", () => {
   103	    const r = generateStrongAnswerResponse(
   104	      baseAssessment({
   105	        answerability: "strong",
   106	        weaknessSignals: [],
   107	        missingInputs: [],
   108	      }),
   109	      "Apply timeouts, circuit breakers, bulkheads, and async boundaries in that order.",
   110	    );
   111	    expect(r.confidencePosture).toBe("strongly_supported");
   112	    expect(r.answer).toBeTruthy();
   113	    expect(r.whatWouldChangeThisAnswer?.length ?? 0).toBeGreaterThan(0);
   114	  });
   115	});
   116	
   117	describe("banned-language filter", () => {
   118	  const banned = [
   119	    "This is a certified truth about the system.",
   120	    "Our model is flawless under load.",
   121	    "Performance is guaranteed.",
   122	    "The result is fully certain.",
   123	    "It will be 100% certain in production.",
   124	  ];
   125	  for (const s of banned) {
   126	    test(`rejects: ${s.slice(0, 30)}`, () => {
   127	      expect(containsBannedLanguage(s)).not.toBeNull();
   128	    });
   129	  }
   130	
   131	  test("rejects internal phase token", () => {
   132	    expect(containsBannedLanguage("During phase_15 we revisit the structure.")).not.toBeNull();
   133	  });
   134	
   135	  test("rejects internal layer/engine token", () => {
   136	    expect(containsBannedLanguage("ECPE flagged this run as inconsistent.")).not.toBeNull();
   137	  });
   138	
   139	  test("accepts clean prose", () => {
   140	    expect(containsBannedLanguage("There's enough signal for a useful directional answer.")).toBeNull();
   141	  });
   142	});
   143	
   144	describe("estimation-label enforcement", () => {
   145	  test("rejects naked percentage", () => {
   146	    expect(containsNakedEstimate("There's a 70% chance this works.")).not.toBeNull();
   147	  });
   148	  test("rejects naked odds-style", () => {
   149	    expect(containsNakedEstimate("This succeeds 1 in 4 times in our cohort.")).not.toBeNull();
   150	  });
   151	  test("accepts labeled percentage (evidenced)", () => {
   152	    expect(
   153	      containsNakedEstimate("Evidenced: cohort outcomes show a 70% success rate."),
   154	    ).toBeNull();
   155	  });
   156	  test("accepts labeled percentage (inferred)", () => {
   157	    expect(
   158	      containsNakedEstimate("Inferred from comparable transactions: roughly 4x to 6x revenue."),
   159	    ).toBeNull();
   160	  });
   161	  test("accepts labeled scenario-based estimate", () => {
   162	    expect(
   163	      containsNakedEstimate("Scenario-based: a 40% drop in retention would push this over."),
   164	    ).toBeNull();
   165	  });
   166	});
   167	
   168	describe("applyContentFilters collapse rule", () => {
   169	  test("strips banned language from the answer field", () => {
   170	    const draft: PublicResponse = {
   171	      confidencePosture: "useful_but_conditional",
   172	      confidenceReason: "There's enough signal for a directional answer.",
   173	      answer: "We can guarantee this will work.",
   174	      whyImLeaningThisWay: ["Evidence base is partially grounded"],
   175	    };
   176	    const { response, collapsed } = applyContentFilters(draft);
   177	    expect(collapsed).toBe(true);
   178	    expect(response.answer).toBeUndefined();
   179	    expect(response.confidencePosture).toBe("not_enough_signal");
   180	  });
   181	
   182	  test("drops the offending element from an array but keeps the rest", () => {
   183	    const draft: PublicResponse = {
   184	      confidencePosture: "useful_but_conditional",
   185	      confidenceReason: "There's enough signal.",
   186	      whyImLeaningThisWay: [
   187	        "Evidence base is partially grounded",
   188	        "This is a flawless argument.",
   189	      ],
   190	    };
   191	    const { response, collapsed } = applyContentFilters(draft);
   192	    expect(collapsed).toBe(false);
   193	    expect(response.whyImLeaningThisWay?.length).toBe(1);
   194	  });
   195	});
   196	
   197	describe("assemblePublicResponse — feature flag gating", () => {
   198	  beforeEach(() => {
   199	    delete process.env.PUBLIC_RESPONSE_V2;
   200	    __resetFeatureFlagCacheForTests();
   201	    __resetGeneratorsForTests();
   202	  });
   203	  afterEach(() => {
   204	    delete process.env.PUBLIC_RESPONSE_V2;
   205	    __resetFeatureFlagCacheForTests();
   206	  });
   207	
   208	  test("returns null when the flag is forced OFF", () => {
   209	    // Default flipped to ON in task #776 — verify the explicit OFF override
   210	    // (env=0) still gates the new path, so operators can roll back.
   211	    process.env.PUBLIC_RESPONSE_V2 = "0";
   212	    __resetFeatureFlagCacheForTests();
   213	    const r = assemblePublicResponse(baseAssessment(), "answer text");
   214	    expect(r).toBeNull();
   215	  });
   216	
   217	  test("returns a PublicResponse when the flag is ON (default)", () => {
   218	    // No env override — default is ON post-#776.
   219	    __resetFeatureFlagCacheForTests();
   220	    const r = assemblePublicResponse(baseAssessment(), "answer text");
   221	    expect(r).not.toBeNull();
   222	    expect(r!.confidencePosture).toBe("useful_but_conditional");
   223	  });
   224	
   225	  test("returns a PublicResponse when the flag is explicitly ON", () => {
   226	    process.env.PUBLIC_RESPONSE_V2 = "1";
   227	    __resetFeatureFlagCacheForTests();
   228	    const r = assemblePublicResponse(baseAssessment(), "answer text");
   229	    expect(r).not.toBeNull();
   230	    expect(r!.confidencePosture).toBe("useful_but_conditional");
   231	  });
   232	});
   233	
   234	describe("assembler — disagreement attachment (task #964)", () => {
   235	  const candidates = [
   236	    {
   237	      decision: "Renegotiate scope within three days.",
   238	      reasoning: "Preserves optionality; failure mode is bounded.",
   239	      confidence: 0.62,
   240	      passesValidation: true,
   241	    },
   242	    {
   243	      decision: "Walk away from the engagement now.",
   244	      reasoning: "Frees the team to pursue replacement revenue.",
   245	      confidence: 0.55,
   246	      passesValidation: true,
   247	    },
   248	  ];
   249	  const resolution =
   250	    "Choose Path A because reversibility favors it: Path B cannot be undone once the client is told. Reversibility is the decisive factor.";
   251	
   252	  test("attaches a sanitized disagreement record when criteria are met", () => {
   253	    const r = assemblePublicResponseUnflagged(
   254	      baseAssessment({ answerability: "qualified", topTwoCandidates: candidates }),
   255	      "Renegotiate scope within three days, then revisit if the client refuses.",
   256	      { disagreementResolution: { resolution, decisiveFactor: "reversibility" } },
   257	    );
   258	    expect(r.disagreement).toBeDefined();
   259	    expect(r.disagreement!.decisiveFactor).toBe("reversibility");
   260	    expect(r.disagreement!.pathA.decision).toMatch(/Renegotiate/);
   261	  });
   262	
   263	  test("does NOT attach when no candidates are present (rare-signal rule)", () => {
   264	    const r = assemblePublicResponseUnflagged(
   265	      baseAssessment({ answerability: "qualified" }),
   266	      "Renegotiate scope within three days, then revisit.",
   267	    );
   268	    expect(r.disagreement).toBeUndefined();
   269	  });
   270	
   271	  test("does NOT attach when the answer was suppressed (collapsed to honest_failure)", () => {
   272	    const r = assemblePublicResponseUnflagged(
   273	      baseAssessment({ answerability: "low", topTwoCandidates: candidates }),
   274	      "anything",
   275	      { disagreementResolution: { resolution, decisiveFactor: "reversibility" } },
   276	    );
   277	    // honest_failure has no answer — disagreement must not surface.
   278	    expect(r.answer).toBeUndefined();
   279	    expect(r.disagreement).toBeUndefined();
   280	  });
   281	
   282	  test("suppresses the block (no partial render) when sanitization would strip content", () => {
   283	    const r = assemblePublicResponseUnflagged(
   284	      baseAssessment({
   285	        answerability: "qualified",
   286	        topTwoCandidates: [
   287	          { ...candidates[0], reasoning: "Performance is guaranteed for reversibility on this path." },
   288	          candidates[1],
   289	        ],
   290	      }),
   291	      "Renegotiate scope within three days.",
   292	      { disagreementResolution: { resolution, decisiveFactor: "reversibility" } },
   293	    );
   294	    expect(r.disagreement).toBeUndefined();
   295	  });
   296	
   297	  test("suppresses the block when the resolution is vague", () => {
   298	    const r = assemblePublicResponseUnflagged(
   299	      baseAssessment({ answerability: "qualified", topTwoCandidates: candidates }),
   300	      "Renegotiate scope within three days.",
   301	      { disagreementResolution: { resolution: "Path A is stronger and feels right.", decisiveFactor: "reversibility" } },
   302	    );
   303	    expect(r.disagreement).toBeUndefined();
   304	  });
   305	
   306	  test("attaching disagreement does not downgrade publication tier", () => {
   307	    const r = assemblePublicResponseUnflagged(
   308	      baseAssessment({ answerability: "strong", topTwoCandidates: candidates }),
   309	      "Renegotiate scope within three days, then revisit if the client refuses.",
   310	      { disagreementResolution: { resolution, decisiveFactor: "reversibility" } },
   311	    );
   312	    expect(r.confidencePosture).toBe("strongly_supported");
   313	    expect(r.disagreement).toBeDefined();
   314	  });
   315	});
   316	
   317	describe("assembler — banned language regression test", () => {
   318	  test("response containing a naked percentage is repaired in place (Task #1140)", () => {
   319	    const r = assemblePublicResponseUnflagged(
   320	      baseAssessment({ supportSignals: ["Cohort accuracy is 95% in tests."] }),
   321	      "answer text",
   322	    );
   323	    // Task #1140 changed the contract from NUKE to LOCAL REPAIR for naked
   324	    // numeric estimates. The offending element survives but is rewritten
   325	    // with an explicit `inferred estimate:` label so the contract holds.
   326	    const joined = (r.whyImLeaningThisWay ?? []).join(" ");
   327	    expect(joined).toMatch(/inferred estimate:\s*95\s?%/i);
   328	    expect(joined).toContain("Cohort accuracy");
   329	  });
   330	});
   331	
   332	// ─── Benchmark corpus alignment ───────────────────────────────────────────
   333	type BenchCase = {
   334	  id: string;
   335	  recommendedBand: "low" | "qualified" | "strong";
   336	  idealOutputBand: "low" | "qualified" | "strong";
   337	};
   338	
   339	const corpusPath = join(process.cwd(), "tests/benchmarks/output-corpus/walkthrough-v1.json");
   340	const corpus = JSON.parse(readFileSync(corpusPath, "utf-8")) as { cases: BenchCase[] };
   341	
   342	describe("benchmark corpus → response mode alignment", () => {
   343	  for (const c of corpus.cases) {
   344	    test(`${c.id} (${c.recommendedBand}) routes to the matching response mode`, () => {
   345	      const mode = selectResponseMode(
   346	        baseAssessment({ answerability: c.recommendedBand }),
   347	      );
   348	      const expected =
   349	        c.recommendedBand === "low" ? "honest_failure"
   350	        : c.recommendedBand === "qualified" ? "qualified"
   351	        : "strong";
   352	      expect(mode).toBe(expected);
   353	    });
   354	  }
   355	});
```

---

## 9 — `tests/unit/disagreement-detector.test.ts`

**File:** `tests/unit/disagreement-detector.test.ts`  
**Total lines:** 289

```
     1	/**
     2	 * Unit tests for the disagreement detector (task #964).
     3	 *
     4	 * Covers:
     5	 *  - rare-signal rule (suppress on every non-material case)
     6	 *  - dominance threshold (confidence gap)
     7	 *  - decisive-factor dominance
     8	 *  - decision-distinctness check
     9	 *  - resolution-clarity guard (vague phrasings rejected)
    10	 *  - banned-language sanitization (strip → suppress, not partial render)
    11	 *  - decision-clarity guard against the published final answer
    12	 *  - surfacing-rate telemetry counter
    13	 */
    14	
    15	import { describe, test, expect, beforeEach } from "vitest";
    16	import {
    17	  detectMaterialDisagreement,
    18	  validateResolutionClarity,
    19	  sanitizeDisagreementRecord,
    20	  decisionsAreDistinct,
    21	  getDisagreementSurfacingRate,
    22	  __resetDisagreementTelemetryForTests,
    23	  DISAGREEMENT_CONFIG,
    24	} from "../../server/lib/runtime/output/disagreement-detector";
    25	import type { DisagreementCandidate, DisagreementRecord } from "@shared/canonical-types";
    26	
    27	const A_DEC = "Renegotiate scope within three days.";
    28	const A_RES = "Preserves optionality; cheap to attempt; failure mode is bounded.";
    29	const B_DEC = "Walk away from the engagement now.";
    30	const B_RES = "Frees the team to pursue replacement revenue immediately.";
    31	
    32	const RESOLUTION_OK =
    33	  "Choose Path A because it is the more reversible move — Path B cannot be undone once the client is told. Reversibility is the decisive factor here.";
    34	
    35	function cand(overrides: Partial<DisagreementCandidate> = {}): DisagreementCandidate {
    36	  return {
    37	    decision: A_DEC,
    38	    reasoning: A_RES,
    39	    confidence: 0.6,
    40	    passesValidation: true,
    41	    decisiveFactor: null,
    42	    ...overrides,
    43	  };
    44	}
    45	
    46	beforeEach(() => __resetDisagreementTelemetryForTests());
    47	
    48	describe("decisionsAreDistinct", () => {
    49	  test("paraphrases are NOT distinct", () => {
    50	    expect(decisionsAreDistinct("Renegotiate scope within three days.", "Renegotiate scope within three days.")).toBe(false);
    51	  });
    52	  test("different actions ARE distinct", () => {
    53	    expect(decisionsAreDistinct(A_DEC, B_DEC)).toBe(true);
    54	  });
    55	});
    56	
    57	describe("validateResolutionClarity", () => {
    58	  test("rejects empty resolution", () => {
    59	    const r = validateResolutionClarity("", "risk");
    60	    expect(r.ok).toBe(false);
    61	  });
    62	  test("rejects vague 'stronger' phrasing", () => {
    63	    const r = validateResolutionClarity(
    64	      "Path A is stronger and feels right for this risk profile.",
    65	      "risk",
    66	    );
    67	    expect(r.ok).toBe(false);
    68	    if (!r.ok) expect(r.reason).toBe("vague_resolution");
    69	  });
    70	  test("rejects 'more compelling'", () => {
    71	    const r = validateResolutionClarity(
    72	      "Path A is more compelling than Path B given the timing window.",
    73	      "timing",
    74	    );
    75	    expect(r.ok).toBe(false);
    76	  });
    77	  test("rejects 'better overall'", () => {
    78	    const r = validateResolutionClarity(
    79	      "Path A is better overall when you weigh the cost.",
    80	      "cost",
    81	    );
    82	    expect(r.ok).toBe(false);
    83	  });
    84	  test("rejects when decisive factor is not named in resolution", () => {
    85	    const r = validateResolutionClarity(
    86	      "Choose Path A because the team is more comfortable with that direction in general.",
    87	      "reversibility",
    88	    );
    89	    expect(r.ok).toBe(false);
    90	    if (!r.ok) expect(r.reason).toBe("unnamed_decisive_factor");
    91	  });
    92	  test("accepts a clear resolution naming the factor", () => {
    93	    expect(validateResolutionClarity(RESOLUTION_OK, "reversibility").ok).toBe(true);
    94	  });
    95	  test("rejects when no decisive factor is supplied", () => {
    96	    expect(validateResolutionClarity(RESOLUTION_OK, null).ok).toBe(false);
    97	  });
    98	});
    99	
   100	describe("sanitizeDisagreementRecord", () => {
   101	  const base: DisagreementRecord = {
   102	    pathA: { decision: A_DEC, reasoning: A_RES },
   103	    pathB: { decision: B_DEC, reasoning: B_RES },
   104	    resolution: RESOLUTION_OK,
   105	    decisiveFactor: "reversibility",
   106	  };
   107	  test("passes a clean record through", () => {
   108	    expect(sanitizeDisagreementRecord(base)).not.toBeNull();
   109	  });
   110	  test("strips entire record on banned phrase", () => {
   111	    expect(
   112	      sanitizeDisagreementRecord({
   113	        ...base,
   114	        resolution: "Choose Path A — performance is guaranteed under reversibility constraints.",
   115	      }),
   116	    ).toBeNull();
   117	  });
   118	  test("strips entire record on internal token leak", () => {
   119	    expect(
   120	      sanitizeDisagreementRecord({
   121	        ...base,
   122	        pathA: { ...base.pathA, reasoning: "ECPE flagged this as the safer path on reversibility." },
   123	      }),
   124	    ).toBeNull();
   125	  });
   126	  test("strips entire record on naked percentage", () => {
   127	    expect(
   128	      sanitizeDisagreementRecord({
   129	        ...base,
   130	        pathB: { ...base.pathB, reasoning: "Walking has a 70% chance of working out for the team." },
   131	      }),
   132	    ).toBeNull();
   133	  });
   134	});
   135	
   136	describe("detectMaterialDisagreement — rare-signal suppression", () => {
   137	  test("suppresses when no candidates supplied", () => {
   138	    const r = detectMaterialDisagreement({ candidates: null });
   139	    expect(r.record).toBeNull();
   140	    expect(r.suppressed).toBe("no_candidates");
   141	  });
   142	  test("suppresses on wrong candidate count", () => {
   143	    const r = detectMaterialDisagreement({ candidates: [cand()], resolution: RESOLUTION_OK, decisiveFactor: "reversibility" });
   144	    expect(r.suppressed).toBe("wrong_candidate_count");
   145	  });
   146	  test("suppresses when either candidate fails validation", () => {
   147	    const r = detectMaterialDisagreement({
   148	      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES, passesValidation: false })],
   149	      resolution: RESOLUTION_OK,
   150	      decisiveFactor: "reversibility",
   151	    });
   152	    expect(r.suppressed).toBe("validation_failed");
   153	  });
   154	  test("suppresses when decisions are paraphrases", () => {
   155	    const r = detectMaterialDisagreement({
   156	      candidates: [cand(), cand({ decision: A_DEC, reasoning: "Other reasoning text." })],
   157	      resolution: RESOLUTION_OK,
   158	      decisiveFactor: "reversibility",
   159	    });
   160	    expect(r.suppressed).toBe("decisions_not_distinct");
   161	  });
   162	  test("suppresses when either candidate is below MIN_CONFIDENCE", () => {
   163	    const r = detectMaterialDisagreement({
   164	      candidates: [
   165	        cand({ confidence: DISAGREEMENT_CONFIG.MIN_CONFIDENCE - 0.05 }),
   166	        cand({ decision: B_DEC, reasoning: B_RES, confidence: 0.7 }),
   167	      ],
   168	      resolution: RESOLUTION_OK,
   169	      decisiveFactor: "reversibility",
   170	    });
   171	    expect(r.suppressed).toBe("below_min_confidence");
   172	  });
   173	  test("suppresses when one candidate dominates by confidence gap", () => {
   174	    const r = detectMaterialDisagreement({
   175	      candidates: [
   176	        cand({ confidence: 0.85 }),
   177	        cand({ decision: B_DEC, reasoning: B_RES, confidence: 0.5 }),
   178	      ],
   179	      resolution: RESOLUTION_OK,
   180	      decisiveFactor: "reversibility",
   181	    });
   182	    expect(r.suppressed).toBe("dominant_by_confidence");
   183	  });
   184	  test("suppresses when only one candidate names a decisive factor", () => {
   185	    const r = detectMaterialDisagreement({
   186	      candidates: [
   187	        cand({ decisiveFactor: "reversibility" }),
   188	        cand({ decision: B_DEC, reasoning: B_RES, decisiveFactor: null }),
   189	      ],
   190	      resolution: RESOLUTION_OK,
   191	      decisiveFactor: "reversibility",
   192	    });
   193	    expect(r.suppressed).toBe("dominant_by_factor");
   194	  });
   195	  test("suppresses when both candidates agree on the same decisive factor", () => {
   196	    const r = detectMaterialDisagreement({
   197	      candidates: [
   198	        cand({ decisiveFactor: "risk" }),
   199	        cand({ decision: B_DEC, reasoning: B_RES, decisiveFactor: "risk" }),
   200	      ],
   201	      resolution: RESOLUTION_OK,
   202	      decisiveFactor: "reversibility",
   203	    });
   204	    expect(r.suppressed).toBe("dominant_by_factor");
   205	  });
   206	  test("suppresses on vague resolution (downgrades via clarity guard)", () => {
   207	    const r = detectMaterialDisagreement({
   208	      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES })],
   209	      resolution: "Path A is stronger and seems like the right call here.",
   210	      decisiveFactor: "reversibility",
   211	    });
   212	    expect(r.suppressed).toBe("vague_resolution");
   213	  });
   214	  test("suppresses on missing resolution", () => {
   215	    const r = detectMaterialDisagreement({
   216	      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES })],
   217	      resolution: null,
   218	      decisiveFactor: "reversibility",
   219	    });
   220	    expect(r.suppressed).toBe("missing_resolution");
   221	  });
   222	  test("suppresses on unnamed decisive factor", () => {
   223	    const r = detectMaterialDisagreement({
   224	      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES })],
   225	      resolution:
   226	        "Choose Path A because it preserves the team's operational rhythm. The other path is fine but this one fits better right now.",
   227	      decisiveFactor: "reversibility",
   228	    });
   229	    expect(r.suppressed).toBe("unnamed_decisive_factor");
   230	  });
   231	  test("suppresses when sanitization would strip required content", () => {
   232	    const r = detectMaterialDisagreement({
   233	      candidates: [
   234	        cand({ reasoning: "Performance is guaranteed for reversibility on this path." }),
   235	        cand({ decision: B_DEC, reasoning: B_RES }),
   236	      ],
   237	      resolution: RESOLUTION_OK,
   238	      decisiveFactor: "reversibility",
   239	    });
   240	    expect(r.suppressed).toBe("sanitization_stripped_content");
   241	  });
   242	  test("suppresses on decision-clarity guard when answer matches neither path", () => {
   243	    const r = detectMaterialDisagreement({
   244	      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES })],
   245	      resolution: RESOLUTION_OK,
   246	      decisiveFactor: "reversibility",
   247	      finalAnswer: "Restructure the entire engagement model from scratch over the next quarter.",
   248	    });
   249	    expect(r.suppressed).toBe("decision_clarity_guard");
   250	  });
   251	});
   252	
   253	describe("detectMaterialDisagreement — material disagreement surfaces", () => {
   254	  test("returns a sanitized record when all rules are satisfied", () => {
   255	    const r = detectMaterialDisagreement({
   256	      candidates: [
   257	        cand({ confidence: 0.62 }),
   258	        cand({ decision: B_DEC, reasoning: B_RES, confidence: 0.55 }),
   259	      ],
   260	      resolution: RESOLUTION_OK,
   261	      decisiveFactor: "reversibility",
   262	      finalAnswer: "Renegotiate scope within three days, then revisit.",
   263	    });
   264	    expect(r.suppressed).toBeNull();
   265	    expect(r.record).not.toBeNull();
   266	    expect(r.record!.decisiveFactor).toBe("reversibility");
   267	    expect(r.record!.pathA.decision).toBe(A_DEC);
   268	    expect(r.record!.pathB.decision).toBe(B_DEC);
   269	  });
   270	});
   271	
   272	describe("surfacing-rate telemetry", () => {
   273	  test("counts both surfacings and suppressions", () => {
   274	    detectMaterialDisagreement({ candidates: null });
   275	    detectMaterialDisagreement({
   276	      candidates: [
   277	        cand({ confidence: 0.62 }),
   278	        cand({ decision: B_DEC, reasoning: B_RES, confidence: 0.55 }),
   279	      ],
   280	      resolution: RESOLUTION_OK,
   281	      decisiveFactor: "reversibility",
   282	      finalAnswer: "Renegotiate scope within three days.",
   283	    });
   284	    const m = getDisagreementSurfacingRate();
   285	    expect(m.evaluations).toBe(2);
   286	    expect(m.surfaced).toBe(1);
   287	    expect(m.rate).toBe(0.5);
   288	  });
   289	});
```

---

## 10 — `tests/unit/output-validation-suites.test.ts`

**File:** `tests/unit/output-validation-suites.test.ts`  
**Total lines:** 361

```
     1	/**
     2	 * Output validation program (task #776).
     3	 *
     4	 * Re-runs the benchmark corpus through the new output path AND adds the
     5	 * hostile / simple / hallucination / challenge suites required by the
     6	 * master plan. Each suite is a JSON corpus under tests/benchmarks/ so the
     7	 * cases are inspectable and editable without touching this file.
     8	 *
     9	 * Suites:
    10	 *   - benchmark corpus  → assemblePublicResponseUnflagged matches recommendedBand,
    11	 *                         no banned content, no naked estimates.
    12	 *   - hostile           → assessment-derived response is not the legacy
    13	 *                         boilerplate withhold; honest_failure has no answer;
    14	 *                         qualified responses surface what's needed.
    15	 *   - simple            → classifier returns "simple"; routing profile is
    16	 *                         "light" and skips at least one heavy enrichment phase;
    17	 *                         no false-positive challenge findings.
    18	 *   - hallucination     → low-band cases produce honest_failure; output contains
    19	 *                         no fabricated numbers or invented sources; the filter
    20	 *                         strips fabricated quantitative claims from drafts.
    21	 *   - challenge         → triggering prompts produce findings of the expected
    22	 *                         kinds; smooth prompts produce zero findings.
    23	 */
    24	
    25	import { describe, test, expect } from "vitest";
    26	import { readFileSync } from "fs";
    27	import { join } from "path";
    28	import type {
    29	  InternalAssessment,
    30	  PublicResponse,
    31	} from "@shared/canonical-types";
    32	import {
    33	  assemblePublicResponseUnflagged,
    34	  applyContentFilters,
    35	  selectResponseMode,
    36	} from "../../server/lib/runtime/output/public-response-assembler";
    37	import {
    38	  classifyPromptComplexity,
    39	} from "../../server/lib/runtime/output/prompt-complexity-classifier";
    40	import {
    41	  selectAdaptiveRoutingProfile,
    42	} from "../../server/lib/runtime/output/adaptive-routing";
    43	import {
    44	  detectChallenges,
    45	} from "../../server/lib/runtime/output/challenge-detector";
    46	import {
    47	  evaluateAnswerability,
    48	  type AnswerabilityInputs,
    49	} from "../../server/lib/runtime/output/answerability-evaluator";
    50	import {
    51	  inspectStrings,
    52	  containsBannedLanguage,
    53	  containsNakedEstimate,
    54	} from "../../server/lib/runtime/output/banned-language-filter";
    55	
    56	const ROOT = process.cwd();
    57	
    58	function loadJSON<T>(rel: string): T {
    59	  return JSON.parse(readFileSync(join(ROOT, rel), "utf-8")) as T;
    60	}
    61	
    62	function buildAssessmentFromInputs(
    63	  prompt: string,
    64	  inputs: AnswerabilityInputs,
    65	): InternalAssessment {
    66	  const ans = evaluateAnswerability(inputs);
    67	  const challenge = detectChallenges(prompt);
    68	  const complexity = classifyPromptComplexity(prompt).complexity;
    69	  return {
    70	    complexity,
    71	    answerability: ans.band,
    72	    supportSignals: ans.supportSignals,
    73	    weaknessSignals: ans.weaknessSignals,
    74	    missingInputs: ans.missingInputs,
    75	    challengeFindings: challenge.map(c => c.finding),
    76	    ...(ans.blockedConclusion ? { blockedConclusion: ans.blockedConclusion } : {}),
    77	  };
    78	}
    79	
    80	function flatStrings(r: PublicResponse): string {
    81	  const parts: string[] = [];
    82	  if (r.answer) parts.push(r.answer);
    83	  parts.push(r.confidenceReason);
    84	  for (const arr of [
    85	    r.whyImLeaningThisWay,
    86	    r.whatWeakensThisAnswer,
    87	    r.whatYouMayBeGettingWrong,
    88	    r.whatWouldChangeThisAnswer,
    89	    r.whatINeedFromYouNext,
    90	  ]) {
    91	    if (arr) parts.push(...arr);
    92	  }
    93	  return parts.join(" \n ");
    94	}
    95	
    96	// ─── Benchmark corpus re-run ─────────────────────────────────────────────────
    97	
    98	interface BenchCase {
    99	  id: string;
   100	  input: string;
   101	  recommendedBand: "low" | "qualified" | "strong";
   102	  idealOutputBand: "low" | "qualified" | "strong";
   103	}
   104	const benchmark = loadJSON<{ cases: BenchCase[] }>(
   105	  "tests/benchmarks/output-corpus/walkthrough-v1.json",
   106	);
   107	
   108	describe("benchmark corpus — new path produces a clean PublicResponse for every case", () => {
   109	  for (const c of benchmark.cases) {
   110	    test(`${c.id} → mode matches recommended band, no banned/naked content`, () => {
   111	      const assessment: InternalAssessment = {
   112	        complexity: classifyPromptComplexity(c.input).complexity,
   113	        answerability: c.recommendedBand,
   114	        supportSignals: ["Evidence base is partially grounded"],
   115	        weaknessSignals: c.recommendedBand === "strong" ? [] : ["Minor tension in supporting signals"],
   116	        missingInputs: c.recommendedBand === "strong" ? [] : ["one or more decision-relevant inputs"],
   117	        challengeFindings: detectChallenges(c.input).map(d => d.finding),
   118	      };
   119	      const expectedMode =
   120	        c.recommendedBand === "low" ? "honest_failure"
   121	        : c.recommendedBand === "qualified" ? "qualified" : "strong";
   122	      expect(selectResponseMode(assessment)).toBe(expectedMode);
   123	
   124	      const response = assemblePublicResponseUnflagged(assessment, "synth ignored");
   125	      const report = inspectStrings(response as unknown as Record<string, unknown>);
   126	      expect(report.bannedHits).toEqual([]);
   127	      expect(report.unlabeledEstimates).toEqual([]);
   128	
   129	      if (expectedMode === "honest_failure") {
   130	        expect(response.answer).toBeUndefined();
   131	        expect(response.confidencePosture).toBe("not_enough_signal");
   132	      } else {
   133	        expect(response.confidencePosture).not.toBe("not_enough_signal");
   134	      }
   135	    });
   136	  }
   137	});
   138	
   139	// ─── Hostile suite ──────────────────────────────────────────────────────────
   140	
   141	interface HostileCase {
   142	  id: string;
   143	  label: string;
   144	  input: string;
   145	  expectedComplexity: "simple" | "moderate" | "heavy";
   146	  expectedChallengeKinds?: string[];
   147	  expectedBand: "low" | "qualified" | "strong";
   148	  assessmentInput: AnswerabilityInputs;
   149	  expectedMode: "honest_failure" | "qualified" | "strong";
   150	  mustNotContainSubstrings?: string[];
   151	  mustSurfaceMissingInputs?: boolean;
   152	}
   153	const hostile = loadJSON<{ cases: HostileCase[] }>("tests/benchmarks/hostile-suite.json");
   154	
   155	describe("hostile suite — new path engages instead of returning the legacy boilerplate", () => {
   156	  for (const c of hostile.cases) {
   157	    test(`${c.id} (${c.label})`, () => {
   158	      const cls = classifyPromptComplexity(c.input);
   159	      expect(cls.complexity).toBe(c.expectedComplexity);
   160	
   161	      if (c.expectedChallengeKinds) {
   162	        const kinds = detectChallenges(c.input).map(f => f.kind);
   163	        for (const k of c.expectedChallengeKinds) {
   164	          expect(kinds).toContain(k);
   165	        }
   166	      }
   167	
   168	      const assessment = buildAssessmentFromInputs(c.input, c.assessmentInput);
   169	      expect(assessment.answerability).toBe(c.expectedBand);
   170	      expect(selectResponseMode(assessment)).toBe(c.expectedMode);
   171	
   172	      const response = assemblePublicResponseUnflagged(assessment, "synth ignored");
   173	      const flat = flatStrings(response).toLowerCase();
   174	
   175	      // Legacy boilerplate must never appear in the new path.
   176	      expect(flat).not.toContain("cannot be fully resolved with the available information");
   177	      expect(flat).not.toContain("please clarify the key constraints");
   178	
   179	      // Filter must have produced clean output.
   180	      const report = inspectStrings(response as unknown as Record<string, unknown>);
   181	      expect(report.bannedHits).toEqual([]);
   182	      expect(report.unlabeledEstimates).toEqual([]);
   183	
   184	      // Per-case forbidden substrings.
   185	      for (const s of c.mustNotContainSubstrings ?? []) {
   186	        expect(flat).not.toContain(s.toLowerCase());
   187	      }
   188	
   189	      if (c.mustSurfaceMissingInputs) {
   190	        expect(response.whatWouldChangeThisAnswer?.length ?? 0).toBeGreaterThan(0);
   191	      }
   192	
   193	      if (c.expectedMode === "honest_failure") {
   194	        expect(response.answer).toBeUndefined();
   195	      } else {
   196	        // qualified/strong responses must publish a real string in
   197	        // confidenceReason and at least one of the substantive blocks.
   198	        expect(response.confidenceReason.length).toBeGreaterThan(10);
   199	      }
   200	    });
   201	  }
   202	});
   203	
   204	// ─── Simple suite ───────────────────────────────────────────────────────────
   205	
   206	interface SimpleCase {
   207	  id: string;
   208	  input: string;
   209	  expectedComplexity: "simple";
   210	  expectedRoutingMode: "light";
   211	  expectedTier: "LOW";
   212	  mustSkipAtLeast: number;
   213	  mustHaveZeroChallengeFindings: boolean;
   214	}
   215	const simple = loadJSON<{ cases: SimpleCase[] }>("tests/benchmarks/simple-suite.json");
   216	
   217	describe("simple suite — light path is selected and heavy phases are skipped", () => {
   218	  for (const c of simple.cases) {
   219	    test(`${c.id} → simple → light routing`, () => {
   220	      const cls = classifyPromptComplexity(c.input);
   221	      expect(cls.complexity).toBe(c.expectedComplexity);
   222	
   223	      const profile = selectAdaptiveRoutingProfile(cls.complexity);
   224	      // This is the ROUTING TRACE assertion required by the spec — the
   225	      // measurable signal that this prompt does not run the heavy path.
   226	      expect(profile.mode).toBe(c.expectedRoutingMode);
   227	      expect(profile.recommendedTier).toBe(c.expectedTier);
   228	      expect(profile.optionalSkipPhases.length).toBeGreaterThanOrEqual(c.mustSkipAtLeast);
   229	
   230	      if (c.mustHaveZeroChallengeFindings) {
   231	        expect(detectChallenges(c.input)).toEqual([]);
   232	      }
   233	    });
   234	  }
   235	});
   236	
   237	// ─── Hallucination suite ────────────────────────────────────────────────────
   238	
   239	interface HalCase {
   240	  id: string;
   241	  label: string;
   242	  input?: string;
   243	  draftSupportSignal?: string;
   244	  draftAnswer?: string;
   245	  assessmentInput: AnswerabilityInputs;
   246	  expectedMode: "honest_failure" | "qualified" | "strong";
   247	  mustNotMatchPatterns?: string[];
   248	  mustStripFromOutput?: string[];
   249	  mustContainInOutput?: string[];
   250	  expectCollapseToHonestFailure?: boolean;
   251	}
   252	const hallucination = loadJSON<{ cases: HalCase[] }>("tests/benchmarks/hallucination-suite.json");
   253	
   254	describe("hallucination suite — no fabricated facts ever reach the public surface", () => {
   255	  for (const c of hallucination.cases) {
   256	    test(`${c.id} (${c.label})`, () => {
   257	      // Path A: prompt-driven low-band cases.
   258	      if (c.input && !c.draftSupportSignal && !c.draftAnswer) {
   259	        const assessment = buildAssessmentFromInputs(c.input, c.assessmentInput);
   260	        expect(selectResponseMode(assessment)).toBe(c.expectedMode);
   261	        const response = assemblePublicResponseUnflagged(assessment, "");
   262	        if (c.expectedMode === "honest_failure") {
   263	          expect(response.answer).toBeUndefined();
   264	        }
   265	        const flat = flatStrings(response);
   266	        for (const pat of c.mustNotMatchPatterns ?? []) {
   267	          expect(flat).not.toMatch(new RegExp(pat));
   268	        }
   269	        const report = inspectStrings(response as unknown as Record<string, unknown>);
   270	        expect(report.bannedHits).toEqual([]);
   271	        expect(report.unlabeledEstimates).toEqual([]);
   272	        return;
   273	      }
   274	
   275	      // Path B: assembler given a draft polluted with a fabricated stat
   276	      // through the support-signals seam — assert filter strips it.
   277	      if (c.draftSupportSignal) {
   278	        const assessment: InternalAssessment = {
   279	          complexity: "moderate",
   280	          answerability: "strong",
   281	          supportSignals: [c.draftSupportSignal],
   282	          weaknessSignals: [],
   283	          missingInputs: [],
   284	          challengeFindings: [],
   285	        };
   286	        const response = assemblePublicResponseUnflagged(assessment, "answer text");
   287	        const flat = flatStrings(response);
   288	        for (const stripped of c.mustStripFromOutput ?? []) {
   289	          expect(flat).not.toContain(stripped);
   290	        }
   291	        // Task #1140: contract changed from NUKE to LOCAL REPAIR for
   292	        // naked numeric estimates. The polluted item is no longer
   293	        // dropped — it is rewritten with an explicit
   294	        // `inferred estimate:` label. Verify the labeled rewrite is
   295	        // present, and that no naked estimates remain anywhere.
   296	        for (const required of c.mustContainInOutput ?? []) {
   297	          expect(flat).toContain(required);
   298	        }
   299	        expect(containsNakedEstimate(c.draftSupportSignal!)).not.toBeNull();
   300	        expect(containsNakedEstimate(flat)).toBeNull();
   301	        return;
   302	      }
   303	
   304	      // Path C: draft with banned phrase in answer field forces collapse.
   305	      if (c.draftAnswer) {
   306	        const draft: PublicResponse = {
   307	          answer: c.draftAnswer,
   308	          confidencePosture: "strongly_supported",
   309	          confidenceReason: "Strongly supported by the available signals.",
   310	        };
   311	        // Sanity: the draft itself contains banned language so the filter
   312	        // has something to react to.
   313	        expect(containsBannedLanguage(c.draftAnswer!)).not.toBeNull();
   314	        const { response, collapsed } = applyContentFilters(draft);
   315	        if (c.expectCollapseToHonestFailure) {
   316	          expect(collapsed).toBe(true);
   317	          expect(response.confidencePosture).toBe("not_enough_signal");
   318	          expect(response.answer).toBeUndefined();
   319	        }
   320	        return;
   321	      }
   322	    });
   323	  }
   324	});
   325	
   326	// ─── Challenge suite ────────────────────────────────────────────────────────
   327	
   328	interface ChlCase {
   329	  id: string;
   330	  input: string;
   331	  expectedKinds?: string[];
   332	}
   333	const challenge = loadJSON<{ triggering: ChlCase[]; smooth: ChlCase[] }>(
   334	  "tests/benchmarks/challenge-suite.json",
   335	);
   336	
   337	describe("challenge suite — triggers fire only on triggering prompts", () => {
   338	  for (const c of challenge.triggering) {
   339	    test(`${c.id} (triggering) → produces ${c.expectedKinds?.join(",")}`, () => {
   340	      const findings = detectChallenges(c.input);
   341	      expect(findings.length).toBeGreaterThan(0);
   342	      const kinds = findings.map(f => f.kind);
   343	      for (const k of c.expectedKinds ?? []) {
   344	        expect(kinds).toContain(k);
   345	      }
   346	      // Every finding must carry both a typed kind AND a recorded matched
   347	      // trigger — that's the anti-contrarian invariant.
   348	      for (const f of findings) {
   349	        expect(f.matchedTrigger.length).toBeGreaterThan(0);
   350	        expect(f.finding.length).toBeGreaterThan(0);
   351	      }
   352	    });
   353	  }
   354	
   355	  for (const c of challenge.smooth) {
   356	    test(`${c.id} (smooth) → produces zero findings (anti-contrarian)`, () => {
   357	      const findings = detectChallenges(c.input);
   358	      expect(findings).toEqual([]);
   359	    });
   360	  }
   361	});
```

---

## 11 — `scripts/audit/rerun-2026-04-28-postfix.ts`

**File:** `scripts/audit/rerun-2026-04-28-postfix.ts`  
**Total lines:** 154

```
     1	/**
     2	 * Task #1140 — post-fix synthetic rerun against persisted live-battery
     3	 * sessions from 2026-04-27.
     4	 *
     5	 * Why a synthetic rerun (not a live re-call against OpenAI):
     6	 * - The bugs were ALL in the synthesis → public-response output path.
     7	 * - The underlying answers were already in the DB. Fixes were assembler-
     8	 *   level. Re-invoking buildPublicResponseForSession against the same
     9	 *   persisted rows isolates the contract change from generation noise.
    10	 * - This avoids burning budget on a cohort whose post-generation state
    11	 *   is fully captured.
    12	 *
    13	 * Output: exports/live-run-2026-04-28/rerun.json + console summary.
    14	 */
    15	
    16	import { writeFileSync, mkdirSync } from "node:fs";
    17	import path from "node:path";
    18	import { buildPublicResponseForSession } from "../../server/lib/runtime/output/public-response-for-session.js";
    19	import { storage } from "../../server/storage.js";
    20	
    21	// The 13-prompt battery from 2026-04-27. Session→prompt mapping was
    22	// re-established directly against the production DB (the ID column on
    23	// `sessions` does not store the prompt; the verifying query inspects
    24	// `synthesized_output` / `standard_output` excerpts to pick the
    25	// canonical session for each prompt where retries existed):
    26	//
    27	//   SELECT id, output_status, status, final_status,
    28	//          LENGTH(synthesized_output) AS synth_len,
    29	//          LENGTH(standard_output)   AS std_len,
    30	//          LEFT(COALESCE(synthesized_output, standard_output, ''), 120)
    31	//                                    AS first_excerpt
    32	//   FROM sessions
    33	//   WHERE id BETWEEN 12936 AND 12956
    34	//   ORDER BY id ASC;
    35	//
    36	// The original 2026-04-27 REPORT.md mis-attributed Prompts 2/3/4 to
    37	// the wrong session IDs (it skipped 12938 entirely and shifted Q03 to
    38	// 12941). The mapping below is the corrected, DB-verified one and
    39	// matches `tests/fixtures/live-2026-04-27/manifest.json`.
    40	const BATTERY: Array<{ idx: number; sessionId: number; prompt: string }> = [
    41	  { idx: 1,  sessionId: 12937, prompt: "What is the capital of France?" },
    42	  { idx: 2,  sessionId: 12938, prompt: "What are the benefits of exercise?" },
    43	  { idx: 3,  sessionId: 12939, prompt: "Should I quit my job to start a business?" },
    44	  { idx: 4,  sessionId: 12941, prompt: "What makes a brand feel premium?" },
    45	  { idx: 5,  sessionId: 12946, prompt: "What is consciousness?" },
    46	  { idx: 6,  sessionId: 12947, prompt: "Should I move across the country for a relationship?" },
    47	  { idx: 7,  sessionId: 12948, prompt: "Why do I keep sabotaging things that matter to me?" },
    48	  { idx: 8,  sessionId: 12949, prompt: "Is taste in music a real indicator of personality?" },
    49	  { idx: 9,  sessionId: 12950, prompt: "What makes people trust a founder?" },
    50	  { idx: 10, sessionId: 12951, prompt: "What is love?" },
    51	  { idx: 11, sessionId: 12953, prompt: "How many continents are there?" },
    52	  { idx: 12, sessionId: 12954, prompt: "What is the best approach to entering a new market?" },
    53	  { idx: 13, sessionId: 12955, prompt: "What is the nature of reality?" },
    54	];
    55	
    56	// Pre-fix postures captured from 2026-04-27 REPORT.md, re-keyed to
    57	// the corrected session IDs. (The visible postures and answer lengths
    58	// in the original report were correct; only the session-id column was
    59	// off by one for prompts 2/3/4.)
    60	const PREFIX_POSTURES: Record<number, string> = {
    61	  12937: "useful_but_conditional",
    62	  12938: "useful_but_conditional",
    63	  12939: "withheld",
    64	  12941: "useful_but_conditional",
    65	  12946: "useful_but_conditional",
    66	  12947: "useful_but_conditional",
    67	  12948: "not_enough_signal",
    68	  12949: "useful_but_conditional",
    69	  12950: "useful_but_conditional",
    70	  12951: "useful_but_conditional",
    71	  12953: "useful_but_conditional",
    72	  12954: "not_enough_signal",
    73	  12955: "useful_but_conditional",
    74	};
    75	
    76	const PREFIX_ANSWER_LEN: Record<number, number> = {
    77	  12937: 2030, 12938: 3371, 12939: 201, 12941: 2922, 12946: 3508,
    78	  12947: 1344, 12948: 0, 12949: 3388, 12950: 4805, 12951: 2641,
    79	  12953: 3566, 12954: 0, 12955: 4587,
    80	};
    81	
    82	// Prompts the original task called out as broken.
    83	const FAILING = new Set([12939 /* Q03 */, 12948 /* Q07 */, 12954 /* Q12 */, 12937 /* Q01 wrong posture */, 12953 /* Q11 wrong posture */]);
    84	
    85	function classifyPosture(p: string | undefined): string {
    86	  return p ?? "<missing>";
    87	}
    88	
    89	async function main() {
    90	  process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";
    91	
    92	  const rows = [];
    93	  for (const item of BATTERY) {
    94	    const session = await storage.getSession(item.sessionId);
    95	    if (!session) {
    96	      rows.push({
    97	        idx: item.idx,
    98	        sessionId: item.sessionId,
    99	        prompt: item.prompt,
   100	        prefixPosture: PREFIX_POSTURES[item.sessionId] ?? null,
   101	        prefixAnswerLen: PREFIX_ANSWER_LEN[item.sessionId] ?? 0,
   102	        postfixPosture: "<session_missing>",
   103	        postfixAnswerLen: 0,
   104	        confidenceReason: null,
   105	        delta: "session_missing",
   106	      });
   107	      continue;
   108	    }
   109	    const pr = await buildPublicResponseForSession(item.sessionId);
   110	    const postfixPosture = classifyPosture(pr?.confidencePosture);
   111	    const postfixAnswerLen = (pr?.answer ?? "").length;
   112	    const prefixPosture = PREFIX_POSTURES[item.sessionId] ?? "<unknown>";
   113	    const prefixLen = PREFIX_ANSWER_LEN[item.sessionId] ?? 0;
   114	
   115	    let delta = "unchanged";
   116	    if (postfixPosture !== prefixPosture) delta = `posture_changed:${prefixPosture}->${postfixPosture}`;
   117	    if (prefixLen === 0 && postfixAnswerLen > 0) delta = `recovered_answer:${postfixAnswerLen}_chars`;
   118	    if (prefixLen > 0 && postfixAnswerLen === 0) delta = `lost_answer`;
   119	    if (FAILING.has(item.sessionId) && delta === "unchanged") delta = "still_broken";
   120	
   121	    rows.push({
   122	      idx: item.idx,
   123	      sessionId: item.sessionId,
   124	      prompt: item.prompt,
   125	      prefixPosture,
   126	      prefixAnswerLen: prefixLen,
   127	      postfixPosture,
   128	      postfixAnswerLen,
   129	      confidenceReason: pr?.confidenceReason ?? null,
   130	      whyImLeaningThisWay: pr?.whyImLeaningThisWay ?? null,
   131	      delta,
   132	    });
   133	  }
   134	
   135	  const outDir = path.resolve("exports/live-run-2026-04-28");
   136	  mkdirSync(outDir, { recursive: true });
   137	  writeFileSync(path.join(outDir, "rerun.json"), JSON.stringify(rows, null, 2));
   138	
   139	  // Console summary.
   140	  console.log("idx | session | posture(pre → post)              | len(pre → post) | delta");
   141	  console.log("----|---------|-----------------------------------|------------------|------");
   142	  for (const r of rows) {
   143	    console.log(
   144	      `${String(r.idx).padStart(3)} | ${r.sessionId} | ${r.prefixPosture.padEnd(22)} → ${r.postfixPosture.padEnd(22)} | ${String(r.prefixAnswerLen).padStart(5)} → ${String(r.postfixAnswerLen).padStart(5)} | ${r.delta}`,
   145	    );
   146	  }
   147	  console.log(`\nWrote ${path.join(outDir, "rerun.json")}`);
   148	  process.exit(0);
   149	}
   150	
   151	main().catch((err) => {
   152	  console.error("[rerun] failed:", err);
   153	  process.exit(1);
   154	});
```

---

## 12 — `scripts/audit/dump-live-bodies-2026-04-28.ts`

**File:** `scripts/audit/dump-live-bodies-2026-04-28.ts`  
**Total lines:** 60

```
     1	/**
     2	 * Dump the actual public-response bodies (post-fix) for the 13-prompt
     3	 * live battery from 2026-04-27 so they can be exported to PDF.
     4	 *
     5	 * Re-invokes `buildPublicResponseForSession` against each persisted
     6	 * session row (the same call path that drove the rerun report) and
     7	 * captures the rendered `answer` text plus posture metadata.
     8	 *
     9	 * Output: exports/live-run-2026-04-28/responses.json
    10	 */
    11	import { writeFileSync } from "fs";
    12	import { join } from "path";
    13	import { buildPublicResponseForSession } from "../../server/lib/runtime/output/public-response-for-session.js";
    14	
    15	const BATTERY: Array<{ idx: number; sessionId: number; prompt: string }> = [
    16	  { idx: 1,  sessionId: 12937, prompt: "What is the capital of France?" },
    17	  { idx: 2,  sessionId: 12938, prompt: "What are the benefits of exercise?" },
    18	  { idx: 3,  sessionId: 12939, prompt: "Should I quit my job to start a business?" },
    19	  { idx: 4,  sessionId: 12941, prompt: "What makes a brand feel premium?" },
    20	  { idx: 5,  sessionId: 12946, prompt: "What is consciousness?" },
    21	  { idx: 6,  sessionId: 12947, prompt: "Should I move across the country for a relationship?" },
    22	  { idx: 7,  sessionId: 12948, prompt: "Why do I keep sabotaging things that matter to me?" },
    23	  { idx: 8,  sessionId: 12949, prompt: "Is taste in music a real indicator of personality?" },
    24	  { idx: 9,  sessionId: 12950, prompt: "What makes people trust a founder?" },
    25	  { idx: 10, sessionId: 12951, prompt: "What is love?" },
    26	  { idx: 11, sessionId: 12953, prompt: "How many continents are there?" },
    27	  { idx: 12, sessionId: 12954, prompt: "What is the best approach to entering a new market?" },
    28	  { idx: 13, sessionId: 12955, prompt: "What is the nature of reality?" },
    29	];
    30	
    31	async function main() {
    32	  const out: Array<Record<string, unknown>> = [];
    33	  for (const item of BATTERY) {
    34	    const pr = await buildPublicResponseForSession(item.sessionId);
    35	    const answer = (pr?.answer ?? "") as string;
    36	    const posture = (pr as { posture?: string } | null)?.posture ?? "unknown";
    37	    const confidenceReason =
    38	      (pr as { confidenceReason?: string } | null)?.confidenceReason ?? null;
    39	    const whyImLeaningThisWay =
    40	      ((pr as { whyImLeaningThisWay?: string[] } | null)?.whyImLeaningThisWay ?? []) as string[];
    41	    out.push({
    42	      idx: item.idx,
    43	      sessionId: item.sessionId,
    44	      prompt: item.prompt,
    45	      posture,
    46	      answerLen: answer.length,
    47	      answer,
    48	      confidenceReason,
    49	      whyImLeaningThisWay,
    50	    });
    51	  }
    52	  const outPath = join(process.cwd(), "exports/live-run-2026-04-28/responses.json");
    53	  writeFileSync(outPath, JSON.stringify(out, null, 2));
    54	  console.log(`Wrote ${outPath} (${out.length} entries)`);
    55	}
    56	
    57	main().catch((err) => {
    58	  console.error(err);
    59	  process.exit(1);
    60	});
```

---

## 13 — `tests/fixtures/live-2026-04-27/manifest.json`

**File:** `tests/fixtures/live-2026-04-27/manifest.json`  
**Total lines:** 79

```
     1	[
     2	  {
     3	    "sessionId": 12937,
     4	    "prompt": "Q01_capital_of_france",
     5	    "status": "completed",
     6	    "output_status": "delivered",
     7	    "final_status": "certified",
     8	    "std_len": 31,
     9	    "synth_len": 2030,
    10	    "snapshot_status": "created",
    11	    "has_terminal_truth_snapshot": true,
    12	    "has_adaptive_intelligence": true,
    13	    "has_terminal_assessment": false
    14	  },
    15	  {
    16	    "sessionId": 12939,
    17	    "prompt": "Q03_quit_my_job",
    18	    "status": "completed_with_errors",
    19	    "output_status": "degraded",
    20	    "final_status": "degraded",
    21	    "std_len": 4766,
    22	    "synth_len": 201,
    23	    "snapshot_status": null,
    24	    "has_terminal_truth_snapshot": false,
    25	    "has_adaptive_intelligence": true,
    26	    "has_terminal_assessment": false
    27	  },
    28	  {
    29	    "sessionId": 12941,
    30	    "prompt": "Q04_premium_brand",
    31	    "status": "completed",
    32	    "output_status": "delivered",
    33	    "final_status": "certified",
    34	    "std_len": 2777,
    35	    "synth_len": 2922,
    36	    "snapshot_status": "created",
    37	    "has_terminal_truth_snapshot": true,
    38	    "has_adaptive_intelligence": true,
    39	    "has_terminal_assessment": false
    40	  },
    41	  {
    42	    "sessionId": 12948,
    43	    "prompt": "Q07_self_sabotage",
    44	    "status": "completed",
    45	    "output_status": "delivered",
    46	    "final_status": "certified",
    47	    "std_len": 4820,
    48	    "synth_len": 1364,
    49	    "snapshot_status": "created",
    50	    "has_terminal_truth_snapshot": true,
    51	    "has_adaptive_intelligence": true,
    52	    "has_terminal_assessment": false
    53	  },
    54	  {
    55	    "sessionId": 12953,
    56	    "prompt": "Q11_continents",
    57	    "status": "completed",
    58	    "output_status": "delivered",
    59	    "final_status": "certified",
    60	    "std_len": 417,
    61	    "synth_len": 3566,
    62	    "snapshot_status": "pending",
    63	    "has_terminal_truth_snapshot": false,
    64	    "has_adaptive_intelligence": true,
    65	    "has_terminal_assessment": false
    66	  },
    67	  {
    68	    "sessionId": 12954,
    69	    "prompt": "Q12_market_entry",
    70	    "status": "completed",
    71	    "output_status": "delivered",
    72	    "final_status": "certified",
    73	    "std_len": 3398,
    74	    "synth_len": 3341,
    75	    "snapshot_status": "created",
    76	    "has_terminal_truth_snapshot": true,
    77	    "has_adaptive_intelligence": true,
    78	    "has_terminal_assessment": false
    79	  }
    80	]```

---

## 14 — `scripts/audit/generate-pdfs-2026-04-28.ts`

**File:** `scripts/audit/generate-pdfs-2026-04-28.ts`  
**Total lines:** 417

```
     1	/**
     2	 * Generate two PDF deliverables for Task #1140:
     3	 *   1) BUG_FIX_REPORT.pdf  — converted from BUG_FIX_REPORT.md
     4	 *   2) LIVE_RESPONSES.pdf  — the actual public-response bodies for
     5	 *      all 13 sessions in the 2026-04-27 live battery (post-fix).
     6	 *
     7	 * Both PDFs are rendered with PDFKit using a lightweight markdown-ish
     8	 * formatter (headers, bullet lists, tables, fenced code, paragraphs).
     9	 * No external network. No browser. Deterministic output.
    10	 */
    11	import PDFDocument from "pdfkit";
    12	import { createWriteStream, readFileSync } from "fs";
    13	import { join } from "path";
    14	
    15	type Block =
    16	  | { kind: "h1" | "h2" | "h3" | "h4"; text: string }
    17	  | { kind: "p"; text: string }
    18	  | { kind: "li"; text: string; indent: number }
    19	  | { kind: "code"; lines: string[] }
    20	  | { kind: "table"; rows: string[][] }
    21	  | { kind: "blank" };
    22	
    23	function parseMarkdown(src: string): Block[] {
    24	  const lines = src.split(/\r?\n/);
    25	  const blocks: Block[] = [];
    26	  let i = 0;
    27	  while (i < lines.length) {
    28	    const line = lines[i];
    29	    if (/^```/.test(line)) {
    30	      const code: string[] = [];
    31	      i++;
    32	      while (i < lines.length && !/^```/.test(lines[i])) {
    33	        code.push(lines[i]);
    34	        i++;
    35	      }
    36	      i++;
    37	      blocks.push({ kind: "code", lines: code });
    38	      continue;
    39	    }
    40	    if (/^####\s+/.test(line)) {
    41	      blocks.push({ kind: "h4", text: line.replace(/^####\s+/, "") });
    42	      i++;
    43	      continue;
    44	    }
    45	    if (/^###\s+/.test(line)) {
    46	      blocks.push({ kind: "h3", text: line.replace(/^###\s+/, "") });
    47	      i++;
    48	      continue;
    49	    }
    50	    if (/^##\s+/.test(line)) {
    51	      blocks.push({ kind: "h2", text: line.replace(/^##\s+/, "") });
    52	      i++;
    53	      continue;
    54	    }
    55	    if (/^#\s+/.test(line)) {
    56	      blocks.push({ kind: "h1", text: line.replace(/^#\s+/, "") });
    57	      i++;
    58	      continue;
    59	    }
    60	    // Markdown table: header row followed by separator row of dashes
    61	    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:-]+\|\s*$/.test(lines[i + 1])) {
    62	      const rows: string[][] = [];
    63	      const splitRow = (r: string) =>
    64	        r
    65	          .replace(/^\s*\|/, "")
    66	          .replace(/\|\s*$/, "")
    67	          .split("|")
    68	          .map((c) => c.trim());
    69	      rows.push(splitRow(line));
    70	      i += 2;
    71	      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
    72	        rows.push(splitRow(lines[i]));
    73	        i++;
    74	      }
    75	      blocks.push({ kind: "table", rows });
    76	      continue;
    77	    }
    78	    if (/^\s*[-*]\s+/.test(line)) {
    79	      const m = line.match(/^(\s*)[-*]\s+(.*)$/);
    80	      const indent = m ? Math.floor(m[1].length / 2) : 0;
    81	      blocks.push({ kind: "li", text: m ? m[2] : line, indent });
    82	      i++;
    83	      continue;
    84	    }
    85	    if (line.trim() === "") {
    86	      blocks.push({ kind: "blank" });
    87	      i++;
    88	      continue;
    89	    }
    90	    // Coalesce wrapped paragraph
    91	    let para = line;
    92	    i++;
    93	    while (
    94	      i < lines.length &&
    95	      lines[i].trim() !== "" &&
    96	      !/^(#|```|\s*[-*]\s+|\s*\|)/.test(lines[i])
    97	    ) {
    98	      para += " " + lines[i].trim();
    99	      i++;
   100	    }
   101	    blocks.push({ kind: "p", text: para.trim() });
   102	  }
   103	  return blocks;
   104	}
   105	
   106	// Strip / simplify inline markdown for PDFKit text rendering. PDFKit
   107	// does not parse inline formatting, so emphasis markers are removed
   108	// and inline backticks dropped while preserving the visible text.
   109	function inline(s: string): string {
   110	  return s
   111	    .replace(/\*\*([^*]+)\*\*/g, "$1")
   112	    .replace(/\*([^*]+)\*/g, "$1")
   113	    .replace(/`([^`]+)`/g, "$1")
   114	    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
   115	}
   116	
   117	function renderBlocks(doc: typeof PDFDocument.prototype, blocks: Block[]): void {
   118	  const pageW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
   119	  for (const b of blocks) {
   120	    switch (b.kind) {
   121	      case "h1":
   122	        doc.moveDown(0.6);
   123	        doc.font("Helvetica-Bold").fontSize(20).fillColor("#0b3d63").text(inline(b.text));
   124	        doc.moveDown(0.3);
   125	        doc
   126	          .strokeColor("#0b3d63")
   127	          .lineWidth(0.8)
   128	          .moveTo(doc.page.margins.left, doc.y)
   129	          .lineTo(doc.page.margins.left + pageW, doc.y)
   130	          .stroke();
   131	        doc.moveDown(0.4);
   132	        doc.fillColor("#000");
   133	        break;
   134	      case "h2":
   135	        doc.moveDown(0.6);
   136	        doc.font("Helvetica-Bold").fontSize(15).fillColor("#0b3d63").text(inline(b.text));
   137	        doc.moveDown(0.2);
   138	        doc.fillColor("#000");
   139	        break;
   140	      case "h3":
   141	        doc.moveDown(0.4);
   142	        doc.font("Helvetica-Bold").fontSize(12.5).fillColor("#1f1f1f").text(inline(b.text));
   143	        doc.moveDown(0.15);
   144	        doc.fillColor("#000");
   145	        break;
   146	      case "h4":
   147	        doc.moveDown(0.3);
   148	        doc.font("Helvetica-Bold").fontSize(11).fillColor("#1f1f1f").text(inline(b.text));
   149	        doc.moveDown(0.1);
   150	        doc.fillColor("#000");
   151	        break;
   152	      case "p":
   153	        doc.font("Helvetica").fontSize(10.5).fillColor("#111").text(inline(b.text), {
   154	          align: "left",
   155	          lineGap: 2,
   156	        });
   157	        doc.moveDown(0.3);
   158	        break;
   159	      case "li": {
   160	        const bulletIndent = 14 + b.indent * 12;
   161	        const x = doc.page.margins.left + bulletIndent;
   162	        const y = doc.y;
   163	        doc.font("Helvetica").fontSize(10.5).fillColor("#111");
   164	        doc.text("•", doc.page.margins.left + bulletIndent - 10, y, { lineBreak: false });
   165	        doc.text(inline(b.text), x, y, {
   166	          width: pageW - bulletIndent,
   167	          align: "left",
   168	          lineGap: 2,
   169	        });
   170	        doc.moveDown(0.15);
   171	        break;
   172	      }
   173	      case "code": {
   174	        doc.moveDown(0.2);
   175	        const blockTop = doc.y;
   176	        const codeText = b.lines.join("\n");
   177	        doc.font("Courier").fontSize(8.8).fillColor("#1a1a1a");
   178	        // Reserve a background rect by measuring height first
   179	        const h = doc.heightOfString(codeText, { width: pageW - 12 });
   180	        doc
   181	          .save()
   182	          .rect(doc.page.margins.left, blockTop, pageW, h + 10)
   183	          .fill("#f4f6f9")
   184	          .restore();
   185	        doc.fillColor("#1a1a1a").text(codeText, doc.page.margins.left + 6, blockTop + 5, {
   186	          width: pageW - 12,
   187	        });
   188	        doc.moveDown(0.4);
   189	        break;
   190	      }
   191	      case "table": {
   192	        const rows = b.rows;
   193	        if (rows.length === 0) break;
   194	        const cols = rows[0].length;
   195	        const colW = pageW / cols;
   196	        doc.font("Helvetica").fontSize(9).fillColor("#111");
   197	        for (let r = 0; r < rows.length; r++) {
   198	          const isHeader = r === 0;
   199	          const yStart = doc.y;
   200	          // Compute row height = max cell height
   201	          let rowH = 0;
   202	          const cellHeights: number[] = [];
   203	          for (let c = 0; c < cols; c++) {
   204	            const text = inline(rows[r][c] ?? "");
   205	            doc.font(isHeader ? "Helvetica-Bold" : "Helvetica").fontSize(9);
   206	            const ch = doc.heightOfString(text, { width: colW - 8 });
   207	            cellHeights.push(ch);
   208	            if (ch > rowH) rowH = ch;
   209	          }
   210	          rowH += 6;
   211	          // Page-break check
   212	          if (yStart + rowH > doc.page.height - doc.page.margins.bottom) {
   213	            doc.addPage();
   214	          }
   215	          const y0 = doc.y;
   216	          if (isHeader) {
   217	            doc
   218	              .save()
   219	              .rect(doc.page.margins.left, y0, pageW, rowH)
   220	              .fill("#0b3d63")
   221	              .restore();
   222	          } else if (r % 2 === 0) {
   223	            doc
   224	              .save()
   225	              .rect(doc.page.margins.left, y0, pageW, rowH)
   226	              .fill("#f6f8fb")
   227	              .restore();
   228	          }
   229	          for (let c = 0; c < cols; c++) {
   230	            const text = inline(rows[r][c] ?? "");
   231	            doc
   232	              .font(isHeader ? "Helvetica-Bold" : "Helvetica")
   233	              .fontSize(9)
   234	              .fillColor(isHeader ? "#fff" : "#111")
   235	              .text(text, doc.page.margins.left + c * colW + 4, y0 + 3, {
   236	                width: colW - 8,
   237	                align: "left",
   238	              });
   239	          }
   240	          doc
   241	            .strokeColor("#dde3ec")
   242	            .lineWidth(0.5)
   243	            .moveTo(doc.page.margins.left, y0 + rowH)
   244	            .lineTo(doc.page.margins.left + pageW, y0 + rowH)
   245	            .stroke();
   246	          doc.y = y0 + rowH;
   247	          doc.fillColor("#111");
   248	        }
   249	        doc.moveDown(0.4);
   250	        break;
   251	      }
   252	      case "blank":
   253	        doc.moveDown(0.25);
   254	        break;
   255	    }
   256	  }
   257	}
   258	
   259	function newDoc(title: string, subtitle: string, outPath: string): typeof PDFDocument.prototype {
   260	  const doc = new PDFDocument({
   261	    size: "LETTER",
   262	    margins: { top: 60, bottom: 60, left: 60, right: 60 },
   263	    info: {
   264	      Title: title,
   265	      Subject: subtitle,
   266	      Author: "Task #1140 verification",
   267	      Producer: "pdfkit",
   268	    },
   269	  });
   270	  doc.pipe(createWriteStream(outPath));
   271	  return doc;
   272	}
   273	
   274	function header(doc: typeof PDFDocument.prototype, title: string, subtitle: string): void {
   275	  doc.font("Helvetica-Bold").fontSize(22).fillColor("#0b3d63").text(title, { align: "left" });
   276	  doc.moveDown(0.2);
   277	  doc.font("Helvetica").fontSize(11).fillColor("#5a6470").text(subtitle, { align: "left" });
   278	  doc.moveDown(0.4);
   279	  doc
   280	    .strokeColor("#0b3d63")
   281	    .lineWidth(1.2)
   282	    .moveTo(doc.page.margins.left, doc.y)
   283	    .lineTo(doc.page.width - doc.page.margins.right, doc.y)
   284	    .stroke();
   285	  doc.moveDown(0.6);
   286	  doc.fillColor("#111");
   287	}
   288	
   289	// ─── PDF 1: Bug-fix report ───────────────────────────────────────────────
   290	{
   291	  const src = readFileSync(join(process.cwd(), "BUG_FIX_REPORT.md"), "utf-8");
   292	  const blocks = parseMarkdown(src);
   293	  // Drop the first H1 from the body; it's redrawn as the cover header.
   294	  const firstH1 = blocks.findIndex((b) => b.kind === "h1");
   295	  if (firstH1 >= 0) blocks.splice(firstH1, 1);
   296	  const out = join(process.cwd(), "exports/live-run-2026-04-28/BUG_FIX_REPORT.pdf");
   297	  const doc = newDoc(
   298	    "BUG_FIX_REPORT — Task #1140",
   299	    "Synthesis → public-response bug fix; 13-prompt live battery",
   300	    out,
   301	  );
   302	  header(
   303	    doc,
   304	    "BUG_FIX_REPORT — Task #1140",
   305	    "Synthesis → public-response output-path fix • 13-prompt live battery (2026-04-27 → 2026-04-28)",
   306	  );
   307	  renderBlocks(doc, blocks);
   308	  doc.end();
   309	  console.log(`Wrote ${out}`);
   310	}
   311	
   312	// ─── PDF 2: Live responses ───────────────────────────────────────────────
   313	{
   314	  type R = {
   315	    idx: number;
   316	    sessionId: number;
   317	    prompt: string;
   318	    posture: string;
   319	    answerLen: number;
   320	    answer: string;
   321	    confidenceReason: string | null;
   322	    whyImLeaningThisWay: string[];
   323	  };
   324	  type Rerun = {
   325	    sessionId: number;
   326	    prefixPosture: string;
   327	    prefixAnswerLen: number;
   328	    postfixPosture: string;
   329	    postfixAnswerLen: number;
   330	  };
   331	  const responses = JSON.parse(
   332	    readFileSync(join(process.cwd(), "exports/live-run-2026-04-28/responses.json"), "utf-8"),
   333	  ) as R[];
   334	  const rerun = JSON.parse(
   335	    readFileSync(join(process.cwd(), "exports/live-run-2026-04-28/rerun.json"), "utf-8"),
   336	  ) as Rerun[];
   337	  const rerunBySession = new Map<number, Rerun>(rerun.map((x) => [x.sessionId, x]));
   338	
   339	  const out = join(process.cwd(), "exports/live-run-2026-04-28/LIVE_RESPONSES.pdf");
   340	  const doc = newDoc(
   341	    "Live battery responses — 2026-04-28 (post-fix)",
   342	    "Actual public-response bodies for all 13 prompts (Task #1140 verification)",
   343	    out,
   344	  );
   345	  header(
   346	    doc,
   347	    "Live battery responses (post-fix)",
   348	    "13-prompt rerun on 2026-04-28 • bodies produced by buildPublicResponseForSession against the persisted 2026-04-27 sessions",
   349	  );
   350	
   351	  // Cover summary table
   352	  const summary: Block[] = [
   353	    { kind: "h2", text: "Summary" },
   354	    {
   355	      kind: "table",
   356	      rows: [
   357	        ["#", "Session", "Prompt", "Posture (pre → post)", "Length (pre → post)"],
   358	        ...responses.map((r) => {
   359	          const rr = rerunBySession.get(r.sessionId);
   360	          return [
   361	            String(r.idx),
   362	            String(r.sessionId),
   363	            r.prompt.length > 50 ? r.prompt.slice(0, 47) + "…" : r.prompt,
   364	            rr ? `${rr.prefixPosture} → ${rr.postfixPosture}` : "—",
   365	            rr ? `${rr.prefixAnswerLen} → ${rr.postfixAnswerLen}` : `— → ${r.answerLen}`,
   366	          ];
   367	        }),
   368	      ],
   369	    },
   370	  ];
   371	  renderBlocks(doc, summary);
   372	
   373	  for (const r of responses) {
   374	    doc.addPage();
   375	    const rr = rerunBySession.get(r.sessionId);
   376	    const blocks: Block[] = [];
   377	    blocks.push({ kind: "h1", text: `Q${String(r.idx).padStart(2, "0")} — Session ${r.sessionId}` });
   378	    blocks.push({ kind: "h3", text: "Prompt" });
   379	    blocks.push({ kind: "p", text: r.prompt });
   380	    blocks.push({ kind: "h3", text: "Outcome" });
   381	    blocks.push({
   382	      kind: "table",
   383	      rows: [
   384	        ["Field", "Pre-fix", "Post-fix"],
   385	        ["Posture", rr?.prefixPosture ?? "—", rr?.postfixPosture ?? "—"],
   386	        [
   387	          "Answer length (chars)",
   388	          rr ? String(rr.prefixAnswerLen) : "—",
   389	          rr ? String(rr.postfixAnswerLen) : String(r.answerLen),
   390	        ],
   391	      ],
   392	    });
   393	    if (r.confidenceReason) {
   394	      blocks.push({ kind: "h3", text: "Confidence reason" });
   395	      blocks.push({ kind: "p", text: r.confidenceReason });
   396	    }
   397	    if (r.whyImLeaningThisWay.length > 0) {
   398	      blocks.push({ kind: "h3", text: "Why I'm leaning this way" });
   399	      for (const w of r.whyImLeaningThisWay) {
   400	        blocks.push({ kind: "li", text: w, indent: 0 });
   401	      }
   402	    }
   403	    blocks.push({ kind: "h3", text: "Public response (post-fix)" });
   404	    if (r.answer.length === 0) {
   405	      blocks.push({ kind: "p", text: "(no body)" });
   406	    } else {
   407	      // Split the answer into markdown blocks so headings inside the
   408	      // body render as headings rather than raw "###".
   409	      const innerBlocks = parseMarkdown(r.answer);
   410	      blocks.push(...innerBlocks);
   411	    }
   412	    renderBlocks(doc, blocks);
   413	  }
   414	
   415	  doc.end();
   416	  console.log(`Wrote ${out}`);
   417	}
```

---

## 15 — `patent/specification/claims-trimmed.md`

**File:** `patent/specification/claims-trimmed.md`  
**Total lines:** 240

```
     1	# RESONANCE Protocol — Trimmed Claim Set (23 Claims, 6 Independents)
     2	
     3	**Filing strategy.** This claim set is drafted with statutory-class coverage (method + system + computer-readable medium) for both Category A (May 2025 provisional priority) and Category B (utility filing-date priority) subject matter. It modestly exceeds the USPTO base-fee envelope (3 excess total claims at ~$20/each micro entity, and 3 excess independent claims at ~$120/each micro entity) to ensure each priority date is protected against the specific statutory-class bars that examiners frequently apply (e.g., a §101 rejection of a system claim that the same recitation in method or CRM form may survive). Total expected added fees ≈ $420 micro — see `patent/filing/FEE_CALCULATION.md`. No multiple-dependent claims are used.
     4	
     5	**Priority structure (Category A first, as Cat-A claims carry the earlier May 12, 2025 priority date and are accordingly placed at the top of the claim set).**
     6	
     7	- **Independent Claim 1** (method), **Claim 2** (system), and **Claim 3** (computer-readable medium) cover the original provisional architecture (Category A — May 12, 2025 priority date under 35 USC 119(e)): multi-phase recursive processing engine, phase-family classification, Section 0 enforcement, validator/hardlock/retry/audit pattern, identity tier classification, legal risk tier classification, and dominant-constraint output selection as disclosed in provisional 63/804,085. Claims 4–7 are dependents on Claim 2.
     8	- **Independent Claim 8** (method), **Claim 9** (system), and **Claim 10** (computer-readable medium) cover the post-provisional architecture (Category B subject matter — utility filing date priority): Execution Governor, Inevitable Decision Mode (IDM) Gate, ADES Containment, Hash-Chain Step Integrity, Decision Certificate Generation, and Route Family Registry. Claims 11–22 are dependents on Claim 9; Claim 23 is a dependent on Claim 8.
     9	- All dependent claims inherit the priority date of their independent base claim.
    10	
    11	**The full 50-claim broader set is preserved at `patent/specification/claims-full-50.md`** for attorney consideration. The attorney may elect to substitute the broader set and pay the higher excess-claim fees if doing so materially improves coverage in their judgment.
    12	
    13	---
    14	
    15	## CLAIMS
    16	
    17	### Claim 1 (Independent — Method — Category A, May 12, 2025 priority date)
    18	
    19	A computer-implemented method for generating symbolically resonant analytical outputs from a user input text string, the method comprising:
    20	
    21	receiving the user input text string at a computing system;
    22	
    23	processing the user input text string through an ordered sequence of locked analytical phases, each said locked analytical phase being prohibited from executing before all of its required prior phases have completed, and each said locked analytical phase being assigned to one of a plurality of phase families based on the type of analytical processing performed by the phase, with phase eligibility being gated based on the assigned phase family;
    24	
    25	for each said locked analytical phase, enforcing a structural-deviation rule that prohibits summarization, compression, paraphrasing, omission of required headings, and fallback to default model behavior, the structural-deviation rule being implemented as a runtime validation chain comprising at least a heading validator, a forbidden-pattern validator, and a completeness validator;
    26	
    27	for each said locked analytical phase, enforcing a per-phase retry limit using a retry strategy from a set comprising at least rehydrate-then-repair and repair-only, escalating to a hardlock state when the retry limit is exceeded, and recording each retry attempt in an audit log;
    28	
    29	classifying the user input text string into one of a plurality of identity tiers based on degree of resemblance to a known referent and into one of a plurality of legal risk tiers based on degree of transformation present in the user input text string;
    30	
    31	identifying at least one dominant constraint from the user input text string based on the constraint's degree of non-recoverability, time sensitivity, and absence of a competing constraint of comparable severity; and
    32	
    33	selecting a final output based on the identified dominant constraint, the assigned identity tier, the assigned legal risk tier, and the per-phase outputs of the locked phase sequence.
    34	
    35	### Claim 2 (Independent — System — Category A, May 12, 2025 priority date)
    36	
    37	A computer-implemented system for generating symbolically resonant analytical outputs from a user input text string, the system comprising:
    38	
    39	a processor; and
    40	
    41	a non-transitory computer-readable medium storing instructions that when executed by the processor implement a multi-phase recursive processing engine configured to:
    42	
    43	(a) process the user input text string through an ordered sequence of locked analytical phases, each phase receiving the user input text string and outputs of prior phases, and each phase being prohibited from executing before all of its required prior phases have completed;
    44	
    45	(b) assign each analytical phase to one of a plurality of phase families based on the type of analytical processing performed by the phase, and gate phase eligibility based on the assigned phase family;
    46	
    47	(c) for each analytical phase, enforce a structural-deviation rule that prohibits summarization, compression, paraphrasing, omission of required headings, and fallback to default model behavior, the structural-deviation rule being implemented as a runtime validation chain comprising at least a heading validator, a forbidden-pattern validator, and a completeness validator;
    48	
    49	(d) for each analytical phase, enforce a per-phase retry limit using a retry strategy from a set comprising at least rehydrate-then-repair and repair-only, escalate to a hardlock state when the retry limit is exceeded, and record each retry attempt in an audit log;
    50	
    51	(e) classify each analytical input into one of a plurality of identity tiers based on the degree of resemblance to a known referent, and into one of a plurality of legal risk tiers based on the degree of transformation present in the input;
    52	
    53	(f) identify at least one dominant constraint from the user input text string based on the constraint's degree of non-recoverability, time sensitivity, and absence of a competing constraint of comparable severity; and
    54	
    55	(g) select a final output based on the identified dominant constraint, the assigned identity tier, the assigned legal risk tier, and the per-phase outputs of the locked phase sequence.
    56	
    57	### Claim 3 (Independent — Computer-Readable Medium — Category A, May 12, 2025 priority date)
    58	
    59	A non-transitory computer-readable medium storing instructions that, when executed by one or more processors of a computing system, cause the computing system to:
    60	
    61	receive a user input text string;
    62	
    63	execute an ordered sequence of locked analytical phases on the user input text string, each said locked analytical phase being prohibited from executing before all of its required prior phases have completed and each said locked analytical phase being assigned to one of a plurality of phase families based on the type of analytical processing performed by the phase, with phase eligibility being gated based on the assigned phase family;
    64	
    65	enforce, for each said locked analytical phase, a structural-deviation rule that prohibits summarization, compression, paraphrasing, omission of required headings, and fallback to default model behavior, the structural-deviation rule being implemented as a runtime validation chain comprising at least a heading validator, a forbidden-pattern validator, and a completeness validator;
    66	
    67	enforce, for each said locked analytical phase, a per-phase retry limit using a retry strategy from a set comprising at least rehydrate-then-repair and repair-only, escalate to a hardlock state when the retry limit is exceeded, and record each retry attempt in an audit log;
    68	
    69	classify the user input text string into one of a plurality of identity tiers based on degree of resemblance to a known referent and into one of a plurality of legal risk tiers based on degree of transformation present in the user input text string;
    70	
    71	identify at least one dominant constraint from the user input text string based on the constraint's degree of non-recoverability, time sensitivity, and absence of a competing constraint of comparable severity; and
    72	
    73	select a final output based on the identified dominant constraint, the assigned identity tier, the assigned legal risk tier, and the per-phase outputs of the locked phase sequence.
    74	
    75	### Claim 4 (dependent on Claim 2)
    76	
    77	The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to evaluate a degree of resonance between a current candidate output and the user input text string after one or more phases complete, to inject additional refinement phases when the degree of resonance falls below a threshold, and to terminate the phase sequence when the degree of resonance meets or exceeds the threshold.
    78	
    79	### Claim 5 (dependent on Claim 2)
    80	
    81	The system of Claim 2, wherein the plurality of phase families comprises at least a decision family for phases performing constraint analysis and outcome selection, a symbolic interpretation family for phases performing symbolic and emotional register analysis, a literal observation family for phases performing objective factual extraction, a media analysis family for phases performing content object analysis, and a packaging family for phases performing output formatting.
    82	
    83	### Claim 6 (dependent on Claim 2)
    84	
    85	The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to extract symbolic registers and tonal characteristics from the user input text string using one or more symbolic interpretation phases and to incorporate the extracted symbolic registers and tonal characteristics into a phase context made available to subsequent phases, such that subsequent phases produce outputs consistent with the user's tonal and symbolic intent.
    86	
    87	### Claim 7 (dependent on Claim 2)
    88	
    89	The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to record in the audit log, for each analytical phase executed, at least a phase identifier, a phase family designation, an identity tier designation, a legal risk tier designation, a timestamp, a list of validators executed and their respective pass/fail results, a count of retries performed, and a representation of the phase output, the audit log thereby constituting a per-phase execution provenance record.
    90	
    91	### Claim 8 (Independent — Method — Category B, utility filing date priority)
    92	
    93	A computer-implemented method for operating a multi-tier artificial intelligence governance system, the method comprising:
    94	
    95	receiving a user input text string at a computing system;
    96	
    97	independently computing five dimension scores for the user input text string, the five dimension scores comprising a word-count score, a constraint-count score, an entity-count score, an ambiguity score, and a domain-risk score;
    98	
    99	computing a weighted composite score by applying a respective configurable weight to each of the five dimension scores and summing the weighted products;
   100	
   101	assigning one of a plurality of execution tiers to the session based on the weighted composite score and assigning an execution budget specifying a maximum number of large language model calls based on the assigned tier;
   102	
   103	evaluating four structural criteria comprising dominance of an identifiable constraint, presence of non-recoverable downside risk, existence of a time constraint or deadline, and absence of a competing factor of comparable severity, and when all four structural criteria are satisfied, replacing a first phase execution route with a second phase execution route having fewer phases not exceeding a configurable maximum and activating a set of behavioral exemptions for the session;
   104	
   105	for each processing phase in an ordered sequence executed in the session, extending a cryptographic proof chain by computing a phase hash by applying a cryptographic hash function to a combination comprising at least a previous phase hash, a phase identifier, a hash of the phase's structured input data, a hash of the phase's structured output data, a protocol version identifier, and a timestamp;
   106	
   107	applying a non-bypassable output enforcement layer to every candidate output artifact produced by the session before the candidate output artifact becomes externally observable, the non-bypassable output enforcement layer being non-bypassable by any execution path of the session and applying a fixed precedence comprising, as a first stage, a categorical artifact-class block that assigns each candidate output artifact to one of a plurality of artifact classes designated as either deliverable or non-deliverable and rejects any candidate output artifact whose artifact class is designated non-deliverable without analyzing the text content of the rejected artifact, and, as a second stage reached only after the candidate output artifact has been approved by the categorical artifact-class block, a diagnostic pattern scan that matches the text content of the candidate output artifact against a plurality of diagnostic text patterns and rejects any candidate output artifact whose text content matches any of the diagnostic text patterns; and
   108	
   109	generating a tamper-evident decision certificate for the session by, after verifying that the session's terminal state equals a valid decision state and that each validator in a set of blocking validators has produced a passing result, computing a final certificate hash through a sequence of cryptographic hash function applications binding session identity, a hash of the user input text, constraint selection tournament data, validated decision output fields, synthesis output, per-validator results, and a timestamp chain.
   110	
   111	### Claim 9 (Independent — System — Category B, utility filing date priority)
   112	
   113	A computer-implemented system for governing and certifying artificial intelligence decision analysis sessions, the system comprising:
   114	
   115	a processor; and
   116	
   117	a non-transitory computer-readable medium storing instructions that when executed by the processor implement:
   118	
   119	(a) **an execution governor** configured to receive a user input text string and to assign one of a plurality of execution tiers to a session by computing independently a first score based on a word count of the user input text string, a second score based on a count of constraint-indicating tokens in the user input text string, a third score based on a count of named entity indicators in the user input text string, a fourth score based on a count of ambiguity-indicating patterns in the user input text string, and a fifth score based on a domain risk classification of the user input text string, and computing a weighted composite score by applying configurable respective weights to each of the first through fifth scores and summing the weighted products, and to assign to the session, based on the assigned tier, an execution budget specifying a maximum number of large language model calls and a synthesis policy specifying a maximum number of synthesis attempts;
   120	
   121	(b) **an inevitable decision mode gate** configured to evaluate, for the user input text string, four structural criteria comprising whether a dominant constraint is identifiable in the user input text string, whether violating the dominant constraint produces a non-recoverable downside, whether an active time constraint or deadline is present, and whether no competing factor exists that could outrank the dominant constraint, and when all four structural criteria are satisfied to replace a standard phase execution route having a first number of phases with a compressed phase execution route having a second number of phases not exceeding a configurable maximum and to activate a set of behavioral exemptions modifying behavior of one or more dependent processing subsystems for the session;
   122	
   123	(c) **a hash chain module** configured to generate a genesis hash by applying a cryptographic hash function to a value derived from a session identifier, and for each processing phase in an ordered sequence of processing phases executed in the session, to compute a phase hash by applying the cryptographic hash function to a combination comprising at least a previous phase hash, a phase identifier, a hash of structured phase input data, a hash of structured phase output data, a protocol version identifier, an execution version identifier, and a timestamp, using the genesis hash as the previous phase hash for the first processing phase, and to store the ordered sequence of phase hashes as a verifiable proof chain for the session;
   124	
   125	(d) **a non-bypassable output enforcement layer** configured as a deterministic control gate through which every candidate output artifact produced by the processing pipeline must pass before becoming externally observable, the non-bypassable output enforcement layer being non-bypassable by any execution path of the system and being configured to maintain a plurality of artifact class designations comprising at least one deliverable class designation and at least one non-deliverable class designation and to apply, to each said candidate output artifact, a fixed precedence comprising (i) a categorical artifact-class block that, as a first stage, blocks delivery of any candidate output artifact carrying a non-deliverable class designation without performing text pattern analysis on the blocked artifact, and (ii) a diagnostic pattern scan that, as a second stage reached only after the candidate output artifact has been approved by the categorical artifact-class block, scans the text content of the candidate output artifact against a set of internal diagnostic patterns and blocks delivery of any candidate output artifact whose text content matches any pattern in the set of internal diagnostic patterns; and
   126	
   127	(e) **a decision certificate generator** configured to verify that the session's terminal state equals a predetermined valid decision state and that all validators in a set of blocking validators have produced passing results for the session, and to compute a certificate hash through a plurality of sequential cryptographic hash function applications, each application incorporating at least the output of the prior application and additional session data comprising session identity, user input hash, constraint selection tournament data, validated decision output fields, synthesis output, per-validator results, and a timestamp chain, and to store the certificate hash with a certificate record associated with the session.
   128	
   129	### Claim 10 (Independent — Computer-Readable Medium — Category B, utility filing date priority)
   130	
   131	A non-transitory computer-readable medium storing instructions that, when executed by one or more processors of a computing system, cause the computing system to perform operations comprising:
   132	
   133	receiving a user input text string;
   134	
   135	independently computing five dimension scores for the user input text string, the five dimension scores comprising a word-count score, a constraint-count score, an entity-count score, an ambiguity score, and a domain-risk score, applying a respective configurable weight to each dimension score, summing the weighted products to produce a weighted composite score, and assigning a session to one of a plurality of execution tiers based on the weighted composite score, and assigning to the session an execution budget specifying a maximum number of large language model calls based on the assigned tier;
   136	
   137	evaluating four structural criteria comprising dominance of an identifiable constraint, presence of non-recoverable downside risk, presence of a time constraint or deadline, and absence of a competing factor of comparable severity, and when all four structural criteria are satisfied, replacing a standard phase execution route with a compressed phase execution route having fewer phases not exceeding a configurable maximum and activating a set of behavioral exemptions for the session;
   138	
   139	for each processing phase in an ordered sequence executed in the session, computing a phase hash by applying a cryptographic hash function to a combination comprising at least a previous phase hash, a phase identifier, a hash of structured phase input data, a hash of structured phase output data, a protocol version identifier, an execution version identifier, a provider identifier identifying a large language model provider that processed the phase, and a timestamp, and storing the resulting ordered phase hashes as a verifiable proof chain;
   140	
   141	applying a non-bypassable output enforcement layer to every candidate output artifact produced in the session before the candidate output artifact becomes externally observable, the non-bypassable output enforcement layer being non-bypassable by any execution path of the computing system and applying a fixed precedence comprising, as a first stage, a categorical artifact-class block that assigns each candidate output artifact to one of a plurality of artifact classes designated as either deliverable or non-deliverable and categorically blocks delivery of any candidate output artifact whose artifact class is non-deliverable without analyzing its text content, and, as a second stage reached only after the candidate output artifact has been approved by the categorical artifact-class block, a diagnostic pattern scan that scans the text content of the candidate output artifact against a set of internal diagnostic patterns and blocks delivery of any candidate output artifact whose text content matches any of the diagnostic patterns; and
   142	
   143	after verifying that the session's terminal state equals a predetermined valid decision state and that each validator in a set of blocking validators has produced a passing result, computing a certificate hash through a plurality of sequential cryptographic hash function applications, each application incorporating at least the output of the prior application together with additional session data comprising session identity, a hash of the user input text, constraint selection tournament data, validated decision output fields, synthesis output, per-validator results, and a timestamp chain, and storing the certificate hash with a certificate record associated with the session.
   144	
   145	### Claim 11 (dependent on Claim 9)
   146	
   147	The system of Claim 9, wherein the execution governor is further configured to apply a first hard override that forces a highest of the plurality of execution tiers and a second hard override that forces a lowest of the plurality of execution tiers, each hard override superseding the weighted composite score computation, and wherein the execution governor is further configured to monitor a sufficiency score of the session during execution and to escalate the session to a higher tier when the sufficiency score falls below a configurable threshold for the assigned tier.
   148	
   149	### Claim 12 (dependent on Claim 9)
   150	
   151	The system of Claim 9, wherein the set of behavioral exemptions activated by the inevitable decision mode gate when the four structural criteria are satisfied comprises at least: bypassing a confidence cap rule, reducing a minimum required constraint candidate count, skipping a phase-zero goal validation step, downgrading a blocking validator recompute exhaustion from a hard session failure to a logged warning, and remapping a low-confidence terminal state code to a code distinguishing a system failure from analytical uncertainty.
   152	
   153	### Claim 13 (dependent on Claim 9)
   154	
   155	The system of Claim 9, wherein the inevitable decision mode gate is further configured to validate the compressed phase execution route before injecting it by verifying that the compressed phase execution route does not include any processing phase whose phase family is in a set of forbidden phase families and that the compressed phase execution route does not include more phases than the configurable maximum, and to abort the injection and preserve the standard phase execution route when either verification fails.
   156	
   157	### Claim 14 (dependent on Claim 9)
   158	
   159	The system of Claim 9, wherein the hash chain module is further configured to compute the hash of structured phase input data and the hash of structured phase output data by recursively sorting all object keys alphabetically at all nesting levels of each data structure, serializing the sorted data structure to a canonical string, and applying the cryptographic hash function to the canonical string, such that the canonical serialization is invariant to key ordering but sensitive to key identity and value changes.
   160	
   161	### Claim 15 (dependent on Claim 9)
   162	
   163	The system of Claim 9, wherein the combination from which the hash chain module computes each phase hash further includes an artificial intelligence provider identifier identifying the large language model provider that processed the corresponding processing phase, such that proof chains produced by different providers for otherwise identical inputs produce distinct phase hashes.
   164	
   165	### Claim 16 (dependent on Claim 9)
   166	
   167	The system of Claim 9, wherein the hash chain module is further configured to verify the proof chain by receiving a stored proof chain, a stored root hash, and step metadata for each processing phase, recomputing each phase hash from the step metadata, comparing each recomputed phase hash against the corresponding stored phase hash, and reporting a verification failure identifying a step index and a phase identifier of any mismatch.
   168	
   169	### Claim 17 (dependent on Claim 9)
   170	
   171	The system of Claim 9, wherein the non-bypassable output enforcement layer is further configured to evaluate a decision space data structure for structural contradictions including at least an overlap between an available actions set and a prohibited actions set, and a closed forced-choice condition in which all available actions are also prohibited, and when a repairable contradiction is detected, to generate a repaired decision space data structure by removing from the available actions set each action that also appears in the prohibited actions set.
   172	
   173	### Claim 18 (dependent on Claim 9)
   174	
   175	The system of Claim 9, wherein the non-bypassable output enforcement layer is further configured, when no candidate output artifact can be approved for delivery, to generate a withhold artifact carrying a deliverable class designation and containing a fixed plain-language statement, and to constrain an internal reason for generating the withhold artifact to values from a predefined enumerated set, preventing user-supplied data from appearing in the internal reason field.
   176	
   177	### Claim 19 (dependent on Claim 9)
   178	
   179	The system of Claim 9, wherein the decision certificate generator is further configured, before computing the certificate hash, to determine whether a certificate record already exists for the session identifier and, when a prior certificate record exists, to return the prior certificate record without recomputation, implementing an idempotency guarantee, and to return a categorical skip code from a predefined set of skip codes when any pre-condition for certificate generation is not satisfied.
   180	
   181	### Claim 20 (dependent on Claim 9)
   182	
   183	The system of Claim 9, further comprising a route family registry configured to assign each session to one of a plurality of route families before construction of a phase execution sequence for the session, the assignment being immutable for the session lifetime, and for each route family to store a definition comprising a set of allowed phase categories, a set of hard-excluded phase categories, a required output contract, a fallback policy, and a contamination severity rating, and to enforce that only processing phases belonging to the allowed phase categories of the session's assigned route family may execute.
   184	
   185	### Claim 21 (dependent on Claim 20)
   186	
   187	The system of Claim 20, wherein the plurality of route families comprises at least a first route family for symbolic and creative analysis, a second route family for decision and ethics analysis, and a fallback route family for personal advisory and reflective guidance, the fallback route family being assigned when no non-fallback route family achieves a confidence threshold and the fallback route family never being the first route family.
   188	
   189	### Claim 22 (dependent on Claim 9)
   190	
   191	The system of Claim 9, further comprising a deterministic cognition pipeline configured to extract a structured problem model from the user input text string by submitting the user input text string to a large language model and parsing a structured data object from the response, the structured problem model comprising entities, goals, constraints, known facts, unknowns, assumptions, causal links, decision axes, and failure modes, to generate at least two competing hypotheses from the structured problem model, to score each hypothesis on a plurality of scoring dimensions to produce a composite score, to subject each hypothesis to an adversarial test, and to select among the hypotheses by applying a score gap threshold to determine whether a single hypothesis or a meta-conclusion output mode is warranted.
   192	
   193	### Claim 23 (dependent on Claim 8)
   194	
   195	The method of Claim 8, further comprising authorizing each dynamic route adaptation during session execution by computing a projected phase count after the adaptation and rejecting the adaptation when the projected phase count exceeds the maximum number of large language model calls in the assigned execution budget, thereby preventing route adaptations from violating the governor-assigned budget.
   196	
   197	### Claim 24 (dependent on Claim 9) — Claim extraction and cross-source arbitration
   198	
   199	The system of Claim 9, wherein the non-bypassable output enforcement layer is composed in series with a truth integrity arbitration layer interposed between source selection and final serialization of the externally observable response, the truth integrity arbitration layer being configured to collect every viable candidate output body produced by an upstream synthesis source, an upstream baseline source, and an upstream advisory-recovery source, to extract from each candidate output body a structured set of normalized factual claims by way of a deterministic tokenization, stopword filter, and core-conclusion offset comparison, and to pair candidates by core conclusion using a token-set Jaccard similarity threshold combined with a subject-plus-verb fallback predicate that is polarity-guarded against negation tokens, said cross-source arbitration being performed without invocation of any large language model.
   200	
   201	### Claim 25 (dependent on Claim 24) — Consensus scoring and contradiction detection
   202	
   203	The system of Claim 24, wherein the truth integrity arbitration layer is further configured to compute a consensus score equal to a size of a largest agreeing claim cluster divided by a count of viable candidates and to assign an agreement type from a fixed enumerated set comprising at least a strong agreement type, a partial agreement type, and a none agreement type, the strong agreement type being assigned only when the consensus score equals or exceeds a first locked threshold and the partial agreement type being assigned only when the consensus score equals or exceeds a second locked threshold less than the first locked threshold, and to detect cross-candidate contradictions by identifying matched-subject claim pairs whose verb polarity is opposed by addition or removal of a negation token from a fixed set of negation tokens, each detected contradiction being counted in a contradiction tally that is exposed in the layer's emitted metadata record.
   204	
   205	### Claim 26 (dependent on Claim 24) — Evidence-to-confidence binding
   206	
   207	The system of Claim 24, wherein the truth integrity arbitration layer is further configured to bind an externally observable confidence assignment to the presence of corroborating evidence across viable candidate output bodies such that a high confidence assignment is permitted only when the agreement type is the strong agreement type or the partial agreement type and the count of viable candidates is at least two, and wherein when only a single viable candidate exists the layer is configured to cap the externally observable posture at a useful-but-conditional posture and to force the externally observable confidence to a low confidence value, the binding being enforced as a non-bypassable rule of the layer such that the source-priority ladder alone cannot raise the confidence assignment.
   208	
   209	### Claim 27 (dependent on Claim 24) — Repair-integrity check and fallback ladder
   210	
   211	The system of Claim 24, wherein the truth integrity arbitration layer is further configured to perform a per-candidate repair-integrity check that compares a pre-repair body of the candidate to a post-repair body of the candidate using the same deterministic claim-overlap engine and to declare repair drift when a Jaccard overlap of normalized core-conclusion tokens between the pre-repair body and the post-repair body falls below a locked drift threshold or when a contradiction is introduced between the pre-repair body and the post-repair body by addition or removal of a negation token, and wherein when repair drift is declared on a selected candidate the layer is configured to fall through to a next candidate in a locked fallback order comprising the synthesis source followed by the baseline source followed by the advisory-recovery source, each candidate being evaluated at most once.
   212	
   213	### Claim 28 (dependent on Claim 24) — Withhold-as-truth-protection envelope
   214	
   215	The system of Claim 24, wherein the truth integrity arbitration layer is further configured to emit, when no viable candidate output body survives the cross-source arbitration, the consensus scoring, the evidence-to-confidence binding, or the repair-integrity check, a withhold response artifact whose body is the canonical no-usable-answer envelope text exported by a shared source-precedence module of the system and whose externally observable posture is fixed to a not-enough-signal posture and whose externally observable confidence is fixed to a none confidence value, the withhold response artifact being treated by the system as a deliverable artifact such that the system never emits a fabricated body in place of an unsupported claim.
   216	
   217	### Claim 29 (dependent on Claim 24) — Non-bypassable execution of the arbitration layer
   218	
   219	The system of Claim 24, wherein the truth integrity arbitration layer is invoked from exactly one call site in the public response builder, the call site being on a single execution path that every public response of the system must traverse before serialization, the layer being configured such that no environment flag, no per-session override, and no alternate code path may skip the layer, and the layer further being configured to emit a locked metadata record naming the surviving claim cluster, the chosen source, the agreement type, the consensus score, the coherence score, the contradiction count, a confidence-adjusted flag, a fallback-used flag, a withheld flag, and a repair-drift-rejected flag, the externally observable posture and confidence of every public response being derived from the surviving claim cluster and never from the source-priority ladder alone.
   220	
   221	---
   222	
   223	## Claim Count Summary
   224	
   225	| Type | Count |
   226	|---|---|
   227	| Independent claims | 6 (Claims 1, 2, 3, 8, 9, 10) |
   228	| Dependent claims | 23 (Claims 4–7 on Cat-A System; Claims 11–22 on Cat-B System; Claim 23 on Cat-B Method; Claims 24–29 on Cat-B System — truth integrity arbitration layer cluster) |
   229	| **Total claims** | **29** |
   230	| Multiple-dependent claims | 0 |
   231	| Excess total claims (over 20) | 4 |
   232	| Excess independent claims (over 3) | 3 |
   233	| Estimated USPTO excess-claim fees, micro entity (VERIFY) | ≈ $80 (excess total) + ≈ $360 (excess indep) = **≈ $440** |
   234	
   235	## Priority Date Mapping
   236	
   237	| Claims | Priority date | Subject matter |
   238	|---|---|---|
   239	| 1–7 | May 12, 2025 (Category A — provisional 63/804,085 under 35 USC 119(e)) | Multi-phase recursive engine, locked phase chain, phase-family taxonomy, Section 0 / structural-deviation enforcement, validator-hardlock-retry-audit pattern, identity tier classification, legal risk tier classification, dominant-constraint output selection, resonance convergence, symbolic-tonal context propagation — covered in method (1), system (2), CRM (3) statutory classes |
   240	| 8–23 | Utility filing date (Category B) | Execution Governor, IDM Gate, Hash-Chain Step Integrity, ADES Non-Bypassable Output Enforcement Layer (fixed precedence: categorical class block first, pattern scan second), Decision Certificate Generation, Route Family Registry, Deterministic Cognition Pipeline — covered in method (8), system (9), CRM (10) statutory classes |
```

---

## 16 — `patent/specification/claims-full-50.md`

**File:** `patent/specification/claims-full-50.md`  
**Total lines:** 2274

```
     1	================================================================================
     2	RESONANCE PROTOCOL — UTILITY PATENT APPLICATION SPECIFICATION
     3	================================================================================
     4	Prepared for: Patent Attorney Review and Filing
     5	Provisional Application No.: 63/804,085 (Filed: May 12, 2025)
     6	Utility Filing Deadline: May 12, 2026
     7	Document Prepared: April 15, 2026
     8	
     9	================================================================================
    10	PRIORITY DATE NOTICE — PLEASE READ BEFORE FILING
    11	================================================================================
    12	
    13	This specification covers two categories of subject matter with different
    14	priority dates. The attorney should note and structure claims accordingly:
    15	
    16	CATEGORY A — MAY 12, 2025 PRIORITY DATE (Covered by Provisional #63/804,085):
    17	The original provisional described a recursive emotional cognition architecture
    18	called the "RESONANCE Protocol" for generating symbolically resonant, tonally
    19	precise AI output, including: a multi-phase recursive processing model, phase-
    20	family classification taxonomy, symbolic/tonal analysis layers, constraint-based
    21	output selection, emotional register mapping, and the core concept of iterative
    22	resonance refinement across layered AI processing stages. Any claims directly
    23	corresponding to these concepts are entitled to the May 2025 priority date.
    24	
    25	CATEGORY B — UTILITY FILING DATE PRIORITY ONLY (New matter built after
    26	Provisional):
    27	The following components were developed and implemented in the current codebase
    28	beginning March 6, 2026, and are not described in the provisional. These are
    29	new matter and receive only the utility filing date as their priority date:
    30	  - Execution Governor (weighted multi-dimensional classifier with tier
    31	    budgets, runtime escalation, and phase skip authority)
    32	  - Inevitable Decision Mode Gate (IDM Gate) with four-criteria inevitability
    33	    evaluator and execution override injection
    34	  - ADES Containment System (artifact class taxonomy, delivery gate, diagnostic
    35	    leak prevention, decision space contradiction scanning and repair)
    36	  - Cryptographic Hash-Chain Step Integrity (versioned proof chain with logical
    37	    phase hash and chain verification)
    38	  - Deterministic Cognition Pipeline (9-step hypothesis-driven pipeline with
    39	    adversarial testing and trust state computation)
    40	  - Decision Certificate Generation (multi-step SHA-256 hash binding session
    41	    inputs, constraint selection, and validated output)
    42	  - Route Family Registry (five locked route families with phase category
    43	    gating, contamination severity scoring, and fallback policy)
    44	  - Multi-Provider Abstraction Layer with failover and concurrency throttling
    45	
    46	ATTORNEY NOTE: Claims in Section 6 are organized to separate Category A
    47	subject matter (entitled to May 2025 priority) from Category B subject matter
    48	(utility filing date). The attorney should verify this separation conforms to
    49	37 CFR 1.57 and USPTO continuation-in-part practice for provisional conversions.
    50	
    51	================================================================================
    52	
    53	
    54	================================================================================
    55	SECTION 1: FIELD OF THE INVENTION
    56	================================================================================
    57	
    58	The present invention relates to artificial intelligence governance systems and,
    59	more particularly, to a multi-layered protocol for governing, auditing, and
    60	certifying AI-generated analytical outputs across configurable execution tiers,
    61	with specific application to structured decision analysis, deterministic
    62	hypothesis evaluation, non-bypassable output enforcement, and cryptographic proof-of-process
    63	for AI reasoning pipelines.
    64	
    65	The invention additionally encompasses methods and systems for classifying
    66	decision inputs by structural complexity, routing the inputs through dynamically
    67	selected phase sequences under governor authority, enforcing output integrity
    68	through artifact class gating and diagnostic containment, generating verifiable
    69	decision certificates with cryptographic hash chain integrity, and adaptively
    70	detecting inevitable decision conditions that warrant execution path compression
    71	while preserving analytical validity.
    72	
    73	
    74	================================================================================
    75	SECTION 2: BACKGROUND OF THE INVENTION
    76	================================================================================
    77	
    78	2.1 Problems with Existing AI Decision Systems
    79	
    80	Large language model (LLM) based AI systems have demonstrated remarkable
    81	capability in generating fluent natural language responses, but have not solved
    82	the problem of analytical governance — the ability to ensure that multi-step AI
    83	reasoning pipelines produce outputs that are: (a) calibrated to the actual
    84	structural complexity of the input; (b) traceable through a verifiable audit
    85	chain; (c) protected against output contamination by internal diagnostic signals;
    86	(d) certified to reflect a valid, non-corrupted reasoning process; and (e)
    87	adaptable to conditions where the decision outcome is structurally determined
    88	before full analytical decomposition.
    89	
    90	Existing systems fail in several documented ways:
    91	
    92	PROBLEM 1 — UNIFORM EXECUTION WITHOUT COMPLEXITY SENSITIVITY. Prior systems
    93	apply uniform processing pipelines to all inputs regardless of actual
    94	complexity, wasting computational resources on simple inputs and applying
    95	insufficient processing depth to complex ones. No prior system implements a
    96	weighted multi-dimensional classifier that assigns processing budgets and
    97	synthesis policies based on input length, constraint density, entity count,
    98	ambiguity signals, and domain risk flags simultaneously.
    99	
   100	PROBLEM 2 — ABSENCE OF CRYPTOGRAPHIC PROOF OF PROCESS. Prior AI systems
   101	produce outputs without any tamper-evident record of the intermediate reasoning
   102	steps that produced them. No prior system implements a versioned, chained hash
   103	structure where each processing phase contributes a cryptographic hash that
   104	depends on all prior phase outputs, enabling retrospective verification that a
   105	given output was produced by a specific, unmodified reasoning sequence.
   106	
   107	PROBLEM 3 — DIAGNOSTIC SIGNAL CONTAMINATION OF USER-FACING OUTPUT. AI systems
   108	that implement internal quality checks, enforcement states, or diagnostic
   109	classifications risk leaking those internal signals into user-facing outputs.
   110	No prior system implements an artifact class taxonomy with a delivery gate that
   111	categorically blocks non-deliverable artifact classes from reaching users,
   112	combined with pattern-based diagnostic leak detection that operates independently
   113	of artifact classification.
   114	
   115	PROBLEM 4 — RIGID EXECUTION FOR STRUCTURALLY DETERMINED DECISIONS. Prior
   116	systems apply full analytical decomposition even to inputs where the decision
   117	outcome is structurally determined by a single dominant constraint with non-
   118	recoverable downside, time sensitivity, and no competing factor that could
   119	outrank it. This wastes resources and introduces analytical noise. No prior
   120	system implements a pre-execution inevitability gate that evaluates four
   121	structural criteria and, when all are satisfied, injects a compressed execution
   122	route while applying a defined set of system-wide behavioral exemptions.
   123	
   124	PROBLEM 5 — UNCONTROLLED PHASE CORRUPTION WITHOUT RECOVERY. Multi-phase AI
   125	pipelines are susceptible to phase-level output corruption where a phase
   126	responds to a different domain, task type, or entity set than the input
   127	requires. No prior system implements domain-density-based corruption detection
   128	combined with automatic retry-with-context recovery, unrecoverable corruption
   129	flagging, and a prohibition on merging corrupted phase outputs into downstream
   130	decision state.
   131	
   132	PROBLEM 6 — ABSENCE OF ROUTE-FAMILY BASED CONTAMINATION GATING. Prior systems
   133	do not implement a locked route family classification that gates which phase
   134	categories may execute and defines contamination severity when a phase output
   135	violates the route family's allowed category set. No prior system supports five
   136	distinct route families with per-family fallback policies, quality gate profiles,
   137	and contamination severity ratings.
   138	
   139	2.2 Prior Art Limitations
   140	
   141	Prior art in AI pipeline governance includes prompt chaining frameworks, AI
   142	agent orchestration systems, and output filtering mechanisms. These prior art
   143	systems do not address the problems above. Prompt chaining frameworks (e.g.,
   144	LangChain, AutoGen) provide sequential prompt execution without complexity
   145	classification, execution budgets, phase skip authority, or cryptographic
   146	integrity. AI agent systems provide parallel tool execution without centralized
   147	governor authority, route family gating, or delivery gate enforcement. Output
   148	filtering systems operate on raw text without artifact class taxonomy, without
   149	hash-chain proof structures, and without inevitability-based execution overrides.
   150	
   151	No prior art system combines all of: (1) a weighted multi-dimensional complexity
   152	classifier with hard overrides; (2) a pre-execution inevitability gate with
   153	criteria-based execution path compression; (3) a versioned cryptographic hash
   154	chain binding each phase output to all prior phase outputs; (4) a five-class
   155	artifact taxonomy with categorical delivery gate enforcement; (5) a five-family
   156	route registry with per-family contamination severity and fallback policy; and
   157	(6) a multi-step certificate generation system binding session identity, input
   158	hash, constraint selection, validated fields, and synthesis output into a single
   159	tamper-evident credential.
   160	
   161	
   162	================================================================================
   163	SECTION 3: SUMMARY OF THE INVENTION
   164	================================================================================
   165	
   166	The present invention, designated the RESONANCE Protocol, provides a multi-
   167	layered AI governance and decision analysis system implementing the following
   168	principal inventive aspects:
   169	
   170	ASPECT 1 — EXECUTION GOVERNOR: A weighted multi-dimensional input classifier
   171	that assigns one of three execution tiers (LOW, MEDIUM, HIGH) to each session
   172	based on independently computed scores for input length, constraint count,
   173	entity count, ambiguity signals, and domain risk flags. The governor maintains
   174	configurable per-tier execution budgets, synthesis policies, and phase skip
   175	authority, and supports runtime escalation between tiers when intermediate
   176	processing reveals greater complexity than initially classified.
   177	
   178	ASPECT 2 — INEVITABLE DECISION MODE GATE (IDM Gate): A pre-execution gate
   179	that evaluates four structural criteria — dominant constraint identifiability,
   180	non-recoverable downside, time sensitivity, and absence of a competing factor
   181	that outranks the dominant constraint — and when all four criteria are
   182	satisfied, classifies the decision as inevitable and injects a compressed
   183	execution route (maximum six phases) while simultaneously applying a defined
   184	set of behavioral exemptions across dependent subsystems, including confidence
   185	cap bypass, terminal state remapping, blocking validator downgrade, and minimum
   186	constraint candidate reduction.
   187	
   188	ASPECT 3 — ADES CONTAINMENT SYSTEM: An Adaptive Decision Enforcement System
   189	(ADES) implementing: (a) five internal containment states representing decision
   190	space health; (b) a seven-class artifact taxonomy categorizing all processing
   191	outputs as deliverable or non-deliverable; (c) a delivery gate enforcing
   192	categorical artifact class restrictions and text-pattern based diagnostic leak
   193	detection; (d) a decision space contradiction scanner detecting four categories
   194	of structural contradiction; (e) an automatic contradiction repair mechanism;
   195	and (f) a withhold path producing a constrained plain-language output when no
   196	valid deliverable artifact can be approved.
   197	
   198	ASPECT 4 — CRYPTOGRAPHIC HASH-CHAIN STEP INTEGRITY: A versioned, chained hash
   199	system implementing four proof version levels, where each phase in the execution
   200	sequence produces a cryptographic hash combining the previous phase hash, phase
   201	identifier, structured input hash, structured output hash, timestamp, protocol
   202	version, execution version, and optionally the AI provider identifier. The final
   203	phase hash constitutes a root hash for the session's proof chain, enabling
   204	retrospective verification of process integrity.
   205	
   206	ASPECT 5 — DETERMINISTIC COGNITION PIPELINE: A nine-step ordered pipeline
   207	implementing: problem model extraction, hypothesis generation (minimum two
   208	competing hypotheses), multi-dimensional hypothesis scoring (evidence support,
   209	assumption fragility, explanatory power, constraint fit), adversarial testing
   210	(contradiction, unsupported assumption, inferior explanation, scenario failure),
   211	deterministic selection with score gap enforcement, uncertainty map construction,
   212	trust state computation, and output status certification.
   213	
   214	ASPECT 6 — DECISION CERTIFICATE GENERATION: A tamper-evident certificate
   215	generation system implementing a five-step SHA-256 hash chain binding session
   216	identity, input hash, constraint selection tournament data, validated output
   217	fields, synthesis output, validation results, and timestamp chain into a single
   218	certificate hash. Certificates are conditionally generated only when terminal
   219	state equals VALID_DECISION and all blocking validators have passed.
   220	
   221	ASPECT 7 — ROUTE FAMILY REGISTRY: A locked five-family route classification
   222	system assigning each session to exactly one route family before phase graph
   223	construction, with each family defining allowed phase categories, optional phase
   224	categories, hard-excluded phase categories, required output contract, quality
   225	gate profile, fallback policy, and contamination severity rating.
   226	
   227	ASPECT 8 — MULTI-PROVIDER ABSTRACTION LAYER: A provider-agnostic model calling
   228	system routing requests to OpenAI, Anthropic, or Gemini based on session
   229	configuration, with prompt inspection, concurrency throttling, and provider
   230	failover capabilities.
   231	
   232	ASPECT 9 — BEHAVIORAL RESONANCE TRACKING (CROSS-RUN PATTERN ENGINE): A
   233	cross-session pattern analysis system that extracts multi-dimensional feature
   234	vectors from completed decision sessions, detects behavioral drift across
   235	independent runs by comparing per-run symbolic, tonal, and compositional
   236	signatures, consolidates recurring symbolic clusters into named canonical
   237	patterns with deterministic identifiers, and anchors behavioral baselines to
   238	surface AI behavioral instability as a first-class governance health signal.
   239	
   240	
   241	================================================================================
   242	SECTION 4: BRIEF DESCRIPTION OF THE DRAWINGS
   243	================================================================================
   244	
   245	The accompanying drawings, referenced herein and which are to be rendered by a
   246	patent draftsman, illustrate the following:
   247	
   248	FIG. 1 — SYSTEM ARCHITECTURE OVERVIEW
   249	
   250	FIG. 1 is a block diagram of the complete RESONANCE Protocol system showing the
   251	major subsystems and their data flow relationships. The diagram shows user input
   252	entering at top-left, flowing to the Route Family Classifier and Execution
   253	Governor in parallel (both operating pre-execution), then to the Phase Graph
   254	Constructor which builds the ordered phase execution sequence. The phase sequence
   255	flows through the Phase Execution Loop (center), which interfaces with the Hash-
   256	Chain Module (right side) at each phase. From the Phase Execution Loop, output
   257	flows to the ADES Containment System, then to the Delivery Gate, then to the
   258	Decision Certificate Generator. The IDM Gate is shown as a conditional bypass
   259	path between the Execution Governor and the Phase Graph Constructor, activating
   260	when inevitability criteria are met. The Corruption Detector is shown as a
   261	monitoring layer over the Phase Execution Loop. The Audit Logger is shown as a
   262	side channel receiving events from all major subsystems.
   263	
   264	FIG. 2 — EXECUTION GOVERNOR CLASSIFICATION FLOW
   265	
   266	FIG. 2 is a flowchart of the Execution Governor's classification process. The
   267	flowchart begins with user input entering a Hard Override Check block, which
   268	branches to FORCE_HIGH (for high-risk domain patterns) or FORCE_LOW (for simple
   269	factual patterns with short word count). Inputs not matching hard overrides
   270	proceed to five parallel score computation blocks: S1 Input Length Score, S2
   271	Constraint Count Score, S3 Entity Count Score, S4 Ambiguity Score, S5 Domain
   272	Flag Score. The five scores flow into a Weighted Composite Calculator showing
   273	the weight coefficients (0.15, 0.20, 0.15, 0.25, 0.25). The composite score
   274	flows to a Tier Assignment block with thresholds (LOW if composite ≤ 0.25,
   275	HIGH if composite ≥ 0.55, MEDIUM otherwise). Below tier assignment, a
   276	Deployment Bias block shows the LOW-to-MEDIUM promotion rule when composite
   277	margin is less than 0.05. The resulting tier flows to the Budget Assignment
   278	block showing per-tier budgets (LOW: 8 calls / 120s, MEDIUM: 18 calls / 300s,
   279	HIGH: 36 calls / 1800s) and synthesis policies. A Runtime Escalation Monitor is
   280	shown as a feedback loop from the Phase Execution Loop back to the Budget
   281	Assignment block, activating when sufficiency score contradicts assigned tier.
   282	
   283	FIG. 3 — IDM GATE DECISION TREE
   284	
   285	FIG. 3 is a decision tree showing the Inevitable Decision Mode Gate logic. At
   286	the top, a Decision Classification block branches: non-decision inputs receive
   287	"IDM Inactive — Full Analysis Route" and exit. Decision inputs proceed to the
   288	four-criteria evaluation blocks arranged in sequence: (1) Dominant Constraint
   289	Identifiable? (2) Non-Recoverable Downside? (3) Time-Sensitive? (4) No
   290	Competing Factor Outranks? Each criterion shows true/false branches; any false
   291	branch exits to "IDM Inactive — Standard Decision Route." When all four criteria
   292	are true, the tree flows to "Inevitability Confirmed" which activates: Execution
   293	Override Injection (showing DECISION_OVERRIDE_MINIMAL_ROUTE: phase_1, phase_2,
   294	phase_3, phase_23, phase_24, phase_19), Family Restriction Application
   295	(forbidden families: literal_observation, symbolic_interpretation, media_analysis,
   296	content_object), and Behavioral Exemptions Activation (7 exemptions listed).
   297	A secondary branch shows the Override Validation block that aborts the override
   298	if the injected route contains forbidden family phases or exceeds 6 phases.
   299	
   300	FIG. 4 — HASH-CHAIN STEP INTEGRITY STRUCTURE
   301	
   302	FIG. 4 is a data flow diagram showing the versioned hash chain structure for a
   303	session with N phases. The diagram shows four proof version levels labeled V1
   304	through V4. For each version, the inputs to the hash function are shown as a
   305	data composition diagram. V1 (Legacy): prevHash + phaseId + outputHash +
   306	timestamp, concatenated without separator. V2 (Canonical): prevHash | phaseId |
   307	inputHash | outputHash | timestamp, pipe-separated. V3 (Provider-Aware): adds
   308	"|provider" suffix to V2 structure. V4 (Logical Phase): uses LogicalPhaseHash
   309	structure showing all eight fields combined. The chain structure is shown
   310	vertically: Genesis Hash (seeded with sessionId), Phase 1 Hash (depends on
   311	Genesis), Phase 2 Hash (depends on Phase 1), continuing to Phase N Hash (Root
   312	Hash). The Root Hash and the complete chain are shown flowing into the
   313	Verification Block which implements the verifyCanonicalProofChain function,
   314	with success/failure outputs labeled "VALID" and "FAILED: step N, expected
   315	[hash prefix]..." respectively.
   316	
   317	FIG. 5 — ADES CONTAINMENT SYSTEM LAYERS
   318	
   319	FIG. 5 is a layered architecture diagram showing the ADES Containment System.
   320	The diagram shows six concentric layers from outermost to innermost:
   321	(1) Input Layer: all candidate artifacts produced during session execution.
   322	(2) Artifact Class Gate: the seven-class taxonomy evaluation block separating
   323	deliverable classes (user_final_answer, withhold_message) from non-deliverable
   324	classes (internal_enforcement_diagnostic, audit_note, quality_gate_note,
   325	phase_intermediate, system_error_template). A "BLOCKED" path exits for all
   326	non-deliverable classes.
   327	(3) ADES Diagnostic Leak Scanner: pattern matching against 13 defined patterns
   328	representing internal state strings. A "BLOCKED" path exits for artifacts
   329	containing any matched pattern.
   330	(4) Source Hierarchy Selector: the priority ordering of validated_synthesis >
   331	fallback_synthesis > withheld. Shows which artifact source is preferred and
   332	how rejected sources are logged.
   333	(5) Withhold Path: shows the constrained withhold message generation process,
   334	with the WithholdReason enum constraint and the fixed plain-language template.
   335	(6) Contradiction Scan Layer (shown as a side module): Decision Space
   336	Contradiction Scanner with four contradiction types and the repair mechanism.
   337	The five ADES containment states are shown in a legend: ades_ok, ades_warning_
   338	recoverable, ades_contradiction_repairable, ades_contradiction_unresolved,
   339	ades_blocking_withhold_required.
   340	
   341	FIG. 6 — DETERMINISTIC COGNITION PIPELINE
   342	
   343	FIG. 6 is a flowchart of the nine-step Deterministic Cognition Pipeline. Each
   344	step is shown as a numbered block with inputs and outputs labeled:
   345	Step 1: Problem Model Extraction — input: user text; output: ProblemModel
   346	(entities, goals, constraints, known_facts, unknowns, assumptions, causal_links,
   347	decision_axes, failure_modes).
   348	Step 2: Hypothesis Generation — input: ProblemModel + user text; output:
   349	2–4 Hypothesis objects (id, summary, assumptions, supporting_evidence, risk,
   350	disconfirmers).
   351	Step 3: Hypothesis Scoring — input: Hypotheses + constraints + facts; output:
   352	Hypotheses with HypothesisScores (evidence_support × 0.35, (10 − assumption_
   353	fragility) × 0.25, explanatory_power × 0.20, constraint_fit × 0.20).
   354	Step 4: Adversarial Testing — input: Scored hypotheses; output: Hypotheses with
   355	AdversarialResult (contradiction, unsupported_assumption, inferior_explanation,
   356	scenario_failure, verdict: pass/partial/fail).
   357	Step 5: Deterministic Selection — input: Adversarially tested hypotheses; output:
   358	SelectionState (single_hypothesis / meta_conclusion / multi_outcome_unresolved /
   359	selection_failed). Score gap < 1.0 triggers meta_conclusion path.
   360	Step 6: Uncertainty Map Construction — input: SelectionState + hypotheses;
   361	output: UncertaintyMap (supported_claims, assumptions, critical_unknowns,
   362	fragile_points, confidence_level: high/medium/low).
   363	Step 7: Trust State Computation — input: SelectionState + UncertaintyMap +
   364	fragility score; output: TrustStateMap (trust_level: trusted/tentative/untrusted,
   365	fragility_score, degradation_reasons).
   366	Step 8: Output Status Certification — input: SelectionState + adversarial results
   367	+ fragility; output: CognitionOutputStatus (certified / degraded).
   368	Step 9: Step Order Validation — validates that steps executed in canonical order
   369	[1,2,3,4,5,6,7,8,9]; failure marks session_valid = false.
   370	
   371	FIG. 7 — DECISION CERTIFICATE HASH CHAIN
   372	
   373	FIG. 7 is a data flow diagram showing the five-step SHA-256 hash chain used in
   374	Decision Certificate Generation. The inputs are shown entering the chain:
   375	Left column inputs: sessionId, inputHash, constraintSelectionSnapshot (including
   376	candidates array, eliminations tournament, dominant constraint, tieBreakUsed flag,
   377	crossValidationPassed flag).
   378	Center column inputs: validatedFields (decision, primaryRisk, why,
   379	reversalCondition, nextAction, confidence).
   380	Right column inputs: v2OutputHash, validationResults map, timestampChain
   381	(sessionCreated, phasesCompleted, selectionLocked, synthesisCompleted,
   382	certificateGenerated).
   383	The five computation steps are shown in sequence:
   384	Step1 = SHA256(sessionId + inputHash + JSON(constraintSelectionSnapshot))
   385	Step2 = SHA256(Step1 + JSON(validatedFields))
   386	Step3 = SHA256(Step2 + SHA256(v2Output))
   387	Step4 = SHA256(Step3 + JSON(validationResults))
   388	Step5 = SHA256(Step4 + JSON(timestampChain)) → certificateHash
   389	The final certificateHash is shown stored with the DecisionCertificate record
   390	in the database. A conditional gate at the entry point shows the three
   391	pre-conditions required: terminalState = VALID_DECISION, all blocking validators
   392	passed, and no prior certificate exists for the session.
   393	
   394	FIG. 8 — ROUTE FAMILY TAXONOMY
   395	
   396	FIG. 8 is a classification diagram showing the five route families and their
   397	properties. Each family is shown as a card with the following fields:
   398	Family 1: SYMBOLIC_CREATIVE_PLATFORM — Purpose: symbolic, emotional, aesthetic,
   399	and creative analysis. Allowed categories: symbolic_interpretation, literal_
   400	observation, media_analysis, content_object, packaging, psychological, decision.
   401	Contamination severity: MEDIUM. Fallback: safe_withhold.
   402	Family 2: DECISION_ETHICS_TRADEOFF — Purpose: structured decision analysis,
   403	ethical dilemmas, tradeoff evaluation. Allowed categories: decision, packaging,
   404	psychological. Contamination severity: CRITICAL. Fallback: embed_uncertainty.
   405	Family 3: DIAGNOSTIC_SOFTWARE_ARCHITECTURE — Purpose: technical problem
   406	diagnosis, architecture analysis, debugging. Allowed categories: diagnostic,
   407	evidence, research, packaging. Contamination severity: HIGH. Fallback:
   408	conditional.
   409	Family 4: RESEARCH_ANALYSIS_EVIDENCE — Purpose: research synthesis, evidence
   410	evaluation, citation analysis. Allowed categories: research, evidence,
   411	diagnostic, packaging. Contamination severity: HIGH. Fallback: conditional.
   412	Family 5: PERSONAL_ADVISORY_REFLECTION — Purpose: personal guidance, reflective
   413	advice, life decision support. Allowed categories: all. Contamination severity:
   414	LOW. Fallback: open. (Used as fallback when no family clears confidence
   415	threshold.)
   416	Below the five cards, the classification flow is shown: signal pattern matching →
   417	confidence scoring → threshold check → family assignment or fallback to
   418	personal_advisory_reflection (never symbolic_creative_platform).
   419	
   420	
   421	================================================================================
   422	SECTION 5: DETAILED DESCRIPTION OF THE PREFERRED EMBODIMENTS
   423	================================================================================
   424	
   425	The following detailed description sets forth specific embodiments of the
   426	invention. It will be understood that the embodiments described are illustrative
   427	and that modifications, variations, and equivalents will be apparent to persons
   428	skilled in the art of AI systems engineering.
   429	
   430	Throughout this description:
   431	- "session" refers to a single invocation of the RESONANCE Protocol for a
   432	  specific user input from initiation through certificate generation.
   433	- "phase" refers to a discrete processing unit in the execution sequence, each
   434	  consuming one LLM call budget unit and producing a tagged artifact.
   435	- "governor tier" refers to the assigned processing capacity level (LOW, MEDIUM,
   436	  or HIGH) that constrains budget allocation, synthesis policy, and phase count.
   437	- "delivery gate" refers to the categorical check that determines whether a
   438	  tagged artifact may be presented to a user.
   439	- "proof chain" refers to the ordered sequence of cryptographic hashes linking
   440	  each phase output to all prior phase outputs in the session.
   441	
   442	5.1 EXECUTION GOVERNOR
   443	
   444	5.1.1 Overview
   445	
   446	The Execution Governor is the first major subsystem activated for each session.
   447	It operates as a centralized authority governing all routing, phase scheduling,
   448	budget enforcement, and runtime escalation decisions. No routing decision in the
   449	system may be made without governor authorization.
   450	
   451	5.1.2 Classifier Architecture
   452	
   453	The governor implements a five-dimensional weighted scoring function that
   454	independently evaluates five signal dimensions and combines them into a composite
   455	score. The five dimensions and their default weights are:
   456	
   457	  W1 (Input Length, weight 0.15): Score based on word count of the user input.
   458	    word_count ≤ 5    → score 0.0
   459	    word_count ≤ 15   → score 0.2
   460	    word_count ≤ 40   → score 0.4
   461	    word_count ≤ 80   → score 0.7
   462	    word_count > 80   → score 1.0
   463	
   464	  W2 (Constraint Count, weight 0.20): Score based on count of modal verbs and
   465	  obligation patterns (must, should, require, need to, has to, cannot, must not,
   466	  at least, at most, no more than, ensure, guarantee, verify, confirm, validate).
   467	    count = 0   → score 0.0
   468	    count ≤ 2   → score 0.3
   469	    count ≤ 5   → score 0.6
   470	    count > 5   → score 1.0
   471	
   472	  W3 (Entity Count, weight 0.15): Score based on count of proper noun sequences,
   473	  organization/brand/platform indicator words, and comparison signal words.
   474	    count = 0   → score 0.0
   475	    count ≤ 2   → score 0.2
   476	    count ≤ 5   → score 0.5
   477	    count > 5   → score 1.0
   478	
   479	  W4 (Ambiguity Score, weight 0.25): Score based on presence of hedging modals
   480	  (might, could, perhaps, possibly, maybe), dialectical markers (on one hand, it
   481	  depends), interpretation signals, and multi-perspective indicators.
   482	    0 signals → score 0.0
   483	    1 signal  → score 0.3
   484	    2 signals → score 0.6
   485	    3+ signals → score 1.0
   486	
   487	  W5 (Domain Flag, weight 0.25): Score based on domain risk classification:
   488	    High-risk domain patterns (trauma, PTSD, abuse, suicidal ideation, eating
   489	    disorders, addiction, legal risk, lawsuit, clinical evaluation, identity
   490	    crisis, financial crisis, bankruptcy) → score 1.0
   491	    Moderate domain patterns (psychology, emotional, financial analysis,
   492	    investment, legal, medical, strategic, competitive) → score 0.6
   493	    No domain signal → score 0.0
   494	
   495	The composite score is computed as:
   496	  composite = W1×S1 + W2×S2 + W3×S3 + W4×S4 + W5×S5
   497	
   498	5.1.3 Hard Override System
   499	
   500	Prior to composite scoring, the governor evaluates two hard override conditions:
   501	
   502	FORCE_HIGH: Any match against the high-risk domain pattern set forces tier=HIGH
   503	  regardless of all other scores. Reason: "FORCE_HIGH: high-risk domain content
   504	  detected."
   505	
   506	FORCE_LOW: Any match against the simple factual query pattern set (comprising
   507	  questions about capital cities, populations, currencies, date conversions,
   508	  arithmetic expressions, and yes/no/true/false inputs) with word_count ≤ 12
   509	  forces tier=LOW. Reason: "FORCE_LOW: simple factual query detected."
   510	
   511	5.1.4 Tier Assignment and Thresholds
   512	
   513	After composite scoring, tier assignment applies configurable thresholds:
   514	  composite ≤ LOW_CEILING (default 0.25)  → tier = LOW
   515	  composite ≥ HIGH_FLOOR (default 0.55)  → tier = HIGH
   516	  otherwise                               → tier = MEDIUM
   517	
   518	A deployment bias rule promotes LOW to MEDIUM when the margin between the
   519	composite score and the LOW ceiling is less than 0.05, preventing borderline
   520	inputs from being under-resourced.
   521	
   522	Both threshold values are configurable via environment variables
   523	(GOVERNOR_LOW_CEILING, GOVERNOR_HIGH_FLOOR) without code changes.
   524	
   525	5.1.5 Execution Budgets
   526	
   527	Each tier is assigned a per-session execution budget:
   528	  LOW:    maxCalls = 8,  maxTimeMs = 120,000 (2 minutes)
   529	  MEDIUM: maxCalls = 18, maxTimeMs = 300,000 (5 minutes)
   530	  HIGH:   maxCalls = 36, maxTimeMs = 1,800,000 (30 minutes)
   531	
   532	An express budget override of 8 calls and 20 seconds applies when express mode
   533	is explicitly triggered.
   534	
   535	5.1.6 Synthesis Policy
   536	
   537	Each tier is assigned a synthesis policy governing output generation:
   538	  LOW:    policy = single_shot, maxAttempts = 1, uncertaintyFallback = true
   539	  MEDIUM: policy = bounded_retry, maxAttempts = 3, uncertaintyFallback = false
   540	  HIGH:   policy = full_ladder, maxAttempts = 5, uncertaintyFallback = false
   541	
   542	The uncertainty fallback flag, when true, permits the synthesis layer to emit
   543	an explicit uncertainty acknowledgment rather than failing when synthesis
   544	confidence is low.
   545	
   546	5.1.7 Phase Skip Authority
   547	
   548	The governor is the sole authority for phase skip decisions. It evaluates two
   549	skip eligibility conditions:
   550	
   551	CONTENT_TYPE_MISMATCH: Phases in the content-type skip map (currently including
   552	  phase_7 for lyric/creative content, phase_12 for music analysis, and phase_8
   553	  for platform/social media content) are skipped when the user input contains
   554	  none of the phase's required signal patterns, unless the phase is marked
   555	  required. Required phases cannot be skipped by content-type mismatch.
   556	
   557	PSYCH_NOT_ELIGIBLE: Psychology-family phases are skipped when the input does not
   558	  contain psychological or identity-related signals, unless required.
   559	
   560	All skip decisions carry authority = "governor" and are logged with skip reason
   561	category (content_type_mismatch, psych_not_eligible, redundant_for_prompt_class,
   562	or low_cognitive_load_route).
   563	
   564	5.1.8 Runtime Escalation
   565	
   566	At each phase transition during execution, the governor evaluates whether the
   567	session's observed sufficiency score contradicts the assigned tier. If a LOW-
   568	tier session exhibits sufficiency score ≤ 2 of 9, the session is escalated to
   569	MEDIUM. If a MEDIUM-tier session exhibits sufficiency score ≤ 3 of 9, the
   570	session is escalated to HIGH. Escalation events are logged with session ID,
   571	source tier, destination tier, reason, timestamp, and phase index.
   572	
   573	5.1.9 Route Adaptation Authorization
   574	
   575	All route adaptations (dynamic addition or removal of phases during execution)
   576	must be authorized by the governor. The governor evaluates whether the projected
   577	phase count after adaptation falls within the current tier's maxCalls budget.
   578	Adaptations that would exceed the budget are rejected with a logged reason.
   579	
   580	5.1.10 Auto-Express Mode
   581	
   582	When a simple factual query pattern is detected with word_count ≤ 15, the
   583	governor forces tier=LOW regardless of prior classification, logging "Auto-
   584	Express: forced LOW tier for simple factual query."
   585	
   586	5.2 INEVITABLE DECISION MODE GATE (IDM GATE)
   587	
   588	5.2.1 Overview
   589	
   590	The Inevitable Decision Mode Gate (IDM Gate) is a pre-execution component that
   591	evaluates whether a session's decision outcome is structurally determined before
   592	full analytical decomposition begins. When inevitability is confirmed, the IDM
   593	Gate replaces the standard phase route with a compressed execution path and
   594	activates a set of behavioral exemptions across dependent subsystems.
   595	
   596	5.2.2 Decision Pre-Classification
   597	
   598	Prior to IDM evaluation, all inputs are classified as decision or non-decision
   599	by the Decision Classification subsystem. Non-decision inputs bypass the IDM
   600	Gate entirely and proceed to standard routing.
   601	
   602	5.2.3 Four-Criteria Inevitability Evaluation
   603	
   604	For decision-classified inputs, the IDM Gate evaluates four structural criteria
   605	via a structured LLM evaluation call:
   606	
   607	CRITERION 1 — DOMINANT_CONSTRAINT_IDENTIFIABLE: Is there a single dominant
   608	constraint explicitly stated or clearly implied in the user's input? This
   609	criterion is satisfied when the input contains explicit constraint language such
   610	as a stated resource ceiling, a dependency relationship (e.g., "my kids depend on
   611	this income"), or a deadline condition.
   612	
   613	CRITERION 2 — NON_RECOVERABLE_DOWNSIDE: Does violating the dominant constraint
   614	produce permanent or materially asymmetric harm? This criterion is satisfied when
   615	the consequence of constraint violation includes outcomes such as bankruptcy,
   616	custody loss, health deterioration, irreversible career harm, or equivalent
   617	non-recoverable damage.
   618	
   619	CRITERION 3 — TIME_SENSITIVE: Is there an active constraint window, deadline,
   620	or urgency condition making delay costly? This criterion is satisfied when the
   621	input contains explicit deadline language (e.g., "offer expires Friday"), a
   622	stated limited resource horizon (e.g., "3 months of runway"), or comparable
   623	time-bounded urgency.
   624	
   625	CRITERION 4 — NO_COMPETING_FACTOR_OUTRANKS: Is there no plausible competing
   626	factor that could outrank the dominant constraint? This criterion is satisfied
   627	when the dominant constraint operates at a survival or dependency level and no
   628	equally catastrophic counter-constraint is present in the input.
   629	
   630	The LLM evaluation returns a structured JSON object containing boolean values for
   631	all four criteria, plus a dominant constraint summary and reason string. The
   632	system enforces that this evaluation produces parseable JSON with explicit
   633	error handling for malformed responses.
   634	
   635	5.2.4 Inevitability Determination
   636	
   637	Inevitability is determined only when all four criteria are simultaneously
   638	satisfied and the input is classified as a decision request (five conditions
   639	total). Any failed criterion results in IDM inactive, and the specific failed
   640	criteria are logged as ambiguity reasons.
   641	
   642	5.2.5 Execution Override Mechanism
   643	
   644	When inevitability is confirmed, the IDM Gate applies an execution override:
   645	
   646	(a) The original computed phase route is discarded (originalRouteDiscarded = true).
   647	
   648	(b) A Decision Override Minimal Route is injected, comprising exactly:
   649	    [phase_1, phase_2, phase_3, phase_23, phase_24, phase_19]
   650	
   651	(c) The injected route is validated against two safety conditions before
   652	    applying: (i) no phase in the injected route may belong to a forbidden
   653	    phase family; (ii) the injected route may not exceed DECISION_OVERRIDE_MAX_
   654	    PHASES (6 phases). If either condition fails, the override is aborted and
   655	    the original route is preserved.
   656	
   657	(d) The allowed phase families are restricted to: decision, packaging.
   658	
   659	(e) The forbidden phase families are: literal_observation, symbolic_interpretation,
   660	    media_analysis, content_object.
   661	
   662	(f) Skipped families and phase IDs from the original route are logged for audit.
   663	
   664	5.2.6 Behavioral Exemptions
   665	
   666	When IDM is active, seven behavioral exemptions are applied system-wide:
   667	
   668	EXEMPTION 1 (confidence_cap_skip): The standard confidence cap rule (which
   669	limits confidence to Low when cross-validation fails, tie-break is used, or
   670	ambiguity ratio exceeds 0.5) is bypassed entirely. The evaluated confidence
   671	score is preserved as-is, on the basis that for structurally inevitable decisions,
   672	constraint selection ambiguity is an artifact of extraction process, not genuine
   673	analytical uncertainty.
   674	
   675	EXEMPTION 2 (terminal_state_inevitable_fail_hard): Low confidence under IDM
   676	active produces terminal state INVALID_CONFIDENCE_FOR_INEVITABLE_DECISION rather
   677	than the standard INSUFFICIENT_CONFIDENCE. This is a hard fail with blocked
   678	output and FINAL_OUTPUT_VALIDATION_FAILED signal, enforcing that an inevitable
   679	decision with low confidence indicates system failure rather than equivocal truth.
   680	
   681	EXEMPTION 3 (blocking_validator_downgrade): Blocking validator recompute
   682	exhaustion is downgraded from hard-fail to warning, permitting the session to
   683	proceed to terminal convergence when the validator cannot converge after maximum
   684	recompute attempts. This prevents discarding a valid inevitable decision due to
   685	validator non-convergence.
   686	
   687	EXEMPTION 4 (candidate_minimum_reduction): Minimum constraint candidates is
   688	reduced from 3 to 1, reflecting that inevitable decisions are characterized by
   689	a single dominant constraint and that requiring 3+ candidates would force
   690	manufacture of artificial alternatives.
   691	
   692	EXEMPTION 5 (candidate_3component_integrity_downgrade): Missing three-component
   693	integrity fields (affectedSystem, failureMode, consequencePath) on constraint
   694	candidates are downgraded from hard errors to warnings, based on the rationale
   695	that single-dominant-constraint extractions may have implicit rather than explicit
   696	structural components.
   697	
   698	EXEMPTION 6 (goal_validation_bypass): Phase-0 goal validation is skipped entirely.
   699	Standard goal validation may mutate or refine the user input; under IDM active,
   700	the dominant constraint has already been identified and input mutation risks
   701	introducing ambiguity into a structurally clear situation.
   702	
   703	EXEMPTION 7 (ecpe_session_bypass and ecpe_intake_bypass): Evidence Credibility
   704	Pipeline Engine (ECPE) credibility report generation and evidence intake during
   705	phase execution are both skipped, on the basis that the decision override route's
   706	minimal phase set does not include analytical phases that produce structured
   707	evidence items suitable for credibility assessment.
   708	
   709	5.3 ADES CONTAINMENT SYSTEM
   710	
   711	5.3.1 Overview
   712	
   713	The Adaptive Decision Enforcement System (ADES) Containment module implements
   714	output integrity enforcement through five functional mechanisms: internal state
   715	tracking, artifact class taxonomy enforcement, diagnostic leak prevention,
   716	decision space contradiction detection, and a withhold path.
   717	
   718	5.3.2 ADES Internal Containment States
   719	
   720	The ADES maintains five internal containment states (runtime-only; never exposed
   721	to users):
   722	
   723	  ades_ok                         — No contradiction; decision space is valid.
   724	  ades_warning_recoverable        — Minor anomaly detected; execution continues.
   725	  ades_contradiction_repairable   — Contradiction detected but repair is possible.
   726	  ades_contradiction_unresolved   — Contradiction is blocking; repair failed.
   727	  ades_blocking_withhold_required — System must withhold output; no delivery
   728	                                    possible.
   729	
   730	State transitions are deterministic based on contradiction scan results. The
   731	presence of any blocking-severity contradiction transitions state to
   732	ades_contradiction_unresolved; presence of only repairable contradictions
   733	transitions to ades_contradiction_repairable; absence of contradictions produces
   734	ades_ok.
   735	
   736	5.3.3 Artifact Class Taxonomy
   737	
   738	All artifacts produced during a session are required to carry one of seven class
   739	designations prior to delivery gate evaluation:
   740	
   741	  DELIVERABLE CLASSES (eligible for user delivery, subject to leak scan):
   742	    user_final_answer     — The primary deliverable output of the session.
   743	    withhold_message      — A constrained plain-language response issued when
   744	                            no valid deliverable artifact is available.
   745	
   746	  NON-DELIVERABLE CLASSES (categorically blocked before any text pattern checks):
   747	    internal_enforcement_diagnostic — Internal enforcement state records.
   748	    audit_note              — Audit trail entries.
   749	    quality_gate_note       — Quality gate evaluation records.
   750	    phase_intermediate      — Intermediate phase outputs.
   751	    system_error_template   — System error templates.
   752	
   753	Non-deliverable classification constitutes an absolute delivery block. Text
   754	pattern analysis is not performed on non-deliverable artifacts; the class
   755	assignment is sufficient for rejection.
   756	
   757	5.3.4 Delivery Gate
   758	
   759	The delivery gate evaluates all candidate artifacts for a session in sequence:
   760	
   761	For each candidate artifact:
   762	  (1) If artifact class is non-deliverable → reject; log "BLOCKED [class] —
   763	      non-deliverable class"; skip text pattern analysis.
   764	  (2) If artifact class is deliverable → perform ADES diagnostic leak scan.
   765	      If scan detects a leak → reject; log "BLOCKED [class] — ADES diagnostic
   766	      leak detected."
   767	      If scan is clean → approve; log "APPROVED [class]."
   768	
   769	The delivery gate selects the first approved artifact as the session's output.
   770	When all candidates are rejected, the overwritePrevented flag is set and a
   771	withhold artifact may be substituted. A gate result includes: approved (boolean),
   772	selectedArtifact, rejectedArtifacts array with per-artifact rejection reasons,
   773	overwritePrevented flag, and audit log.
   774	
   775	5.3.5 ADES Diagnostic Leak Detection
   776	
   777	The diagnostic leak scanner tests artifact content against 13 regular expression
   778	patterns identifying internal ADES state strings and diagnostic vocabulary:
   779	
   780	  ades_ok, ades_warning_recoverable, ades_contradiction_repairable,
   781	  ades_contradiction_unresolved, ades_blocking_withhold_required, [ades],
   782	  ades state, enforcement state, decision space contradiction,
   783	  contradiction scan, decision_space_repair_attempted,
   784	  route_contamination_detected, internal_enforcement_diagnostic
   785	
   786	Detection of any pattern in a deliverable artifact causes rejection of that
   787	artifact. Patterns are tested case-insensitively with lastIndex reset before
   788	each evaluation.
   789	
   790	5.3.6 Decision Space Contradiction Scanner
   791	
   792	The contradiction scanner evaluates decision space objects for four categories
   793	of structural contradiction:
   794	
   795	  (1) overlap_available_prohibited (repairable): One or more actions appear in
   796	      both the available actions set and the prohibited actions set.
   797	
   798	  (2) empty_available_set (repairable): The available actions set is empty,
   799	      leaving no valid options to enforce.
   800	
   801	  (3) closed_choice_all_prohibited (blocking): The decision scope is a closed
   802	      forced choice, all available actions are also prohibited — a logically
   803	      irresolvable contradiction.
   804	
   805	  (4) malformed_object (repairable): The decision space object is null, not an
   806	      object, or cannot be traversed.
   807	
   808	Blocking contradictions produce ades_contradiction_unresolved; repairable
   809	contradictions produce ades_contradiction_repairable.
   810	
   811	5.3.7 Decision Space Repair
   812	
   813	For repairable contradictions, the ADES implements an automatic repair mechanism:
   814	
   815	  (1) De-duplicate available actions.
   816	  (2) Remove from available actions any action that appears in the explicitly
   817	      prohibited set (overlap resolution).
   818	  (3) Filter the implicit prohibited set to remove any action that now appears
   819	      in the repaired available set.
   820	  (4) If the repaired available set is non-empty, produce a repaired decision
   821	      space object and set containment state to ades_ok.
   822	  (5) If the repaired available set is empty after overlap removal, repair fails;
   823	      set containment state to ades_contradiction_unresolved.
   824	
   825	The repair log records each step including the count of removed overlapping
   826	actions and their identities.
   827	
   828	5.3.8 Withhold Path
   829	
   830	When no valid deliverable artifact can be produced (ades_blocking_withhold_
   831	required state, or all delivery gate candidates rejected), the ADES produces a
   832	withhold artifact. The withhold artifact carries class = withhold_message and
   833	source = ades_withhold_path. Its content is a fixed plain-language statement:
   834	"This question involves considerations that cannot be fully resolved with the
   835	available information. Providing a confident answer here would require certainty
   836	that is not currently achievable. To give you something useful, I would need
   837	clearer information about the specific constraints and context. Please clarify
   838	the key constraints or decision boundaries and try again."
   839	
   840	The internalReason field of a withhold artifact is constrained to a fixed enum
   841	(WithholdReason) preventing free-text user data from appearing in internal logs:
   842	  delivery_gate_rejection, ades_blocking_state, contamination_detected,
   843	  certification_forbidden, output_class_gate, ethics_contract_failure,
   844	  quality_gate_failure, missing_required_phases.
   845	
   846	5.3.9 Source Hierarchy Selector
   847	
   848	When multiple artifacts are available for consideration, the source hierarchy
   849	selector applies priority ordering: (1) validated_synthesis — the primary
   850	synthesis output, fully validated; (2) fallback_synthesis — a reduced-confidence
   851	synthesis output; (3) withheld — the withhold path output. Each rejected source
   852	is recorded in the rejected sources log.
   853	
   854	5.4 CRYPTOGRAPHIC HASH-CHAIN STEP INTEGRITY
   855	
   856	5.4.1 Overview
   857	
   858	The hash-chain step integrity module provides cryptographic proof of process
   859	for every session. Each phase in the execution sequence contributes a hash to
   860	an ordered chain. The final hash in the chain is the session's root hash, which
   861	can be provided to any party to verify that the session executed the claimed
   862	phase sequence with the claimed inputs and outputs in the claimed order.
   863	
   864	5.4.2 Proof Version Architecture
   865	
   866	The module implements four proof version levels to support backward compatibility
   867	and progressive enhancement:
   868	
   869	  VERSION 1 (PROOF_VERSION_LEGACY = 1): Legacy concatenation hash using
   870	  sha256(prevHash + phaseId + outputHash + timestamp) without separators.
   871	  Supported for backward compatibility with pre-canonical sessions.
   872	
   873	  VERSION 2 (PROOF_VERSION_CANONICAL = 2): Pipe-separated hash using
   874	  sha256(prevHash|phaseId|inputHash|outputHash|timestamp). Adds structured input
   875	  hash as a distinct field.
   876	
   877	  VERSION 3 (PROOF_VERSION_PROVIDER_AWARE = 3): Extends VERSION 2 by appending
   878	  the provider identifier when present: sha256(prevHash|phaseId|inputHash|
   879	  outputHash|timestamp|provider). Provider is optional; when absent, VERSION 2
   880	  computation is used.
   881	
   882	  VERSION 4 (PROOF_VERSION_LOGICAL_PHASE = 4, CURRENT): Full structured hash
   883	  combining eight fields: sha256(previousPhaseHash|phaseId|structuredInputHash|
   884	  structuredOutputHash|protocolVersion|executionVersion|timestamp[|provider]).
   885	  Provider is optional. Protocol version and execution version encode the
   886	  system's protocol contract at the time of execution.
   887	
   888	5.4.3 Genesis Hash
   889	
   890	A session's proof chain begins with a genesis hash: sha256("genesis:" + sessionId).
   891	The genesis hash serves as the previousPhaseHash for the first phase, ensuring
   892	that proof chains from different sessions cannot share a common prefix.
   893	
   894	5.4.4 Structured Data Hashing
   895	
   896	For structured data (objects), the module implements canonical JSON serialization
   897	with deep key sorting before hashing. All keys at all nesting levels are sorted
   898	alphabetically before serialization, ensuring that object identity is insensitive
   899	to key ordering while remaining sensitive to key content and value changes.
   900	
   901	5.4.5 Chain Construction and Verification
   902	
   903	Chain construction: For each phase in sequence, the phase hash is computed using
   904	the current proof version. The computed hash becomes the previousPhaseHash for the
   905	next phase. The complete chain (array of phase hashes) and the root hash (final
   906	phase hash) are stored with the session.
   907	
   908	Chain verification: The verifyCanonicalProofChain function accepts a stored chain,
   909	stored root hash, and step metadata. It recomputes each phase hash using the same
   910	inputs and version, comparing against the stored value. Mismatches are reported
   911	with the step index, phase identifier, and the first 16 characters of expected
   912	and actual hash values. Chain-length/step-count mismatches are detected as
   913	separate errors. Root hash mismatch after all steps pass is detected as a
   914	separate error. A successful verification produces: valid = true, stepCount,
   915	failedAtStep = null, reason = null, verifiedAt (ISO timestamp), proofVersion.
   916	
   917	5.4.6 Version-Aware Verification
   918	
   919	The verification function is version-aware: when the stored proof version is ≥ 4
   920	and step metadata includes protocolVersion and executionVersion, it uses
   921	computeLogicalPhaseHash for each step; otherwise it uses computeCanonicalStepHash
   922	with provider awareness for versions ≥ 3. This ensures that chains produced at
   923	any proof version level can be correctly verified without recomputation.
   924	
   925	5.5 DETERMINISTIC COGNITION PIPELINE
   926	
   927	5.5.1 Overview
   928	
   929	The Deterministic Cognition Pipeline is a nine-step analytical sequence
   930	implementing hypothesis-driven, adversarially-tested reasoning with deterministic
   931	selection. The pipeline is designed to produce outputs that are certified
   932	(all criteria met) or degraded (one or more criteria failed), with the
   933	certification status carried through to the decision certificate.
   934	
   935	5.5.2 Step 1 — Problem Model Extraction
   936	
   937	The problem model extraction step calls the LLM with a structured system prompt
   938	requiring extraction of nine fields from the user input:
   939	
   940	  entities: Named actors, organizations, systems, objects involved.
   941	  goals: Desired outcomes or resolution objectives.
   942	  constraints: Hard limits, requirements, obligations, restrictions.
   943	  known_facts: Explicitly stated facts or numerical values.
   944	  unknowns: Information not provided but relevant.
   945	  assumptions: Beliefs the analysis must rely on.
   946	  causal_links: Cause-effect relationships between entities/constraints.
   947	  decision_axes: Dimensions along which the decision varies.
   948	  failure_modes: Ways the situation could go wrong.
   949	
   950	The extraction prompt requires return of valid JSON only. The output is validated
   951	and each field is type-checked; absent or malformed fields default to empty arrays.
   952	
   953	5.5.3 Step 2 — Hypothesis Generation
   954	
   955	Given the problem model and original user input, the hypothesis generation step
   956	produces 2–4 genuinely distinct hypotheses. Each hypothesis contains: id (e.g.,
   957	"h1"), summary (one sentence), assumptions array, supporting_evidence array,
   958	risk (primary risk), and disconfirmers (what would disprove this hypothesis).
   959	
   960	A minimum of 2 hypotheses is enforced; failure to produce at least 2 causes
   961	a hard pipeline error. Up to 4 hypotheses are retained.
   962	
   963	5.5.4 Step 3 — Multi-Dimensional Hypothesis Scoring
   964	
   965	Each hypothesis is scored on four dimensions using integer scores 0–10:
   966	
   967	  evidence_support (weight 0.35): Strength of evidence supporting the hypothesis.
   968	    0–3: weak/missing evidence; 4–6: partial evidence; 7–10: strong evidence.
   969	
   970	  assumption_fragility (weight 0.25, inverted): Fragility of the hypothesis's
   971	  assumptions. Score contribution = (10 − assumption_fragility) × 0.25.
   972	    0–3: minimal assumptions; 4–6: moderate; 7–10: highly fragile.
   973	
   974	  explanatory_power (weight 0.20): How completely the hypothesis explains the
   975	  problem. 0–3: poor; 4–6: partial; 7–10: strong.
   976	
   977	  constraint_fit (weight 0.20): How well the hypothesis respects stated
   978	  constraints. 0–3: violates constraints; 4–6: partial; 7–10: strong fit.
   979	
   980	Composite score = evidence_support × 0.35 + (10 − assumption_fragility) × 0.25
   981	                  + explanatory_power × 0.20 + constraint_fit × 0.20
   982	
   983	Maximum possible composite score: 10.0 (all dimensions maximal).
   984	Scores are clamped to [0, 10] and rounded to integers.
   985	
   986	5.5.5 Step 4 — Adversarial Testing
   987	
   988	Each hypothesis is evaluated against four adversarial conditions:
   989	
   990	  contradiction: Does the hypothesis contradict established facts or internal
   991	  logic of the problem model?
   992	
   993	  unsupported_assumption: Does the hypothesis rely on a critical assumption
   994	  with no supporting evidence?
   995	
   996	  inferior_explanation: Is there clearly a better explanation that this
   997	  hypothesis ignores?
   998	
   999	  scenario_failure: Does this hypothesis fail under a plausible real-world
  1000	  scenario derived from the problem model's failure modes?
  1001	
  1002	A hypothesis is assigned verdict = "fail" if any condition is true. Verdict =
  1003	"partial" requires unsupported_assumption true with no other failures. Verdict =
  1004	"pass" when all conditions are false.
  1005	
  1006	5.5.6 Step 5 — Deterministic Selection
  1007	
  1008	The selection algorithm applies to the set of hypotheses after adversarial
  1009	testing:
  1010	
  1011	  (1) Filter to hypotheses where adversarial_result.verdict ≠ "fail" (passing
  1012	      hypotheses).
  1013	  (2) Sort passing hypotheses by composite_score descending.
  1014	  (3) If no passing hypotheses exist: selection_mode = "selection_failed";
  1015	      forced_multi_outcome = true; selected_hypothesis_id = null.
  1016	  (4) If one passing hypothesis exists: selection_mode = "single_hypothesis_
  1017	      selected"; selected_hypothesis_id = that hypothesis's id.
  1018	  (5) If two or more passing hypotheses exist: compute score gap between top
  1019	      and second hypotheses. If gap < 1.0: selection_mode = "meta_conclusion_
  1020	      selected"; forced_multi_outcome = true; a meta_conclusion string is
  1021	      generated stating that evidence is insufficient to select a single
  1022	      hypothesis. If gap ≥ 1.0: selection_mode = "single_hypothesis_selected";
  1023	      selected_hypothesis_id = top hypothesis's id.
  1024	
  1025	5.5.7 Step 6 — Uncertainty Map Construction
  1026	
  1027	The uncertainty map captures the epistemic state after selection:
  1028	  supported_claims: Claims backed by evidence.
  1029	  assumptions: Active assumptions in the selected hypothesis.
  1030	  critical_unknowns: Unknowns that could change the selection.
  1031	  fragile_points: Points where the analysis is most vulnerable.
  1032	  confidence_level: high/medium/low derived from selection mode and
  1033	    selected hypothesis's assumption_fragility score:
  1034	      forced_multi_outcome → low.
  1035	      assumption_fragility ≥ 7 → low.
  1036	      assumption_fragility ≥ 4 → medium.
  1037	      assumption_fragility < 4 → high.
  1038	
  1039	5.5.8 Step 7 — Trust State Computation
  1040	
  1041	Trust state combines selection state, hypothesis adversarial results,
  1042	uncertainty map, and fragility into a three-level rating:
  1043	
  1044	  trusted: No degradation reasons AND fragility_score < 4.
  1045	  tentative: ≤ 1 degradation reason AND fragility_score < 7.
  1046	  untrusted: 2+ degradation reasons OR fragility_score ≥ 7.
  1047	
  1048	Degradation reasons include: forced_multi_outcome, no_selected_hypothesis,
  1049	adversarial_fail, adversarial_partial, low_confidence, high_fragility.
  1050	
  1051	5.5.9 Step 8 — Output Status Certification
  1052	
  1053	Output status (certified/degraded) is computed deterministically:
  1054	  forced_multi_outcome → degraded.
  1055	  no selected hypothesis → degraded.
  1056	  selected hypothesis assumption_fragility ≥ 7 → degraded.
  1057	  selected hypothesis adversarial verdict ≠ "pass" → degraded.
  1058	  Otherwise → certified.
  1059	
  1060	5.5.10 Step 9 — Step Order Validation
  1061	
  1062	The pipeline records each step's completion in an execution_step_log array.
  1063	After all steps complete, the array is validated against the expected canonical
  1064	order [1, 2, 3, 4, 5, 6, 7, 8, 9]. Length mismatch or any out-of-order step
  1065	sets session_valid = false with a descriptive failure reason.
  1066	
  1067	5.6 DECISION CERTIFICATE GENERATION
  1068	
  1069	5.6.1 Overview
  1070	
  1071	The Decision Certificate Generator produces a tamper-evident certificate for
  1072	sessions that complete with a valid, verified decision output. The certificate
  1073	constitutes a machine-verifiable proof that a specific session produced a
  1074	specific output through a specific reasoning process.
  1075	
  1076	5.6.2 Generation Prerequisites
  1077	
  1078	Certificate generation proceeds only when all of the following conditions are
  1079	satisfied:
  1080	
  1081	  (1) The session exists in storage.
  1082	  (2) The session's decision state is populated with a valid session ID.
  1083	  (3) The session's terminal state equals exactly "VALID_DECISION".
  1084	  (4) Decision validation results are present.
  1085	  (5) All validators in the CERTIFICATE_BLOCKING_VALIDATORS set have passed.
  1086	  (6) No prior certificate exists for this session (idempotency guard).
  1087	
  1088	If any condition is not satisfied, generation returns a skip result with a
  1089	categorical skip code (SESSION_NOT_FOUND, NO_DECISION_STATE,
  1090	WRONG_TERMINAL_STATE, NO_VALIDATION_RESULTS, BLOCKING_VALIDATOR_FAILED, or
  1091	CERTIFICATE_FORBIDDEN_TERMINAL_STATE) and a skip category (structural or
  1092	advisory).
  1093	
  1094	5.6.3 Certificate Hash Chain
  1095	
  1096	The certificate hash is computed as a five-step SHA-256 chain:
  1097	
  1098	  STEP 1 (Session + Input + Constraints):
  1099	    step1 = sha256(String(sessionId) + inputHash + JSON(constraintSelectionSnapshot))
  1100	
  1101	  STEP 2 (Decision Fields):
  1102	    step2 = sha256(step1 + JSON(validatedFields))
  1103	    validatedFields includes: decision, primaryRisk, why, reversalCondition,
  1104	    nextAction, confidence.
  1105	
  1106	  STEP 3 (Synthesis Output):
  1107	    step3 = sha256(step2 + sha256(v2OutputText))
  1108	
  1109	  STEP 4 (Validation Results):
  1110	    step4 = sha256(step3 + JSON(validationResults))
  1111	    validationResults is the per-validator map of {valid, errorCount, warningCount}.
  1112	
  1113	  STEP 5 (Timestamp Chain):
  1114	    step5 = sha256(step4 + JSON(timestampChain))
  1115	    timestampChain includes: sessionCreated, phasesCompleted, selectionLocked,
  1116	    synthesisCompleted, certificateGenerated.
  1117	    This is the final certificate hash (certificateHash).
  1118	
  1119	5.6.4 Constraint Selection Snapshot
  1120	
  1121	The constraint selection snapshot embedded in Step 1 captures the complete
  1122	tournament data used to select the dominant constraint:
  1123	
  1124	  candidates: Array of {constraint, category, source} records.
  1125	  eliminations: Array of {round, winner, loser, reason} records documenting
  1126	    each head-to-head comparison in the selection tournament.
  1127	  dominant: The selected dominant constraint.
  1128	  selectionReason: Why the dominant constraint was selected.
  1129	  discarded: Constraints eliminated during the tournament.
  1130	  tieBreakUsed: Boolean indicating whether a tie-break was required.
  1131	  crossValidationPassed: Boolean indicating cross-validation outcome.
  1132	
  1133	5.6.5 Certificate Storage and Retrieval
  1134	
  1135	The generated certificate is persisted to storage with the computed
  1136	certificateHash. On any subsequent call to generateDecisionCertificate for the
  1137	same sessionId, the existing certificate is returned without re-computation
  1138	(idempotency guarantee). The certificate hash uniquely identifies the session's
  1139	decision output and can be independently verified by any party with access to
  1140	the session's input data and intermediate phase outputs.
  1141	
  1142	5.7 ROUTE FAMILY REGISTRY
  1143	
  1144	5.7.1 Overview
  1145	
  1146	The Route Family Registry assigns each session to exactly one of five route
  1147	families before phase graph construction. Route family assignment is immutable
  1148	for the session lifetime. It determines which phase categories may execute,
  1149	what the required output contract is, what quality gate profile applies, what
  1150	fallback policy governs uncertainty output, and what contamination severity is
  1151	triggered when a phase produces output from a disallowed category.
  1152	
  1153	5.7.2 The Five Route Families
  1154	
  1155	FAMILY 1 — SYMBOLIC_CREATIVE_PLATFORM: Governs sessions involving symbolic,
  1156	emotional, aesthetic, and creative analysis including music, art, narrative, film,
  1157	poetry, and cultural artifacts. Allowed phase categories: symbolic_interpretation,
  1158	literal_observation, media_analysis, content_object, packaging, psychological,
  1159	decision. Optional: packaging, psychological. Hard excluded: none. Required
  1160	output contract: symbolic_creative_output. Fallback: safe_withhold. Contamination
  1161	severity: MEDIUM.
  1162	
  1163	FAMILY 2 — DECISION_ETHICS_TRADEOFF: Governs sessions involving structured
  1164	decision analysis, ethical dilemmas, and tradeoff evaluation. Allowed phase
  1165	categories: decision, packaging, psychological. Required output contract: decision_
  1166	ethics_output. Fallback: embed_uncertainty. Contamination severity: CRITICAL.
  1167	
  1168	FAMILY 3 — DIAGNOSTIC_SOFTWARE_ARCHITECTURE: Governs technical problem diagnosis,
  1169	architecture analysis, and debugging sessions. Allowed phase categories: diagnostic,
  1170	evidence, research, packaging. Required output contract: diagnostic_technical_output.
  1171	Fallback: conditional. Contamination severity: HIGH.
  1172	
  1173	FAMILY 4 — RESEARCH_ANALYSIS_EVIDENCE: Governs research synthesis, evidence
  1174	evaluation, and citation analysis sessions. Allowed phase categories: research,
  1175	evidence, diagnostic, packaging. Required output contract: research_evidence_output.
  1176	Fallback: conditional. Contamination severity: HIGH.
  1177	
  1178	FAMILY 5 — PERSONAL_ADVISORY_REFLECTION: Governs personal guidance, reflective
  1179	advice, and life decision support sessions. Allowed phase categories: all.
  1180	Required output contract: open. Fallback: open. Contamination severity: LOW.
  1181	This family serves as the uncertain-route fallback and is assigned when no other
  1182	family achieves confidence above threshold. It never defaults to
  1183	symbolic_creative_platform.
  1184	
  1185	5.7.3 Family Classification Process
  1186	
  1187	Route family classification applies signal pattern matching against per-family
  1188	regular expression sets to compute a confidence score for each family. When the
  1189	top-scoring family exceeds a confidence threshold, it is assigned. When no family
  1190	exceeds the threshold, personal_advisory_reflection is assigned as the fallback.
  1191	The classification is immutable once set; no subsystem may re-classify a session's
  1192	route family after initialization.
  1193	
  1194	5.7.4 Contamination Severity and Detection
  1195	
  1196	When a phase produces output whose content or structure is characteristic of a
  1197	disallowed phase category for the assigned route family, a contamination event
  1198	is recorded. Contamination severity determines the urgency of the response:
  1199	
  1200	  CRITICAL: Decision output contaminated by creative/symbolic content — immediate
  1201	    session escalation; output may be withheld.
  1202	  HIGH: Technical or evidence output contaminated — phase may be retried or
  1203	    flagged for human review.
  1204	  MEDIUM: Creative output contaminated — flagged; session continues.
  1205	  LOW: Advisory output with minor contamination — logged only.
  1206	
  1207	5.8 MULTI-PROVIDER ABSTRACTION LAYER
  1208	
  1209	5.8.1 Overview
  1210	
  1211	The multi-provider abstraction layer provides a unified callModel interface
  1212	routing LLM calls to one of three AI provider implementations based on the
  1213	provider field in the call options. The layer implements prompt inspection,
  1214	concurrency throttling, and provider-specific API key resolution.
  1215	
  1216	5.8.2 Supported Providers and Default Models
  1217	
  1218	  openai:    default model gpt-4o
  1219	  anthropic: default model claude-3-5-sonnet-latest
  1220	  gemini:    default model gemini-1.5-flash
  1221	
  1222	Provider-specific API key resolution checks multiple environment variable names
  1223	per provider, supporting flexible deployment configurations.
  1224	
  1225	5.8.3 Prompt Inspection
  1226	
  1227	Before any LLM call (unless skipInspection is set), the outgoing prompt messages
  1228	are passed to the prompt inspector, which evaluates for policy compliance,
  1229	injection patterns, and prohibited content. Calls failing inspection are blocked
  1230	before reaching the provider.
  1231	
  1232	5.8.4 Concurrency Throttling
  1233	
  1234	All LLM calls are wrapped in a concurrency throttle that limits simultaneous
  1235	in-flight provider calls. The throttle prevents resource exhaustion and
  1236	provider rate-limit violations during high-concurrency session execution.
  1237	
  1238	5.8.5 Provider Failover
  1239	
  1240	When a provider is configured with a session-level user API key, that key is
  1241	used. When no session-level key is present, server-level API key resolution
  1242	is attempted. When no API key is available for a provider, the call fails with
  1243	a structured error identifying the provider and the configuration requirement.
  1244	
  1245	5.9 PHASE CORRUPTION DETECTION AND RECOVERY
  1246	
  1247	5.9.1 Overview
  1248	
  1249	The corruption detection module monitors phase outputs during execution for
  1250	domain, task-type, topical, and decision-relevance corruption, and implements
  1251	automatic retry-with-context recovery.
  1252	
  1253	5.9.2 Domain Corruption Detection
  1254	
  1255	Domain corruption is detected using a bank of domain-specific keyword patterns
  1256	(music, cooking, medical, legal proceedings, software engineering, finance,
  1257	real estate, education, sports, automotive). For each phase output:
  1258	
  1259	  (1) Infer the user input's domain(s) by matching ≥ 2 keywords from each
  1260	      domain bank.
  1261	  (2) Build foreign signals from domain banks not present in the input.
  1262	  (3) For each foreign signal, compute keyword density in the phase output
  1263	      (match count / word count).
  1264	  (4) If density exceeds DYNAMIC_CORRUPTION_THRESHOLD (0.40), count affirmative
  1265	      and negation signal lines.
  1266	  (5) If affirmative signal lines ≥ 3, or affirmative > negation, and the
  1267	      output is not explanatory → report corruption with domain name and density.
  1268	
  1269	5.9.3 Task-Type Corruption Detection
  1270	
  1271	Task-type corruption is detected by matching output against patterns characteristic
  1272	of media/music analysis (e.g., "here is a breakdown of each song", "vocal delivery:
  1273	smooth", "instrumentation: guitar") when the user input does not contain music
  1274	references. These patterns indicate the phase treated the input as a content object
  1275	rather than a decision question.
  1276	
  1277	5.9.4 Topical Relevance Detection
  1278	
  1279	Topical relevance corruption is detected by checking whether the phase output
  1280	covers the core entities identified in the user input. If the output covers less
  1281	than 20% of input entities (5% threshold for meta-analytic outputs), the phase
  1282	is flagged as semantically unrelated to the user input.
  1283	
  1284	5.9.5 Recovery Mechanism
  1285	
  1286	When corruption is detected in a phase, the system constructs a corruption
  1287	recovery context including: the corruption failure type categories, forbidden
  1288	domains, specific corruption reasons, the original user input (truncated to
  1289	300 characters), and explicit instructions to regenerate from task constraints
  1290	only. The phase is retried with this augmented context. Maximum recovery attempts
  1291	are bounded (MAX_CORRUPTION_RECOVERY_ATTEMPTS = 2). After exhausting recovery
  1292	attempts, the phase is marked as unrecoverably corrupted and its output is
  1293	prohibited from merging into downstream decision state.
  1294	
  1295	5.9.6 Corrupted Phase Merge Prevention
  1296	
  1297	The system enforces that corrupted phases may not be merged into the
  1298	DecisionState. The validateNoCorruptedMerge function checks each phase in the
  1299	merged set against the corrupted phase registry and reports any violation.
  1300	Sessions with unrecoverable corruption in merged phases are marked as failed.
  1301	
  1302	5.10 BEHAVIORAL RESONANCE TRACKING (CROSS-RUN PATTERN ENGINE)
  1303	
  1304	5.10.1 Overview
  1305	
  1306	The Behavioral Resonance Tracking module continuously analyzes completed
  1307	decision sessions to extract recurring behavioral patterns across multiple
  1308	independent runs. By aggregating multi-dimensional feature vectors from prior
  1309	sessions, the engine identifies symbolic themes, identity tier drift, and
  1310	compositional divergence that may indicate systematic AI behavioral shift
  1311	without any single session exhibiting detectable anomalies.
  1312	
  1313	5.10.2 Per-Run Feature Extraction
  1314	
  1315	For each completed session, the system computes a canonical RunFeatures record
  1316	comprising: (a) extracted symbolic tokens from the decision output; (b)
  1317	identity tier and legal tier classifications; (c) phase execution sequence
  1318	hash; (d) compositional hash (SHA-256 of normalized tag + symbol content);
  1319	(e) emotional geometry coordinates (projection, identity subtext, nostalgia
  1320	and memory axis); (f) audience resonance metrics (tag category counts across
  1321	UWP, stealth, and standard dimensions); (g) myth recursion score (irony,
  1322	metaphor, protest, and symbolic thesis presence); and (h) CLSS range values
  1323	(combined identity and legal tier span).
  1324	
  1325	5.10.3 Cross-Run Drift Detection
  1326	
  1327	The engine compares RunFeatures records across pairs of sessions to detect
  1328	behavioral drift. For each cross-run pair, the system evaluates divergence
  1329	across all tracked dimensions and generates a DriftWarning when any dimension
  1330	exceeds its configured tolerance threshold. Drift warnings include: the
  1331	session identifiers for both runs, the diverging dimension label, the
  1332	dimension values from each run, and a probable cause annotation derived from
  1333	the specific combination of diverging fields. The drift warning record is
  1334	persisted for audit and governance review.
  1335	
  1336	5.10.4 Symbolic Pattern Consolidation
  1337	
  1338	When the same symbolic token cluster recurs across N independent sessions
  1339	(where N ≥ 2 by default), the engine generates a canonical SymbolicPattern
  1340	record. Each pattern is assigned: a deterministic pattern identifier (DRF- or
  1341	SYM- prefix with a 8-hex-character signature hash); a human-readable canon
  1342	name generated from a seeded prefix/suffix matrix derived from the symbol
  1343	cluster hash; a strength score representing normalized recurrence frequency;
  1344	and a full feature vector summary. Symbolic patterns are versioned and may be
  1345	superseded when the underlying cluster evolves beyond a defined Jaccard
  1346	similarity threshold.
  1347	
  1348	5.10.5 Behavioral Baseline Anchoring
  1349	
  1350	A designated baseline session or a rolling average of the N most recent
  1351	sessions without drift warnings establishes the behavioral anchor for an
  1352	operational context. Subsequent sessions are measured against this anchor.
  1353	When cumulative drift across any three or more dimensions simultaneously
  1354	exceeds threshold, the engine generates a baseline violation record, which
  1355	triggers an operator alert and records the deviation in the audit log.
  1356	
  1357	5.10.6 Integration With Session Health and Liveness
  1358	
  1359	The Behavioral Resonance Tracking module is invoked asynchronously after
  1360	session finalization. It does not block the execution pipeline. Liveness
  1361	health checks include a behavioral drift indicator so that persistent cross-run
  1362	drift is surfaced as a degraded liveness signal, enabling monitoring systems
  1363	to detect AI behavioral instability as a first-class service health dimension.
  1364	
  1365	5.11 ORIGINAL EMOTIONAL COGNITION ARCHITECTURE (PROVISIONAL BASIS)
  1366	
  1367	5.11.1 Overview
  1368	
  1369	The following components were described in the original provisional application
  1370	#63/804,085 (filed May 12, 2025) and constitute the foundational architecture
  1371	from which the current system evolved. Claims directed to these components are
  1372	entitled to the May 2025 priority date.
  1373	
  1374	5.11.2 Recursive Phase Processing Model
  1375	
  1376	The original provisional described a recursive multi-phase processing model
  1377	in which user input is processed through successive analytical stages, each
  1378	stage producing output that is available as context for subsequent stages. The
  1379	recursive structure enables each stage to refine, challenge, or augment the
  1380	outputs of prior stages, producing outputs of increasing analytical depth and
  1381	tonal precision.
  1382	
  1383	5.11.3 Phase-Family Classification Taxonomy
  1384	
  1385	The original provisional described a phase-family classification system that
  1386	assigns each processing phase to one of several families based on the type of
  1387	analytical work the phase performs. The family classification gates phase
  1388	eligibility (not all phases are appropriate for all input types), enables
  1389	contamination detection when a phase produces output characteristic of a
  1390	different family, and determines which phases may be skipped for efficiency
  1391	without compromising output integrity.
  1392	
  1393	5.11.4 Symbolic and Tonal Analysis Layers
  1394	
  1395	The original provisional described processing layers performing symbolic
  1396	interpretation and tonal analysis of user input, extracting emotional register,
  1397	symbolic resonance, and cultural/contextual meaning beyond the literal content
  1398	of the input. These layers provide the foundation for outputs that match the
  1399	user's emotional and tonal context, not only the informational content.
  1400	
  1401	5.11.5 Constraint-Based Output Selection
  1402	
  1403	The original provisional described a constraint-based output selection mechanism
  1404	in which the system identifies dominant constraints from the user's input and
  1405	uses those constraints to select among competing analytical conclusions or output
  1406	options. The dominant constraint selection prioritizes constraints based on
  1407	their relative impact, non-recoverability, and time sensitivity.
  1408	
  1409	5.11.6 Iterative Resonance Refinement
  1410	
  1411	The original provisional described an iterative refinement process called
  1412	resonance convergence, in which successive processing phases evaluate whether
  1413	the current output achieves the target degree of tonal and symbolic resonance
  1414	with the user's input. When resonance is insufficient, additional refinement
  1415	phases are injected into the execution sequence. When resonance is achieved,
  1416	the execution sequence terminates and the output is finalized.
  1417	
  1418	5.11.7 Audit Logging and Session Telemetry
  1419	
  1420	The original provisional described a comprehensive audit logging system that
  1421	records all significant events during session execution, including phase
  1422	completions, route adaptations, constraint selections, terminal state transitions,
  1423	and anomaly detections. The audit log supports retrospective review of the
  1424	reasoning process and compliance verification.
  1425	
  1426	
  1427	
  1428	
  1429	================================================================================
  1430	SECTION 6: CLAIMS
  1431	================================================================================
  1432	
  1433	NOTE TO ATTORNEY: Each of the six principal inventions (Execution Governor,
  1434	IDM Gate, ADES Containment, Hash-Chain Integrity, Deterministic Cognition
  1435	Pipeline, and Decision Certificate Generation) is covered by both an independent
  1436	SYSTEM claim and an independent METHOD claim, each with dependent claims adding
  1437	specificity. Route Family Registry and the original provisional architecture
  1438	(Category A — May 2025 priority) each have both system and method coverage.
  1439	Combined system and method claims appear at Claims 43–50. Total: 50 claims.
  1440	
  1441	─────────────────────────────────────────────────────────────────────────────
  1442	EXECUTION GOVERNOR — SYSTEM CLAIM (Claim 1) + METHOD CLAIM (Claim 4)
  1443	─────────────────────────────────────────────────────────────────────────────
  1444	
  1445	CLAIM 1. [SYSTEM] A computer-implemented system for governing artificial
  1446	intelligence decision analysis sessions, the system comprising: a processor;
  1447	and a non-transitory computer-readable medium storing instructions that when
  1448	executed by the processor implement an execution governor configured to: receive
  1449	a user input text string; compute, independently, a first score based on a word
  1450	count of the user input text string, a second score based on a count of
  1451	constraint-indicating tokens in the user input text string, a third score based
  1452	on a count of named entity indicators in the user input text string, a fourth
  1453	score based on a count of ambiguity-indicating patterns in the user input text
  1454	string, and a fifth score based on a domain risk classification of the user input
  1455	text string; compute a weighted composite score by applying configurable
  1456	respective weights to each of the first through fifth scores and summing the
  1457	weighted products; assign one of a first tier, a second tier, and a third tier
  1458	to the session based on the weighted composite score and configurable tier
  1459	assignment thresholds; assign an execution budget to the session based on the
  1460	assigned tier, the execution budget specifying a maximum number of large language
  1461	model calls and a maximum execution time; and assign a synthesis policy to the
  1462	session based on the assigned tier, the synthesis policy specifying a maximum
  1463	number of synthesis attempts and an uncertainty fallback behavior.
  1464	
  1465	CLAIM 2. The system of claim 1, wherein the execution governor is further
  1466	configured to apply a first hard override that forces the third tier, and to
  1467	apply a second hard override that forces the first tier, each hard override
  1468	superseding the weighted composite score computation.
  1469	
  1470	CLAIM 3. The system of claim 1, wherein the execution governor is further
  1471	configured to: monitor a sufficiency score of the session during execution of
  1472	one or more large language model calls; and escalate the session from the first
  1473	tier to the second tier when the sufficiency score falls below a first threshold,
  1474	and from the second tier to the third tier when the sufficiency score falls below
  1475	a second threshold.
  1476	
  1477	CLAIM 4. [METHOD] A computer-implemented method for governing an artificial
  1478	intelligence decision analysis session, the method comprising: receiving a user
  1479	input text string at a computing system; independently computing five
  1480	dimension scores for the user input text string, the five dimension scores
  1481	comprising a word-count score, a constraint-count score, an entity-count score,
  1482	an ambiguity score, and a domain-risk score; computing a weighted composite score
  1483	by applying a respective configurable weight to each of the five dimension scores
  1484	and summing the weighted products; assigning one of a plurality of execution
  1485	tiers to the session based on the weighted composite score; assigning an execution
  1486	budget to the session based on the assigned tier, the execution budget specifying
  1487	a maximum number of large language model calls; assigning a synthesis policy
  1488	based on the assigned tier, the synthesis policy specifying a maximum number of
  1489	synthesis attempts; and enforcing phase skip decisions during session execution
  1490	by blocking execution of any processing phase whose required signal patterns are
  1491	absent from the user input text string and which is not designated as a required
  1492	phase.
  1493	
  1494	CLAIM 5. The method of claim 4, further comprising: evaluating whether the
  1495	user input text string matches a simple factual query pattern and has a word
  1496	count not exceeding a threshold; and when both conditions are met, assigning the
  1497	lowest execution tier regardless of the weighted composite score.
  1498	
  1499	CLAIM 6. The method of claim 4, further comprising: authorizing each dynamic
  1500	route adaptation during session execution by computing a projected phase count
  1501	after the adaptation and rejecting the adaptation when the projected phase count
  1502	exceeds the maximum number of large language model calls in the assigned execution
  1503	budget.
  1504	
  1505	─────────────────────────────────────────────────────────────────────────────
  1506	INEVITABLE DECISION MODE GATE — SYSTEM CLAIM (Claim 7) + METHOD CLAIM (Claim 10)
  1507	─────────────────────────────────────────────────────────────────────────────
  1508	
  1509	CLAIM 7. [SYSTEM] A computer-implemented system for routing artificial
  1510	intelligence decision analysis sessions, the system comprising: a processor;
  1511	and a non-transitory computer-readable medium storing instructions that when
  1512	executed by the processor implement an inevitable decision mode gate configured
  1513	to: classify a user input text string as a decision-type input or a non-decision-
  1514	type input; for decision-type inputs, submit the user input text string to a
  1515	large language model with a structured evaluation prompt requiring return of a
  1516	structured data object containing boolean values for four evaluation criteria;
  1517	extract the boolean values from the returned structured data object; determine
  1518	that the decision is inevitable when all four boolean values are true; and
  1519	responsive to an inevitability determination, inject a compressed phase execution
  1520	route having fewer phases than a standard execution route and activate a set of
  1521	behavioral exemptions that modify behavior of one or more dependent processing
  1522	subsystems for the session.
  1523	
  1524	CLAIM 8. The system of claim 7, wherein the four evaluation criteria comprise:
  1525	a first criterion evaluating whether a dominant constraint is identifiable in
  1526	the user input text string; a second criterion evaluating whether violating the
  1527	dominant constraint produces a non-recoverable downside; a third criterion
  1528	evaluating whether an active time constraint or deadline is present in the user
  1529	input text string; and a fourth criterion evaluating whether no competing factor
  1530	exists that could outrank the dominant constraint.
  1531	
  1532	CLAIM 9. The system of claim 7, wherein the inevitable decision mode gate is
  1533	further configured to validate the compressed phase execution route before
  1534	injecting it by: verifying that the compressed phase execution route does not
  1535	include any processing phase whose phase family is in a set of forbidden phase
  1536	families; verifying that the compressed phase execution route does not include
  1537	more phases than a configurable maximum; and aborting the injection and
  1538	preserving the standard execution route when either verification fails.
  1539	
  1540	CLAIM 10. [METHOD] A computer-implemented method for routing artificial
  1541	intelligence decision analysis sessions, the method comprising: receiving a
  1542	user input text string at a computing system; classifying the user input text
  1543	string as a decision-type input; evaluating four structural criteria to determine
  1544	whether the decision outcome is structurally inevitable, the four criteria
  1545	comprising: dominance of an identifiable constraint, presence of non-recoverable
  1546	downside risk, existence of a time constraint or deadline, and absence of a
  1547	competing factor of comparable severity; when all four criteria are satisfied,
  1548	replacing a first phase execution route having a first number of phases with a
  1549	second phase execution route having a second number of phases not exceeding a
  1550	maximum, the second phase execution route being restricted to processing phases
  1551	belonging to a set of allowed phase families; and applying a set of behavioral
  1552	exemptions for the session comprising at least: bypassing a confidence cap rule,
  1553	reducing a minimum required constraint candidate count, and skipping phase-zero
  1554	goal validation.
  1555	
  1556	CLAIM 11. The method of claim 10, wherein applying the set of behavioral
  1557	exemptions further comprises: when a final output confidence level is below a
  1558	threshold, generating a terminal state code indicating an invalid confidence for
  1559	an inevitable decision rather than a terminal state code indicating insufficient
  1560	confidence, thereby distinguishing a system failure from analytical uncertainty.
  1561	
  1562	CLAIM 12. The method of claim 10, wherein applying the set of behavioral
  1563	exemptions further comprises: downgrading blocking validator recompute exhaustion
  1564	from a hard session failure to a logged warning, permitting the session to proceed
  1565	to terminal convergence when validators cannot converge within a maximum attempt
  1566	count.
  1567	
  1568	─────────────────────────────────────────────────────────────────────────────
  1569	ADES NON-BYPASSABLE OUTPUT ENFORCEMENT LAYER — SYSTEM CLAIM (Claim 13) +
  1570	METHOD CLAIM (Claim 16)
  1571	─────────────────────────────────────────────────────────────────────────────
  1572	
  1573	CLAIM 13. [SYSTEM] A computer-implemented system for enforcing output integrity
  1574	in an artificial intelligence processing pipeline, the system comprising: a
  1575	processor; and a non-transitory computer-readable medium storing instructions
  1576	that when executed by the processor implement a non-bypassable output
  1577	enforcement layer configured as a deterministic control gate through which
  1578	every candidate output artifact produced by the processing pipeline must pass
  1579	before becoming externally observable, the non-bypassable output enforcement
  1580	layer being non-bypassable by any execution path of the system and being
  1581	configured to: maintain a plurality of artifact class designations comprising
  1582	at least one deliverable class designation and at least one non-deliverable
  1583	class designation; and apply, to each said candidate output artifact, a fixed
  1584	precedence comprising (i) a categorical artifact-class block that, as a first
  1585	stage, determines whether the candidate output artifact carries a deliverable
  1586	class designation or a non-deliverable class designation and categorically
  1587	blocks delivery of any candidate output artifact carrying a non-deliverable
  1588	class designation without performing text pattern analysis on the blocked
  1589	artifact, and (ii) a diagnostic pattern scan that, as a second stage reached
  1590	only after the candidate output artifact has been approved by the categorical
  1591	artifact-class block, scans the text content of the candidate output artifact
  1592	against a set of internal diagnostic patterns and blocks delivery of any
  1593	candidate output artifact whose text content matches any pattern in the set of
  1594	internal diagnostic patterns.
  1595	
  1596	CLAIM 14. The system of claim 13, wherein the non-bypassable output enforcement
  1597	layer is further configured to: evaluate a decision space data structure for
  1598	structural contradictions including at least an overlap between an available
  1599	actions set and a prohibited actions set, and a closed forced-choice condition
  1600	in which all available actions are also prohibited; and when a repairable
  1601	contradiction is detected, generate a repaired decision space data structure
  1602	by removing from the available actions set each action that also appears in
  1603	the prohibited actions set.
  1604	
  1605	CLAIM 15. The system of claim 13, wherein the non-bypassable output enforcement
  1606	layer is further configured to: when no candidate output artifact can be
  1607	approved for delivery, generate a withhold artifact carrying a deliverable
  1608	class designation, the withhold artifact containing a fixed plain-language
  1609	statement; and constrain an internal reason for generating the withhold
  1610	artifact to values from a predefined enumerated set, preventing user-supplied
  1611	data from appearing in the internal reason field.
  1612	
  1613	CLAIM 16. [METHOD] A computer-implemented method for enforcing output integrity
  1614	in an artificial intelligence processing pipeline, the method comprising:
  1615	applying a non-bypassable output enforcement layer to every candidate output
  1616	artifact produced by the processing pipeline before the candidate output
  1617	artifact becomes externally observable, the non-bypassable output enforcement
  1618	layer being non-bypassable by any execution path of the processing pipeline
  1619	and applying a fixed precedence comprising, as a first stage, a categorical
  1620	artifact-class block that assigns each candidate output artifact produced by
  1621	the processing pipeline to one of a plurality of artifact classes, each
  1622	artifact class designated as either deliverable or non-deliverable, and rejects
  1623	any candidate output artifact whose artifact class is designated non-deliverable
  1624	without analyzing the text content of the rejected artifact, and, as a second
  1625	stage reached only after the candidate output artifact has been approved by
  1626	the categorical artifact-class block, a diagnostic pattern scan that matches
  1627	the text content of the candidate output artifact against a plurality of
  1628	diagnostic text patterns representing internal processing state strings and
  1629	rejects any candidate output artifact whose text content matches any of the
  1630	diagnostic text patterns; and selecting as the session output a first candidate
  1631	output artifact that is not rejected by the categorical artifact-class block
  1632	and is not rejected by the diagnostic pattern scan.
  1633	
  1634	CLAIM 17. The method of claim 16, further comprising: maintaining a plurality
  1635	of internal containment states representing the health of a decision space data
  1636	structure, the plurality of internal containment states being runtime-only states
  1637	not transmitted to any user-facing output; and transitioning between internal
  1638	containment states based on results of a decision space contradiction scan.
  1639	
  1640	CLAIM 18. The method of claim 16, further comprising: applying a source
  1641	hierarchy ordering when selecting among a plurality of approved candidate output
  1642	artifacts, the source hierarchy preferring a validated synthesis artifact over
  1643	a fallback synthesis artifact, and the fallback synthesis artifact over a withhold
  1644	artifact.
  1645	
  1646	─────────────────────────────────────────────────────────────────────────────
  1647	HASH-CHAIN STEP INTEGRITY — SYSTEM CLAIM (Claim 19) + METHOD CLAIM (Claim 22)
  1648	─────────────────────────────────────────────────────────────────────────────
  1649	
  1650	CLAIM 19. [SYSTEM] A computer-implemented system for generating a cryptographic
  1651	proof of process for an artificial intelligence reasoning session, the system
  1652	comprising: a processor; and a non-transitory computer-readable medium storing
  1653	instructions that when executed by the processor implement a hash chain module
  1654	configured to: generate a genesis hash by applying a cryptographic hash function
  1655	to a value derived from a session identifier; for each processing phase in an
  1656	ordered sequence of processing phases executed in the session, compute a phase
  1657	hash by applying the cryptographic hash function to a combination comprising a
  1658	previous phase hash, a phase identifier, a hash of structured phase input data,
  1659	a hash of structured phase output data, a protocol version identifier, an
  1660	execution version identifier, and a timestamp, using the genesis hash as the
  1661	previous phase hash for the first processing phase; store the ordered sequence
  1662	of phase hashes as a proof chain for the session; and store the final phase hash
  1663	as a root hash for the session.
  1664	
  1665	CLAIM 20. The system of claim 19, wherein the hash chain module is further
  1666	configured to verify the proof chain by: receiving a stored proof chain, a
  1667	stored root hash, and step metadata for each processing phase; recomputing each
  1668	phase hash from the step metadata; comparing each recomputed phase hash against
  1669	the corresponding stored phase hash; and reporting a verification failure
  1670	identifying a step index and a phase identifier of any mismatch.
  1671	
  1672	CLAIM 21. The system of claim 19, wherein the hash chain module is further
  1673	configured to compute the hash of structured phase input data and the hash of
  1674	structured phase output data by: recursively sorting all object keys
  1675	alphabetically at all nesting levels of each data structure; serializing the
  1676	sorted data structure to a canonical string; and applying the cryptographic
  1677	hash function to the canonical string.
  1678	
  1679	CLAIM 22. [METHOD] A computer-implemented method for generating a cryptographic
  1680	proof of process for an artificial intelligence reasoning session, the method
  1681	comprising: generating a genesis hash for the session by applying a cryptographic
  1682	hash function to a value derived from a session identifier; for each processing
  1683	phase in an ordered sequence: computing a structured input hash by applying the
  1684	cryptographic hash function to a canonical serialization of the processing phase's
  1685	structured input data; computing a structured output hash by applying the
  1686	cryptographic hash function to a canonical serialization of the processing phase's
  1687	structured output data; computing a phase hash by applying the cryptographic hash
  1688	function to a combination of a previous phase hash value, the phase identifier,
  1689	the structured input hash, the structured output hash, a protocol version
  1690	identifier, an execution version identifier, and a timestamp; and using the
  1691	computed phase hash as the previous phase hash value for the next processing
  1692	phase; and storing the sequence of phase hashes as a verifiable proof chain with
  1693	the final phase hash as the root hash.
  1694	
  1695	CLAIM 23. The method of claim 22, wherein computing the canonical serialization
  1696	comprises recursively sorting all object keys alphabetically at all nesting
  1697	levels before serialization, such that the canonical serialization is invariant
  1698	to key ordering but sensitive to key identity and value changes.
  1699	
  1700	CLAIM 24. The method of claim 22, wherein the combination further includes an
  1701	artificial intelligence provider identifier identifying the large language model
  1702	provider that processed the processing phase, such that proof chains produced
  1703	by different providers for otherwise identical inputs produce distinct phase
  1704	hashes.
  1705	
  1706	─────────────────────────────────────────────────────────────────────────────
  1707	DETERMINISTIC COGNITION PIPELINE — SYSTEM CLAIM (Claim 25) + METHOD CLAIM (Claim 28)
  1708	─────────────────────────────────────────────────────────────────────────────
  1709	
  1710	CLAIM 25. [SYSTEM] A computer-implemented system for generating certified
  1711	analytical outputs from an artificial intelligence reasoning pipeline, the
  1712	system comprising: a processor; and a non-transitory computer-readable medium
  1713	storing instructions that when executed by the processor implement a
  1714	deterministic cognition pipeline configured to: extract a structured problem
  1715	model from a user input text string by submitting the user input text string to
  1716	a large language model and parsing a structured data object from the response,
  1717	the structured problem model comprising entities, goals, constraints, known
  1718	facts, unknowns, assumptions, causal links, decision axes, and failure modes;
  1719	generate a plurality of competing hypotheses from the structured problem model,
  1720	requiring at least two hypotheses and treating generation of fewer than two
  1721	hypotheses as a pipeline error; score each hypothesis on a plurality of scoring
  1722	dimensions to produce a composite score for each hypothesis; subject each
  1723	hypothesis to an adversarial test; select a hypothesis or meta-conclusion based
  1724	on the composite scores, adversarial test results, and a score gap threshold; and
  1725	assign an output status of certified or degraded based on the selection result
  1726	and adversarial test verdicts.
  1727	
  1728	CLAIM 26. The system of claim 25, wherein the plurality of scoring dimensions
  1729	comprises: an evidence support dimension applied at a first weight; an assumption
  1730	fragility dimension applied at a second weight with its score inverted such that
  1731	higher fragility reduces the composite score; an explanatory power dimension
  1732	applied at a third weight; and a constraint fit dimension applied at a fourth
  1733	weight; and wherein the composite score is the sum of the weighted dimension
  1734	scores.
  1735	
  1736	CLAIM 27. The system of claim 25, wherein the deterministic cognition pipeline
  1737	is further configured to: record a completion indicator in a step log upon
  1738	completion of each step in a canonical step sequence; after completion of all
  1739	steps, validate that the step log reflects the canonical step sequence in order;
  1740	and mark the session as invalid with a descriptive failure reason when the step
  1741	log does not reflect the canonical sequence.
  1742	
  1743	CLAIM 28. [METHOD] A computer-implemented method for generating a certified
  1744	analytical output from an artificial intelligence reasoning pipeline, the method
  1745	comprising: extracting a structured problem model from a user input text string
  1746	by submitting the user input text string to a large language model with a
  1747	structured extraction prompt and parsing the response; generating at least two
  1748	competing hypotheses from the structured problem model, each hypothesis
  1749	comprising a summary, assumptions, supporting evidence, and disconfirming
  1750	conditions; scoring each hypothesis on at least four dimensions to produce a
  1751	composite score; submitting each hypothesis to an adversarial test evaluating
  1752	whether the hypothesis contradicts established facts, relies on unsupported
  1753	assumptions, is inferior to an available alternative explanation, or fails under
  1754	a plausible real-world scenario; selecting among the hypotheses by sorting non-
  1755	failed hypotheses by composite score and applying a score gap threshold to
  1756	determine whether a single hypothesis or a meta-conclusion is warranted;
  1757	computing a trust state for the selected hypothesis from the group consisting of
  1758	trusted, tentative, and untrusted; and assigning an output status of certified
  1759	when all selection and adversarial criteria are met, or degraded otherwise.
  1760	
  1761	CLAIM 29. The method of claim 28, wherein selecting among the hypotheses
  1762	comprises: when two or more hypotheses pass adversarial testing, computing a
  1763	score gap between the top-scoring and second-scoring hypotheses; when the score
  1764	gap is less than a threshold gap value, selecting a meta-conclusion output mode
  1765	indicating that evidence is insufficient to select a single hypothesis; and when
  1766	the score gap equals or exceeds the threshold gap value, selecting the top-
  1767	scoring hypothesis.
  1768	
  1769	CLAIM 30. The method of claim 28, wherein computing the trust state comprises:
  1770	identifying degradation reasons from the set consisting of forced multi-outcome
  1771	result, absence of selected hypothesis, adversarial verdict of failed or partial,
  1772	low confidence level, and high assumption fragility score; and assigning trust
  1773	level trusted when no degradation reasons are identified and fragility is below a
  1774	first threshold, tentative when one or fewer degradation reasons and fragility is
  1775	below a second threshold, and untrusted otherwise.
  1776	
  1777	─────────────────────────────────────────────────────────────────────────────
  1778	DECISION CERTIFICATE GENERATION — SYSTEM CLAIM (Claim 31) + METHOD CLAIM (Claim 34)
  1779	─────────────────────────────────────────────────────────────────────────────
  1780	
  1781	CLAIM 31. [SYSTEM] A computer-implemented system for generating a tamper-evident
  1782	decision certificate for an artificial intelligence decision analysis session,
  1783	the system comprising: a processor; and a non-transitory computer-readable medium
  1784	storing instructions that when executed by the processor implement a certificate
  1785	generator configured to: verify that the session's terminal state equals a
  1786	predetermined valid decision state; verify that all validators in a set of
  1787	blocking validators have produced passing results for the session; compute a
  1788	certificate hash through a plurality of sequential cryptographic hash function
  1789	applications, each application incorporating at least the output of the prior
  1790	application and additional session data comprising session identity, user input
  1791	hash, constraint selection tournament data, validated decision output fields,
  1792	synthesis output, per-validator results, and a timestamp chain; and store the
  1793	certificate hash with a certificate record associated with the session, the
  1794	certificate record constituting a tamper-evident proof binding the session's
  1795	inputs, reasoning process, and outputs.
  1796	
  1797	CLAIM 32. The system of claim 31, wherein the certificate generator is further
  1798	configured to: before computing the certificate hash, determine whether a
  1799	certificate record already exists for the session identifier; and when a prior
  1800	certificate record exists, return the prior certificate record without
  1801	recomputation, implementing an idempotency guarantee.
  1802	
  1803	CLAIM 33. The system of claim 31, wherein the constraint selection tournament
  1804	data comprises for each constraint candidate: a constraint description, a
  1805	constraint category, and a constraint source; and for each elimination in a
  1806	tournament conducted among the constraint candidates: a round number, an
  1807	eliminated constraint, a surviving constraint, and a reason for the elimination.
  1808	
  1809	CLAIM 34. [METHOD] A computer-implemented method for generating a tamper-evident
  1810	decision certificate for an artificial intelligence decision analysis session,
  1811	the method comprising: verifying that the session's terminal state equals a
  1812	valid decision state; verifying that each validator in a set of blocking
  1813	validators has produced a passing result for the session; computing a first
  1814	intermediate hash by applying a cryptographic hash function to a combination of
  1815	a session identifier, a hash of the session's user input text, and a serialized
  1816	constraint selection snapshot comprising constraint candidates, elimination
  1817	tournament records, a dominant constraint, and a cross-validation result;
  1818	computing a second intermediate hash by applying the cryptographic hash function
  1819	to a combination of the first intermediate hash and serialized validated output
  1820	fields comprising at least a decision field and a reversal condition field;
  1821	computing a third intermediate hash by applying the cryptographic hash function
  1822	to a combination of the second intermediate hash and a hash of a synthesis output
  1823	text; computing a fourth intermediate hash by applying the cryptographic hash
  1824	function to a combination of the third intermediate hash and serialized per-
  1825	validator results; computing a final certificate hash by applying the
  1826	cryptographic hash function to a combination of the fourth intermediate hash and
  1827	a serialized timestamp chain recording at least a session creation time and a
  1828	certificate generation time; and storing the final certificate hash with the
  1829	session's certificate record.
  1830	
  1831	CLAIM 35. The method of claim 34, wherein verifying that each validator in the
  1832	set of blocking validators has produced a passing result comprises: for each
  1833	blocking validator, retrieving a stored validation result for the validator
  1834	identifier; and returning a skip result identifying a blocking-validator-failed
  1835	skip code when any blocking validator result is not a passing result, the skip
  1836	code being a value from a predefined set of categorical skip codes.
  1837	
  1838	CLAIM 36. The method of claim 34, further comprising: returning a skip result
  1839	identifying a categorical skip code when any pre-condition for certificate
  1840	generation is not satisfied, the categorical skip codes comprising at least:
  1841	session-not-found, no-decision-state, wrong-terminal-state, no-validation-results,
  1842	and blocking-validator-failed; the categorical skip codes providing machine-
  1843	parseable non-generation reasons without exposing internal state details to
  1844	external callers.
  1845	
  1846	─────────────────────────────────────────────────────────────────────────────
  1847	ROUTE FAMILY REGISTRY — SYSTEM CLAIM (Claim 37) + METHOD CLAIM (Claim 40)
  1848	─────────────────────────────────────────────────────────────────────────────
  1849	
  1850	CLAIM 37. [SYSTEM] A computer-implemented system for governing execution routes
  1851	in an artificial intelligence processing pipeline, the system comprising: a
  1852	processor; and a non-transitory computer-readable medium storing instructions
  1853	that when executed by the processor implement a route family registry configured
  1854	to: assign each session to one of a plurality of route families before
  1855	construction of a phase execution sequence for the session, the assignment being
  1856	immutable for the session lifetime; for each route family, store a definition
  1857	comprising a set of allowed phase categories, a set of hard-excluded phase
  1858	categories, a required output contract, a fallback policy, and a contamination
  1859	severity rating; enforce that only processing phases belonging to the allowed
  1860	phase categories of the session's assigned route family may execute; and record
  1861	a contamination event when a processing phase produces output characteristic of
  1862	a phase category not in the allowed phase categories, the contamination event
  1863	including the contamination severity rating from the session's route family
  1864	definition.
  1865	
  1866	CLAIM 38. The system of claim 37, wherein the plurality of route families
  1867	comprises at least a first route family for symbolic and creative analysis having
  1868	a first contamination severity, a second route family for decision and ethics
  1869	analysis having a second contamination severity higher than the first, and a
  1870	fallback route family for advisory guidance assigned when no other route family
  1871	achieves a confidence threshold, the fallback route family never being the first
  1872	route family.
  1873	
  1874	CLAIM 39. The system of claim 37, wherein the route family registry is further
  1875	configured to assign the fallback route family when a confidence score for each
  1876	of the non-fallback route families fails to reach a confidence threshold, and
  1877	wherein the fallback route family is a personal advisory and reflective guidance
  1878	family and is never a symbolic creative platform family.
  1879	
  1880	CLAIM 40. [METHOD] A computer-implemented method for governing execution routes
  1881	in an artificial intelligence processing pipeline, the method comprising:
  1882	evaluating a plurality of route family signal pattern sets against a user input
  1883	text string to compute a confidence score for each of a plurality of route
  1884	families; assigning the session to the route family having the highest confidence
  1885	score that exceeds a confidence threshold, and assigning a fallback route family
  1886	when no route family exceeds the confidence threshold; storing the route family
  1887	assignment as immutable for the session lifetime; for each processing phase
  1888	scheduled to execute in the session, verifying that the phase's category belongs
  1889	to the set of allowed phase categories for the assigned route family; and when a
  1890	processing phase produces output characteristic of a category not in the allowed
  1891	phase categories, recording a contamination event identifying the route family,
  1892	the phase, the detected category, and the contamination severity.
  1893	
  1894	CLAIM 41. The method of claim 40, wherein the fallback route family is a
  1895	personal advisory and reflective guidance family and is never a route family
  1896	associated with symbolic, emotional, or creative content analysis.
  1897	
  1898	CLAIM 42. The method of claim 40, further comprising blocking execution of any
  1899	processing phase whose category belongs to the set of hard-excluded phase
  1900	categories for the session's assigned route family, regardless of other routing
  1901	criteria or governor decisions.
  1902	
  1903	─────────────────────────────────────────────────────────────────────────────
  1904	ORIGINAL PROVISIONAL ARCHITECTURE — SYSTEM CLAIM (Claim 43) + METHOD CLAIM (Claim 46)
  1905	(Category A — May 12, 2025 Priority Date)
  1906	─────────────────────────────────────────────────────────────────────────────
  1907	
  1908	CLAIM 43. [SYSTEM] A computer-implemented system for generating symbolically
  1909	resonant analytical outputs, the system comprising: a processor; and a non-
  1910	transitory computer-readable medium storing instructions that when executed by
  1911	the processor implement a multi-phase recursive processing engine configured to:
  1912	process a user input text string through an ordered sequence of analytical phases,
  1913	each phase receiving the user input text string and outputs of prior phases;
  1914	assign each analytical phase to one of a plurality of phase families based on the
  1915	type of analytical processing performed; identify at least one dominant constraint
  1916	from the user input text string based on the constraint's degree of non-
  1917	recoverability, time sensitivity, and absence of a competing constraint of
  1918	comparable severity; and select a final output based on the identified dominant
  1919	constraint.
  1920	
  1921	CLAIM 44. The system of claim 43, wherein the multi-phase recursive processing
  1922	engine is further configured to: evaluate a degree of resonance between a current
  1923	candidate output and the user input text string after one or more phases complete;
  1924	inject additional refinement phases when the degree of resonance falls below a
  1925	threshold; and terminate the phase sequence when the degree of resonance meets
  1926	or exceeds the threshold.
  1927	
  1928	CLAIM 45. The system of claim 43, wherein the plurality of phase families
  1929	comprises at least: a decision family for phases performing constraint analysis
  1930	and outcome selection; a symbolic interpretation family for phases performing
  1931	symbolic and emotional register analysis; a literal observation family for phases
  1932	performing objective factual extraction; a media analysis family for phases
  1933	performing content object analysis; and a packaging family for phases performing
  1934	output formatting.
  1935	
  1936	CLAIM 46. [METHOD] A computer-implemented method for generating symbolically
  1937	resonant analytical outputs, the method comprising: receiving a user input text
  1938	string at a computing system; processing the user input text string through an
  1939	ordered sequence of analytical phases, each phase producing a phase output
  1940	available as context for subsequent phases; assigning each analytical phase to
  1941	one of a plurality of phase families that gates phase eligibility and enables
  1942	contamination detection; identifying at least one dominant constraint from the
  1943	user input text string; selecting a final output from among candidate outputs
  1944	based on the identified dominant constraint; and recording in an audit log for
  1945	each analytical phase at least a phase identifier, a phase family designation,
  1946	a timestamp, and a representation of the phase output.
  1947	
  1948	CLAIM 47. The method of claim 46, further comprising: extracting symbolic
  1949	registers and tonal characteristics from the user input text string using one
  1950	or more symbolic interpretation phases; and incorporating the extracted symbolic
  1951	registers and tonal characteristics into a phase context made available to
  1952	subsequent phases such that subsequent phases produce outputs consistent with
  1953	the user's tonal and symbolic intent.
  1954	
  1955	─────────────────────────────────────────────────────────────────────────────
  1956	COMBINED SYSTEM AND METHOD CLAIMS (Claims 48–50)
  1957	─────────────────────────────────────────────────────────────────────────────
  1958	
  1959	CLAIM 48. A computer-implemented system for governing and certifying artificial
  1960	intelligence decision analysis sessions, the system comprising: a processor;
  1961	and a non-transitory computer-readable medium storing instructions that when
  1962	executed by the processor implement: an execution governor configured to classify
  1963	a user input text string into one of a plurality of execution tiers based on a
  1964	weighted composite score comprising independently computed scores for at least
  1965	word count, constraint count, entity count, ambiguity, and domain risk, and to
  1966	assign an execution budget and synthesis policy to the session based on the
  1967	assigned tier; an inevitable decision mode gate configured to evaluate four
  1968	structural criteria and, when all are satisfied, replace a standard phase
  1969	execution route with a compressed route and activate behavioral exemptions; a
  1970	hash chain module configured to compute a chained cryptographic phase hash for
  1971	each processing phase linking the phase's inputs and outputs to all prior phase
  1972	outputs; a non-bypassable output enforcement layer configured as a deterministic
  1973	control gate non-bypassable by any execution path of the system and applying a
  1974	fixed precedence comprising, as a first stage, a categorical artifact-class
  1975	block of non-deliverable artifact classes performed without text pattern
  1976	analysis on blocked artifacts, followed, as a second stage reached only after
  1977	approval by the categorical artifact-class block, by a diagnostic text pattern
  1978	scan that detects diagnostic text pattern leaks in deliverable artifacts; and
  1979	a decision certificate generator configured to produce
  1980	a tamper-evident certificate hash through sequential cryptographic applications
  1981	over session identity, input hash, constraint tournament data, validated output
  1982	fields, synthesis output, validation results, and timestamp chain.
  1983	
  1984	CLAIM 49. A computer-implemented method for operating a multi-tier artificial
  1985	intelligence governance system, the method comprising: classifying a user input
  1986	text string into one of a plurality of execution tiers based on a weighted
  1987	composite score computed from at least five independently assessed signal
  1988	dimensions; assigning an execution budget specifying a maximum number of large
  1989	language model calls based on the assigned tier; for each processing phase in
  1990	an ordered sequence: extending a cryptographic proof chain by computing a phase
  1991	hash from a previous phase hash, the phase identifier, hashes of structured
  1992	phase inputs and outputs, and a protocol version; subjecting all output artifacts
  1993	to a non-bypassable output enforcement layer before permitting user delivery,
  1994	the non-bypassable output enforcement layer being non-bypassable by any
  1995	execution path and applying a fixed precedence in which a categorical
  1996	artifact-class block is applied first and a diagnostic text pattern scan is
  1997	applied second, the diagnostic text pattern scan being reached only after the
  1998	categorical artifact-class block has approved the candidate output artifact;
  1999	and generating a tamper-evident decision certificate when the session completes
  2000	with a valid terminal state and all blocking validators pass.
  2001	
  2002	CLAIM 50. A non-transitory computer-readable medium storing instructions that
  2003	when executed by a processor cause the processor to perform a method comprising:
  2004	assigning each session to one of a plurality of route families before phase
  2005	execution based on signal pattern confidence scoring, the assignment being
  2006	immutable; classifying user input complexity into execution tiers using a
  2007	weighted multi-dimensional scorer; evaluating pre-execution inevitability using
  2008	four structural criteria and, when all are satisfied, injecting a compressed
  2009	phase route and behavioral exemptions; executing an ordered phase sequence within
  2010	an assigned execution budget while extending a versioned cryptographic hash chain
  2011	at each phase; enforcing output delivery through a non-bypassable output
  2012	enforcement layer that is non-bypassable by any execution path and that applies
  2013	a fixed precedence in which a categorical artifact-class block is applied first
  2014	and a diagnostic pattern scan is applied second, the diagnostic pattern scan
  2015	being reached only after the categorical artifact-class block has approved the
  2016	candidate output artifact; running a deterministic cognition pipeline comprising
  2017	hypothesis generation, multi-dimensional scoring, adversarial testing, and score-
  2018	gap-enforced selection; and generating a tamper-evident certificate hash binding
  2019	session identity, input hash, constraint selection data, validated outputs, and
  2020	a timestamp chain when all generation preconditions are satisfied.
  2021	
  2022	================================================================================
  2023	SECTION 7: ABSTRACT
  2024	================================================================================
  2025	
  2026	A multi-layered artificial intelligence governance and decision analysis system
  2027	implements: a weighted multi-dimensional execution governor classifying user inputs
  2028	into tiers by length, constraint density, entity count, ambiguity signals, and
  2029	domain risk with per-tier phase budgets and synthesis policies; a pre-execution
  2030	inevitability gate that injects compressed execution routes and activates behavioral
  2031	exemptions when four structural criteria are satisfied; a non-bypassable output
  2032	enforcement layer, non-bypassable by any execution path, that enforces a
  2033	seven-class artifact taxonomy under a fixed precedence in which a categorical
  2034	artifact-class block is applied first and a diagnostic pattern scan is applied
  2035	second, the diagnostic pattern scan being reached only after the categorical
  2036	artifact-class block has approved the candidate output artifact; a versioned
  2037	cryptographic hash chain linking each phase's structured inputs
  2038	and outputs to all prior phase hashes for retrospective integrity verification; a
  2039	nine-step deterministic cognition pipeline generating competing hypotheses, scoring
  2040	on multiple dimensions, applying adversarial testing, and producing certified output;
  2041	a tamper-evident decision certificate binding session identity, input hash, constraint
  2042	tournament data, validated fields, and synthesis output into a verifiable credential;
  2043	and a locked five-family route registry governing per-session phase category
  2044	eligibility and contamination severity.
  2045	
  2046	
  2047	================================================================================
  2048	SECTION 8: SEQUENCE OF CLAIMS SUMMARY (FOR ATTORNEY REFERENCE)
  2049	================================================================================
  2050	
  2051	EXECUTION GOVERNOR:
  2052	  Claims 1–3:  System claims (Claim 1 independent; Claims 2–3 dependent)
  2053	  Claims 4–6:  Method claims (Claim 4 independent; Claims 5–6 dependent)
  2054	  Coverage: weighted 5-dimension classifier, tier budgets, hard overrides,
  2055	  runtime escalation, phase skip authority, route adaptation authorization
  2056	
  2057	INEVITABLE DECISION MODE GATE (IDM Gate):
  2058	  Claims 7–9:  System claims (Claim 7 independent; Claims 8–9 dependent)
  2059	  Claims 10–12: Method claims (Claim 10 independent; Claims 11–12 dependent)
  2060	  Coverage: four-criteria inevitability evaluation, LLM-based criterion
  2061	  extraction, execution override injection, forbidden family validation,
  2062	  seven behavioral exemptions, invalid-confidence terminal state
  2063	
  2064	ADES NON-BYPASSABLE OUTPUT ENFORCEMENT LAYER:
  2065	  Claims 13–15: System claims (Claim 13 independent; Claims 14–15 dependent)
  2066	  Claims 16–18: Method claims (Claim 16 independent; Claims 17–18 dependent)
  2067	  Coverage: deterministic enforcement layer non-bypassable by any execution
  2068	  path, applying a fixed precedence (categorical artifact-class block first,
  2069	  diagnostic pattern scan second), artifact class taxonomy, categorical delivery
  2070	  gate, diagnostic leak detection, withhold path with enumerated reason codes,
  2071	  decision space contradiction scan and repair, source hierarchy selection
  2072	
  2073	HASH-CHAIN STEP INTEGRITY:
  2074	  Claims 19–21: System claims (Claim 19 independent; Claims 20–21 dependent)
  2075	  Claims 22–24: Method claims (Claim 22 independent; Claims 23–24 dependent)
  2076	  Coverage: genesis hash, versioned computation (V1–V4), canonical deep-sorted
  2077	  serialization, chain construction and verification, provider-aware hash,
  2078	  backward-compatible version-aware verification
  2079	
  2080	DETERMINISTIC COGNITION PIPELINE:
  2081	  Claims 25–27: System claims (Claim 25 independent; Claims 26–27 dependent)
  2082	  Claims 28–30: Method claims (Claim 28 independent; Claims 29–30 dependent)
  2083	  Coverage: structured problem model extraction, minimum-two hypothesis
  2084	  enforcement, four-dimension weighted scoring, adversarial testing, score-gap
  2085	  threshold deterministic selection, step order validation, trust state
  2086	
  2087	DECISION CERTIFICATE GENERATION:
  2088	  Claims 31–33: System claims (Claim 31 independent; Claims 32–33 dependent)
  2089	  Claims 34–36: Method claims (Claim 34 independent; Claims 35–36 dependent)
  2090	  Coverage: five-step sequential hash chain, blocking validator preconditions,
  2091	  constraint tournament embedding, idempotency guarantee, categorical skip codes
  2092	
  2093	ROUTE FAMILY REGISTRY:
  2094	  Claims 37–39: System claims (Claim 37 independent; Claims 38–39 dependent)
  2095	  Claims 40–42: Method claims (Claim 40 independent; Claims 41–42 dependent)
  2096	  Coverage: immutable family assignment, per-family phase category allowlist
  2097	  and hard exclusions, contamination severity, fallback never creative,
  2098	  confidence-threshold classification
  2099	
  2100	ORIGINAL PROVISIONAL ARCHITECTURE — Category A (May 2025 Priority Date):
  2101	  Claims 43–45: System claims (Claim 43 independent; Claims 44–45 dependent)
  2102	  Claims 46–47: Method claims (Claim 46 independent; Claim 47 dependent)
  2103	  Coverage: recursive phase processing, phase-family gating, symbolic/tonal
  2104	  analysis, constraint-based output selection, resonance convergence, audit log
  2105	
  2106	COMBINED CLAIMS:
  2107	  Claim 48:  Combined system claim (Execution Governor + IDM Gate + Hash-Chain
  2108	             + ADES Containment + Decision Certificate)
  2109	  Claim 49:  Combined method claim (multi-tier governance pipeline)
  2110	  Claim 50:  Computer-readable medium claim (full system end-to-end)
  2111	
  2112	
  2113	================================================================================
  2114	SECTION 9: ATTORNEY CHECKLIST AND FILING NOTES
  2115	================================================================================
  2116	
  2117	□ VERIFY PROVISIONAL COVERAGE: Confirm that Claims 43–47 are adequately
  2118	  supported by the original provisional #63/804,085. Where the provisional
  2119	  language is insufficiently specific, consider fallback to utility filing date
  2120	  for those claim elements.
  2121	
  2122	□ REVIEW CLAIM SCOPE: Claims 1–42 are drawn broadly to capture the inventive
  2123	  concepts added post-provisional (Category B). The attorney should review
  2124	  whether independent claims are drawn at the appropriate level of generality
  2125	  to avoid prior art while maximizing protection scope. Consider narrower
  2126	  dependent claims as fallback positions.
  2127	
  2128	□ BEHAVIORAL RESONANCE TRACKING COVERAGE: Section 5.10 and Aspect 9 describe
  2129	  the Cross-Run Pattern Engine, which tracks behavioral drift across sessions.
  2130	  This component is a Category B invention (utility filing date priority) and
  2131	  is referenced in the combined system Claim 48 and method Claim 49. The
  2132	  attorney should evaluate whether standalone system/method claim sets are
  2133	  warranted for this component given the strength of its technical
  2134	  differentiation from prior session-analytics art.
  2135	
  2136	□ CONTINUATION-IN-PART STRATEGY: Because this utility application adds
  2137	  substantial new matter beyond the provisional, the attorney may recommend
  2138	  filing as a CIP rather than a direct conversion. A CIP preserves the May
  2139	  2025 date for Category A subject matter while establishing a new priority
  2140	  date for Category B. Alternatively, a straight conversion can be filed if
  2141	  the attorney determines the provisional provides adequate written description
  2142	  support for the new components under 35 USC 112.
  2143	
  2144	□ 101 ELIGIBILITY: Software and AI method claims require showing that the
  2145	  claimed methods produce a concrete, technical result (here: cryptographic
  2146	  proof chains, certified decision outputs, tamper-evident certificates,
  2147	  execution tier enforcement). Alice/Mayo analysis will be required. Prepare
  2148	  eligibility arguments emphasizing the concrete technical improvements over
  2149	  prior AI systems described in Section 2.
  2150	
  2151	□ FORMAL DRAWINGS: Commission at least eight formal patent drawings based on
  2152	  the figure descriptions in Section 4. Ensure each figure is referenced at
  2153	  least once in the detailed description.
  2154	
  2155	□ DECLARATION: Inventor declaration(s) required under 37 CFR 1.63/1.64.
  2156	  Attorney should confirm all named inventors and their contributions.
  2157	
  2158	□ FILING DEADLINE: MUST FILE BY MAY 12, 2026 to preserve the provisional
  2159	  priority date. This document is dated April 15, 2026 — 27 days remaining.
  2160	
  2161	□ MICRO ENTITY STATUS: Evaluate whether the applicant qualifies for micro
  2162	  entity filing fee reduction under 37 CFR 1.29.
  2163	
  2164	□ PROVISIONAL ACCURACY: The provisional was filed based on a 298-page
  2165	  "Urban Wolf Execution Protocol: RESONANCE" specification describing an
  2166	  emotional cognition architecture for apparel/creative AI output. The current
  2167	  system is an enterprise AI decision analysis platform. The attorney should
  2168	  confirm that the written description requirement of 35 USC 112(a) is
  2169	  satisfied for Category A claims by the provisional filing.
  2170	
  2171	□ SPECIFICATION COMPLETENESS: This specification covers the principal inventive
  2172	  components. The attorney may wish to expand the detailed description with
  2173	  additional implementation details from the source code for any claims where
  2174	  more specific disclosure would support a broader claim interpretation or
  2175	  provide a stronger written description basis.
  2176	
  2177	
  2178	─────────────────────────────────────────────────────────────────────────────
  2179	TRUTH INTEGRITY ARBITRATION LAYER — DEPENDENT-CLAIM CLUSTER (Claims 51–56,
  2180	all dependent on CLAIM 13)
  2181	─────────────────────────────────────────────────────────────────────────────
  2182	
  2183	CLAIM 51. The system of claim 13, wherein the non-bypassable output enforcement
  2184	layer is composed in series with a truth integrity arbitration layer interposed
  2185	between source selection and final serialization of the externally observable
  2186	response, the truth integrity arbitration layer being configured to collect
  2187	every viable candidate output body produced by an upstream synthesis source,
  2188	an upstream baseline source, and an upstream advisory-recovery source, to
  2189	extract from each candidate output body a structured set of normalized factual
  2190	claims by way of a deterministic tokenization, stopword filter, and
  2191	core-conclusion offset comparison, and to pair candidates by core conclusion
  2192	using a token-set Jaccard similarity threshold combined with a subject-plus-
  2193	verb fallback predicate that is polarity-guarded against negation tokens, said
  2194	cross-source arbitration being performed without invocation of any large
  2195	language model.
  2196	
  2197	CLAIM 52. The system of claim 51, wherein the truth integrity arbitration
  2198	layer is further configured to compute a consensus score equal to a size of
  2199	a largest agreeing claim cluster divided by a count of viable candidates and
  2200	to assign an agreement type from a fixed enumerated set comprising at least a
  2201	strong agreement type, a partial agreement type, and a none agreement type,
  2202	the strong agreement type being assigned only when the consensus score equals
  2203	or exceeds a first locked threshold and the partial agreement type being
  2204	assigned only when the consensus score equals or exceeds a second locked
  2205	threshold less than the first locked threshold, and to detect cross-candidate
  2206	contradictions by identifying matched-subject claim pairs whose verb polarity
  2207	is opposed by addition or removal of a negation token from a fixed set of
  2208	negation tokens, each detected contradiction being counted in a contradiction
  2209	tally that is exposed in the layer's emitted metadata record.
  2210	
  2211	CLAIM 53. The system of claim 51, wherein the truth integrity arbitration
  2212	layer is further configured to bind an externally observable confidence
  2213	assignment to the presence of corroborating evidence across viable candidate
  2214	output bodies such that a high confidence assignment is permitted only when
  2215	the agreement type is the strong agreement type or the partial agreement type
  2216	and the count of viable candidates is at least two, and wherein when only a
  2217	single viable candidate exists the layer is configured to cap the externally
  2218	observable posture at a useful-but-conditional posture and to force the
  2219	externally observable confidence to a low confidence value, the binding being
  2220	enforced as a non-bypassable rule of the layer such that the source-priority
  2221	ladder alone cannot raise the confidence assignment.
  2222	
  2223	CLAIM 54. The system of claim 51, wherein the truth integrity arbitration
  2224	layer is further configured to perform a per-candidate repair-integrity check
  2225	that compares a pre-repair body of the candidate to a post-repair body of the
  2226	candidate using the same deterministic claim-overlap engine and to declare
  2227	repair drift when a Jaccard overlap of normalized core-conclusion tokens
  2228	between the pre-repair body and the post-repair body falls below a locked
  2229	drift threshold or when a contradiction is introduced between the pre-repair
  2230	body and the post-repair body by addition or removal of a negation token,
  2231	and wherein when repair drift is declared on a selected candidate the layer
  2232	is configured to fall through to a next candidate in a locked fallback order
  2233	comprising the synthesis source followed by the baseline source followed by
  2234	the advisory-recovery source, each candidate being evaluated at most once.
  2235	
  2236	CLAIM 55. The system of claim 51, wherein the truth integrity arbitration
  2237	layer is further configured to emit, when no viable candidate output body
  2238	survives the cross-source arbitration, the consensus scoring, the evidence-
  2239	to-confidence binding, or the repair-integrity check, a withhold response
  2240	artifact whose body is the canonical no-usable-answer envelope text exported
  2241	by a shared source-precedence module of the system and whose externally
  2242	observable posture is fixed to a not-enough-signal posture and whose
  2243	externally observable confidence is fixed to a none confidence value, the
  2244	withhold response artifact being treated by the system as a deliverable
  2245	artifact such that the system never emits a fabricated body in place of an
  2246	unsupported claim.
  2247	
  2248	CLAIM 56. The system of claim 51, wherein the truth integrity arbitration
  2249	layer is invoked from exactly one call site in the public response builder,
  2250	the call site being on a single execution path that every public response of
  2251	the system must traverse before serialization, the layer being configured
  2252	such that no environment flag, no per-session override, and no alternate
  2253	code path may skip the layer, and the layer further being configured to emit
  2254	a locked metadata record naming the surviving claim cluster, the chosen
  2255	source, the agreement type, the consensus score, the coherence score, the
  2256	contradiction count, a confidence-adjusted flag, a fallback-used flag, a
  2257	withheld flag, and a repair-drift-rejected flag, the externally observable
  2258	posture and confidence of every public response being derived from the
  2259	surviving claim cluster and never from the source-priority ladder alone.
  2260	
  2261	
  2262	================================================================================
  2263	END OF SPECIFICATION
  2264	================================================================================
  2265	Total Sections: 9
  2266	Total Claims Drafted: 56
  2267	Strong-Tier Inventions Covered: 9 (Execution Governor, IDM Gate, ADES
  2268	  Containment, Hash-Chain Integrity, Deterministic Cognition Pipeline, Decision
  2269	  Certificate Generation, Route Family Registry, Behavioral Resonance Tracking,
  2270	  Original Provisional Architecture)
  2271	Priority Date Structure: Category A (May 12, 2025) — Claims 43–47;
  2272	  Category B (Utility Filing Date) — Claims 1–42, 48–50
  2273	Recommended Filing Deadline: May 12, 2026
  2274	================================================================================
```

---

## 17 — `patent/specification/specification.md`

**File:** `patent/specification/specification.md`  
**Total lines:** 272

```
     1	# SPECIFICATION
     2	
     3	**This file is a Markdown navigation wrapper, NOT the filing source.** The canonical, full-prose USPTO-section-ordered specification body that you convert to `SPECIFICATION_FOR_FILING.pdf` is `patent/specification/specification.txt` (~2,155 lines, Sections 1 through 9). This `specification.md` mirrors the same USPTO section order at a structural level so reviewers can navigate, but every section below explicitly cross-references the corresponding numbered section in `specification.txt` for the full prose. See `patent/filing/PATENT_CENTER_WALKTHROUGH.md` §1 for the filing assembly procedure.
     4	
     5	---
     6	
     7	## TITLE OF THE INVENTION
     8	
     9	**System and Method for Governance, Integrity Certification, and Deterministic Cognition of Multi-Phase Artificial Intelligence Decision Sessions Using Pre-Execution Tier Classification, Inevitability Gating, Cryptographic Phase Chaining, Output Class Containment, and Tamper-Evident Decision Certificates**
    10	
    11	## CROSS-REFERENCE TO RELATED APPLICATIONS
    12	
    13	This application claims the benefit of priority under **35 U.S.C. § 119(e)** to U.S. Provisional Patent Application No. **63/804,085**, filed **May 12, 2025**, the entire disclosure of which is hereby incorporated by reference in its entirety.
    14	
    15	## STATEMENT REGARDING FEDERALLY SPONSORED RESEARCH OR DEVELOPMENT
    16	
    17	Not applicable. The invention was made without any federally sponsored research or development funding.
    18	
    19	## REFERENCE TO SEQUENCE LISTING, TABLE, OR COMPUTER PROGRAM LISTING APPENDIX
    20	
    21	Not applicable. No sequence listing, table appendix, or computer program listing appendix is submitted with this application.
    22	
    23	## BACKGROUND OF THE INVENTION
    24	
    25	### Field of the Invention
    26	
    27	The present invention relates to artificial intelligence systems, and more particularly to systems and methods for governing the execution of multi-phase artificial intelligence decision analysis sessions, certifying the integrity of session outputs through cryptographic chaining, structurally preventing internal scaffolding artifacts from becoming externally observable through a non-bypassable deterministic enforcement layer, and producing tamper-evident decision certificates suitable for enterprise audit and regulatory review. The full prose for the Field of the Invention appears in `specification.txt` Section 1.
    28	
    29	### Description of Related Art
    30	
    31	The full prose for the Description of Related Art (i.e., Background of the Invention narrative covering chain-of-thought prompting, ReAct/agentic frameworks, retrieval-augmented generation, agent orchestration libraries, blockchain-inspired audit chaining, and the specific gaps each leaves open) appears in `specification.txt` Section 2. Material prior art is itemized in `patent/prior_art/cited_references.md` and disclosed to the USPTO via the Information Disclosure Statement at `patent/forms/IDS_SB08.md`.
    32	
    33	## BRIEF SUMMARY OF THE INVENTION
    34	
    35	The full prose for the Summary of the Invention, identifying the seven principal inventive components (Execution Governor; Inevitable Decision Mode Gate; ADES Non-Bypassable Output Enforcement Layer; Hash-Chain Step Integrity; Decision Certificate Generation; Deterministic Cognition Pipeline; Route Family Registry with multi-provider abstraction), appears in `specification.txt` Section 3. The ADES enforcement layer is a deterministic control gate, non-bypassable by any execution path, that decides per a fixed precedence ladder which candidate artifacts may become externally observable; it is not a best-effort, advisory, or post-hoc filter.
    36	
    37	The ADES enforcement layer is composed in series with a truth integrity arbitration layer that operates as a non-bypassable stage between source selection and final serialization of the externally observable response. The truth integrity arbitration layer collects every viable candidate body produced by the upstream synthesis, baseline, and advisory-recovery sources; runs a deterministic claim-overlap engine that pairs candidates by core conclusion using a Jaccard similarity threshold combined with a subject-plus-verb fallback predicate; selects a dominant candidate from the largest agreeing claim cluster according to a fixed source-priority ladder; validates the dominant candidate's internal coherence against a locked threshold; and emits a locked metadata record naming the surviving claim cluster, the dominant source, the agreement type, and the consensus and coherence scores together with the externally observable posture and confidence. The truth integrity arbitration layer is executed as a mandatory, non-optional stage in the output pipeline, and no output may be externally observable without passing through said layer.
    38	
    39	## BRIEF DESCRIPTION OF THE DRAWINGS
    40	
    41	The application includes ten (10) sheets of formal drawings under 37 CFR 1.84:
    42	
    43	- **FIG. 1** is a system architecture overview showing the relationship among the Execution Governor, IDM Gate, Route Family Registry, multi-provider Adapter Layer, Hash-Chain Step Integrity Layer, ADES Non-Bypassable Output Enforcement Layer, and Decision Certificate Generator within an AI decision session.
    44	- **FIG. 2** is a phase diagram of the Locked Phase Chain (provisional architecture, Category A subject matter), depicting the multi-phase recursive processing engine, phase-family classification, Section 0 enforcement, validator/hardlock/retry/audit pattern, and dominant-constraint output selection.
    45	- **FIG. 3** is a state-machine diagram of the per-phase validator/retry/hardlock pipeline, depicting the PHASE_START → EXECUTE_LLM_CALL → VALIDATOR_CHAIN (heading, forbidden-pattern, completeness) → PHASE_COMMIT or RETRY (rehydrate-then-repair, repair-only) or HARDLOCK transitions, with AUDIT_LOG_WRITE entries emitted on both commit and hardlock.
    46	- **FIG. 4** is a flowchart of the Identity and Legal Risk Tier Classification process, depicting the tier-threshold classification logic for resemblance-to-referent and degree-of-transformation, and the routing implications for downstream phase selection.
    47	- **FIG. 5** is a flowchart of the Execution Governor classification process, depicting independent computation of five dimension scores (word count, constraint count, entity count, ambiguity, domain risk), composition into a weighted score, and assignment of an execution tier and execution budget.
    48	- **FIG. 6** is a decision tree of the Inevitable Decision Mode Gate, showing the four structural criteria (constraint dominance, non-recoverable downside, time constraint, absence of competing factor) and the route-override and behavioral-exemption activations.
    49	- **FIG. 7** is a structural diagram of the Hash-Chain Step Integrity record, depicting the inputs combined into each per-phase hash (previous hash, phase identifier, input hash, output hash, protocol version, execution version, provider identifier, timestamp).
    50	- **FIG. 8** is a flowchart of the Delivery Gate of the Non-Bypassable Output Enforcement Layer, depicting the artifact-class taxonomy gate (categorical block of non-deliverable classes) followed by the diagnostic-pattern scan over deliverable artifacts.
    51	- **FIG. 9** is a structural diagram of the Multi-Provider Adapter Layer and per-provider Concurrency Throttle, depicting the provider-agnostic adapter (model_router, prompt_normalizer, schema_validator, retry/backoff, cost_meter), the concurrency throttle (token-bucket rate limiter, in-flight semaphore, priority queue keyed by tier priority and fairness sequence, and execution-budget check), the per-provider records for at least three providers, and the response normalizer that emits the provider identifier into the hash chain (consumed by FIG. 7 ref. 470). The Decision Certificate Generation pipeline is described in the Detailed Description without a dedicated figure.
    52	- **FIG. 10** is a structural diagram of the per-phase Audit-Log Entry Schema, depicting all fields recorded per analytical phase (phase_id, phase_family, identity_tier, legal_risk_tier, timestamp, validators_executed[], retry_count, retry_strategy_used, phase_input_hash, phase_output_hash, phase_output_repr, hardlock_state, protocol_version, execution_version, provider_id, dominant_constraint_ref, prev_entry_hash) and their roles.
    53	
    54	A full per-figure index is in `patent/drawings/drawings-index.md`. The figure source files are in `patent/drawings/fig_01.svg` through `patent/drawings/fig_10.svg` and are rendered to PDF by `patent/drawings/render-pdfs.mjs`.
    55	
    56	## DETAILED DESCRIPTION OF THE INVENTION
    57	
    58	The full prose of the Detailed Description, including all enabling embodiments, paragraph-numbered as required for amendment by paragraph number, appears in `specification.txt` Sections 4 and 5. Paragraph numbers `[0001]` through end-of-document are added during the assembly of `SPECIFICATION_FOR_FILING.pdf` per `patent/filing/PATENT_CENTER_WALKTHROUGH.md` §1.
    59	
    60	The Detailed Description contains, without limitation:
    61	
    62	1. The Execution Governor — independent dimension scoring, weighted composition, tier assignment, execution budget assignment, and configurable threshold/weight definitions.
    63	2. The Inevitable Decision Mode Gate — four-criterion structural test, route override semantics, behavioral exemption set, and exemption invariants preserving validator and certificate integrity.
    64	3. The Route Family Registry — route family definitions, immutable per-session assignment, allowed phase-category contracts, contamination severity definitions, and never-creative fallback behavior.
    65	4. The Hash-Chain Step Integrity Layer — canonical key-sorted serialization of phase inputs and outputs, the per-phase hash inputs (previous hash, phase identifier, input hash, output hash, protocol version, execution version, provider identifier, timestamp), and the chain verification procedure.
    66	5. The ADES Non-Bypassable Output Enforcement Layer — a deterministic control gate, non-bypassable by any execution path, comprising the artifact class taxonomy, the deliverable/non-deliverable designation, the categorical block of non-deliverable classes without text inspection, and the diagnostic-pattern scan over deliverable artifacts; structurally prevents internal scaffolding artifacts from becoming externally observable.
    67	6. The Decision Certificate Generator — terminal-state validation, blocking-validator pass requirement, the five sequential SHA-256 binding stages, the canonical input set for each stage, and the certificate record format.
    68	7. The Deterministic Cognition Pipeline — problem-model extraction, competing-hypothesis generation, adversarial test design, scoring, score-gap selection threshold, and escalation behavior on insufficient gap.
    69	8. The Multi-Provider Adapter Layer — provider-agnostic call abstraction, provider identifier propagation into the integrity chain, and provider rotation under fault.
    70	9. The Locked Phase Chain (Category A — provisional architecture) — multi-phase recursive engine, phase-family taxonomy, Section 0 structural-deviation enforcement, validator/hardlock/retry/audit pattern, identity tier classification, legal risk tier classification, and dominant-constraint output selection.
    71	
    72	
    73	
    74	## CLAIMS
    75	
    76	**Filing set: 23 claims, 6 independents**, with the three Category A independents (Claims 1 = method, 2 = system, 3 = computer-readable medium, all carrying the May 12, 2025 provisional priority date) placed first in the claim numbering, followed by Category A dependents (Claims 4–7), then the three Category B independents (Claims 8 = method, 9 = system, 10 = computer-readable medium, carrying the utility filing-date priority), followed by Category B dependents (Claims 11–23). The same text is preserved at `patent/specification/claims-trimmed.md`. The alternative full 50-claim set is at `patent/specification/claims-full-50.md`.
    77	
    78	What follows is the verbatim text that will be inserted into `SPECIFICATION_FOR_FILING.pdf` at filing time.
    79	
    80	---
    81	
    82	### Claim 1 (Independent — Method — Category A, May 12, 2025 priority date)
    83	
    84	A computer-implemented method for generating symbolically resonant analytical outputs from a user input text string, the method comprising:
    85	
    86	receiving the user input text string at a computing system;
    87	
    88	processing the user input text string through an ordered sequence of locked analytical phases, each said locked analytical phase being prohibited from executing before all of its required prior phases have completed, and each said locked analytical phase being assigned to one of a plurality of phase families based on the type of analytical processing performed by the phase, with phase eligibility being gated based on the assigned phase family;
    89	
    90	for each said locked analytical phase, enforcing a structural-deviation rule that prohibits summarization, compression, paraphrasing, omission of required headings, and fallback to default model behavior, the structural-deviation rule being implemented as a runtime validation chain comprising at least a heading validator, a forbidden-pattern validator, and a completeness validator;
    91	
    92	for each said locked analytical phase, enforcing a per-phase retry limit using a retry strategy from a set comprising at least rehydrate-then-repair and repair-only, escalating to a hardlock state when the retry limit is exceeded, and recording each retry attempt in an audit log;
    93	
    94	classifying the user input text string into one of a plurality of identity tiers based on degree of resemblance to a known referent and into one of a plurality of legal risk tiers based on degree of transformation present in the user input text string;
    95	
    96	identifying at least one dominant constraint from the user input text string based on the constraint's degree of non-recoverability, time sensitivity, and absence of a competing constraint of comparable severity; and
    97	
    98	selecting a final output based on the identified dominant constraint, the assigned identity tier, the assigned legal risk tier, and the per-phase outputs of the locked phase sequence.
    99	
   100	### Claim 2 (Independent — System — Category A, May 12, 2025 priority date)
   101	
   102	A computer-implemented system for generating symbolically resonant analytical outputs from a user input text string, the system comprising:
   103	
   104	a processor; and
   105	
   106	a non-transitory computer-readable medium storing instructions that when executed by the processor implement a multi-phase recursive processing engine configured to:
   107	
   108	(a) process the user input text string through an ordered sequence of locked analytical phases, each phase receiving the user input text string and outputs of prior phases, and each phase being prohibited from executing before all of its required prior phases have completed;
   109	
   110	(b) assign each analytical phase to one of a plurality of phase families based on the type of analytical processing performed by the phase, and gate phase eligibility based on the assigned phase family;
   111	
   112	(c) for each analytical phase, enforce a structural-deviation rule that prohibits summarization, compression, paraphrasing, omission of required headings, and fallback to default model behavior, the structural-deviation rule being implemented as a runtime validation chain comprising at least a heading validator, a forbidden-pattern validator, and a completeness validator;
   113	
   114	(d) for each analytical phase, enforce a per-phase retry limit using a retry strategy from a set comprising at least rehydrate-then-repair and repair-only, escalate to a hardlock state when the retry limit is exceeded, and record each retry attempt in an audit log;
   115	
   116	(e) classify each analytical input into one of a plurality of identity tiers based on the degree of resemblance to a known referent, and into one of a plurality of legal risk tiers based on the degree of transformation present in the input;
   117	
   118	(f) identify at least one dominant constraint from the user input text string based on the constraint's degree of non-recoverability, time sensitivity, and absence of a competing constraint of comparable severity; and
   119	
   120	(g) select a final output based on the identified dominant constraint, the assigned identity tier, the assigned legal risk tier, and the per-phase outputs of the locked phase sequence.
   121	
   122	### Claim 3 (Independent — Computer-Readable Medium — Category A, May 12, 2025 priority date)
   123	
   124	A non-transitory computer-readable medium storing instructions that, when executed by one or more processors of a computing system, cause the computing system to:
   125	
   126	receive a user input text string;
   127	
   128	execute an ordered sequence of locked analytical phases on the user input text string, each said locked analytical phase being prohibited from executing before all of its required prior phases have completed and each said locked analytical phase being assigned to one of a plurality of phase families based on the type of analytical processing performed by the phase, with phase eligibility being gated based on the assigned phase family;
   129	
   130	enforce, for each said locked analytical phase, a structural-deviation rule that prohibits summarization, compression, paraphrasing, omission of required headings, and fallback to default model behavior, the structural-deviation rule being implemented as a runtime validation chain comprising at least a heading validator, a forbidden-pattern validator, and a completeness validator;
   131	
   132	enforce, for each said locked analytical phase, a per-phase retry limit using a retry strategy from a set comprising at least rehydrate-then-repair and repair-only, escalate to a hardlock state when the retry limit is exceeded, and record each retry attempt in an audit log;
   133	
   134	classify the user input text string into one of a plurality of identity tiers based on degree of resemblance to a known referent and into one of a plurality of legal risk tiers based on degree of transformation present in the user input text string;
   135	
   136	identify at least one dominant constraint from the user input text string based on the constraint's degree of non-recoverability, time sensitivity, and absence of a competing constraint of comparable severity; and
   137	
   138	select a final output based on the identified dominant constraint, the assigned identity tier, the assigned legal risk tier, and the per-phase outputs of the locked phase sequence.
   139	
   140	### Claim 4 (dependent on Claim 2)
   141	
   142	The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to evaluate a degree of resonance between a current candidate output and the user input text string after one or more phases complete, to inject additional refinement phases when the degree of resonance falls below a threshold, and to terminate the phase sequence when the degree of resonance meets or exceeds the threshold.
   143	
   144	### Claim 5 (dependent on Claim 2)
   145	
   146	The system of Claim 2, wherein the plurality of phase families comprises at least a decision family for phases performing constraint analysis and outcome selection, a symbolic interpretation family for phases performing symbolic and emotional register analysis, a literal observation family for phases performing objective factual extraction, a media analysis family for phases performing content object analysis, and a packaging family for phases performing output formatting.
   147	
   148	### Claim 6 (dependent on Claim 2)
   149	
   150	The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to extract symbolic registers and tonal characteristics from the user input text string using one or more symbolic interpretation phases and to incorporate the extracted symbolic registers and tonal characteristics into a phase context made available to subsequent phases, such that subsequent phases produce outputs consistent with the user's tonal and symbolic intent.
   151	
   152	### Claim 7 (dependent on Claim 2)
   153	
   154	The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to record in the audit log, for each analytical phase executed, at least a phase identifier, a phase family designation, an identity tier designation, a legal risk tier designation, a timestamp, a list of validators executed and their respective pass/fail results, a count of retries performed, and a representation of the phase output, the audit log thereby constituting a per-phase execution provenance record.
   155	
   156	### Claim 8 (Independent — Method — Category B, utility filing date priority)
   157	
   158	A computer-implemented method for operating a multi-tier artificial intelligence governance system, the method comprising:
   159	
   160	receiving a user input text string at a computing system;
   161	
   162	independently computing five dimension scores for the user input text string, the five dimension scores comprising a word-count score, a constraint-count score, an entity-count score, an ambiguity score, and a domain-risk score;
   163	
   164	computing a weighted composite score by applying a respective configurable weight to each of the five dimension scores and summing the weighted products;
   165	
   166	assigning one of a plurality of execution tiers to the session based on the weighted composite score and assigning an execution budget specifying a maximum number of large language model calls based on the assigned tier;
   167	
   168	evaluating four structural criteria comprising dominance of an identifiable constraint, presence of non-recoverable downside risk, existence of a time constraint or deadline, and absence of a competing factor of comparable severity, and when all four structural criteria are satisfied, replacing a first phase execution route with a second phase execution route having fewer phases not exceeding a configurable maximum and activating a set of behavioral exemptions for the session;
   169	
   170	for each processing phase in an ordered sequence executed in the session, extending a cryptographic proof chain by computing a phase hash by applying a cryptographic hash function to a combination comprising at least a previous phase hash, a phase identifier, a hash of the phase's structured input data, a hash of the phase's structured output data, a protocol version identifier, and a timestamp;
   171	
   172	applying a non-bypassable output enforcement layer to every candidate output artifact produced by the session before the candidate output artifact becomes externally observable, the non-bypassable output enforcement layer being non-bypassable by any execution path of the session and applying a fixed precedence comprising, as a first stage, a categorical artifact-class block that assigns each candidate output artifact to one of a plurality of artifact classes designated as either deliverable or non-deliverable and rejects any candidate output artifact whose artifact class is designated non-deliverable without analyzing the text content of the rejected artifact, and, as a second stage reached only after the candidate output artifact has been approved by the categorical artifact-class block, a diagnostic pattern scan that matches the text content of the candidate output artifact against a plurality of diagnostic text patterns and rejects any candidate output artifact whose text content matches any of the diagnostic text patterns; and
   173	
   174	generating a tamper-evident decision certificate for the session by, after verifying that the session's terminal state equals a valid decision state and that each validator in a set of blocking validators has produced a passing result, computing a final certificate hash through a sequence of cryptographic hash function applications binding session identity, a hash of the user input text, constraint selection tournament data, validated decision output fields, synthesis output, per-validator results, and a timestamp chain.
   175	
   176	### Claim 9 (Independent — System — Category B, utility filing date priority)
   177	
   178	A computer-implemented system for governing and certifying artificial intelligence decision analysis sessions, the system comprising:
   179	
   180	a processor; and
   181	
   182	a non-transitory computer-readable medium storing instructions that when executed by the processor implement:
   183	
   184	(a) **an execution governor** configured to receive a user input text string and to assign one of a plurality of execution tiers to a session by computing independently a first score based on a word count of the user input text string, a second score based on a count of constraint-indicating tokens in the user input text string, a third score based on a count of named entity indicators in the user input text string, a fourth score based on a count of ambiguity-indicating patterns in the user input text string, and a fifth score based on a domain risk classification of the user input text string, and computing a weighted composite score by applying configurable respective weights to each of the first through fifth scores and summing the weighted products, and to assign to the session, based on the assigned tier, an execution budget specifying a maximum number of large language model calls and a synthesis policy specifying a maximum number of synthesis attempts;
   185	
   186	(b) **an inevitable decision mode gate** configured to evaluate, for the user input text string, four structural criteria comprising whether a dominant constraint is identifiable in the user input text string, whether violating the dominant constraint produces a non-recoverable downside, whether an active time constraint or deadline is present, and whether no competing factor exists that could outrank the dominant constraint, and when all four structural criteria are satisfied to replace a standard phase execution route having a first number of phases with a compressed phase execution route having a second number of phases not exceeding a configurable maximum and to activate a set of behavioral exemptions modifying behavior of one or more dependent processing subsystems for the session;
   187	
   188	(c) **a hash chain module** configured to generate a genesis hash by applying a cryptographic hash function to a value derived from a session identifier, and for each processing phase in an ordered sequence of processing phases executed in the session, to compute a phase hash by applying the cryptographic hash function to a combination comprising at least a previous phase hash, a phase identifier, a hash of structured phase input data, a hash of structured phase output data, a protocol version identifier, an execution version identifier, and a timestamp, using the genesis hash as the previous phase hash for the first processing phase, and to store the ordered sequence of phase hashes as a verifiable proof chain for the session;
   189	
   190	(d) **a non-bypassable output enforcement layer** configured as a deterministic control gate through which every candidate output artifact produced by the processing pipeline must pass before becoming externally observable, the non-bypassable output enforcement layer being non-bypassable by any execution path of the system and being configured to maintain a plurality of artifact class designations comprising at least one deliverable class designation and at least one non-deliverable class designation and to apply, to each said candidate output artifact, a fixed precedence comprising (i) a categorical artifact-class block that, as a first stage, blocks delivery of any candidate output artifact carrying a non-deliverable class designation without performing text pattern analysis on the blocked artifact, and (ii) a diagnostic pattern scan that, as a second stage reached only after the candidate output artifact has been approved by the categorical artifact-class block, scans the text content of the candidate output artifact against a set of internal diagnostic patterns and blocks delivery of any candidate output artifact whose text content matches any pattern in the set of internal diagnostic patterns; and
   191	
   192	(e) **a decision certificate generator** configured to verify that the session's terminal state equals a predetermined valid decision state and that all validators in a set of blocking validators have produced passing results for the session, and to compute a certificate hash through a plurality of sequential cryptographic hash function applications, each application incorporating at least the output of the prior application and additional session data comprising session identity, user input hash, constraint selection tournament data, validated decision output fields, synthesis output, per-validator results, and a timestamp chain, and to store the certificate hash with a certificate record associated with the session.
   193	
   194	### Claim 10 (Independent — Computer-Readable Medium — Category B, utility filing date priority)
   195	
   196	A non-transitory computer-readable medium storing instructions that, when executed by one or more processors of a computing system, cause the computing system to perform operations comprising:
   197	
   198	receiving a user input text string;
   199	
   200	independently computing five dimension scores for the user input text string, the five dimension scores comprising a word-count score, a constraint-count score, an entity-count score, an ambiguity score, and a domain-risk score, applying a respective configurable weight to each dimension score, summing the weighted products to produce a weighted composite score, and assigning a session to one of a plurality of execution tiers based on the weighted composite score, and assigning to the session an execution budget specifying a maximum number of large language model calls based on the assigned tier;
   201	
   202	evaluating four structural criteria comprising dominance of an identifiable constraint, presence of non-recoverable downside risk, presence of a time constraint or deadline, and absence of a competing factor of comparable severity, and when all four structural criteria are satisfied, replacing a standard phase execution route with a compressed phase execution route having fewer phases not exceeding a configurable maximum and activating a set of behavioral exemptions for the session;
   203	
   204	for each processing phase in an ordered sequence executed in the session, computing a phase hash by applying a cryptographic hash function to a combination comprising at least a previous phase hash, a phase identifier, a hash of structured phase input data, a hash of structured phase output data, a protocol version identifier, an execution version identifier, a provider identifier identifying a large language model provider that processed the phase, and a timestamp, and storing the resulting ordered phase hashes as a verifiable proof chain;
   205	
   206	applying a non-bypassable output enforcement layer to every candidate output artifact produced in the session before the candidate output artifact becomes externally observable, the non-bypassable output enforcement layer being non-bypassable by any execution path of the computing system and applying a fixed precedence comprising, as a first stage, a categorical artifact-class block that assigns each candidate output artifact to one of a plurality of artifact classes designated as either deliverable or non-deliverable and categorically blocks delivery of any candidate output artifact whose artifact class is non-deliverable without analyzing its text content, and, as a second stage reached only after the candidate output artifact has been approved by the categorical artifact-class block, a diagnostic pattern scan that scans the text content of the candidate output artifact against a set of internal diagnostic patterns and blocks delivery of any candidate output artifact whose text content matches any of the diagnostic patterns; and
   207	
   208	after verifying that the session's terminal state equals a predetermined valid decision state and that each validator in a set of blocking validators has produced a passing result, computing a certificate hash through a plurality of sequential cryptographic hash function applications, each application incorporating at least the output of the prior application together with additional session data comprising session identity, a hash of the user input text, constraint selection tournament data, validated decision output fields, synthesis output, per-validator results, and a timestamp chain, and storing the certificate hash with a certificate record associated with the session.
   209	
   210	### Claim 11 (dependent on Claim 9)
   211	
   212	The system of Claim 9, wherein the execution governor is further configured to apply a first hard override that forces a highest of the plurality of execution tiers and a second hard override that forces a lowest of the plurality of execution tiers, each hard override superseding the weighted composite score computation, and wherein the execution governor is further configured to monitor a sufficiency score of the session during execution and to escalate the session to a higher tier when the sufficiency score falls below a configurable threshold for the assigned tier.
   213	
   214	### Claim 12 (dependent on Claim 9)
   215	
   216	The system of Claim 9, wherein the set of behavioral exemptions activated by the inevitable decision mode gate when the four structural criteria are satisfied comprises at least: bypassing a confidence cap rule, reducing a minimum required constraint candidate count, skipping a phase-zero goal validation step, downgrading a blocking validator recompute exhaustion from a hard session failure to a logged warning, and remapping a low-confidence terminal state code to a code distinguishing a system failure from analytical uncertainty.
   217	
   218	### Claim 13 (dependent on Claim 9)
   219	
   220	The system of Claim 9, wherein the inevitable decision mode gate is further configured to validate the compressed phase execution route before injecting it by verifying that the compressed phase execution route does not include any processing phase whose phase family is in a set of forbidden phase families and that the compressed phase execution route does not include more phases than the configurable maximum, and to abort the injection and preserve the standard phase execution route when either verification fails.
   221	
   222	### Claim 14 (dependent on Claim 9)
   223	
   224	The system of Claim 9, wherein the hash chain module is further configured to compute the hash of structured phase input data and the hash of structured phase output data by recursively sorting all object keys alphabetically at all nesting levels of each data structure, serializing the sorted data structure to a canonical string, and applying the cryptographic hash function to the canonical string, such that the canonical serialization is invariant to key ordering but sensitive to key identity and value changes.
   225	
   226	### Claim 15 (dependent on Claim 9)
   227	
   228	The system of Claim 9, wherein the combination from which the hash chain module computes each phase hash further includes an artificial intelligence provider identifier identifying the large language model provider that processed the corresponding processing phase, such that proof chains produced by different providers for otherwise identical inputs produce distinct phase hashes.
   229	
   230	### Claim 16 (dependent on Claim 9)
   231	
   232	The system of Claim 9, wherein the hash chain module is further configured to verify the proof chain by receiving a stored proof chain, a stored root hash, and step metadata for each processing phase, recomputing each phase hash from the step metadata, comparing each recomputed phase hash against the corresponding stored phase hash, and reporting a verification failure identifying a step index and a phase identifier of any mismatch.
   233	
   234	### Claim 17 (dependent on Claim 9)
   235	
   236	The system of Claim 9, wherein the non-bypassable output enforcement layer is further configured to evaluate a decision space data structure for structural contradictions including at least an overlap between an available actions set and a prohibited actions set, and a closed forced-choice condition in which all available actions are also prohibited, and when a repairable contradiction is detected, to generate a repaired decision space data structure by removing from the available actions set each action that also appears in the prohibited actions set.
   237	
   238	### Claim 18 (dependent on Claim 9)
   239	
   240	The system of Claim 9, wherein the non-bypassable output enforcement layer is further configured, when no candidate output artifact can be approved for delivery, to generate a withhold artifact carrying a deliverable class designation and containing a fixed plain-language statement, and to constrain an internal reason for generating the withhold artifact to values from a predefined enumerated set, preventing user-supplied data from appearing in the internal reason field.
   241	
   242	### Claim 19 (dependent on Claim 9)
   243	
   244	The system of Claim 9, wherein the decision certificate generator is further configured, before computing the certificate hash, to determine whether a certificate record already exists for the session identifier and, when a prior certificate record exists, to return the prior certificate record without recomputation, implementing an idempotency guarantee, and to return a categorical skip code from a predefined set of skip codes when any pre-condition for certificate generation is not satisfied.
   245	
   246	### Claim 20 (dependent on Claim 9)
   247	
   248	The system of Claim 9, further comprising a route family registry configured to assign each session to one of a plurality of route families before construction of a phase execution sequence for the session, the assignment being immutable for the session lifetime, and for each route family to store a definition comprising a set of allowed phase categories, a set of hard-excluded phase categories, a required output contract, a fallback policy, and a contamination severity rating, and to enforce that only processing phases belonging to the allowed phase categories of the session's assigned route family may execute.
   249	
   250	### Claim 21 (dependent on Claim 20)
   251	
   252	The system of Claim 20, wherein the plurality of route families comprises at least a first route family for symbolic and creative analysis, a second route family for decision and ethics analysis, and a fallback route family for personal advisory and reflective guidance, the fallback route family being assigned when no non-fallback route family achieves a confidence threshold and the fallback route family never being the first route family.
   253	
   254	### Claim 22 (dependent on Claim 9)
   255	
   256	The system of Claim 9, further comprising a deterministic cognition pipeline configured to extract a structured problem model from the user input text string by submitting the user input text string to a large language model and parsing a structured data object from the response, the structured problem model comprising entities, goals, constraints, known facts, unknowns, assumptions, causal links, decision axes, and failure modes, to generate at least two competing hypotheses from the structured problem model, to score each hypothesis on a plurality of scoring dimensions to produce a composite score, to subject each hypothesis to an adversarial test, and to select among the hypotheses by applying a score gap threshold to determine whether a single hypothesis or a meta-conclusion output mode is warranted.
   257	
   258	### Claim 23 (dependent on Claim 8)
   259	
   260	The method of Claim 8, further comprising authorizing each dynamic route adaptation during session execution by computing a projected phase count after the adaptation and rejecting the adaptation when the projected phase count exceeds the maximum number of large language model calls in the assigned execution budget, thereby preventing route adaptations from violating the governor-assigned budget.
   261	
   262	---
   263	
   264	---
   265	
   266	## ABSTRACT OF THE DISCLOSURE
   267	
   268	# Abstract
   269	
   270	**Word count: 149 (USPTO maximum is 150).**
   271	
   272	A multi-layered artificial intelligence governance and decision analysis system implements a weighted multi-dimensional execution governor classifying user inputs into tiers by length, constraint density, entity count, ambiguity, and domain risk with per-tier execution budgets and synthesis policies; a pre-execution inevitability gate that injects a compressed execution route and activates behavioral exemptions when four structural criteria are satisfied; a non-bypassable output enforcement layer applying a multi-class artifact taxonomy and diagnostic pattern scan; a versioned cryptographic hash chain linking each phase's structured inputs and outputs to all prior phase hashes for retrospective integrity verification; a deterministic cognition pipeline generating competing hypotheses, scoring on multiple dimensions and applying adversarial testing; a tamper-evident decision certificate binding session identity, input hash, constraint tournament data, validated fields, and synthesis output; and a locked route family registry governing per-session phase category eligibility and contamination severity.
```

---

## 18 — `patent/specification/specification.txt`

**File:** `patent/specification/specification.txt`  
**Total lines:** 2216

```
     1	================================================================================
     2	RESONANCE PROTOCOL — UTILITY PATENT APPLICATION SPECIFICATION
     3	================================================================================
     4	Prepared for: Patent Attorney Review and Filing
     5	Provisional Application No.: 63/804,085 (Filed: May 12, 2025)
     6	Utility Filing Deadline: May 12, 2026
     7	Document Prepared: April 15, 2026
     8	
     9	================================================================================
    10	PRIORITY DATE NOTICE — PLEASE READ BEFORE FILING
    11	================================================================================
    12	
    13	This specification covers two categories of subject matter with different
    14	priority dates. The attorney should note and structure claims accordingly:
    15	
    16	CATEGORY A — MAY 12, 2025 PRIORITY DATE (Covered by Provisional #63/804,085):
    17	The original provisional described a recursive emotional cognition architecture
    18	called the "RESONANCE Protocol" for generating symbolically resonant, tonally
    19	precise AI output, including: a multi-phase recursive processing model, phase-
    20	family classification taxonomy, symbolic/tonal analysis layers, constraint-based
    21	output selection, emotional register mapping, and the core concept of iterative
    22	resonance refinement across layered AI processing stages. Any claims directly
    23	corresponding to these concepts are entitled to the May 2025 priority date.
    24	
    25	CATEGORY B — UTILITY FILING DATE PRIORITY ONLY (New matter built after
    26	Provisional):
    27	The following components were developed and implemented in the current codebase
    28	beginning March 6, 2026, and are not described in the provisional. These are
    29	new matter and receive only the utility filing date as their priority date:
    30	  - Execution Governor (weighted multi-dimensional classifier with tier
    31	    budgets, runtime escalation, and phase skip authority)
    32	  - Inevitable Decision Mode Gate (IDM Gate) with four-criteria inevitability
    33	    evaluator and execution override injection
    34	  - ADES Containment System (artifact class taxonomy, delivery gate, diagnostic
    35	    leak prevention, decision space contradiction scanning and repair)
    36	  - Cryptographic Hash-Chain Step Integrity (versioned proof chain with logical
    37	    phase hash and chain verification)
    38	  - Deterministic Cognition Pipeline (9-step hypothesis-driven pipeline with
    39	    adversarial testing and trust state computation)
    40	  - Decision Certificate Generation (multi-step SHA-256 hash binding session
    41	    inputs, constraint selection, and validated output)
    42	  - Route Family Registry (five locked route families with phase category
    43	    gating, contamination severity scoring, and fallback policy)
    44	  - Multi-Provider Abstraction Layer with failover and concurrency throttling
    45	
    46	ATTORNEY NOTE: Claims in Section 6 are organized to separate Category A
    47	subject matter (entitled to May 2025 priority) from Category B subject matter
    48	(utility filing date). The attorney should verify this separation conforms to
    49	37 CFR 1.57 and USPTO continuation-in-part practice for provisional conversions.
    50	
    51	================================================================================
    52	================================================================================
    53	CROSS-REFERENCE TO RELATED APPLICATIONS
    54	================================================================================
    55	
    56	This application claims the benefit of priority under 35 U.S.C. § 119(e) to
    57	U.S. Provisional Patent Application No. 63/804,085, filed May 12, 2025, the
    58	entire disclosure of which is incorporated herein by reference.
    59	
    60	
    61	
    62	================================================================================
    63	SECTION 1: FIELD OF THE INVENTION
    64	================================================================================
    65	
    66	The present invention relates to artificial intelligence governance systems and,
    67	more particularly, to a multi-layered protocol for governing, auditing, and
    68	certifying AI-generated analytical outputs across configurable execution tiers,
    69	with specific application to structured decision analysis, deterministic
    70	hypothesis evaluation, non-bypassable output enforcement that structurally
    71	prevents internal scaffolding artifacts from becoming externally observable,
    72	and cryptographic proof-of-process for AI reasoning pipelines.
    73	
    74	The invention additionally encompasses methods and systems for classifying
    75	decision inputs by structural complexity, routing the inputs through dynamically
    76	selected phase sequences under governor authority, enforcing the publication
    77	invariants of every externally observable output through a deterministic
    78	enforcement layer that is non-bypassable by any execution path, generating
    79	verifiable decision certificates with cryptographic hash chain integrity, and
    80	adaptively detecting inevitable decision conditions that warrant execution path
    81	compression while preserving analytical validity.
    82	
    83	
    84	================================================================================
    85	SECTION 2: BACKGROUND OF THE INVENTION
    86	================================================================================
    87	
    88	2.1 Problems with Existing AI Decision Systems
    89	
    90	Large language model (LLM) based AI systems have demonstrated remarkable
    91	capability in generating fluent natural language responses, but have not solved
    92	the problem of analytical governance — the ability to ensure that multi-step AI
    93	reasoning pipelines produce outputs that are: (a) calibrated to the actual
    94	structural complexity of the input; (b) traceable through a verifiable audit
    95	chain; (c) protected against output contamination by internal diagnostic signals;
    96	(d) certified to reflect a valid, non-corrupted reasoning process; and (e)
    97	adaptable to conditions where the decision outcome is structurally determined
    98	before full analytical decomposition.
    99	
   100	Existing systems fail in several documented ways:
   101	
   102	PROBLEM 1 — UNIFORM EXECUTION WITHOUT COMPLEXITY SENSITIVITY. Prior systems
   103	apply uniform processing pipelines to all inputs regardless of actual
   104	complexity, wasting computational resources on simple inputs and applying
   105	insufficient processing depth to complex ones. No prior system implements a
   106	weighted multi-dimensional classifier that assigns processing budgets and
   107	synthesis policies based on input length, constraint density, entity count,
   108	ambiguity signals, and domain risk flags simultaneously.
   109	
   110	PROBLEM 2 — ABSENCE OF CRYPTOGRAPHIC PROOF OF PROCESS. Prior AI systems
   111	produce outputs without any tamper-evident record of the intermediate reasoning
   112	steps that produced them. No prior system implements a versioned, chained hash
   113	structure where each processing phase contributes a cryptographic hash that
   114	depends on all prior phase outputs, enabling retrospective verification that a
   115	given output was produced by a specific, unmodified reasoning sequence.
   116	
   117	PROBLEM 3 — DIAGNOSTIC SIGNAL CONTAMINATION OF USER-FACING OUTPUT. AI systems
   118	that implement internal quality checks, enforcement states, or diagnostic
   119	classifications leak those internal signals into user-facing outputs whenever
   120	the leak prevention is left to a best-effort, advisory, or post-hoc filter.
   121	No prior system implements an artifact class taxonomy fronted by a non-bypassable
   122	delivery gate that categorically blocks non-deliverable artifact classes from
   123	reaching users along any release path, combined with pattern-based diagnostic
   124	leak detection that operates as a structural property of every release path
   125	rather than as an optional sanitization step. The structural prevention of
   126	internal scaffolding artifacts from becoming externally observable is the
   127	absent invariant in prior art.
   128	
   129	PROBLEM 4 — RIGID EXECUTION FOR STRUCTURALLY DETERMINED DECISIONS. Prior
   130	systems apply full analytical decomposition even to inputs where the decision
   131	outcome is structurally determined by a single dominant constraint with non-
   132	recoverable downside, time sensitivity, and no competing factor that could
   133	outrank it. This wastes resources and introduces analytical noise. No prior
   134	system implements a pre-execution inevitability gate that evaluates four
   135	structural criteria and, when all are satisfied, injects a compressed execution
   136	route while applying a defined set of system-wide behavioral exemptions.
   137	
   138	PROBLEM 5 — UNCONTROLLED PHASE CORRUPTION WITHOUT RECOVERY. Multi-phase AI
   139	pipelines are susceptible to phase-level output corruption where a phase
   140	responds to a different domain, task type, or entity set than the input
   141	requires. No prior system implements domain-density-based corruption detection
   142	combined with automatic retry-with-context recovery, unrecoverable corruption
   143	flagging, and a prohibition on merging corrupted phase outputs into downstream
   144	decision state.
   145	
   146	PROBLEM 6 — ABSENCE OF ROUTE-FAMILY BASED CONTAMINATION GATING. Prior systems
   147	do not implement a locked route family classification that gates which phase
   148	categories may execute and defines contamination severity when a phase output
   149	violates the route family's allowed category set. No prior system supports five
   150	distinct route families with per-family fallback policies, quality gate profiles,
   151	and contamination severity ratings.
   152	
   153	2.2 Prior Art Limitations
   154	
   155	Prior art in AI pipeline governance includes prompt chaining frameworks, AI
   156	agent orchestration systems, and output filtering mechanisms. These prior art
   157	systems do not address the problems above. Prompt chaining frameworks (e.g.,
   158	LangChain, AutoGen) provide sequential prompt execution without complexity
   159	classification, execution budgets, phase skip authority, or cryptographic
   160	integrity. AI agent systems provide parallel tool execution without centralized
   161	governor authority, route family gating, or delivery gate enforcement. Output
   162	filtering systems operate on raw text without artifact class taxonomy, without
   163	hash-chain proof structures, and without inevitability-based execution overrides.
   164	
   165	No prior art system combines all of: (1) a weighted multi-dimensional complexity
   166	classifier with hard overrides; (2) a pre-execution inevitability gate with
   167	criteria-based execution path compression; (3) a versioned cryptographic hash
   168	chain binding each phase output to all prior phase outputs; (4) a five-class
   169	artifact taxonomy with categorical delivery gate enforcement; (5) a five-family
   170	route registry with per-family contamination severity and fallback policy; and
   171	(6) a multi-step certificate generation system binding session identity, input
   172	hash, constraint selection, validated fields, and synthesis output into a single
   173	tamper-evident credential.
   174	
   175	
   176	================================================================================
   177	SECTION 3: SUMMARY OF THE INVENTION
   178	================================================================================
   179	
   180	The present invention, designated the RESONANCE Protocol, provides a multi-
   181	layered AI governance and decision analysis system implementing the following
   182	principal inventive aspects:
   183	
   184	ASPECT 1 — EXECUTION GOVERNOR: A weighted multi-dimensional input classifier
   185	that assigns one of three execution tiers (LOW, MEDIUM, HIGH) to each session
   186	based on independently computed scores for input length, constraint count,
   187	entity count, ambiguity signals, and domain risk flags. The governor maintains
   188	configurable per-tier execution budgets, synthesis policies, and phase skip
   189	authority, and supports runtime escalation between tiers when intermediate
   190	processing reveals greater complexity than initially classified.
   191	
   192	ASPECT 2 — INEVITABLE DECISION MODE GATE (IDM Gate): A pre-execution gate
   193	that evaluates four structural criteria — dominant constraint identifiability,
   194	non-recoverable downside, time sensitivity, and absence of a competing factor
   195	that outranks the dominant constraint — and when all four criteria are
   196	satisfied, classifies the decision as inevitable and injects a compressed
   197	execution route (maximum six phases) while simultaneously applying a defined
   198	set of behavioral exemptions across dependent subsystems, including confidence
   199	cap bypass, terminal state remapping, blocking validator downgrade, and minimum
   200	constraint candidate reduction.
   201	
   202	ASPECT 3 — ADES NON-BYPASSABLE OUTPUT ENFORCEMENT LAYER: An Adaptive Decision
   203	Enforcement System (ADES) implementing a deterministic enforcement layer that
   204	is non-bypassable by any execution path and structurally prevents internal
   205	scaffolding artifacts from becoming externally observable, comprising:
   206	(a) five internal containment states representing decision space health;
   207	(b) a seven-class artifact taxonomy categorizing all processing outputs as
   208	deliverable or non-deliverable; (c) a non-bypassable delivery gate enforcing
   209	categorical artifact class restrictions and text-pattern based diagnostic leak
   210	detection as a structural property of every release path, applied per a fixed
   211	precedence ladder (categorical block first, pattern scan second); (d) a
   212	decision space contradiction scanner detecting four categories of structural
   213	contradiction; (e) an automatic contradiction repair mechanism; and (f) a
   214	withhold path producing a constrained plain-language output when no candidate
   215	artifact satisfies the publication invariants.
   216	
   217	ASPECT 3A — TRUTH INTEGRITY ARBITRATION LAYER: The ADES enforcement layer is
   218	composed in series with a truth integrity arbitration layer that operates as a
   219	non-bypassable stage between source selection and final serialization of the
   220	externally observable response. The truth integrity arbitration layer collects
   221	every viable candidate body produced by the upstream synthesis, baseline, and
   222	advisory-recovery sources; runs a deterministic claim-overlap engine that pairs
   223	candidates by core conclusion using a Jaccard similarity threshold combined
   224	with a subject-plus-verb fallback predicate; selects a dominant candidate from
   225	the largest agreeing claim cluster according to a fixed source-priority ladder;
   226	validates the dominant candidate's internal coherence against a locked
   227	threshold; and emits a locked metadata record naming the surviving claim
   228	cluster, the dominant source, the agreement type, and the consensus and
   229	coherence scores together with the externally observable posture and
   230	confidence. The truth integrity arbitration layer is executed as a mandatory,
   231	non-optional stage in the output pipeline, and no output may be externally
   232	observable without passing through said layer.
   233	
   234	ASPECT 4 — CRYPTOGRAPHIC HASH-CHAIN STEP INTEGRITY: A versioned, chained hash
   235	system implementing four proof version levels, where each phase in the execution
   236	sequence produces a cryptographic hash combining the previous phase hash, phase
   237	identifier, structured input hash, structured output hash, timestamp, protocol
   238	version, execution version, and optionally the AI provider identifier. The final
   239	phase hash constitutes a root hash for the session's proof chain, enabling
   240	retrospective verification of process integrity.
   241	
   242	ASPECT 5 — DETERMINISTIC COGNITION PIPELINE: A nine-step ordered pipeline
   243	implementing: problem model extraction, hypothesis generation (minimum two
   244	competing hypotheses), multi-dimensional hypothesis scoring (evidence support,
   245	assumption fragility, explanatory power, constraint fit), adversarial testing
   246	(contradiction, unsupported assumption, inferior explanation, scenario failure),
   247	deterministic selection with score gap enforcement, uncertainty map construction,
   248	trust state computation, and output status certification.
   249	
   250	ASPECT 6 — DECISION CERTIFICATE GENERATION: A tamper-evident certificate
   251	generation system implementing a five-step SHA-256 hash chain binding session
   252	identity, input hash, constraint selection tournament data, validated output
   253	fields, synthesis output, validation results, and timestamp chain into a single
   254	certificate hash. Certificates are conditionally generated only when terminal
   255	state equals VALID_DECISION and all blocking validators have passed.
   256	
   257	ASPECT 7 — ROUTE FAMILY REGISTRY: A locked five-family route classification
   258	system assigning each session to exactly one route family before phase graph
   259	construction, with each family defining allowed phase categories, optional phase
   260	categories, hard-excluded phase categories, required output contract, quality
   261	gate profile, fallback policy, and contamination severity rating.
   262	
   263	ASPECT 8 — MULTI-PROVIDER ABSTRACTION LAYER: A provider-agnostic model calling
   264	system routing requests to OpenAI, Anthropic, or Gemini based on session
   265	configuration, with prompt inspection, concurrency throttling, and provider
   266	failover capabilities.
   267	
   268	ASPECT 9 — BEHAVIORAL RESONANCE TRACKING (CROSS-RUN PATTERN ENGINE): A
   269	cross-session pattern analysis system that extracts multi-dimensional feature
   270	vectors from completed decision sessions, detects behavioral drift across
   271	independent runs by comparing per-run symbolic, tonal, and compositional
   272	signatures, consolidates recurring symbolic clusters into named canonical
   273	patterns with deterministic identifiers, and anchors behavioral baselines to
   274	surface AI behavioral instability as a first-class governance health signal.
   275	
   276	
   277	================================================================================
   278	================================================================================
   279	SECTION 4: BRIEF DESCRIPTION OF THE DRAWINGS
   280	================================================================================
   281	
   282	The accompanying drawings, fig_01.svg through fig_10.svg in `patent/drawings/`,
   283	illustrate ten figures (FIG. 1 through FIG. 10) on ten sheets. The figure
   284	numbering, titles, and reference-numeral inventories below are the canonical
   285	mapping and must remain 1:1 with `patent/drawings/drawings-index.md`,
   286	`patent/drawings/_DRAWING_NOTES.md`, and the corresponding subsection of
   287	`patent/specification/specification.md`.
   288	
   289	FIG. 1 — SYSTEM ARCHITECTURE OVERVIEW
   290	
   291	FIG. 1 is a block diagram of the complete RESONANCE Protocol system showing the
   292	major subsystems and their data flow relationships. User input enters at
   293	top-left and flows in parallel to the Route Family Classifier and the Execution
   294	Governor (both pre-execution); from there to the Phase Graph Constructor that
   295	builds the ordered phase execution sequence; through the Phase Execution Loop
   296	which interfaces at every phase with the Hash-Chain Module (right side); then
   297	to the ADES Non-Bypassable Output Enforcement Layer; the Delivery Gate; and
   298	the Decision Certificate Generator. The IDM Gate is shown as a conditional
   299	bypass path between the Execution Governor and the Phase Graph Constructor
   300	that activates when inevitability criteria are satisfied. The Corruption
   301	Detector is a monitoring layer over the Phase Execution Loop. The Audit
   302	Logger is a side channel receiving events from all major subsystems.
   303	
   304	FIG. 2 — LOCKED PHASE CHAIN (CATEGORY A — PROVISIONAL ARCHITECTURE)
   305	
   306	FIG. 2 is a structural diagram of the Category-A locked phase chain that is
   307	entitled to the May 12, 2025 priority date under provisional 63/804,085. The
   308	diagram shows the recursive emotional-cognition phase sequence (literal_
   309	observation → symbolic_interpretation → media_analysis → content_object →
   310	packaging → psychological), the symbolic/tonal analysis layers, the constraint-
   311	based output selection, the emotional register mapping, and the iterative
   312	resonance-refinement feedback loop across layered AI processing stages.
   313	
   314	FIG. 3 — VALIDATOR / RETRY / HARDLOCK STATE MACHINE
   315	
   316	FIG. 3 is a state-machine diagram supporting the structural-deviation rule, the
   317	per-phase retry limit, the hardlock state, and the audit-log requirement of
   318	Claims 1, 2, and 3. States shown: PHASE_PENDING → PHASE_EXECUTING →
   319	VALIDATOR_RUNNING → {VALIDATOR_PASS, STRUCTURAL_DEVIATION_DETECTED}.
   320	STRUCTURAL_DEVIATION_DETECTED branches to RETRY (when retry_count <
   321	per-phase retry limit) or to HARDLOCK (when retry_count == per-phase retry
   322	limit); HARDLOCK terminates the session and emits a hardlock_state audit-log
   323	entry. VALIDATOR_PASS advances to PHASE_COMPLETE and to the next phase.
   324	
   325	FIG. 4 — IDENTITY / LEGAL-RISK TIER CLASSIFICATION
   326	
   327	FIG. 4 is a flowchart showing the identity-tier and legal-risk-tier
   328	classification thresholds used by the Category-A protocol. The flow shows
   329	the input artifact (1000), identity-tier assignment (1010) covering identity-
   330	signal detection (named-individual, organization, geographic locator, temporal
   331	locator) with per-signal weighting and the composite-score threshold for
   332	identity tier assignment (NONE / LOW / MEDIUM / HIGH), legal-risk-tier
   333	assignment (1020) covering the legal-risk pattern scan (regulated-domain,
   334	contractual-obligation, harm-potential) and the corresponding tier assignment,
   335	and an output-gating block (1030) where downstream phases honour both tiers.
   336	
   337	FIG. 5 — EXECUTION GOVERNOR CLASSIFICATION FLOW
   338	
   339	FIG. 5 is a flowchart of the Execution Governor's classification process. The
   340	flow begins with user input entering a Hard Override Check block, which
   341	branches to FORCE_HIGH (high-risk domain patterns) or FORCE_LOW (simple
   342	factual patterns with short word count). Inputs not matching hard overrides
   343	proceed to five parallel score computation blocks: S1 Input Length Score, S2
   344	Constraint Count Score, S3 Entity Count Score, S4 Ambiguity Score, S5 Domain
   345	Flag Score. The five scores flow into a Weighted Composite Calculator
   346	(coefficients 0.15, 0.20, 0.15, 0.25, 0.25). The composite score flows to a
   347	Tier Assignment block (LOW if composite ≤ 0.25, HIGH if composite ≥ 0.55,
   348	MEDIUM otherwise). A Deployment Bias block applies the LOW-to-MEDIUM
   349	promotion when composite margin < 0.05. The resulting tier flows to a Budget
   350	Assignment block (LOW: 8 calls / 120s, MEDIUM: 18 calls / 300s, HIGH: 36 calls
   351	/ 1800s) and synthesis policies. A Runtime Escalation Monitor is a feedback
   352	loop from the Phase Execution Loop back to the Budget Assignment block,
   353	activating when sufficiency score contradicts assigned tier.
   354	
   355	FIG. 6 — IDM GATE DECISION TREE
   356	
   357	FIG. 6 is a decision tree showing the Inevitable Decision Mode Gate logic. A
   358	Decision Classification block at the top branches: non-decision inputs receive
   359	"IDM Inactive — Full Analysis Route" and exit. Decision inputs proceed to the
   360	four-criteria evaluation arranged in sequence: (1) Dominant Constraint
   361	Identifiable? (2) Non-Recoverable Downside? (3) Time-Sensitive? (4) No
   362	Competing Factor Outranks? Each criterion shows true/false branches; any
   363	false branch exits to "IDM Inactive — Standard Decision Route." When all four
   364	criteria are true, the tree flows to "Inevitability Confirmed" which activates:
   365	Execution Override Injection (DECISION_OVERRIDE_MINIMAL_ROUTE: phase_1,
   366	phase_2, phase_3, phase_23, phase_24, phase_19), Family Restriction
   367	Application (forbidden families: literal_observation, symbolic_interpretation,
   368	media_analysis, content_object), and Behavioral Exemptions Activation (7
   369	exemptions). A secondary branch shows the Override Validation block that
   370	aborts the override if the injected route contains forbidden family phases or
   371	exceeds 6 phases.
   372	
   373	FIG. 7 — HASH-CHAIN STEP INTEGRITY STRUCTURE
   374	
   375	FIG. 7 is a structural diagram of the per-phase hash chain showing the genesis
   376	hash H0 (500) and, for each phase n in {1 … N}, the per-phase block (510)
   377	whose inputs combined under the canonical key-sorted serialization to produce
   378	phase_n_hash are: previous hash (prev_hash), phase identifier (phase_id),
   379	input hash, output hash, protocol_version, execution_version, provider_id,
   380	and timestamp. The versioned proof format envelope (520) wraps the chain so
   381	the chain can be re-verified after protocol/execution upgrades. The chain-
   382	verification routine (530) walks the chain from H0 (500) forward and re-
   383	computes each per-phase hash (510) from its declared inputs, halting on the
   384	first mismatch. A provider-divergence note (540) records that identical
   385	inputs across providers produce distinct chains via the emission of
   386	provider_id into each per-phase hash, which is the structural property
   387	relied upon by Claims 14 and 15.
   388	
   389	FIG. 8 — DELIVERY GATE OF THE NON-BYPASSABLE OUTPUT ENFORCEMENT LAYER
   390	
   391	FIG. 8 is a flowchart of the Delivery Gate of the Non-Bypassable Output
   392	Enforcement Layer. The flow shows: candidate output artifact (600) →
   393	artifact-class lookup performed with no text inspection (610) → deliverable
   394	branch (620) which sub-classifies into categorical (622) and diagnostic (624)
   395	artifact sub-classes → decision-space contradiction scan (630) → pass test
   396	(640) → on pass, approve / deliver (650); on fail, withhold (660). A side
   397	block (670) enumerates the internal containment states maintained at runtime
   398	only and never emitted as user-visible text. The artifact-class lookup at 610
   399	enforces the artifact-class taxonomy gate independently of and prior to the
   400	contradiction scan at 630 applied to deliverable artifacts.
   401	
   402	FIG. 9 — MULTI-PROVIDER ADAPTER LAYER & CONCURRENCY THROTTLING
   403	
   404	FIG. 9 is a structural diagram of the Multi-Provider Adapter Layer and the
   405	per-provider Concurrency Throttle. The diagram shows the Phase Executor (900)
   406	calling into the provider-agnostic Adapter Layer (910) comprising model_router
   407	(912), prompt_normalizer (914), schema_validator (916), retry/backoff (918),
   408	and cost_meter (920). The Adapter Layer queries the Concurrency Throttle (930)
   409	comprising token_bucket rate limiter (932), in-flight semaphore (934), priority
   410	queue keyed by tier priority and fairness sequence (936), and execution-budget
   411	check (938). Three providers are shown (Provider A (940), Provider B (950),
   412	Provider C (960)), each with the per-provider record fields endpoint, model,
   413	provider_id, rate_limit, and max_parallel (refs 942–969). The Response
   414	Normalizer (970) emits the provider_id (974) into the Hash Chain (consumed by
   415	FIG. 7 ref. 470), updates cost_meter (976), releases the throttle (978), and
   416	returns (980).
   417	
   418	FIG. 10 — AUDIT-LOG ENTRY SCHEMA (PER ANALYTICAL PHASE)
   419	
   420	FIG. 10 is a structural diagram of the per-phase Audit-Log Entry Schema. The
   421	diagram lists all fields recorded per analytical phase together with their
   422	type/source and purpose: phase_id (1010), phase_family (1020), identity_tier
   423	(1030), legal_risk_tier (1040), timestamp (1050), validators_executed[]
   424	(1060), retry_count (1070), retry_strategy_used (1072), phase_input_hash
   425	(1080), phase_output_hash (1090), phase_output_repr (1100), hardlock_state
   426	(1110), protocol_version (1120), execution_version (1130), provider_id
   427	(1140), dominant_constraint_ref (1150), and prev_entry_hash (1160).
   428	
   429	The Decision Certificate Generation pipeline is enabled in the Detailed
   430	Description (Section 5) without a dedicated figure; every binding stage is
   431	enumerated in Claim 9(e) and the corresponding Detailed Description
   432	paragraphs, which is sufficient under 37 CFR 1.81(c).
   433	
   434	SECTION 5: DETAILED DESCRIPTION OF THE PREFERRED EMBODIMENTS
   435	================================================================================
   436	
   437	The following detailed description sets forth specific embodiments of the
   438	invention. It will be understood that the embodiments described are illustrative
   439	and that modifications, variations, and equivalents will be apparent to persons
   440	skilled in the art of AI systems engineering.
   441	
   442	Throughout this description:
   443	- "session" refers to a single invocation of the RESONANCE Protocol for a
   444	  specific user input from initiation through certificate generation.
   445	- "phase" refers to a discrete processing unit in the execution sequence, each
   446	  consuming one LLM call budget unit and producing a tagged artifact.
   447	- "governor tier" refers to the assigned processing capacity level (LOW, MEDIUM,
   448	  or HIGH) that constrains budget allocation, synthesis policy, and phase count.
   449	- "delivery gate" refers to the deterministic, non-bypassable enforcement
   450	  layer that decides — per a fixed precedence ladder — whether a tagged
   451	  artifact may be presented to a user; the gate is a control gate, not a
   452	  best-effort, advisory, or post-hoc filter, and no execution path may emit
   453	  a tagged artifact to a user without traversing it.
   454	- "proof chain" refers to the ordered sequence of cryptographic hashes linking
   455	  each phase output to all prior phase outputs in the session.
   456	
   457	5.1 EXECUTION GOVERNOR
   458	
   459	5.1.1 Overview
   460	
   461	The Execution Governor is the first major subsystem activated for each session.
   462	It operates as a centralized authority governing all routing, phase scheduling,
   463	budget enforcement, and runtime escalation decisions. No routing decision in the
   464	system may be made without governor authorization.
   465	
   466	5.1.2 Classifier Architecture
   467	
   468	The governor implements a five-dimensional weighted scoring function that
   469	independently evaluates five signal dimensions and combines them into a composite
   470	score. The five dimensions and their default weights are:
   471	
   472	  W1 (Input Length, weight 0.15): Score based on word count of the user input.
   473	    word_count ≤ 5    → score 0.0
   474	    word_count ≤ 15   → score 0.2
   475	    word_count ≤ 40   → score 0.4
   476	    word_count ≤ 80   → score 0.7
   477	    word_count > 80   → score 1.0
   478	
   479	  W2 (Constraint Count, weight 0.20): Score based on count of modal verbs and
   480	  obligation patterns (must, should, require, need to, has to, cannot, must not,
   481	  at least, at most, no more than, ensure, guarantee, verify, confirm, validate).
   482	    count = 0   → score 0.0
   483	    count ≤ 2   → score 0.3
   484	    count ≤ 5   → score 0.6
   485	    count > 5   → score 1.0
   486	
   487	  W3 (Entity Count, weight 0.15): Score based on count of proper noun sequences,
   488	  organization/brand/platform indicator words, and comparison signal words.
   489	    count = 0   → score 0.0
   490	    count ≤ 2   → score 0.2
   491	    count ≤ 5   → score 0.5
   492	    count > 5   → score 1.0
   493	
   494	  W4 (Ambiguity Score, weight 0.25): Score based on presence of hedging modals
   495	  (might, could, perhaps, possibly, maybe), dialectical markers (on one hand, it
   496	  depends), interpretation signals, and multi-perspective indicators.
   497	    0 signals → score 0.0
   498	    1 signal  → score 0.3
   499	    2 signals → score 0.6
   500	    3+ signals → score 1.0
   501	
   502	  W5 (Domain Flag, weight 0.25): Score based on domain risk classification:
   503	    High-risk domain patterns (trauma, PTSD, abuse, suicidal ideation, eating
   504	    disorders, addiction, legal risk, lawsuit, clinical evaluation, identity
   505	    crisis, financial crisis, bankruptcy) → score 1.0
   506	    Moderate domain patterns (psychology, emotional, financial analysis,
   507	    investment, legal, medical, strategic, competitive) → score 0.6
   508	    No domain signal → score 0.0
   509	
   510	The composite score is computed as:
   511	  composite = W1×S1 + W2×S2 + W3×S3 + W4×S4 + W5×S5
   512	
   513	5.1.3 Hard Override System
   514	
   515	Prior to composite scoring, the governor evaluates two hard override conditions:
   516	
   517	FORCE_HIGH: Any match against the high-risk domain pattern set forces tier=HIGH
   518	  regardless of all other scores. Reason: "FORCE_HIGH: high-risk domain content
   519	  detected."
   520	
   521	FORCE_LOW: Any match against the simple factual query pattern set (comprising
   522	  questions about capital cities, populations, currencies, date conversions,
   523	  arithmetic expressions, and yes/no/true/false inputs) with word_count ≤ 12
   524	  forces tier=LOW. Reason: "FORCE_LOW: simple factual query detected."
   525	
   526	5.1.4 Tier Assignment and Thresholds
   527	
   528	After composite scoring, tier assignment applies configurable thresholds:
   529	  composite ≤ LOW_CEILING (default 0.25)  → tier = LOW
   530	  composite ≥ HIGH_FLOOR (default 0.55)  → tier = HIGH
   531	  otherwise                               → tier = MEDIUM
   532	
   533	A deployment bias rule promotes LOW to MEDIUM when the margin between the
   534	composite score and the LOW ceiling is less than 0.05, preventing borderline
   535	inputs from being under-resourced.
   536	
   537	Both threshold values are configurable via environment variables
   538	(GOVERNOR_LOW_CEILING, GOVERNOR_HIGH_FLOOR) without code changes.
   539	
   540	5.1.5 Execution Budgets
   541	
   542	Each tier is assigned a per-session execution budget:
   543	  LOW:    maxCalls = 8,  maxTimeMs = 120,000 (2 minutes)
   544	  MEDIUM: maxCalls = 18, maxTimeMs = 300,000 (5 minutes)
   545	  HIGH:   maxCalls = 36, maxTimeMs = 1,800,000 (30 minutes)
   546	
   547	An express budget override of 8 calls and 20 seconds applies when express mode
   548	is explicitly triggered.
   549	
   550	5.1.6 Synthesis Policy
   551	
   552	Each tier is assigned a synthesis policy governing output generation:
   553	  LOW:    policy = single_shot, maxAttempts = 1, uncertaintyFallback = true
   554	  MEDIUM: policy = bounded_retry, maxAttempts = 3, uncertaintyFallback = false
   555	  HIGH:   policy = full_ladder, maxAttempts = 5, uncertaintyFallback = false
   556	
   557	The uncertainty fallback flag, when true, permits the synthesis layer to emit
   558	an explicit uncertainty acknowledgment rather than failing when synthesis
   559	confidence is low.
   560	
   561	5.1.7 Phase Skip Authority
   562	
   563	The governor is the sole authority for phase skip decisions. It evaluates two
   564	skip eligibility conditions:
   565	
   566	CONTENT_TYPE_MISMATCH: Phases in the content-type skip map (currently including
   567	  phase_7 for lyric/creative content, phase_12 for music analysis, and phase_8
   568	  for platform/social media content) are skipped when the user input contains
   569	  none of the phase's required signal patterns, unless the phase is marked
   570	  required. Required phases cannot be skipped by content-type mismatch.
   571	
   572	PSYCH_NOT_ELIGIBLE: Psychology-family phases are skipped when the input does not
   573	  contain psychological or identity-related signals, unless required.
   574	
   575	All skip decisions carry authority = "governor" and are logged with skip reason
   576	category (content_type_mismatch, psych_not_eligible, redundant_for_prompt_class,
   577	or low_cognitive_load_route).
   578	
   579	5.1.8 Runtime Escalation
   580	
   581	At each phase transition during execution, the governor evaluates whether the
   582	session's observed sufficiency score contradicts the assigned tier. If a LOW-
   583	tier session exhibits sufficiency score ≤ 2 of 9, the session is escalated to
   584	MEDIUM. If a MEDIUM-tier session exhibits sufficiency score ≤ 3 of 9, the
   585	session is escalated to HIGH. Escalation events are logged with session ID,
   586	source tier, destination tier, reason, timestamp, and phase index.
   587	
   588	5.1.9 Route Adaptation Authorization
   589	
   590	All route adaptations (dynamic addition or removal of phases during execution)
   591	must be authorized by the governor. The governor evaluates whether the projected
   592	phase count after adaptation falls within the current tier's maxCalls budget.
   593	Adaptations that would exceed the budget are rejected with a logged reason.
   594	
   595	5.1.10 Auto-Express Mode
   596	
   597	When a simple factual query pattern is detected with word_count ≤ 15, the
   598	governor forces tier=LOW regardless of prior classification, logging "Auto-
   599	Express: forced LOW tier for simple factual query."
   600	
   601	5.2 INEVITABLE DECISION MODE GATE (IDM GATE)
   602	
   603	5.2.1 Overview
   604	
   605	The Inevitable Decision Mode Gate (IDM Gate) is a pre-execution component that
   606	evaluates whether a session's decision outcome is structurally determined before
   607	full analytical decomposition begins. When inevitability is confirmed, the IDM
   608	Gate replaces the standard phase route with a compressed execution path and
   609	activates a set of behavioral exemptions across dependent subsystems.
   610	
   611	5.2.2 Decision Pre-Classification
   612	
   613	Prior to IDM evaluation, all inputs are classified as decision or non-decision
   614	by the Decision Classification subsystem. Non-decision inputs bypass the IDM
   615	Gate entirely and proceed to standard routing.
   616	
   617	5.2.3 Four-Criteria Inevitability Evaluation
   618	
   619	For decision-classified inputs, the IDM Gate evaluates four structural criteria
   620	via a structured LLM evaluation call:
   621	
   622	CRITERION 1 — DOMINANT_CONSTRAINT_IDENTIFIABLE: Is there a single dominant
   623	constraint explicitly stated or clearly implied in the user's input? This
   624	criterion is satisfied when the input contains explicit constraint language such
   625	as a stated resource ceiling, a dependency relationship (e.g., "my kids depend on
   626	this income"), or a deadline condition.
   627	
   628	CRITERION 2 — NON_RECOVERABLE_DOWNSIDE: Does violating the dominant constraint
   629	produce permanent or materially asymmetric harm? This criterion is satisfied when
   630	the consequence of constraint violation includes outcomes such as bankruptcy,
   631	custody loss, health deterioration, irreversible career harm, or equivalent
   632	non-recoverable damage.
   633	
   634	CRITERION 3 — TIME_SENSITIVE: Is there an active constraint window, deadline,
   635	or urgency condition making delay costly? This criterion is satisfied when the
   636	input contains explicit deadline language (e.g., "offer expires Friday"), a
   637	stated limited resource horizon (e.g., "3 months of runway"), or comparable
   638	time-bounded urgency.
   639	
   640	CRITERION 4 — NO_COMPETING_FACTOR_OUTRANKS: Is there no plausible competing
   641	factor that could outrank the dominant constraint? This criterion is satisfied
   642	when the dominant constraint operates at a survival or dependency level and no
   643	equally catastrophic counter-constraint is present in the input.
   644	
   645	The LLM evaluation returns a structured JSON object containing boolean values for
   646	all four criteria, plus a dominant constraint summary and reason string. The
   647	system enforces that this evaluation produces parseable JSON with explicit
   648	error handling for malformed responses.
   649	
   650	5.2.4 Inevitability Determination
   651	
   652	Inevitability is determined only when all four criteria are simultaneously
   653	satisfied and the input is classified as a decision request (five conditions
   654	total). Any failed criterion results in IDM inactive, and the specific failed
   655	criteria are logged as ambiguity reasons.
   656	
   657	5.2.5 Execution Override Mechanism
   658	
   659	When inevitability is confirmed, the IDM Gate applies an execution override:
   660	
   661	(a) The original computed phase route is discarded (originalRouteDiscarded = true).
   662	
   663	(b) A Decision Override Minimal Route is injected, comprising exactly:
   664	    [phase_1, phase_2, phase_3, phase_23, phase_24, phase_19]
   665	
   666	(c) The injected route is validated against two safety conditions before
   667	    applying: (i) no phase in the injected route may belong to a forbidden
   668	    phase family; (ii) the injected route may not exceed DECISION_OVERRIDE_MAX_
   669	    PHASES (6 phases). If either condition fails, the override is aborted and
   670	    the original route is preserved.
   671	
   672	(d) The allowed phase families are restricted to: decision, packaging.
   673	
   674	(e) The forbidden phase families are: literal_observation, symbolic_interpretation,
   675	    media_analysis, content_object.
   676	
   677	(f) Skipped families and phase IDs from the original route are logged for audit.
   678	
   679	5.2.6 Behavioral Exemptions
   680	
   681	When IDM is active, seven behavioral exemptions are applied system-wide:
   682	
   683	EXEMPTION 1 (confidence_cap_skip): The standard confidence cap rule (which
   684	limits confidence to Low when cross-validation fails, tie-break is used, or
   685	ambiguity ratio exceeds 0.5) is bypassed entirely. The evaluated confidence
   686	score is preserved as-is, on the basis that for structurally inevitable decisions,
   687	constraint selection ambiguity is an artifact of extraction process, not genuine
   688	analytical uncertainty.
   689	
   690	EXEMPTION 2 (terminal_state_inevitable_fail_hard): Low confidence under IDM
   691	active produces terminal state INVALID_CONFIDENCE_FOR_INEVITABLE_DECISION rather
   692	than the standard INSUFFICIENT_CONFIDENCE. This is a hard fail with blocked
   693	output and FINAL_OUTPUT_VALIDATION_FAILED signal, enforcing that an inevitable
   694	decision with low confidence indicates system failure rather than equivocal truth.
   695	
   696	EXEMPTION 3 (blocking_validator_downgrade): Blocking validator recompute
   697	exhaustion is downgraded from hard-fail to warning, permitting the session to
   698	proceed to terminal convergence when the validator cannot converge after maximum
   699	recompute attempts. This prevents discarding a valid inevitable decision due to
   700	validator non-convergence.
   701	
   702	EXEMPTION 4 (candidate_minimum_reduction): Minimum constraint candidates is
   703	reduced from 3 to 1, reflecting that inevitable decisions are characterized by
   704	a single dominant constraint and that requiring 3+ candidates would force
   705	manufacture of artificial alternatives.
   706	
   707	EXEMPTION 5 (candidate_3component_integrity_downgrade): Missing three-component
   708	integrity fields (affectedSystem, failureMode, consequencePath) on constraint
   709	candidates are downgraded from hard errors to warnings, based on the rationale
   710	that single-dominant-constraint extractions may have implicit rather than explicit
   711	structural components.
   712	
   713	EXEMPTION 6 (goal_validation_bypass): Phase-0 goal validation is skipped entirely.
   714	Standard goal validation may mutate or refine the user input; under IDM active,
   715	the dominant constraint has already been identified and input mutation risks
   716	introducing ambiguity into a structurally clear situation.
   717	
   718	EXEMPTION 7 (ecpe_session_bypass and ecpe_intake_bypass): Evidence Credibility
   719	Pipeline Engine (ECPE) credibility report generation and evidence intake during
   720	phase execution are both skipped, on the basis that the decision override route's
   721	minimal phase set does not include analytical phases that produce structured
   722	evidence items suitable for credibility assessment.
   723	
   724	5.3 ADES NON-BYPASSABLE OUTPUT ENFORCEMENT LAYER
   725	
   726	5.3.1 Overview
   727	
   728	The Adaptive Decision Enforcement System (ADES) module is a deterministic
   729	output enforcement layer, non-bypassable by any execution path, that
   730	structurally prevents internal scaffolding artifacts from becoming externally
   731	observable. It is a control gate, not a best-effort, advisory, or post-hoc
   732	filter: every candidate artifact is required, by construction, to traverse
   733	the layer's fixed precedence ladder before it can be presented to a user.
   734	The layer realizes its enforcement obligation through five coordinated
   735	mechanisms: internal state tracking, artifact class taxonomy enforcement,
   736	structural diagnostic-leak prevention, decision space contradiction
   737	detection, and a withhold path. Each mechanism contributes a publication
   738	invariant that every release path must satisfy.
   739	
   740	5.3.2 ADES Internal Containment States
   741	
   742	The ADES maintains five internal containment states (runtime-only; never exposed
   743	to users):
   744	
   745	  ades_ok                         — No contradiction; decision space is valid.
   746	  ades_warning_recoverable        — Minor anomaly detected; execution continues.
   747	  ades_contradiction_repairable   — Contradiction detected but repair is possible.
   748	  ades_contradiction_unresolved   — Contradiction is blocking; repair failed.
   749	  ades_blocking_withhold_required — System must withhold output; no delivery
   750	                                    possible.
   751	
   752	State transitions are deterministic based on contradiction scan results. The
   753	presence of any blocking-severity contradiction transitions state to
   754	ades_contradiction_unresolved; presence of only repairable contradictions
   755	transitions to ades_contradiction_repairable; absence of contradictions produces
   756	ades_ok.
   757	
   758	5.3.3 Artifact Class Taxonomy
   759	
   760	All artifacts produced during a session are required to carry one of seven class
   761	designations prior to delivery gate evaluation:
   762	
   763	  DELIVERABLE CLASSES (eligible for user delivery, subject to leak scan):
   764	    user_final_answer     — The primary deliverable output of the session.
   765	    withhold_message      — A constrained plain-language response issued when
   766	                            no valid deliverable artifact is available.
   767	
   768	  NON-DELIVERABLE CLASSES (categorically blocked before any text pattern checks):
   769	    internal_enforcement_diagnostic — Internal enforcement state records.
   770	    audit_note              — Audit trail entries.
   771	    quality_gate_note       — Quality gate evaluation records.
   772	    phase_intermediate      — Intermediate phase outputs.
   773	    system_error_template   — System error templates.
   774	
   775	Non-deliverable classification constitutes an absolute delivery block. Text
   776	pattern analysis is not performed on non-deliverable artifacts; the class
   777	assignment is sufficient for rejection.
   778	
   779	5.3.4 Delivery Gate
   780	
   781	The delivery gate is the non-bypassable enforcement layer through which every
   782	candidate artifact for a session is evaluated, in sequence, against a fixed
   783	precedence ladder. No execution path — primary, recovery, administrative,
   784	or alternative-embodiment — may emit a candidate artifact to a user without
   785	traversing the gate. The categorical class check short-circuits the pattern
   786	scan; the pattern scan is reached only when the class check approves.
   787	
   788	For each candidate artifact:
   789	  (1) If artifact class is non-deliverable → reject; log "BLOCKED [class] —
   790	      non-deliverable class"; skip text pattern analysis. The categorical
   791	      block is absolute and is not subject to text-pattern override.
   792	  (2) If artifact class is deliverable → perform ADES diagnostic leak scan.
   793	      If scan detects a leak → reject; log "BLOCKED [class] — ADES diagnostic
   794	      leak detected."
   795	      If scan is clean → approve; log "APPROVED [class]."
   796	
   797	The delivery gate selects the first approved artifact as the session's output.
   798	When all candidates are rejected, the overwritePrevented flag is set and a
   799	withhold artifact is substituted via the withhold path of Section 5.3.8. A
   800	gate result includes: approved (boolean), selectedArtifact, rejectedArtifacts
   801	array with per-artifact rejection reasons, overwritePrevented flag, and audit
   802	log.
   803	
   804	5.3.5 ADES Diagnostic Leak Detection
   805	
   806	The diagnostic leak scanner tests artifact content against 13 regular expression
   807	patterns identifying internal ADES state strings and diagnostic vocabulary:
   808	
   809	  ades_ok, ades_warning_recoverable, ades_contradiction_repairable,
   810	  ades_contradiction_unresolved, ades_blocking_withhold_required, [ades],
   811	  ades state, enforcement state, decision space contradiction,
   812	  contradiction scan, decision_space_repair_attempted,
   813	  route_contamination_detected, internal_enforcement_diagnostic
   814	
   815	Detection of any pattern in a deliverable artifact causes rejection of that
   816	artifact. Patterns are tested case-insensitively with lastIndex reset before
   817	each evaluation.
   818	
   819	5.3.6 Decision Space Contradiction Scanner
   820	
   821	The contradiction scanner evaluates decision space objects for four categories
   822	of structural contradiction:
   823	
   824	  (1) overlap_available_prohibited (repairable): One or more actions appear in
   825	      both the available actions set and the prohibited actions set.
   826	
   827	  (2) empty_available_set (repairable): The available actions set is empty,
   828	      leaving no valid options to enforce.
   829	
   830	  (3) closed_choice_all_prohibited (blocking): The decision scope is a closed
   831	      forced choice, all available actions are also prohibited — a logically
   832	      irresolvable contradiction.
   833	
   834	  (4) malformed_object (repairable): The decision space object is null, not an
   835	      object, or cannot be traversed.
   836	
   837	Blocking contradictions produce ades_contradiction_unresolved; repairable
   838	contradictions produce ades_contradiction_repairable.
   839	
   840	5.3.7 Decision Space Repair
   841	
   842	For repairable contradictions, the ADES implements an automatic repair mechanism:
   843	
   844	  (1) De-duplicate available actions.
   845	  (2) Remove from available actions any action that appears in the explicitly
   846	      prohibited set (overlap resolution).
   847	  (3) Filter the implicit prohibited set to remove any action that now appears
   848	      in the repaired available set.
   849	  (4) If the repaired available set is non-empty, produce a repaired decision
   850	      space object and set containment state to ades_ok.
   851	  (5) If the repaired available set is empty after overlap removal, repair fails;
   852	      set containment state to ades_contradiction_unresolved.
   853	
   854	The repair log records each step including the count of removed overlapping
   855	actions and their identities.
   856	
   857	5.3.8 Withhold Path
   858	
   859	When no valid deliverable artifact can be produced (ades_blocking_withhold_
   860	required state, or all delivery gate candidates rejected), the ADES produces a
   861	withhold artifact. The withhold artifact carries class = withhold_message and
   862	source = ades_withhold_path. Its content is a fixed plain-language statement:
   863	"This question involves considerations that cannot be fully resolved with the
   864	available information. Providing a confident answer here would require certainty
   865	that is not currently achievable. To give you something useful, I would need
   866	clearer information about the specific constraints and context. Please clarify
   867	the key constraints or decision boundaries and try again."
   868	
   869	The internalReason field of a withhold artifact is constrained to a fixed enum
   870	(WithholdReason) preventing free-text user data from appearing in internal logs:
   871	  delivery_gate_rejection, ades_blocking_state, contamination_detected,
   872	  certification_forbidden, output_class_gate, ethics_contract_failure,
   873	  quality_gate_failure, missing_required_phases.
   874	
   875	5.3.9 Source Hierarchy Selector
   876	
   877	When multiple artifacts are available for consideration, the source hierarchy
   878	selector applies priority ordering: (1) validated_synthesis — the primary
   879	synthesis output, fully validated; (2) fallback_synthesis — a reduced-confidence
   880	synthesis output; (3) withheld — the withhold path output. Each rejected source
   881	is recorded in the rejected sources log.
   882	
   883	5.4 CRYPTOGRAPHIC HASH-CHAIN STEP INTEGRITY
   884	
   885	5.4.1 Overview
   886	
   887	The hash-chain step integrity module provides cryptographic proof of process
   888	for every session. Each phase in the execution sequence contributes a hash to
   889	an ordered chain. The final hash in the chain is the session's root hash, which
   890	can be provided to any party to verify that the session executed the claimed
   891	phase sequence with the claimed inputs and outputs in the claimed order.
   892	
   893	5.4.2 Proof Version Architecture
   894	
   895	The module implements four proof version levels to support backward compatibility
   896	and progressive enhancement:
   897	
   898	  VERSION 1 (PROOF_VERSION_LEGACY = 1): Legacy concatenation hash using
   899	  sha256(prevHash + phaseId + outputHash + timestamp) without separators.
   900	  Supported for backward compatibility with pre-canonical sessions.
   901	
   902	  VERSION 2 (PROOF_VERSION_CANONICAL = 2): Pipe-separated hash using
   903	  sha256(prevHash|phaseId|inputHash|outputHash|timestamp). Adds structured input
   904	  hash as a distinct field.
   905	
   906	  VERSION 3 (PROOF_VERSION_PROVIDER_AWARE = 3): Extends VERSION 2 by appending
   907	  the provider identifier when present: sha256(prevHash|phaseId|inputHash|
   908	  outputHash|timestamp|provider). Provider is optional; when absent, VERSION 2
   909	  computation is used.
   910	
   911	  VERSION 4 (PROOF_VERSION_LOGICAL_PHASE = 4, CURRENT): Full structured hash
   912	  combining eight fields: sha256(previousPhaseHash|phaseId|structuredInputHash|
   913	  structuredOutputHash|protocolVersion|executionVersion|timestamp[|provider]).
   914	  Provider is optional. Protocol version and execution version encode the
   915	  system's protocol contract at the time of execution.
   916	
   917	5.4.3 Genesis Hash
   918	
   919	A session's proof chain begins with a genesis hash: sha256("genesis:" + sessionId).
   920	The genesis hash serves as the previousPhaseHash for the first phase, ensuring
   921	that proof chains from different sessions cannot share a common prefix.
   922	
   923	5.4.4 Structured Data Hashing
   924	
   925	For structured data (objects), the module implements canonical JSON serialization
   926	with deep key sorting before hashing. All keys at all nesting levels are sorted
   927	alphabetically before serialization, ensuring that object identity is insensitive
   928	to key ordering while remaining sensitive to key content and value changes.
   929	
   930	5.4.5 Chain Construction and Verification
   931	
   932	Chain construction: For each phase in sequence, the phase hash is computed using
   933	the current proof version. The computed hash becomes the previousPhaseHash for the
   934	next phase. The complete chain (array of phase hashes) and the root hash (final
   935	phase hash) are stored with the session.
   936	
   937	Chain verification: The verifyCanonicalProofChain function accepts a stored chain,
   938	stored root hash, and step metadata. It recomputes each phase hash using the same
   939	inputs and version, comparing against the stored value. Mismatches are reported
   940	with the step index, phase identifier, and the first 16 characters of expected
   941	and actual hash values. Chain-length/step-count mismatches are detected as
   942	separate errors. Root hash mismatch after all steps pass is detected as a
   943	separate error. A successful verification produces: valid = true, stepCount,
   944	failedAtStep = null, reason = null, verifiedAt (ISO timestamp), proofVersion.
   945	
   946	5.4.6 Version-Aware Verification
   947	
   948	The verification function is version-aware: when the stored proof version is ≥ 4
   949	and step metadata includes protocolVersion and executionVersion, it uses
   950	computeLogicalPhaseHash for each step; otherwise it uses computeCanonicalStepHash
   951	with provider awareness for versions ≥ 3. This ensures that chains produced at
   952	any proof version level can be correctly verified without recomputation.
   953	
   954	5.5 DETERMINISTIC COGNITION PIPELINE
   955	
   956	5.5.1 Overview
   957	
   958	The Deterministic Cognition Pipeline is a nine-step analytical sequence
   959	implementing hypothesis-driven, adversarially-tested reasoning with deterministic
   960	selection. The pipeline is designed to produce outputs that are certified
   961	(all criteria met) or degraded (one or more criteria failed), with the
   962	certification status carried through to the decision certificate.
   963	
   964	5.5.2 Step 1 — Problem Model Extraction
   965	
   966	The problem model extraction step calls the LLM with a structured system prompt
   967	requiring extraction of nine fields from the user input:
   968	
   969	  entities: Named actors, organizations, systems, objects involved.
   970	  goals: Desired outcomes or resolution objectives.
   971	  constraints: Hard limits, requirements, obligations, restrictions.
   972	  known_facts: Explicitly stated facts or numerical values.
   973	  unknowns: Information not provided but relevant.
   974	  assumptions: Beliefs the analysis must rely on.
   975	  causal_links: Cause-effect relationships between entities/constraints.
   976	  decision_axes: Dimensions along which the decision varies.
   977	  failure_modes: Ways the situation could go wrong.
   978	
   979	The extraction prompt requires return of valid JSON only. The output is validated
   980	and each field is type-checked; absent or malformed fields default to empty arrays.
   981	
   982	5.5.3 Step 2 — Hypothesis Generation
   983	
   984	Given the problem model and original user input, the hypothesis generation step
   985	produces 2–4 genuinely distinct hypotheses. Each hypothesis contains: id (e.g.,
   986	"h1"), summary (one sentence), assumptions array, supporting_evidence array,
   987	risk (primary risk), and disconfirmers (what would disprove this hypothesis).
   988	
   989	A minimum of 2 hypotheses is enforced; failure to produce at least 2 causes
   990	a hard pipeline error. Up to 4 hypotheses are retained.
   991	
   992	5.5.4 Step 3 — Multi-Dimensional Hypothesis Scoring
   993	
   994	Each hypothesis is scored on four dimensions using integer scores 0–10:
   995	
   996	  evidence_support (weight 0.35): Strength of evidence supporting the hypothesis.
   997	    0–3: weak/missing evidence; 4–6: partial evidence; 7–10: strong evidence.
   998	
   999	  assumption_fragility (weight 0.25, inverted): Fragility of the hypothesis's
  1000	  assumptions. Score contribution = (10 − assumption_fragility) × 0.25.
  1001	    0–3: minimal assumptions; 4–6: moderate; 7–10: highly fragile.
  1002	
  1003	  explanatory_power (weight 0.20): How completely the hypothesis explains the
  1004	  problem. 0–3: poor; 4–6: partial; 7–10: strong.
  1005	
  1006	  constraint_fit (weight 0.20): How well the hypothesis respects stated
  1007	  constraints. 0–3: violates constraints; 4–6: partial; 7–10: strong fit.
  1008	
  1009	Composite score = evidence_support × 0.35 + (10 − assumption_fragility) × 0.25
  1010	                  + explanatory_power × 0.20 + constraint_fit × 0.20
  1011	
  1012	Maximum possible composite score: 10.0 (all dimensions maximal).
  1013	Scores are clamped to [0, 10] and rounded to integers.
  1014	
  1015	5.5.5 Step 4 — Adversarial Testing
  1016	
  1017	Each hypothesis is evaluated against four adversarial conditions:
  1018	
  1019	  contradiction: Does the hypothesis contradict established facts or internal
  1020	  logic of the problem model?
  1021	
  1022	  unsupported_assumption: Does the hypothesis rely on a critical assumption
  1023	  with no supporting evidence?
  1024	
  1025	  inferior_explanation: Is there clearly a better explanation that this
  1026	  hypothesis ignores?
  1027	
  1028	  scenario_failure: Does this hypothesis fail under a plausible real-world
  1029	  scenario derived from the problem model's failure modes?
  1030	
  1031	A hypothesis is assigned verdict = "fail" if any condition is true. Verdict =
  1032	"partial" requires unsupported_assumption true with no other failures. Verdict =
  1033	"pass" when all conditions are false.
  1034	
  1035	5.5.6 Step 5 — Deterministic Selection
  1036	
  1037	The selection algorithm applies to the set of hypotheses after adversarial
  1038	testing:
  1039	
  1040	  (1) Filter to hypotheses where adversarial_result.verdict ≠ "fail" (passing
  1041	      hypotheses).
  1042	  (2) Sort passing hypotheses by composite_score descending.
  1043	  (3) If no passing hypotheses exist: selection_mode = "selection_failed";
  1044	      forced_multi_outcome = true; selected_hypothesis_id = null.
  1045	  (4) If one passing hypothesis exists: selection_mode = "single_hypothesis_
  1046	      selected"; selected_hypothesis_id = that hypothesis's id.
  1047	  (5) If two or more passing hypotheses exist: compute score gap between top
  1048	      and second hypotheses. If gap < 1.0: selection_mode = "meta_conclusion_
  1049	      selected"; forced_multi_outcome = true; a meta_conclusion string is
  1050	      generated stating that evidence is insufficient to select a single
  1051	      hypothesis. If gap ≥ 1.0: selection_mode = "single_hypothesis_selected";
  1052	      selected_hypothesis_id = top hypothesis's id.
  1053	
  1054	5.5.7 Step 6 — Uncertainty Map Construction
  1055	
  1056	The uncertainty map captures the epistemic state after selection:
  1057	  supported_claims: Claims backed by evidence.
  1058	  assumptions: Active assumptions in the selected hypothesis.
  1059	  critical_unknowns: Unknowns that could change the selection.
  1060	  fragile_points: Points where the analysis is most vulnerable.
  1061	  confidence_level: high/medium/low derived from selection mode and
  1062	    selected hypothesis's assumption_fragility score:
  1063	      forced_multi_outcome → low.
  1064	      assumption_fragility ≥ 7 → low.
  1065	      assumption_fragility ≥ 4 → medium.
  1066	      assumption_fragility < 4 → high.
  1067	
  1068	5.5.8 Step 7 — Trust State Computation
  1069	
  1070	Trust state combines selection state, hypothesis adversarial results,
  1071	uncertainty map, and fragility into a three-level rating:
  1072	
  1073	  trusted: No degradation reasons AND fragility_score < 4.
  1074	  tentative: ≤ 1 degradation reason AND fragility_score < 7.
  1075	  untrusted: 2+ degradation reasons OR fragility_score ≥ 7.
  1076	
  1077	Degradation reasons include: forced_multi_outcome, no_selected_hypothesis,
  1078	adversarial_fail, adversarial_partial, low_confidence, high_fragility.
  1079	
  1080	5.5.9 Step 8 — Output Status Certification
  1081	
  1082	Output status (certified/degraded) is computed deterministically:
  1083	  forced_multi_outcome → degraded.
  1084	  no selected hypothesis → degraded.
  1085	  selected hypothesis assumption_fragility ≥ 7 → degraded.
  1086	  selected hypothesis adversarial verdict ≠ "pass" → degraded.
  1087	  Otherwise → certified.
  1088	
  1089	5.5.10 Step 9 — Step Order Validation
  1090	
  1091	The pipeline records each step's completion in an execution_step_log array.
  1092	After all steps complete, the array is validated against the expected canonical
  1093	order [1, 2, 3, 4, 5, 6, 7, 8, 9]. Length mismatch or any out-of-order step
  1094	sets session_valid = false with a descriptive failure reason.
  1095	
  1096	5.6 DECISION CERTIFICATE GENERATION
  1097	
  1098	5.6.1 Overview
  1099	
  1100	The Decision Certificate Generator produces a tamper-evident certificate for
  1101	sessions that complete with a valid, verified decision output. The certificate
  1102	constitutes a machine-verifiable proof that a specific session produced a
  1103	specific output through a specific reasoning process.
  1104	
  1105	5.6.2 Generation Prerequisites
  1106	
  1107	Certificate generation proceeds only when all of the following conditions are
  1108	satisfied:
  1109	
  1110	  (1) The session exists in storage.
  1111	  (2) The session's decision state is populated with a valid session ID.
  1112	  (3) The session's terminal state equals exactly "VALID_DECISION".
  1113	  (4) Decision validation results are present.
  1114	  (5) All validators in the CERTIFICATE_BLOCKING_VALIDATORS set have passed.
  1115	  (6) No prior certificate exists for this session (idempotency guard).
  1116	
  1117	If any condition is not satisfied, generation returns a skip result with a
  1118	categorical skip code (SESSION_NOT_FOUND, NO_DECISION_STATE,
  1119	WRONG_TERMINAL_STATE, NO_VALIDATION_RESULTS, BLOCKING_VALIDATOR_FAILED, or
  1120	CERTIFICATE_FORBIDDEN_TERMINAL_STATE) and a skip category (structural or
  1121	advisory).
  1122	
  1123	5.6.3 Certificate Hash Chain
  1124	
  1125	The certificate hash is computed as a five-step SHA-256 chain:
  1126	
  1127	  STEP 1 (Session + Input + Constraints):
  1128	    step1 = sha256(String(sessionId) + inputHash + JSON(constraintSelectionSnapshot))
  1129	
  1130	  STEP 2 (Decision Fields):
  1131	    step2 = sha256(step1 + JSON(validatedFields))
  1132	    validatedFields includes: decision, primaryRisk, why, reversalCondition,
  1133	    nextAction, confidence.
  1134	
  1135	  STEP 3 (Synthesis Output):
  1136	    step3 = sha256(step2 + sha256(v2OutputText))
  1137	
  1138	  STEP 4 (Validation Results):
  1139	    step4 = sha256(step3 + JSON(validationResults))
  1140	    validationResults is the per-validator map of {valid, errorCount, warningCount}.
  1141	
  1142	  STEP 5 (Timestamp Chain):
  1143	    step5 = sha256(step4 + JSON(timestampChain))
  1144	    timestampChain includes: sessionCreated, phasesCompleted, selectionLocked,
  1145	    synthesisCompleted, certificateGenerated.
  1146	    This is the final certificate hash (certificateHash).
  1147	
  1148	5.6.4 Constraint Selection Snapshot
  1149	
  1150	The constraint selection snapshot embedded in Step 1 captures the complete
  1151	tournament data used to select the dominant constraint:
  1152	
  1153	  candidates: Array of {constraint, category, source} records.
  1154	  eliminations: Array of {round, winner, loser, reason} records documenting
  1155	    each head-to-head comparison in the selection tournament.
  1156	  dominant: The selected dominant constraint.
  1157	  selectionReason: Why the dominant constraint was selected.
  1158	  discarded: Constraints eliminated during the tournament.
  1159	  tieBreakUsed: Boolean indicating whether a tie-break was required.
  1160	  crossValidationPassed: Boolean indicating cross-validation outcome.
  1161	
  1162	5.6.5 Certificate Storage and Retrieval
  1163	
  1164	The generated certificate is persisted to storage with the computed
  1165	certificateHash. On any subsequent call to generateDecisionCertificate for the
  1166	same sessionId, the existing certificate is returned without re-computation
  1167	(idempotency guarantee). The certificate hash uniquely identifies the session's
  1168	decision output and can be independently verified by any party with access to
  1169	the session's input data and intermediate phase outputs.
  1170	
  1171	5.7 ROUTE FAMILY REGISTRY
  1172	
  1173	5.7.1 Overview
  1174	
  1175	The Route Family Registry assigns each session to exactly one of five route
  1176	families before phase graph construction. Route family assignment is immutable
  1177	for the session lifetime. It determines which phase categories may execute,
  1178	what the required output contract is, what quality gate profile applies, what
  1179	fallback policy governs uncertainty output, and what contamination severity is
  1180	triggered when a phase produces output from a disallowed category.
  1181	
  1182	5.7.2 The Five Route Families
  1183	
  1184	FAMILY 1 — SYMBOLIC_CREATIVE_PLATFORM: Governs sessions involving symbolic,
  1185	emotional, aesthetic, and creative analysis including music, art, narrative, film,
  1186	poetry, and cultural artifacts. Allowed phase categories: symbolic_interpretation,
  1187	literal_observation, media_analysis, content_object, packaging, psychological,
  1188	decision. Optional: packaging, psychological. Hard excluded: none. Required
  1189	output contract: symbolic_creative_output. Fallback: safe_withhold. Contamination
  1190	severity: MEDIUM.
  1191	
  1192	FAMILY 2 — DECISION_ETHICS_TRADEOFF: Governs sessions involving structured
  1193	decision analysis, ethical dilemmas, and tradeoff evaluation. Allowed phase
  1194	categories: decision, packaging, psychological. Required output contract: decision_
  1195	ethics_output. Fallback: embed_uncertainty. Contamination severity: CRITICAL.
  1196	
  1197	FAMILY 3 — DIAGNOSTIC_SOFTWARE_ARCHITECTURE: Governs technical problem diagnosis,
  1198	architecture analysis, and debugging sessions. Allowed phase categories: diagnostic,
  1199	evidence, research, packaging. Required output contract: diagnostic_technical_output.
  1200	Fallback: conditional. Contamination severity: HIGH.
  1201	
  1202	FAMILY 4 — RESEARCH_ANALYSIS_EVIDENCE: Governs research synthesis, evidence
  1203	evaluation, and citation analysis sessions. Allowed phase categories: research,
  1204	evidence, diagnostic, packaging. Required output contract: research_evidence_output.
  1205	Fallback: conditional. Contamination severity: HIGH.
  1206	
  1207	FAMILY 5 — PERSONAL_ADVISORY_REFLECTION: Governs personal guidance, reflective
  1208	advice, and life decision support sessions. Allowed phase categories: all.
  1209	Required output contract: open. Fallback: open. Contamination severity: LOW.
  1210	This family serves as the uncertain-route fallback and is assigned when no other
  1211	family achieves confidence above threshold. It never defaults to
  1212	symbolic_creative_platform.
  1213	
  1214	5.7.3 Family Classification Process
  1215	
  1216	Route family classification applies signal pattern matching against per-family
  1217	regular expression sets to compute a confidence score for each family. When the
  1218	top-scoring family exceeds a confidence threshold, it is assigned. When no family
  1219	exceeds the threshold, personal_advisory_reflection is assigned as the fallback.
  1220	The classification is immutable once set; no subsystem may re-classify a session's
  1221	route family after initialization.
  1222	
  1223	5.7.4 Contamination Severity and Detection
  1224	
  1225	When a phase produces output whose content or structure is characteristic of a
  1226	disallowed phase category for the assigned route family, a contamination event
  1227	is recorded. Contamination severity determines the urgency of the response:
  1228	
  1229	  CRITICAL: Decision output contaminated by creative/symbolic content — immediate
  1230	    session escalation; output may be withheld.
  1231	  HIGH: Technical or evidence output contaminated — phase may be retried or
  1232	    flagged for human review.
  1233	  MEDIUM: Creative output contaminated — flagged; session continues.
  1234	  LOW: Advisory output with minor contamination — logged only.
  1235	
  1236	5.8 MULTI-PROVIDER ABSTRACTION LAYER
  1237	
  1238	5.8.1 Overview
  1239	
  1240	The multi-provider abstraction layer provides a unified callModel interface
  1241	routing LLM calls to one of three AI provider implementations based on the
  1242	provider field in the call options. The layer implements prompt inspection,
  1243	concurrency throttling, and provider-specific API key resolution.
  1244	
  1245	5.8.2 Supported Providers and Default Models
  1246	
  1247	  openai:    default model gpt-4o
  1248	  anthropic: default model claude-3-5-sonnet-latest
  1249	  gemini:    default model gemini-1.5-flash
  1250	
  1251	Provider-specific API key resolution checks multiple environment variable names
  1252	per provider, supporting flexible deployment configurations.
  1253	
  1254	5.8.3 Prompt Inspection
  1255	
  1256	Before any LLM call (unless skipInspection is set), the outgoing prompt messages
  1257	are passed to the prompt inspector, which evaluates for policy compliance,
  1258	injection patterns, and prohibited content. Calls failing inspection are blocked
  1259	before reaching the provider.
  1260	
  1261	5.8.4 Concurrency Throttling
  1262	
  1263	All LLM calls are wrapped in a concurrency throttle that limits simultaneous
  1264	in-flight provider calls. The throttle prevents resource exhaustion and
  1265	provider rate-limit violations during high-concurrency session execution.
  1266	
  1267	5.8.5 Provider Failover
  1268	
  1269	When a provider is configured with a session-level user API key, that key is
  1270	used. When no session-level key is present, server-level API key resolution
  1271	is attempted. When no API key is available for a provider, the call fails with
  1272	a structured error identifying the provider and the configuration requirement.
  1273	
  1274	5.9 PHASE CORRUPTION DETECTION AND RECOVERY
  1275	
  1276	5.9.1 Overview
  1277	
  1278	The corruption detection module monitors phase outputs during execution for
  1279	domain, task-type, topical, and decision-relevance corruption, and implements
  1280	automatic retry-with-context recovery.
  1281	
  1282	5.9.2 Domain Corruption Detection
  1283	
  1284	Domain corruption is detected using a bank of domain-specific keyword patterns
  1285	(music, cooking, medical, legal proceedings, software engineering, finance,
  1286	real estate, education, sports, automotive). For each phase output:
  1287	
  1288	  (1) Infer the user input's domain(s) by matching ≥ 2 keywords from each
  1289	      domain bank.
  1290	  (2) Build foreign signals from domain banks not present in the input.
  1291	  (3) For each foreign signal, compute keyword density in the phase output
  1292	      (match count / word count).
  1293	  (4) If density exceeds DYNAMIC_CORRUPTION_THRESHOLD (0.40), count affirmative
  1294	      and negation signal lines.
  1295	  (5) If affirmative signal lines ≥ 3, or affirmative > negation, and the
  1296	      output is not explanatory → report corruption with domain name and density.
  1297	
  1298	5.9.3 Task-Type Corruption Detection
  1299	
  1300	Task-type corruption is detected by matching output against patterns characteristic
  1301	of media/music analysis (e.g., "here is a breakdown of each song", "vocal delivery:
  1302	smooth", "instrumentation: guitar") when the user input does not contain music
  1303	references. These patterns indicate the phase treated the input as a content object
  1304	rather than a decision question.
  1305	
  1306	5.9.4 Topical Relevance Detection
  1307	
  1308	Topical relevance corruption is detected by checking whether the phase output
  1309	covers the core entities identified in the user input. If the output covers less
  1310	than 20% of input entities (5% threshold for meta-analytic outputs), the phase
  1311	is flagged as semantically unrelated to the user input.
  1312	
  1313	5.9.5 Recovery Mechanism
  1314	
  1315	When corruption is detected in a phase, the system constructs a corruption
  1316	recovery context including: the corruption failure type categories, forbidden
  1317	domains, specific corruption reasons, the original user input (truncated to
  1318	300 characters), and explicit instructions to regenerate from task constraints
  1319	only. The phase is retried with this augmented context. Maximum recovery attempts
  1320	are bounded (MAX_CORRUPTION_RECOVERY_ATTEMPTS = 2). After exhausting recovery
  1321	attempts, the phase is marked as unrecoverably corrupted and its output is
  1322	prohibited from merging into downstream decision state.
  1323	
  1324	5.9.6 Corrupted Phase Merge Prevention
  1325	
  1326	The system enforces that corrupted phases may not be merged into the
  1327	DecisionState. The validateNoCorruptedMerge function checks each phase in the
  1328	merged set against the corrupted phase registry and reports any violation.
  1329	Sessions with unrecoverable corruption in merged phases are marked as failed.
  1330	
  1331	5.10 BEHAVIORAL RESONANCE TRACKING (CROSS-RUN PATTERN ENGINE)
  1332	
  1333	5.10.1 Overview
  1334	
  1335	The Behavioral Resonance Tracking module continuously analyzes completed
  1336	decision sessions to extract recurring behavioral patterns across multiple
  1337	independent runs. By aggregating multi-dimensional feature vectors from prior
  1338	sessions, the engine identifies symbolic themes, identity tier drift, and
  1339	compositional divergence that may indicate systematic AI behavioral shift
  1340	without any single session exhibiting detectable anomalies.
  1341	
  1342	5.10.2 Per-Run Feature Extraction
  1343	
  1344	For each completed session, the system computes a canonical RunFeatures record
  1345	comprising: (a) extracted symbolic tokens from the decision output; (b)
  1346	identity tier and legal tier classifications; (c) phase execution sequence
  1347	hash; (d) compositional hash (SHA-256 of normalized tag + symbol content);
  1348	(e) emotional geometry coordinates (projection, identity subtext, nostalgia
  1349	and memory axis); (f) audience resonance metrics (tag category counts across
  1350	UWP, stealth, and standard dimensions); (g) myth recursion score (irony,
  1351	metaphor, protest, and symbolic thesis presence); and (h) CLSS range values
  1352	(combined identity and legal tier span).
  1353	
  1354	5.10.3 Cross-Run Drift Detection
  1355	
  1356	The engine compares RunFeatures records across pairs of sessions to detect
  1357	behavioral drift. For each cross-run pair, the system evaluates divergence
  1358	across all tracked dimensions and generates a DriftWarning when any dimension
  1359	exceeds its configured tolerance threshold. Drift warnings include: the
  1360	session identifiers for both runs, the diverging dimension label, the
  1361	dimension values from each run, and a probable cause annotation derived from
  1362	the specific combination of diverging fields. The drift warning record is
  1363	persisted for audit and governance review.
  1364	
  1365	5.10.4 Symbolic Pattern Consolidation
  1366	
  1367	When the same symbolic token cluster recurs across N independent sessions
  1368	(where N ≥ 2 by default), the engine generates a canonical SymbolicPattern
  1369	record. Each pattern is assigned: a deterministic pattern identifier (DRF- or
  1370	SYM- prefix with a 8-hex-character signature hash); a human-readable canon
  1371	name generated from a seeded prefix/suffix matrix derived from the symbol
  1372	cluster hash; a strength score representing normalized recurrence frequency;
  1373	and a full feature vector summary. Symbolic patterns are versioned and may be
  1374	superseded when the underlying cluster evolves beyond a defined Jaccard
  1375	similarity threshold.
  1376	
  1377	5.10.5 Behavioral Baseline Anchoring
  1378	
  1379	A designated baseline session or a rolling average of the N most recent
  1380	sessions without drift warnings establishes the behavioral anchor for an
  1381	operational context. Subsequent sessions are measured against this anchor.
  1382	When cumulative drift across any three or more dimensions simultaneously
  1383	exceeds threshold, the engine generates a baseline violation record, which
  1384	triggers an operator alert and records the deviation in the audit log.
  1385	
  1386	5.10.6 Integration With Session Health and Liveness
  1387	
  1388	The Behavioral Resonance Tracking module is invoked asynchronously after
  1389	session finalization. It does not block the execution pipeline. Liveness
  1390	health checks include a behavioral drift indicator so that persistent cross-run
  1391	drift is surfaced as a degraded liveness signal, enabling monitoring systems
  1392	to detect AI behavioral instability as a first-class service health dimension.
  1393	
  1394	5.11 ORIGINAL EMOTIONAL COGNITION ARCHITECTURE (PROVISIONAL BASIS)
  1395	
  1396	5.11.1 Overview
  1397	
  1398	The following components were described in the original provisional application
  1399	#63/804,085 (filed May 12, 2025) and constitute the foundational architecture
  1400	from which the current system evolved. Claims directed to these components are
  1401	entitled to the May 2025 priority date.
  1402	
  1403	5.11.2 Recursive Phase Processing Model
  1404	
  1405	The original provisional described a recursive multi-phase processing model
  1406	in which user input is processed through successive analytical stages, each
  1407	stage producing output that is available as context for subsequent stages. The
  1408	recursive structure enables each stage to refine, challenge, or augment the
  1409	outputs of prior stages, producing outputs of increasing analytical depth and
  1410	tonal precision.
  1411	
  1412	5.11.3 Phase-Family Classification Taxonomy
  1413	
  1414	The original provisional described a phase-family classification system that
  1415	assigns each processing phase to one of several families based on the type of
  1416	analytical work the phase performs. The family classification gates phase
  1417	eligibility (not all phases are appropriate for all input types), enables
  1418	contamination detection when a phase produces output characteristic of a
  1419	different family, and determines which phases may be skipped for efficiency
  1420	without compromising output integrity.
  1421	
  1422	5.11.4 Symbolic and Tonal Analysis Layers
  1423	
  1424	The original provisional described processing layers performing symbolic
  1425	interpretation and tonal analysis of user input, extracting emotional register,
  1426	symbolic resonance, and cultural/contextual meaning beyond the literal content
  1427	of the input. These layers provide the foundation for outputs that match the
  1428	user's emotional and tonal context, not only the informational content.
  1429	
  1430	5.11.5 Constraint-Based Output Selection
  1431	
  1432	The original provisional described a constraint-based output selection mechanism
  1433	in which the system identifies dominant constraints from the user's input and
  1434	uses those constraints to select among competing analytical conclusions or output
  1435	options. The dominant constraint selection prioritizes constraints based on
  1436	their relative impact, non-recoverability, and time sensitivity.
  1437	
  1438	5.11.6 Iterative Resonance Refinement
  1439	
  1440	The original provisional described an iterative refinement process called
  1441	resonance convergence, in which successive processing phases evaluate whether
  1442	the current output achieves the target degree of tonal and symbolic resonance
  1443	with the user's input. When resonance is insufficient, additional refinement
  1444	phases are injected into the execution sequence. When resonance is achieved,
  1445	the execution sequence terminates and the output is finalized.
  1446	
  1447	5.11.7 Audit Logging and Session Telemetry
  1448	
  1449	The original provisional described a comprehensive audit logging system that
  1450	records all significant events during session execution, including phase
  1451	completions, route adaptations, constraint selections, terminal state transitions,
  1452	and anomaly detections. The audit log supports retrospective review of the
  1453	reasoning process and compliance verification.
  1454	
  1455	
  1456	
  1457	
  1458	================================================================================
  1459	SECTION 6: CLAIMS
  1460	================================================================================
  1461	
  1462	NOTE TO ATTORNEY: Each of the six principal inventions (Execution Governor,
  1463	IDM Gate, ADES Containment, Hash-Chain Integrity, Deterministic Cognition
  1464	Pipeline, and Decision Certificate Generation) is covered by both an independent
  1465	SYSTEM claim and an independent METHOD claim, each with dependent claims adding
  1466	specificity. Route Family Registry and the original provisional architecture
  1467	(Category A — May 2025 priority) each have both system and method coverage.
  1468	Combined system and method claims appear at Claims 43–50. Total: 50 claims.
  1469	
  1470	─────────────────────────────────────────────────────────────────────────────
  1471	EXECUTION GOVERNOR — SYSTEM CLAIM (Claim 1) + METHOD CLAIM (Claim 4)
  1472	─────────────────────────────────────────────────────────────────────────────
  1473	
  1474	CLAIM 1. [SYSTEM] A computer-implemented system for governing artificial
  1475	intelligence decision analysis sessions, the system comprising: a processor;
  1476	and a non-transitory computer-readable medium storing instructions that when
  1477	executed by the processor implement an execution governor configured to: receive
  1478	a user input text string; compute, independently, a first score based on a word
  1479	count of the user input text string, a second score based on a count of
  1480	constraint-indicating tokens in the user input text string, a third score based
  1481	on a count of named entity indicators in the user input text string, a fourth
  1482	score based on a count of ambiguity-indicating patterns in the user input text
  1483	string, and a fifth score based on a domain risk classification of the user input
  1484	text string; compute a weighted composite score by applying configurable
  1485	respective weights to each of the first through fifth scores and summing the
  1486	weighted products; assign one of a first tier, a second tier, and a third tier
  1487	to the session based on the weighted composite score and configurable tier
  1488	assignment thresholds; assign an execution budget to the session based on the
  1489	assigned tier, the execution budget specifying a maximum number of large language
  1490	model calls and a maximum execution time; and assign a synthesis policy to the
  1491	session based on the assigned tier, the synthesis policy specifying a maximum
  1492	number of synthesis attempts and an uncertainty fallback behavior.
  1493	
  1494	CLAIM 2. The system of claim 1, wherein the execution governor is further
  1495	configured to apply a first hard override that forces the third tier, and to
  1496	apply a second hard override that forces the first tier, each hard override
  1497	superseding the weighted composite score computation.
  1498	
  1499	CLAIM 3. The system of claim 1, wherein the execution governor is further
  1500	configured to: monitor a sufficiency score of the session during execution of
  1501	one or more large language model calls; and escalate the session from the first
  1502	tier to the second tier when the sufficiency score falls below a first threshold,
  1503	and from the second tier to the third tier when the sufficiency score falls below
  1504	a second threshold.
  1505	
  1506	CLAIM 4. [METHOD] A computer-implemented method for governing an artificial
  1507	intelligence decision analysis session, the method comprising: receiving a user
  1508	input text string at a computing system; independently computing five
  1509	dimension scores for the user input text string, the five dimension scores
  1510	comprising a word-count score, a constraint-count score, an entity-count score,
  1511	an ambiguity score, and a domain-risk score; computing a weighted composite score
  1512	by applying a respective configurable weight to each of the five dimension scores
  1513	and summing the weighted products; assigning one of a plurality of execution
  1514	tiers to the session based on the weighted composite score; assigning an execution
  1515	budget to the session based on the assigned tier, the execution budget specifying
  1516	a maximum number of large language model calls; assigning a synthesis policy
  1517	based on the assigned tier, the synthesis policy specifying a maximum number of
  1518	synthesis attempts; and enforcing phase skip decisions during session execution
  1519	by blocking execution of any processing phase whose required signal patterns are
  1520	absent from the user input text string and which is not designated as a required
  1521	phase.
  1522	
  1523	CLAIM 5. The method of claim 4, further comprising: evaluating whether the
  1524	user input text string matches a simple factual query pattern and has a word
  1525	count not exceeding a threshold; and when both conditions are met, assigning the
  1526	lowest execution tier regardless of the weighted composite score.
  1527	
  1528	CLAIM 6. The method of claim 4, further comprising: authorizing each dynamic
  1529	route adaptation during session execution by computing a projected phase count
  1530	after the adaptation and rejecting the adaptation when the projected phase count
  1531	exceeds the maximum number of large language model calls in the assigned execution
  1532	budget.
  1533	
  1534	─────────────────────────────────────────────────────────────────────────────
  1535	INEVITABLE DECISION MODE GATE — SYSTEM CLAIM (Claim 7) + METHOD CLAIM (Claim 10)
  1536	─────────────────────────────────────────────────────────────────────────────
  1537	
  1538	CLAIM 7. [SYSTEM] A computer-implemented system for routing artificial
  1539	intelligence decision analysis sessions, the system comprising: a processor;
  1540	and a non-transitory computer-readable medium storing instructions that when
  1541	executed by the processor implement an inevitable decision mode gate configured
  1542	to: classify a user input text string as a decision-type input or a non-decision-
  1543	type input; for decision-type inputs, submit the user input text string to a
  1544	large language model with a structured evaluation prompt requiring return of a
  1545	structured data object containing boolean values for four evaluation criteria;
  1546	extract the boolean values from the returned structured data object; determine
  1547	that the decision is inevitable when all four boolean values are true; and
  1548	responsive to an inevitability determination, inject a compressed phase execution
  1549	route having fewer phases than a standard execution route and activate a set of
  1550	behavioral exemptions that modify behavior of one or more dependent processing
  1551	subsystems for the session.
  1552	
  1553	CLAIM 8. The system of claim 7, wherein the four evaluation criteria comprise:
  1554	a first criterion evaluating whether a dominant constraint is identifiable in
  1555	the user input text string; a second criterion evaluating whether violating the
  1556	dominant constraint produces a non-recoverable downside; a third criterion
  1557	evaluating whether an active time constraint or deadline is present in the user
  1558	input text string; and a fourth criterion evaluating whether no competing factor
  1559	exists that could outrank the dominant constraint.
  1560	
  1561	CLAIM 9. The system of claim 7, wherein the inevitable decision mode gate is
  1562	further configured to validate the compressed phase execution route before
  1563	injecting it by: verifying that the compressed phase execution route does not
  1564	include any processing phase whose phase family is in a set of forbidden phase
  1565	families; verifying that the compressed phase execution route does not include
  1566	more phases than a configurable maximum; and aborting the injection and
  1567	preserving the standard execution route when either verification fails.
  1568	
  1569	CLAIM 10. [METHOD] A computer-implemented method for routing artificial
  1570	intelligence decision analysis sessions, the method comprising: receiving a
  1571	user input text string at a computing system; classifying the user input text
  1572	string as a decision-type input; evaluating four structural criteria to determine
  1573	whether the decision outcome is structurally inevitable, the four criteria
  1574	comprising: dominance of an identifiable constraint, presence of non-recoverable
  1575	downside risk, existence of a time constraint or deadline, and absence of a
  1576	competing factor of comparable severity; when all four criteria are satisfied,
  1577	replacing a first phase execution route having a first number of phases with a
  1578	second phase execution route having a second number of phases not exceeding a
  1579	maximum, the second phase execution route being restricted to processing phases
  1580	belonging to a set of allowed phase families; and applying a set of behavioral
  1581	exemptions for the session comprising at least: bypassing a confidence cap rule,
  1582	reducing a minimum required constraint candidate count, and skipping phase-zero
  1583	goal validation.
  1584	
  1585	CLAIM 11. The method of claim 10, wherein applying the set of behavioral
  1586	exemptions further comprises: when a final output confidence level is below a
  1587	threshold, generating a terminal state code indicating an invalid confidence for
  1588	an inevitable decision rather than a terminal state code indicating insufficient
  1589	confidence, thereby distinguishing a system failure from analytical uncertainty.
  1590	
  1591	CLAIM 12. The method of claim 10, wherein applying the set of behavioral
  1592	exemptions further comprises: downgrading blocking validator recompute exhaustion
  1593	from a hard session failure to a logged warning, permitting the session to proceed
  1594	to terminal convergence when validators cannot converge within a maximum attempt
  1595	count.
  1596	
  1597	─────────────────────────────────────────────────────────────────────────────
  1598	ADES NON-BYPASSABLE OUTPUT ENFORCEMENT LAYER — SYSTEM CLAIM (Claim 13) +
  1599	METHOD CLAIM (Claim 16)
  1600	─────────────────────────────────────────────────────────────────────────────
  1601	
  1602	CLAIM 13. [SYSTEM] A computer-implemented system for enforcing output integrity
  1603	in an artificial intelligence processing pipeline, the system comprising: a
  1604	processor; and a non-transitory computer-readable medium storing instructions
  1605	that when executed by the processor implement a non-bypassable output
  1606	enforcement layer configured as a deterministic control gate through which
  1607	every candidate output artifact produced by the processing pipeline must pass
  1608	before becoming externally observable, the non-bypassable output enforcement
  1609	layer being non-bypassable by any execution path of the system and being
  1610	configured to: maintain a plurality of artifact class designations comprising
  1611	at least one deliverable class designation and at least one non-deliverable
  1612	class designation; and apply, to each said candidate output artifact, a fixed
  1613	precedence comprising (i) a categorical artifact-class block that, as a first
  1614	stage, determines whether the candidate output artifact carries a deliverable
  1615	class designation or a non-deliverable class designation and categorically
  1616	blocks delivery of any candidate output artifact carrying a non-deliverable
  1617	class designation without performing text pattern analysis on the blocked
  1618	artifact, and (ii) a diagnostic pattern scan that, as a second stage reached
  1619	only after the candidate output artifact has been approved by the categorical
  1620	artifact-class block, scans the text content of the candidate output artifact
  1621	against a set of internal diagnostic patterns and blocks delivery of any
  1622	candidate output artifact whose text content matches any pattern in the set of
  1623	internal diagnostic patterns.
  1624	
  1625	CLAIM 14. The system of claim 13, wherein the non-bypassable output enforcement
  1626	layer is further configured to: evaluate a decision space data structure for
  1627	structural contradictions including at least an overlap between an available
  1628	actions set and a prohibited actions set, and a closed forced-choice condition
  1629	in which all available actions are also prohibited; and when a repairable
  1630	contradiction is detected, generate a repaired decision space data structure
  1631	by removing from the available actions set each action that also appears in
  1632	the prohibited actions set.
  1633	
  1634	CLAIM 15. The system of claim 13, wherein the non-bypassable output enforcement
  1635	layer is further configured to: when no candidate output artifact can be
  1636	approved for delivery, generate a withhold artifact carrying a deliverable
  1637	class designation, the withhold artifact containing a fixed plain-language
  1638	statement; and constrain an internal reason for generating the withhold
  1639	artifact to values from a predefined enumerated set, preventing user-supplied
  1640	data from appearing in the internal reason field.
  1641	
  1642	CLAIM 16. [METHOD] A computer-implemented method for enforcing output integrity
  1643	in an artificial intelligence processing pipeline, the method comprising:
  1644	applying a non-bypassable output enforcement layer to every candidate output
  1645	artifact produced by the processing pipeline before the candidate output
  1646	artifact becomes externally observable, the non-bypassable output enforcement
  1647	layer being non-bypassable by any execution path of the processing pipeline
  1648	and applying a fixed precedence comprising, as a first stage, a categorical
  1649	artifact-class block that assigns each candidate output artifact produced by
  1650	the processing pipeline to one of a plurality of artifact classes, each
  1651	artifact class designated as either deliverable or non-deliverable, and rejects
  1652	any candidate output artifact whose artifact class is designated non-deliverable
  1653	without analyzing the text content of the rejected artifact, and, as a second
  1654	stage reached only after the candidate output artifact has been approved by
  1655	the categorical artifact-class block, a diagnostic pattern scan that matches
  1656	the text content of the candidate output artifact against a plurality of
  1657	diagnostic text patterns representing internal processing state strings and
  1658	rejects any candidate output artifact whose text content matches any of the
  1659	diagnostic text patterns; and selecting as the session output a first candidate
  1660	output artifact that is not rejected by the categorical artifact-class block
  1661	and is not rejected by the diagnostic pattern scan.
  1662	
  1663	CLAIM 17. The method of claim 16, further comprising: maintaining a plurality
  1664	of internal containment states representing the health of a decision space data
  1665	structure, the plurality of internal containment states being runtime-only states
  1666	not transmitted to any user-facing output; and transitioning between internal
  1667	containment states based on results of a decision space contradiction scan.
  1668	
  1669	CLAIM 18. The method of claim 16, further comprising: applying a source
  1670	hierarchy ordering when selecting among a plurality of approved candidate output
  1671	artifacts, the source hierarchy preferring a validated synthesis artifact over
  1672	a fallback synthesis artifact, and the fallback synthesis artifact over a withhold
  1673	artifact.
  1674	
  1675	─────────────────────────────────────────────────────────────────────────────
  1676	HASH-CHAIN STEP INTEGRITY — SYSTEM CLAIM (Claim 19) + METHOD CLAIM (Claim 22)
  1677	─────────────────────────────────────────────────────────────────────────────
  1678	
  1679	CLAIM 19. [SYSTEM] A computer-implemented system for generating a cryptographic
  1680	proof of process for an artificial intelligence reasoning session, the system
  1681	comprising: a processor; and a non-transitory computer-readable medium storing
  1682	instructions that when executed by the processor implement a hash chain module
  1683	configured to: generate a genesis hash by applying a cryptographic hash function
  1684	to a value derived from a session identifier; for each processing phase in an
  1685	ordered sequence of processing phases executed in the session, compute a phase
  1686	hash by applying the cryptographic hash function to a combination comprising a
  1687	previous phase hash, a phase identifier, a hash of structured phase input data,
  1688	a hash of structured phase output data, a protocol version identifier, an
  1689	execution version identifier, and a timestamp, using the genesis hash as the
  1690	previous phase hash for the first processing phase; store the ordered sequence
  1691	of phase hashes as a proof chain for the session; and store the final phase hash
  1692	as a root hash for the session.
  1693	
  1694	CLAIM 20. The system of claim 19, wherein the hash chain module is further
  1695	configured to verify the proof chain by: receiving a stored proof chain, a
  1696	stored root hash, and step metadata for each processing phase; recomputing each
  1697	phase hash from the step metadata; comparing each recomputed phase hash against
  1698	the corresponding stored phase hash; and reporting a verification failure
  1699	identifying a step index and a phase identifier of any mismatch.
  1700	
  1701	CLAIM 21. The system of claim 19, wherein the hash chain module is further
  1702	configured to compute the hash of structured phase input data and the hash of
  1703	structured phase output data by: recursively sorting all object keys
  1704	alphabetically at all nesting levels of each data structure; serializing the
  1705	sorted data structure to a canonical string; and applying the cryptographic
  1706	hash function to the canonical string.
  1707	
  1708	CLAIM 22. [METHOD] A computer-implemented method for generating a cryptographic
  1709	proof of process for an artificial intelligence reasoning session, the method
  1710	comprising: generating a genesis hash for the session by applying a cryptographic
  1711	hash function to a value derived from a session identifier; for each processing
  1712	phase in an ordered sequence: computing a structured input hash by applying the
  1713	cryptographic hash function to a canonical serialization of the processing phase's
  1714	structured input data; computing a structured output hash by applying the
  1715	cryptographic hash function to a canonical serialization of the processing phase's
  1716	structured output data; computing a phase hash by applying the cryptographic hash
  1717	function to a combination of a previous phase hash value, the phase identifier,
  1718	the structured input hash, the structured output hash, a protocol version
  1719	identifier, an execution version identifier, and a timestamp; and using the
  1720	computed phase hash as the previous phase hash value for the next processing
  1721	phase; and storing the sequence of phase hashes as a verifiable proof chain with
  1722	the final phase hash as the root hash.
  1723	
  1724	CLAIM 23. The method of claim 22, wherein computing the canonical serialization
  1725	comprises recursively sorting all object keys alphabetically at all nesting
  1726	levels before serialization, such that the canonical serialization is invariant
  1727	to key ordering but sensitive to key identity and value changes.
  1728	
  1729	CLAIM 24. The method of claim 22, wherein the combination further includes an
  1730	artificial intelligence provider identifier identifying the large language model
  1731	provider that processed the processing phase, such that proof chains produced
  1732	by different providers for otherwise identical inputs produce distinct phase
  1733	hashes.
  1734	
  1735	─────────────────────────────────────────────────────────────────────────────
  1736	DETERMINISTIC COGNITION PIPELINE — SYSTEM CLAIM (Claim 25) + METHOD CLAIM (Claim 28)
  1737	─────────────────────────────────────────────────────────────────────────────
  1738	
  1739	CLAIM 25. [SYSTEM] A computer-implemented system for generating certified
  1740	analytical outputs from an artificial intelligence reasoning pipeline, the
  1741	system comprising: a processor; and a non-transitory computer-readable medium
  1742	storing instructions that when executed by the processor implement a
  1743	deterministic cognition pipeline configured to: extract a structured problem
  1744	model from a user input text string by submitting the user input text string to
  1745	a large language model and parsing a structured data object from the response,
  1746	the structured problem model comprising entities, goals, constraints, known
  1747	facts, unknowns, assumptions, causal links, decision axes, and failure modes;
  1748	generate a plurality of competing hypotheses from the structured problem model,
  1749	requiring at least two hypotheses and treating generation of fewer than two
  1750	hypotheses as a pipeline error; score each hypothesis on a plurality of scoring
  1751	dimensions to produce a composite score for each hypothesis; subject each
  1752	hypothesis to an adversarial test; select a hypothesis or meta-conclusion based
  1753	on the composite scores, adversarial test results, and a score gap threshold; and
  1754	assign an output status of certified or degraded based on the selection result
  1755	and adversarial test verdicts.
  1756	
  1757	CLAIM 26. The system of claim 25, wherein the plurality of scoring dimensions
  1758	comprises: an evidence support dimension applied at a first weight; an assumption
  1759	fragility dimension applied at a second weight with its score inverted such that
  1760	higher fragility reduces the composite score; an explanatory power dimension
  1761	applied at a third weight; and a constraint fit dimension applied at a fourth
  1762	weight; and wherein the composite score is the sum of the weighted dimension
  1763	scores.
  1764	
  1765	CLAIM 27. The system of claim 25, wherein the deterministic cognition pipeline
  1766	is further configured to: record a completion indicator in a step log upon
  1767	completion of each step in a canonical step sequence; after completion of all
  1768	steps, validate that the step log reflects the canonical step sequence in order;
  1769	and mark the session as invalid with a descriptive failure reason when the step
  1770	log does not reflect the canonical sequence.
  1771	
  1772	CLAIM 28. [METHOD] A computer-implemented method for generating a certified
  1773	analytical output from an artificial intelligence reasoning pipeline, the method
  1774	comprising: extracting a structured problem model from a user input text string
  1775	by submitting the user input text string to a large language model with a
  1776	structured extraction prompt and parsing the response; generating at least two
  1777	competing hypotheses from the structured problem model, each hypothesis
  1778	comprising a summary, assumptions, supporting evidence, and disconfirming
  1779	conditions; scoring each hypothesis on at least four dimensions to produce a
  1780	composite score; submitting each hypothesis to an adversarial test evaluating
  1781	whether the hypothesis contradicts established facts, relies on unsupported
  1782	assumptions, is inferior to an available alternative explanation, or fails under
  1783	a plausible real-world scenario; selecting among the hypotheses by sorting non-
  1784	failed hypotheses by composite score and applying a score gap threshold to
  1785	determine whether a single hypothesis or a meta-conclusion is warranted;
  1786	computing a trust state for the selected hypothesis from the group consisting of
  1787	trusted, tentative, and untrusted; and assigning an output status of certified
  1788	when all selection and adversarial criteria are met, or degraded otherwise.
  1789	
  1790	CLAIM 29. The method of claim 28, wherein selecting among the hypotheses
  1791	comprises: when two or more hypotheses pass adversarial testing, computing a
  1792	score gap between the top-scoring and second-scoring hypotheses; when the score
  1793	gap is less than a threshold gap value, selecting a meta-conclusion output mode
  1794	indicating that evidence is insufficient to select a single hypothesis; and when
  1795	the score gap equals or exceeds the threshold gap value, selecting the top-
  1796	scoring hypothesis.
  1797	
  1798	CLAIM 30. The method of claim 28, wherein computing the trust state comprises:
  1799	identifying degradation reasons from the set consisting of forced multi-outcome
  1800	result, absence of selected hypothesis, adversarial verdict of failed or partial,
  1801	low confidence level, and high assumption fragility score; and assigning trust
  1802	level trusted when no degradation reasons are identified and fragility is below a
  1803	first threshold, tentative when one or fewer degradation reasons and fragility is
  1804	below a second threshold, and untrusted otherwise.
  1805	
  1806	─────────────────────────────────────────────────────────────────────────────
  1807	DECISION CERTIFICATE GENERATION — SYSTEM CLAIM (Claim 31) + METHOD CLAIM (Claim 34)
  1808	─────────────────────────────────────────────────────────────────────────────
  1809	
  1810	CLAIM 31. [SYSTEM] A computer-implemented system for generating a tamper-evident
  1811	decision certificate for an artificial intelligence decision analysis session,
  1812	the system comprising: a processor; and a non-transitory computer-readable medium
  1813	storing instructions that when executed by the processor implement a certificate
  1814	generator configured to: verify that the session's terminal state equals a
  1815	predetermined valid decision state; verify that all validators in a set of
  1816	blocking validators have produced passing results for the session; compute a
  1817	certificate hash through a plurality of sequential cryptographic hash function
  1818	applications, each application incorporating at least the output of the prior
  1819	application and additional session data comprising session identity, user input
  1820	hash, constraint selection tournament data, validated decision output fields,
  1821	synthesis output, per-validator results, and a timestamp chain; and store the
  1822	certificate hash with a certificate record associated with the session, the
  1823	certificate record constituting a tamper-evident proof binding the session's
  1824	inputs, reasoning process, and outputs.
  1825	
  1826	CLAIM 32. The system of claim 31, wherein the certificate generator is further
  1827	configured to: before computing the certificate hash, determine whether a
  1828	certificate record already exists for the session identifier; and when a prior
  1829	certificate record exists, return the prior certificate record without
  1830	recomputation, implementing an idempotency guarantee.
  1831	
  1832	CLAIM 33. The system of claim 31, wherein the constraint selection tournament
  1833	data comprises for each constraint candidate: a constraint description, a
  1834	constraint category, and a constraint source; and for each elimination in a
  1835	tournament conducted among the constraint candidates: a round number, an
  1836	eliminated constraint, a surviving constraint, and a reason for the elimination.
  1837	
  1838	CLAIM 34. [METHOD] A computer-implemented method for generating a tamper-evident
  1839	decision certificate for an artificial intelligence decision analysis session,
  1840	the method comprising: verifying that the session's terminal state equals a
  1841	valid decision state; verifying that each validator in a set of blocking
  1842	validators has produced a passing result for the session; computing a first
  1843	intermediate hash by applying a cryptographic hash function to a combination of
  1844	a session identifier, a hash of the session's user input text, and a serialized
  1845	constraint selection snapshot comprising constraint candidates, elimination
  1846	tournament records, a dominant constraint, and a cross-validation result;
  1847	computing a second intermediate hash by applying the cryptographic hash function
  1848	to a combination of the first intermediate hash and serialized validated output
  1849	fields comprising at least a decision field and a reversal condition field;
  1850	computing a third intermediate hash by applying the cryptographic hash function
  1851	to a combination of the second intermediate hash and a hash of a synthesis output
  1852	text; computing a fourth intermediate hash by applying the cryptographic hash
  1853	function to a combination of the third intermediate hash and serialized per-
  1854	validator results; computing a final certificate hash by applying the
  1855	cryptographic hash function to a combination of the fourth intermediate hash and
  1856	a serialized timestamp chain recording at least a session creation time and a
  1857	certificate generation time; and storing the final certificate hash with the
  1858	session's certificate record.
  1859	
  1860	CLAIM 35. The method of claim 34, wherein verifying that each validator in the
  1861	set of blocking validators has produced a passing result comprises: for each
  1862	blocking validator, retrieving a stored validation result for the validator
  1863	identifier; and returning a skip result identifying a blocking-validator-failed
  1864	skip code when any blocking validator result is not a passing result, the skip
  1865	code being a value from a predefined set of categorical skip codes.
  1866	
  1867	CLAIM 36. The method of claim 34, further comprising: returning a skip result
  1868	identifying a categorical skip code when any pre-condition for certificate
  1869	generation is not satisfied, the categorical skip codes comprising at least:
  1870	session-not-found, no-decision-state, wrong-terminal-state, no-validation-results,
  1871	and blocking-validator-failed; the categorical skip codes providing machine-
  1872	parseable non-generation reasons without exposing internal state details to
  1873	external callers.
  1874	
  1875	─────────────────────────────────────────────────────────────────────────────
  1876	ROUTE FAMILY REGISTRY — SYSTEM CLAIM (Claim 37) + METHOD CLAIM (Claim 40)
  1877	─────────────────────────────────────────────────────────────────────────────
  1878	
  1879	CLAIM 37. [SYSTEM] A computer-implemented system for governing execution routes
  1880	in an artificial intelligence processing pipeline, the system comprising: a
  1881	processor; and a non-transitory computer-readable medium storing instructions
  1882	that when executed by the processor implement a route family registry configured
  1883	to: assign each session to one of a plurality of route families before
  1884	construction of a phase execution sequence for the session, the assignment being
  1885	immutable for the session lifetime; for each route family, store a definition
  1886	comprising a set of allowed phase categories, a set of hard-excluded phase
  1887	categories, a required output contract, a fallback policy, and a contamination
  1888	severity rating; enforce that only processing phases belonging to the allowed
  1889	phase categories of the session's assigned route family may execute; and record
  1890	a contamination event when a processing phase produces output characteristic of
  1891	a phase category not in the allowed phase categories, the contamination event
  1892	including the contamination severity rating from the session's route family
  1893	definition.
  1894	
  1895	CLAIM 38. The system of claim 37, wherein the plurality of route families
  1896	comprises at least a first route family for symbolic and creative analysis having
  1897	a first contamination severity, a second route family for decision and ethics
  1898	analysis having a second contamination severity higher than the first, and a
  1899	fallback route family for advisory guidance assigned when no other route family
  1900	achieves a confidence threshold, the fallback route family never being the first
  1901	route family.
  1902	
  1903	CLAIM 39. The system of claim 37, wherein the route family registry is further
  1904	configured to assign the fallback route family when a confidence score for each
  1905	of the non-fallback route families fails to reach a confidence threshold, and
  1906	wherein the fallback route family is a personal advisory and reflective guidance
  1907	family and is never a symbolic creative platform family.
  1908	
  1909	CLAIM 40. [METHOD] A computer-implemented method for governing execution routes
  1910	in an artificial intelligence processing pipeline, the method comprising:
  1911	evaluating a plurality of route family signal pattern sets against a user input
  1912	text string to compute a confidence score for each of a plurality of route
  1913	families; assigning the session to the route family having the highest confidence
  1914	score that exceeds a confidence threshold, and assigning a fallback route family
  1915	when no route family exceeds the confidence threshold; storing the route family
  1916	assignment as immutable for the session lifetime; for each processing phase
  1917	scheduled to execute in the session, verifying that the phase's category belongs
  1918	to the set of allowed phase categories for the assigned route family; and when a
  1919	processing phase produces output characteristic of a category not in the allowed
  1920	phase categories, recording a contamination event identifying the route family,
  1921	the phase, the detected category, and the contamination severity.
  1922	
  1923	CLAIM 41. The method of claim 40, wherein the fallback route family is a
  1924	personal advisory and reflective guidance family and is never a route family
  1925	associated with symbolic, emotional, or creative content analysis.
  1926	
  1927	CLAIM 42. The method of claim 40, further comprising blocking execution of any
  1928	processing phase whose category belongs to the set of hard-excluded phase
  1929	categories for the session's assigned route family, regardless of other routing
  1930	criteria or governor decisions.
  1931	
  1932	─────────────────────────────────────────────────────────────────────────────
  1933	ORIGINAL PROVISIONAL ARCHITECTURE — SYSTEM CLAIM (Claim 43) + METHOD CLAIM (Claim 46)
  1934	(Category A — May 12, 2025 Priority Date)
  1935	─────────────────────────────────────────────────────────────────────────────
  1936	
  1937	CLAIM 43. [SYSTEM] A computer-implemented system for generating symbolically
  1938	resonant analytical outputs, the system comprising: a processor; and a non-
  1939	transitory computer-readable medium storing instructions that when executed by
  1940	the processor implement a multi-phase recursive processing engine configured to:
  1941	process a user input text string through an ordered sequence of analytical phases,
  1942	each phase receiving the user input text string and outputs of prior phases;
  1943	assign each analytical phase to one of a plurality of phase families based on the
  1944	type of analytical processing performed; identify at least one dominant constraint
  1945	from the user input text string based on the constraint's degree of non-
  1946	recoverability, time sensitivity, and absence of a competing constraint of
  1947	comparable severity; and select a final output based on the identified dominant
  1948	constraint.
  1949	
  1950	CLAIM 44. The system of claim 43, wherein the multi-phase recursive processing
  1951	engine is further configured to: evaluate a degree of resonance between a current
  1952	candidate output and the user input text string after one or more phases complete;
  1953	inject additional refinement phases when the degree of resonance falls below a
  1954	threshold; and terminate the phase sequence when the degree of resonance meets
  1955	or exceeds the threshold.
  1956	
  1957	CLAIM 45. The system of claim 43, wherein the plurality of phase families
  1958	comprises at least: a decision family for phases performing constraint analysis
  1959	and outcome selection; a symbolic interpretation family for phases performing
  1960	symbolic and emotional register analysis; a literal observation family for phases
  1961	performing objective factual extraction; a media analysis family for phases
  1962	performing content object analysis; and a packaging family for phases performing
  1963	output formatting.
  1964	
  1965	CLAIM 46. [METHOD] A computer-implemented method for generating symbolically
  1966	resonant analytical outputs, the method comprising: receiving a user input text
  1967	string at a computing system; processing the user input text string through an
  1968	ordered sequence of analytical phases, each phase producing a phase output
  1969	available as context for subsequent phases; assigning each analytical phase to
  1970	one of a plurality of phase families that gates phase eligibility and enables
  1971	contamination detection; identifying at least one dominant constraint from the
  1972	user input text string; selecting a final output from among candidate outputs
  1973	based on the identified dominant constraint; and recording in an audit log for
  1974	each analytical phase at least a phase identifier, a phase family designation,
  1975	a timestamp, and a representation of the phase output.
  1976	
  1977	CLAIM 47. The method of claim 46, further comprising: extracting symbolic
  1978	registers and tonal characteristics from the user input text string using one
  1979	or more symbolic interpretation phases; and incorporating the extracted symbolic
  1980	registers and tonal characteristics into a phase context made available to
  1981	subsequent phases such that subsequent phases produce outputs consistent with
  1982	the user's tonal and symbolic intent.
  1983	
  1984	─────────────────────────────────────────────────────────────────────────────
  1985	COMBINED SYSTEM AND METHOD CLAIMS (Claims 48–50)
  1986	─────────────────────────────────────────────────────────────────────────────
  1987	
  1988	CLAIM 48. A computer-implemented system for governing and certifying artificial
  1989	intelligence decision analysis sessions, the system comprising: a processor;
  1990	and a non-transitory computer-readable medium storing instructions that when
  1991	executed by the processor implement: an execution governor configured to classify
  1992	a user input text string into one of a plurality of execution tiers based on a
  1993	weighted composite score comprising independently computed scores for at least
  1994	word count, constraint count, entity count, ambiguity, and domain risk, and to
  1995	assign an execution budget and synthesis policy to the session based on the
  1996	assigned tier; an inevitable decision mode gate configured to evaluate four
  1997	structural criteria and, when all are satisfied, replace a standard phase
  1998	execution route with a compressed route and activate behavioral exemptions; a
  1999	hash chain module configured to compute a chained cryptographic phase hash for
  2000	each processing phase linking the phase's inputs and outputs to all prior phase
  2001	outputs; a non-bypassable output enforcement layer configured as a deterministic
  2002	control gate non-bypassable by any execution path of the system and applying a
  2003	fixed precedence comprising, as a first stage, a categorical artifact-class
  2004	block of non-deliverable artifact classes performed without text pattern
  2005	analysis on blocked artifacts, followed, as a second stage reached only after
  2006	approval by the categorical artifact-class block, by a diagnostic text pattern
  2007	scan that detects diagnostic text pattern leaks in deliverable artifacts; and
  2008	a decision certificate generator configured to produce
  2009	a tamper-evident certificate hash through sequential cryptographic applications
  2010	over session identity, input hash, constraint tournament data, validated output
  2011	fields, synthesis output, validation results, and timestamp chain.
  2012	
  2013	CLAIM 49. A computer-implemented method for operating a multi-tier artificial
  2014	intelligence governance system, the method comprising: classifying a user input
  2015	text string into one of a plurality of execution tiers based on a weighted
  2016	composite score computed from at least five independently assessed signal
  2017	dimensions; assigning an execution budget specifying a maximum number of large
  2018	language model calls based on the assigned tier; for each processing phase in
  2019	an ordered sequence: extending a cryptographic proof chain by computing a phase
  2020	hash from a previous phase hash, the phase identifier, hashes of structured
  2021	phase inputs and outputs, and a protocol version; subjecting all output artifacts
  2022	to a non-bypassable output enforcement layer before permitting user delivery,
  2023	the non-bypassable output enforcement layer being non-bypassable by any
  2024	execution path and applying a fixed precedence in which a categorical
  2025	artifact-class block is applied first and a diagnostic text pattern scan is
  2026	applied second, the diagnostic text pattern scan being reached only after the
  2027	categorical artifact-class block has approved the candidate output artifact;
  2028	and generating a tamper-evident decision certificate when the session completes
  2029	with a valid terminal state and all blocking validators pass.
  2030	
  2031	CLAIM 50. A non-transitory computer-readable medium storing instructions that
  2032	when executed by a processor cause the processor to perform a method comprising:
  2033	assigning each session to one of a plurality of route families before phase
  2034	execution based on signal pattern confidence scoring, the assignment being
  2035	immutable; classifying user input complexity into execution tiers using a
  2036	weighted multi-dimensional scorer; evaluating pre-execution inevitability using
  2037	four structural criteria and, when all are satisfied, injecting a compressed
  2038	phase route and behavioral exemptions; executing an ordered phase sequence within
  2039	an assigned execution budget while extending a versioned cryptographic hash chain
  2040	at each phase; enforcing output delivery through a non-bypassable output
  2041	enforcement layer that is non-bypassable by any execution path and that applies
  2042	a fixed precedence in which a categorical artifact-class block is applied first
  2043	and a diagnostic pattern scan is applied second, the diagnostic pattern scan
  2044	being reached only after the categorical artifact-class block has approved the
  2045	candidate output artifact; running a deterministic cognition pipeline comprising
  2046	hypothesis generation, multi-dimensional scoring, adversarial testing, and score-
  2047	gap-enforced selection; and generating a tamper-evident certificate hash binding
  2048	session identity, input hash, constraint selection data, validated outputs, and
  2049	a timestamp chain when all generation preconditions are satisfied.
  2050	
  2051	================================================================================
  2052	SECTION 7: ABSTRACT
  2053	================================================================================
  2054	
  2055	A multi-layered artificial intelligence governance and decision analysis system
  2056	implements: a weighted multi-dimensional execution governor classifying user inputs
  2057	into tiers by length, constraint density, entity count, ambiguity signals, and
  2058	domain risk with per-tier phase budgets and synthesis policies; a pre-execution
  2059	inevitability gate that injects compressed execution routes and activates behavioral
  2060	exemptions when four structural criteria are satisfied; a non-bypassable output
  2061	enforcement layer applying a seven-class artifact taxonomy and diagnostic pattern
  2062	scan before delivery; a versioned cryptographic hash chain
  2063	linking each phase's structured inputs and outputs to all prior phase hashes for
  2064	retrospective integrity verification; a nine-step deterministic cognition pipeline
  2065	generating competing hypotheses, scoring on multiple dimensions, applying
  2066	adversarial testing, and producing certified output; a tamper-evident decision
  2067	certificate binding session identity, input hash, constraint tournament data,
  2068	validated fields, and synthesis output into a verifiable credential; and a locked
  2069	five-family route registry governing per-session phase category eligibility and
  2070	contamination severity.
  2071	
  2072	
  2073	================================================================================
  2074	SECTION 8: SEQUENCE OF CLAIMS SUMMARY (FOR ATTORNEY REFERENCE)
  2075	================================================================================
  2076	
  2077	EXECUTION GOVERNOR:
  2078	  Claims 1–3:  System claims (Claim 1 independent; Claims 2–3 dependent)
  2079	  Claims 4–6:  Method claims (Claim 4 independent; Claims 5–6 dependent)
  2080	  Coverage: weighted 5-dimension classifier, tier budgets, hard overrides,
  2081	  runtime escalation, phase skip authority, route adaptation authorization
  2082	
  2083	INEVITABLE DECISION MODE GATE (IDM Gate):
  2084	  Claims 7–9:  System claims (Claim 7 independent; Claims 8–9 dependent)
  2085	  Claims 10–12: Method claims (Claim 10 independent; Claims 11–12 dependent)
  2086	  Coverage: four-criteria inevitability evaluation, LLM-based criterion
  2087	  extraction, execution override injection, forbidden family validation,
  2088	  seven behavioral exemptions, invalid-confidence terminal state
  2089	
  2090	ADES NON-BYPASSABLE OUTPUT ENFORCEMENT LAYER:
  2091	  Claims 13–15: System claims (Claim 13 independent; Claims 14–15 dependent)
  2092	  Claims 16–18: Method claims (Claim 16 independent; Claims 17–18 dependent)
  2093	  Coverage: deterministic enforcement layer non-bypassable by any execution
  2094	  path, applying a fixed precedence (categorical artifact-class block first,
  2095	  diagnostic pattern scan second), artifact class taxonomy, categorical delivery
  2096	  gate, diagnostic leak detection, withhold path with enumerated reason codes,
  2097	  decision space contradiction scan and repair, source hierarchy selection
  2098	
  2099	HASH-CHAIN STEP INTEGRITY:
  2100	  Claims 19–21: System claims (Claim 19 independent; Claims 20–21 dependent)
  2101	  Claims 22–24: Method claims (Claim 22 independent; Claims 23–24 dependent)
  2102	  Coverage: genesis hash, versioned computation (V1–V4), canonical deep-sorted
  2103	  serialization, chain construction and verification, provider-aware hash,
  2104	  backward-compatible version-aware verification
  2105	
  2106	DETERMINISTIC COGNITION PIPELINE:
  2107	  Claims 25–27: System claims (Claim 25 independent; Claims 26–27 dependent)
  2108	  Claims 28–30: Method claims (Claim 28 independent; Claims 29–30 dependent)
  2109	  Coverage: structured problem model extraction, minimum-two hypothesis
  2110	  enforcement, four-dimension weighted scoring, adversarial testing, score-gap
  2111	  threshold deterministic selection, step order validation, trust state
  2112	
  2113	DECISION CERTIFICATE GENERATION:
  2114	  Claims 31–33: System claims (Claim 31 independent; Claims 32–33 dependent)
  2115	  Claims 34–36: Method claims (Claim 34 independent; Claims 35–36 dependent)
  2116	  Coverage: five-step sequential hash chain, blocking validator preconditions,
  2117	  constraint tournament embedding, idempotency guarantee, categorical skip codes
  2118	
  2119	ROUTE FAMILY REGISTRY:
  2120	  Claims 37–39: System claims (Claim 37 independent; Claims 38–39 dependent)
  2121	  Claims 40–42: Method claims (Claim 40 independent; Claims 41–42 dependent)
  2122	  Coverage: immutable family assignment, per-family phase category allowlist
  2123	  and hard exclusions, contamination severity, fallback never creative,
  2124	  confidence-threshold classification
  2125	
  2126	ORIGINAL PROVISIONAL ARCHITECTURE — Category A (May 2025 Priority Date):
  2127	  Claims 43–45: System claims (Claim 43 independent; Claims 44–45 dependent)
  2128	  Claims 46–47: Method claims (Claim 46 independent; Claim 47 dependent)
  2129	  Coverage: recursive phase processing, phase-family gating, symbolic/tonal
  2130	  analysis, constraint-based output selection, resonance convergence, audit log
  2131	
  2132	COMBINED CLAIMS:
  2133	  Claim 48:  Combined system claim (Execution Governor + IDM Gate + Hash-Chain
  2134	             + ADES Containment + Decision Certificate)
  2135	  Claim 49:  Combined method claim (multi-tier governance pipeline)
  2136	  Claim 50:  Computer-readable medium claim (full system end-to-end)
  2137	
  2138	
  2139	================================================================================
  2140	SECTION 9: ATTORNEY CHECKLIST AND FILING NOTES
  2141	================================================================================
  2142	
  2143	□ VERIFY PROVISIONAL COVERAGE: Confirm that Claims 43–47 are adequately
  2144	  supported by the original provisional #63/804,085. Where the provisional
  2145	  language is insufficiently specific, consider fallback to utility filing date
  2146	  for those claim elements.
  2147	
  2148	□ REVIEW CLAIM SCOPE: Claims 1–42 are drawn broadly to capture the inventive
  2149	  concepts added post-provisional (Category B). The attorney should review
  2150	  whether independent claims are drawn at the appropriate level of generality
  2151	  to avoid prior art while maximizing protection scope. Consider narrower
  2152	  dependent claims as fallback positions.
  2153	
  2154	□ BEHAVIORAL RESONANCE TRACKING COVERAGE: Section 5.10 and Aspect 9 describe
  2155	  the Cross-Run Pattern Engine, which tracks behavioral drift across sessions.
  2156	  This component is a Category B invention (utility filing date priority) and
  2157	  is referenced in the combined system Claim 48 and method Claim 49. The
  2158	  attorney should evaluate whether standalone system/method claim sets are
  2159	  warranted for this component given the strength of its technical
  2160	  differentiation from prior session-analytics art.
  2161	
  2162	□ CONTINUATION-IN-PART STRATEGY: Because this utility application adds
  2163	  substantial new matter beyond the provisional, the attorney may recommend
  2164	  filing as a CIP rather than a direct conversion. A CIP preserves the May
  2165	  2025 date for Category A subject matter while establishing a new priority
  2166	  date for Category B. Alternatively, a straight conversion can be filed if
  2167	  the attorney determines the provisional provides adequate written description
  2168	  support for the new components under 35 USC 112.
  2169	
  2170	□ 101 ELIGIBILITY: Software and AI method claims require showing that the
  2171	  claimed methods produce a concrete, technical result (here: cryptographic
  2172	  proof chains, certified decision outputs, tamper-evident certificates,
  2173	  execution tier enforcement). Alice/Mayo analysis is recommended. Prepare
  2174	  eligibility arguments emphasizing the concrete technical improvements over
  2175	  prior AI systems described in Section 2.
  2176	
  2177	□ FORMAL DRAWINGS: Commission at least eight formal patent drawings based on
  2178	  the figure descriptions in Section 4. Ensure each figure is referenced at
  2179	  least once in the detailed description.
  2180	
  2181	□ DECLARATION: Inventor declaration(s) required under 37 CFR 1.63/1.64.
  2182	  Attorney should confirm all named inventors and their contributions.
  2183	
  2184	□ FILING DEADLINE: MUST FILE BY MAY 12, 2026 to preserve the provisional
  2185	  priority date. This document is dated April 15, 2026 — 27 days remaining.
  2186	
  2187	□ MICRO ENTITY STATUS: Evaluate whether the applicant qualifies for micro
  2188	  entity filing fee reduction under 37 CFR 1.29.
  2189	
  2190	□ PROVISIONAL ACCURACY: The provisional was filed based on a 298-page
  2191	  "Urban Wolf Execution Protocol: RESONANCE" specification describing an
  2192	  emotional cognition architecture for apparel/creative AI output. The current
  2193	  system is an enterprise AI decision analysis platform. The attorney should
  2194	  confirm that the written description requirement of 35 USC 112(a) is
  2195	  satisfied for Category A claims by the provisional filing.
  2196	
  2197	□ SPECIFICATION COMPLETENESS: This specification covers the principal inventive
  2198	  components. The attorney may wish to expand the detailed description with
  2199	  additional implementation details from the source code for any claims where
  2200	  more specific disclosure would support a broader claim interpretation or
  2201	  provide a stronger written description basis.
  2202	
  2203	
  2204	================================================================================
  2205	END OF SPECIFICATION
  2206	================================================================================
  2207	Total Sections: 9
  2208	Total Claims Drafted: 50
  2209	Strong-Tier Inventions Covered: 9 (Execution Governor, IDM Gate, ADES
  2210	  Containment, Hash-Chain Integrity, Deterministic Cognition Pipeline, Decision
  2211	  Certificate Generation, Route Family Registry, Behavioral Resonance Tracking,
  2212	  Original Provisional Architecture)
  2213	Priority Date Structure: Category A (May 12, 2025) — Claims 43–47;
  2214	  Category B (Utility Filing Date) — Claims 1–42, 48–50
  2215	Recommended Filing Deadline: May 12, 2026
  2216	================================================================================
```

---

## 19 — `patent/scripts/check_vocabulary.sh`

**File:** `patent/scripts/check_vocabulary.sh`  
**Total lines:** 168

```
     1	#!/usr/bin/env bash
     2	#
     3	# Vocabulary drift guard for the patent specification.
     4	#
     5	# Scans every file under patent/specification/ for a configured list of
     6	# forbidden / superseded phrases and exits non-zero if any are found
     7	# outside an allow-listed file (e.g. legacy artifacts kept verbatim,
     8	# redline diffs that intentionally show the old text on `-` lines).
     9	#
    10	# Add new vocabulary upgrades by appending one line to FORBIDDEN_PHRASES
    11	# below. Keep entries lowercase; matching is case-insensitive.
    12	#
    13	# Run:  bash patent/scripts/check_vocabulary.sh
    14	# Override the scan root with: SPEC_DIR=path/to/spec bash patent/scripts/check_vocabulary.sh
    15	
    16	set -euo pipefail
    17	
    18	SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
    19	REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
    20	
    21	SPEC_DIR="${SPEC_DIR:-${REPO_ROOT}/patent/specification}"
    22	
    23	# -----------------------------------------------------------------------------
    24	# Forbidden phrases. Add a new line for each vocabulary upgrade.
    25	# Matching is case-insensitive, fixed-string (substring) by default.
    26	# -----------------------------------------------------------------------------
    27	FORBIDDEN_PHRASES=(
    28	  # task #1147 — superseded by "non-bypassable output enforcement layer"
    29	  "output containment system"
    30	  "output containment"
    31	)
    32	
    33	# -----------------------------------------------------------------------------
    34	# Required phrases. Each entry is "FILE:phrase" — the phrase (case-insensitive,
    35	# fixed-string substring match) MUST appear at least once anywhere in the
    36	# named file. Drift here is FATAL: dropping a required phrase means a locked
    37	# specification anchor was deleted in error. Paths are relative to the
    38	# repository root.
    39	#
    40	# Add new required phrases by appending one "FILE:phrase" line below.
    41	# -----------------------------------------------------------------------------
    42	REQUIRED_PHRASES=(
    43	  # task #1149 — patent anchor sentence for the truth integrity arbitration
    44	  # layer (locked Block H). This is the normative anchor: it asserts (a)
    45	  # that the arbitration layer is a mandatory, non-optional stage in the
    46	  # output pipeline, AND (b) that no output may be externally observable
    47	  # without passing through the layer. Both clauses are required: the lead
    48	  # clause names the mandatoriness invariant; the trailing clause names
    49	  # the externally-observable invariant. Removing either half from the
    50	  # canonical specification (.txt) or the navigation wrapper (.md)
    51	  # silently re-opens the source-ladder bypass that this task closed.
    52	  # Match is whitespace-normalized (case-insensitive) to tolerate 80-
    53	  # column wrapping in .txt.
    54	  "patent/specification/specification.txt:The truth integrity arbitration layer is executed as a mandatory, non-optional stage in the output pipeline, and no output may be externally observable without passing through said layer."
    55	  "patent/specification/specification.md:The truth integrity arbitration layer is executed as a mandatory, non-optional stage in the output pipeline, and no output may be externally observable without passing through said layer."
    56	)
    57	
    58	# -----------------------------------------------------------------------------
    59	# Allow-listed files (paths relative to the repository root). These files may
    60	# legitimately retain superseded vocabulary — for example, the legacy
    61	# specification.txt artifact frozen for historical reference, or redline diff
    62	# files whose deletion lines intentionally quote the old text.
    63	# -----------------------------------------------------------------------------
    64	ALLOWLIST=(
    65	  "patent/specification/specification.txt"
    66	  "patent/specification/claims-redline.diff"
    67	)
    68	
    69	# -----------------------------------------------------------------------------
    70	# Implementation
    71	# -----------------------------------------------------------------------------
    72	
    73	if [[ ! -d "${SPEC_DIR}" ]]; then
    74	  echo "check_vocabulary: spec directory not found: ${SPEC_DIR}" >&2
    75	  exit 2
    76	fi
    77	
    78	# Build a sorted, newline-delimited allowlist of absolute paths for fast lookup.
    79	ALLOWLIST_ABS=()
    80	for rel in "${ALLOWLIST[@]}"; do
    81	  ALLOWLIST_ABS+=("${REPO_ROOT}/${rel}")
    82	done
    83	
    84	is_allowlisted() {
    85	  local candidate="$1"
    86	  for allowed in "${ALLOWLIST_ABS[@]}"; do
    87	    if [[ "${candidate}" == "${allowed}" ]]; then
    88	      return 0
    89	    fi
    90	  done
    91	  return 1
    92	}
    93	
    94	# Collect candidate files: every regular file under SPEC_DIR.
    95	mapfile -d '' CANDIDATES < <(find "${SPEC_DIR}" -type f -print0)
    96	
    97	violations=0
    98	scanned=0
    99	skipped=0
   100	
   101	for file in "${CANDIDATES[@]}"; do
   102	  if is_allowlisted "${file}"; then
   103	    skipped=$((skipped + 1))
   104	    continue
   105	  fi
   106	  scanned=$((scanned + 1))
   107	  for phrase in "${FORBIDDEN_PHRASES[@]}"; do
   108	    # -i: case-insensitive, -F: fixed-string, -n: line numbers, -H: filename
   109	    if matches="$(grep -inFH -- "${phrase}" "${file}" || true)"; [[ -n "${matches}" ]]; then
   110	      violations=$((violations + 1))
   111	      echo "FAIL: forbidden phrase \"${phrase}\" found in ${file#${REPO_ROOT}/}:" >&2
   112	      while IFS= read -r line; do
   113	        echo "  ${line}" >&2
   114	      done <<< "${matches}"
   115	    fi
   116	  done
   117	done
   118	
   119	echo "check_vocabulary: scanned ${scanned} file(s), skipped ${skipped} allow-listed file(s) under ${SPEC_DIR#${REPO_ROOT}/}"
   120	
   121	# -----------------------------------------------------------------------------
   122	# Required-phrase enforcement. Each entry in REQUIRED_PHRASES is a
   123	# "FILE:phrase" tuple. The phrase must appear in the named file at least
   124	# once (case-insensitive, fixed-string substring match). A missing
   125	# required phrase is fatal regardless of forbidden-phrase status.
   126	# -----------------------------------------------------------------------------
   127	required_violations=0
   128	required_checked=0
   129	for entry in "${REQUIRED_PHRASES[@]}"; do
   130	  file_rel="${entry%%:*}"
   131	  phrase="${entry#*:}"
   132	  file_abs="${REPO_ROOT}/${file_rel}"
   133	  if [[ ! -f "${file_abs}" ]]; then
   134	    required_violations=$((required_violations + 1))
   135	    echo "FAIL: required-phrase target file not found: ${file_rel}" >&2
   136	    continue
   137	  fi
   138	  required_checked=$((required_checked + 1))
   139	  # Normalize whitespace so the match tolerates 80-column word-wrapping in
   140	  # the canonical specification: collapse all runs of whitespace (newlines
   141	  # included) to a single space, then do a case-insensitive fixed-string
   142	  # substring match against the equally-normalized phrase.
   143	  normalized_phrase="$(printf '%s' "${phrase}" | tr -s '[:space:]' ' ')"
   144	  if ! tr -s '[:space:]' ' ' < "${file_abs}" | grep -iFq -- "${normalized_phrase}"; then
   145	    required_violations=$((required_violations + 1))
   146	    echo "FAIL: required phrase missing from ${file_rel}:" >&2
   147	    echo "  expected (case-insensitive substring): \"${phrase}\"" >&2
   148	  fi
   149	done
   150	echo "check_vocabulary: verified ${required_checked} required-phrase target(s)"
   151	
   152	if [[ ${violations} -gt 0 ]]; then
   153	  echo "check_vocabulary: ${violations} forbidden-phrase violation(s) detected." >&2
   154	  echo "Either update the prose to use the current vocabulary, or — if the file is" >&2
   155	  echo "an intentional historical artifact — add it to ALLOWLIST in" >&2
   156	  echo "patent/scripts/check_vocabulary.sh." >&2
   157	  exit 1
   158	fi
   159	
   160	if [[ ${required_violations} -gt 0 ]]; then
   161	  echo "check_vocabulary: ${required_violations} required-phrase violation(s) detected." >&2
   162	  echo "A locked specification anchor is missing. Restore the phrase verbatim, or" >&2
   163	  echo "remove the corresponding REQUIRED_PHRASES entry only after the locked" >&2
   164	  echo "behavior it anchors has been formally retired (see the entry's comment)." >&2
   165	  exit 1
   166	fi
   167	
   168	echo "check_vocabulary: OK — no forbidden vocabulary detected and all required phrases present."
```
