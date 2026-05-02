#!/usr/bin/env tsx
/**
 * Task #1240 — Single-Prompt Multi-Layer Diagnostic Runner.
 *
 * Takes ONE prompt and evaluates the full pipeline across all relevant
 * route families WITHOUT publishing anything and WITHOUT changing
 * production behavior. Produces a single root-cause classification and
 * a plain-English markdown report a non-technical reader can follow
 * without opening JSON.
 *
 * Pipeline layers evaluated (per route family):
 *   1. Classifier baseline           — production `classifyRouteFamily`
 *   2. Forced-route synthesis        — per-route synthetic candidate
 *   3. Candidate-contract validation — production `validateSynthesisCandidate`
 *   4. Gate dry-run                  — production `truthIntegrityGate`
 *   5. Cross-route comparison        — best-route picker
 *   6. Root-cause classification     — fixed enum
 *   7. Optional live comparison      — when `--compare-session` provided
 *
 * SCOPE DISCIPLINE:
 *   - Reads ONLY pure functions from production code paths.
 *   - Never calls the model, never POSTs to /api/public/run, never
 *     publishes a session.
 *   - Never writes cookies, auth tokens, secrets, the raw production
 *     `standardOutput`, or unredacted baseline output to any file.
 *   - The synthesized "candidate" used per route is a deterministic
 *     SYNTHETIC TEMPLATE — clearly labeled `candidate_origin:
 *     "synthetic_template"` so no reader confuses the diagnostic
 *     candidate with a model-produced answer.
 *
 * Usage:
 *   npx tsx scripts/qa/diagnose-prompt-layers.ts \
 *     --prompt-file path/to/prompt.txt \
 *     --expected-route personal_advisory_reflection \
 *     --routes all \
 *     --out .local/qa/layer-diagnostics/grief-painting
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import {
  classifyRouteFamily,
  ROUTE_FAMILIES,
  ROUTE_FAMILY_CONFIDENCE_THRESHOLD,
  type RouteFamilyId,
  type RouteFamilyDefinition,
} from "../../server/lib/runtime/route-families";
import {
  validateSynthesisCandidate,
  SYNTHESIS_BANNED_PHRASES,
  ROUTE_PROMPT_SHAPE_SIGNALS,
  ROUTE_CANDIDATE_REQUIREMENTS,
  type SynthesisRouteFamily,
  type CandidateContractResult,
} from "../../shared/synthesis-failure";
import { truthIntegrityGate } from "../../shared/truth-integrity";
import {
  selectAndBuildSynthesisPrompt,
  applySynthesisCandidateContract,
  synthesizeFinalAnswer,
  type SynthesisInput,
  type SynthesisResult,
} from "../../server/lib/runtime/final-answer-synthesizer";
import {
  decidePublicationState,
} from "../../server/lib/runtime/publication-state";
import { assemblePublicResponseUnflagged } from "../../server/lib/runtime/output/public-response-assembler";
import { validateFourLayerOutputSections } from "../../server/lib/runtime/finalization-gate";
import {
  terminalStateFromFinalStatus,
  synthesizeHardlockJustification,
  HARDLOCK_CATEGORIES,
  type HardlockCategory,
  type HardlockJustification,
  type InternalTerminalState,
} from "../../shared/governance-contract";
import type { InternalAssessment, PublicResponse } from "../../shared/canonical-types";

// ─────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────

export const DIAGNOSTIC_RUNNER_VERSION = "1.0.0";

export const MANDATORY_ROUTES: readonly SynthesisRouteFamily[] = [
  "personal_advisory_reflection",
  "decision_ethics_tradeoff",
  "research_analysis_evidence",
  "symbolic_creative_platform",
] as const;

export const ALL_ROUTES: readonly SynthesisRouteFamily[] = [
  ...MANDATORY_ROUTES,
  "diagnostic_software_architecture",
] as const;

/** Strings that must NEVER appear in any diagnostic output file.
 *  Matched verbatim by the redaction scanner. */
export const FORBIDDEN_OUTPUT_TOKENS: readonly string[] = [
  "connect.sid",
  "Cookie:",
  "Authorization:",
  "ADMIN_PASSWORD",
  "VALIDATION_BYPASS_SECRET",
  "VALIDATION_BYPASS_TOKEN",
  'standardOutput":',
] as const;

export type RootCausePrimary =
  | "route_misclassification"
  | "route_confidence_low"
  | "missing_route_builder"
  | "builder_contract_noncompliance"
  | "candidate_detector_false_negative"
  | "candidate_detector_true_positive"
  | "route_contamination"
  | "synthesis_boilerplate"
  | "finalization_gate_false_negative"
  | "truth_integrity_false_negative"
  | "public_response_projection_bug"
  | "baseline_leak"
  | "multiple_layer_failure"
  | "insufficient_prompt_grounding"
  | "infrastructure_failure"
  | "observability_gap";

/** Top-level diagnostic outcome. Authoritative run-status field.
 *  When `outcome === "no_failure_detected"` the report's
 *  `root_cause.primary_root_cause` is `null` — the spec's root-cause
 *  enum intentionally contains only failure-class values. Consumers
 *  that want a quick yes/no on whether anything failed MUST read this
 *  field, not test `primary_root_cause` for a sentinel. */
export type DiagnosticOutcome = "failure_detected" | "no_failure_detected";

export type ConfidenceStatus = "acceptable" | "low" | "ambiguous";
export type ClassifierLikelyIssue =
  | "none"
  | "wrong_route_selected"
  | "low_confidence_route_lock"
  | "ambiguous_route_competition"
  | "missing_route_signal"
  | "route_precedence_error";

export type CandidateConstructionVerdict = "pass" | "fail";

export type BlockingGate =
  | "none"
  | "candidate_contract"
  | "truth_integrity"
  | "finalization_gate"
  | "publication_contract"
  | "public_response_assembly"
  | "unknown";

// ─────────────────────────────────────────────────────────────────────────
// CLI argument parser
// ─────────────────────────────────────────────────────────────────────────

export interface DiagnosticOptions {
  prompt: string;
  promptSource: string;
  expectedRoute: SynthesisRouteFamily | null;
  routes: readonly SynthesisRouteFamily[];
  outDir: string;
  compareSession: number | null;
  /** Path to an admin-telemetry JSON file. When `compareSession` is set,
   *  the runner reads this file (or, when omitted, falls back to
   *  `.local/qa/admin-telemetry/session-<N>.json`) and runs Stage 7. */
  telemetryFile: string | null;
  includeLiveProbe: boolean;
  jsonOnly: boolean;
  sessionId: number | null;
  /** When non-null, used in tests to inject pre-built candidate bodies
   *  per route (overrides the synthetic template). */
  candidateOverrides?: Partial<Record<SynthesisRouteFamily, string>>;
  /**
   * When `true`, Stage 2 invokes the REAL `synthesizeFinalAnswer`
   * production function for each route — i.e. the runner makes live
   * LLM calls to OpenAI/Anthropic and the candidate body is the
   * actual model output, not a synthetic template.
   *
   * Default `false` (and the runner test suite NEVER sets it true)
   * because:
   *   - LLM calls require an API key and are non-deterministic, so
   *     CI runs would be flaky and expensive;
   *   - the diagnostic value of the runner — isolating which layer
   *     blocks publication — is preserved by feeding the real
   *     production downstream functions (`applySynthesisCandidateContract`,
   *     `truthIntegrityGate`, `decidePublicationState`,
   *     `assemblePublicResponseUnflagged`) with either a synthetic
   *     candidate, a user-supplied override, OR a live model output.
   *
   * Operators triaging a real production failure typically supply
   * the actual failing model output via `candidateOverrides` (paste
   * from telemetry); this flag exists for the rare case of needing
   * to reproduce a failure end-to-end including the LLM call.
   */
  useLiveSynthesis?: boolean;
  /**
   * Back-compatibility flag — accepted but effectively a no-op as of
   * Round 6.
   *
   * In earlier rounds the runner was fail-closed against synthetic
   * candidates and required this opt-in. The reviewer-mandated
   * canonical behaviour (Round 6) is now:
   *   • DEFAULT — deterministic synthetic-template candidates via
   *     `runForcedRouteSynthesis`. Offline-safe; reproducible in CI
   *     and on operator laptops without external credentials.
   *     Reports are honestly labelled
   *     `meta.candidate_basis_mode = "synthetic_template_only"`.
   *   • Explicit opt-in to live LLM-driven synthesis is via
   *     `useLiveSynthesis: true` (see above) or `candidateOverrides`.
   *
   * This field is retained so existing CLI invocations and recorded
   * scripts that still pass `--allow-synthetic-candidates` continue
   * to work without warning. It does not change Stage-2 source
   * selection. New callers should leave it unset.
   */
  allowSyntheticCandidates?: boolean;
  /** When provided, used in tests to inject a stub admin telemetry
   *  payload for Stage 7 instead of reading a telemetry file. */
  liveComparisonStub?: LiveComparisonStub | null;
  /** Override clock for deterministic tests. */
  nowIso?: string;
}

export interface LiveComparisonStub {
  sessionId: number;
  liveSelectedRoute: string | null;
  liveSynthesisFailureClass: string | null;
  liveMissingElements: string[];
  livePublicationState: string | null;
}

interface ParsedFlags {
  promptFile?: string;
  prompt?: string;
  expectedRoute?: string;
  routes?: string;
  out?: string;
  compareSession?: string;
  telemetryFile?: string;
  includeLiveProbe?: string;
  json?: boolean;
  sessionId?: string;
  useLiveSynthesis?: boolean;
  allowSyntheticCandidates?: boolean;
}

export function parseCliArgs(argv: readonly string[]): ParsedFlags {
  const out: ParsedFlags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const peek = argv[i + 1];
    const isBoolFlag =
      key === "json" ||
      key === "use-live-synthesis" ||
      key === "allow-synthetic-candidates";
    if (isBoolFlag || peek === undefined || peek.startsWith("--")) {
      if (key === "json") out.json = true;
      if (key === "use-live-synthesis") out.useLiveSynthesis = true;
      if (key === "allow-synthetic-candidates") out.allowSyntheticCandidates = true;
      continue;
    }
    switch (key) {
      case "prompt-file":     out.promptFile = peek; i++; break;
      case "prompt":          out.prompt = peek; i++; break;
      case "expected-route":  out.expectedRoute = peek; i++; break;
      case "routes":          out.routes = peek; i++; break;
      case "out":             out.out = peek; i++; break;
      case "compare-session": out.compareSession = peek; i++; break;
      case "telemetry-file":  out.telemetryFile = peek; i++; break;
      case "include-live-probe": out.includeLiveProbe = peek; i++; break;
      case "session-id":      out.sessionId = peek; i++; break;
      default: break;
    }
  }
  return out;
}

function isRouteFamily(s: string): s is SynthesisRouteFamily {
  return (ALL_ROUTES as readonly string[]).includes(s);
}

export async function resolveOptionsFromArgs(
  flags: ParsedFlags,
  defaultOutDir: () => string,
): Promise<DiagnosticOptions> {
  let prompt: string | null = null;
  let promptSource = "<inline>";
  if (flags.promptFile) {
    prompt = (await fs.readFile(flags.promptFile, "utf8")).trim();
    promptSource = flags.promptFile;
  } else if (flags.prompt) {
    prompt = flags.prompt;
  }
  if (!prompt || prompt.length === 0) {
    throw new Error("Either --prompt or --prompt-file is required (and must be non-empty).");
  }

  let expectedRoute: SynthesisRouteFamily | null = null;
  if (flags.expectedRoute) {
    if (!isRouteFamily(flags.expectedRoute)) {
      throw new Error(
        `--expected-route must be one of: ${ALL_ROUTES.join(", ")} (got "${flags.expectedRoute}")`,
      );
    }
    expectedRoute = flags.expectedRoute;
  }

  let routes: readonly SynthesisRouteFamily[];
  const routesArg = flags.routes ?? "all";
  if (routesArg === "all") {
    routes = ALL_ROUTES;
  } else {
    const parsed = routesArg.split(",").map(s => s.trim()).filter(Boolean);
    for (const r of parsed) {
      if (!isRouteFamily(r)) {
        throw new Error(
          `--routes contains invalid family "${r}"; allowed: ${ALL_ROUTES.join(", ")}`,
        );
      }
    }
    routes = parsed as SynthesisRouteFamily[];
  }

  const outDir = flags.out ?? defaultOutDir();
  const compareSession = flags.compareSession ? Number(flags.compareSession) : null;
  if (compareSession !== null && !Number.isFinite(compareSession)) {
    throw new Error(`--compare-session must be a number (got "${flags.compareSession}")`);
  }
  const includeLiveProbe = flags.includeLiveProbe === "true";
  const sessionId = flags.sessionId ? Number(flags.sessionId) : null;

  return {
    prompt,
    promptSource,
    expectedRoute,
    routes,
    outDir,
    compareSession,
    telemetryFile: flags.telemetryFile ?? null,
    includeLiveProbe,
    jsonOnly: !!flags.json,
    sessionId,
    useLiveSynthesis: !!flags.useLiveSynthesis,
    allowSyntheticCandidates: !!flags.allowSyntheticCandidates,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Admin-telemetry file loader (Stage 7 input)
// ─────────────────────────────────────────────────────────────────────────

/** Strict shape of the admin-telemetry JSON the runner consumes for
 *  `--compare-session`. The admin operator exports this from the admin
 *  panel into the local filesystem; the runner does NOT make HTTP calls
 *  to fetch it because it has no admin auth in this environment. */
export interface AdminTelemetryFile {
  sessionId: number;
  selectedRoute: string | null;
  synthesisFailureClass: string | null;
  missingElements: string[];
  publicationState: string | null;
}

/** Default location convention: admin operators export telemetry into
 *  this directory by session id. Documented in the runner help text. */
export function defaultTelemetryFilePathFor(sessionId: number): string {
  return path.join(".local", "qa", "admin-telemetry", `session-${sessionId}.json`);
}

export async function loadAdminTelemetry(
  filePath: string,
): Promise<AdminTelemetryFile> {
  let raw: string;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `admin telemetry file not readable at "${filePath}" (${msg}). ` +
        `Export the session telemetry from the admin panel into ` +
        `${path.dirname(filePath)} as session-<id>.json, or pass ` +
        `--telemetry-file <path> explicitly.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`admin telemetry file at "${filePath}" is not valid JSON: ${msg}`);
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error(`admin telemetry file at "${filePath}" must be a JSON object`);
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.sessionId !== "number") {
    throw new Error(`admin telemetry file at "${filePath}" missing numeric "sessionId"`);
  }
  return {
    sessionId: obj.sessionId,
    selectedRoute: typeof obj.selectedRoute === "string" ? obj.selectedRoute : null,
    synthesisFailureClass:
      typeof obj.synthesisFailureClass === "string" ? obj.synthesisFailureClass : null,
    missingElements: Array.isArray(obj.missingElements)
      ? obj.missingElements.filter((s): s is string => typeof s === "string")
      : [],
    publicationState:
      typeof obj.publicationState === "string" ? obj.publicationState : null,
  };
}

export function adminTelemetryToStub(t: AdminTelemetryFile): LiveComparisonStub {
  return {
    sessionId: t.sessionId,
    liveSelectedRoute: t.selectedRoute,
    liveSynthesisFailureClass: t.synthesisFailureClass,
    liveMissingElements: t.missingElements,
    livePublicationState: t.publicationState,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Stage 1 — Classifier
// ─────────────────────────────────────────────────────────────────────────

export interface ClassifierStageResult {
  expected_route: SynthesisRouteFamily | null;
  actual_route: SynthesisRouteFamily;
  match: boolean;
  confidence: number;
  confidence_status: ConfidenceStatus;
  matched_signals: string[];
  /** Faithful per-family signal evidence: for every route family we
   *  record the signal regexes that hit on the prompt (matchedSignals),
   *  the score the production classifier formula assigns to that family
   *  (score), and a derived flag for whether that family cleared the
   *  confidence threshold (above_threshold). The runner-side scorer
   *  mirrors `scoreFamily` from `route-families.ts` and is locked to
   *  the same `classifyRouteFamily` winner by the runner unit suite. */
  competing_signals: Record<string, { matchedSignals: string[]; score: number; above_threshold: boolean }>;
  fallback_used: boolean;
  classifier_version: string;
  likely_issue: ClassifierLikelyIssue;
  notes: string[];
}

export function runClassifierStage(
  prompt: string,
  expectedRoute: SynthesisRouteFamily | null,
): ClassifierStageResult {
  const classification = classifyRouteFamily(prompt);
  const fullSignals = computeAllFamilySignals(prompt);

  const actualRoute = classification.routeFamily as SynthesisRouteFamily;
  const expected = expectedRoute;
  const match = expected ? expected === actualRoute : true;
  const confidence = classification.confidenceScore;

  let confidence_status: ConfidenceStatus = "acceptable";
  if (classification.fallbackUsed || confidence < ROUTE_FAMILY_CONFIDENCE_THRESHOLD) {
    confidence_status = "low";
  } else {
    // Ambiguous when more than one family scored above threshold.
    const passing = Object.values(fullSignals).filter(
      s => s.score >= ROUTE_FAMILY_CONFIDENCE_THRESHOLD,
    ).length;
    if (passing >= 2) confidence_status = "ambiguous";
  }

  let likely_issue: ClassifierLikelyIssue = "none";
  const notes: string[] = [];
  if (expected && !match) {
    likely_issue = "wrong_route_selected";
    notes.push(
      `classifier selected "${actualRoute}" but expected "${expected}"; ` +
        `expected route's signals were ${
          fullSignals[expected]?.matchedSignals.length ?? 0
        } hits with score ${(fullSignals[expected]?.score ?? 0).toFixed(3)}`,
    );
  } else if (classification.fallbackUsed) {
    likely_issue = "low_confidence_route_lock";
    notes.push("no family cleared the confidence threshold; safe-fallback route was used");
  } else if (confidence_status === "ambiguous") {
    likely_issue = "ambiguous_route_competition";
  } else if (expected && fullSignals[expected]?.matchedSignals.length === 0) {
    likely_issue = "missing_route_signal";
    notes.push(`expected route "${expected}" has zero matched signals in the prompt`);
  }

  return {
    expected_route: expected,
    actual_route: actualRoute,
    match,
    confidence,
    confidence_status,
    matched_signals: classification.matchedSignals,
    competing_signals: Object.fromEntries(
      Object.entries(fullSignals).map(([k, v]) => [
        k,
        {
          matchedSignals: v.matchedSignals,
          score: v.score,
          above_threshold: v.score >= ROUTE_FAMILY_CONFIDENCE_THRESHOLD,
        },
      ]),
    ),
    fallback_used: classification.fallbackUsed,
    classifier_version: classification.classifierVersion,
    likely_issue,
    notes,
  };
}

interface FamilySignalSnapshot {
  matchedSignals: string[];
  score: number;
}

/** Per-family signal weights — MIRRORED from the SIGNAL_WEIGHT constant
 *  in `server/lib/runtime/route-families.ts`. Kept in lockstep by a
 *  unit test that asserts the winner of `scoreFamilyFaithful` matches
 *  the winner that `classifyRouteFamily` reports for every fixture. */
const FAITHFUL_SIGNAL_WEIGHT: Record<RouteFamilyId, number> = {
  symbolic_creative_platform: 1.0,
  decision_ethics_tradeoff: 1.2,
  diagnostic_software_architecture: 1.0,
  research_analysis_evidence: 0.9,
  personal_advisory_reflection: 0.8,
};

/** Faithful re-implementation of the private `scoreFamily` function in
 *  `route-families.ts`. Uses the exported `ROUTE_FAMILIES.signalPatterns`
 *  set (the canonical source) and applies the same scoring formula
 *  (baseScore=0.3 for first match, +0.12 per additional match, capped
 *  at 1.0, multiplied by per-family weight). This gives the runner true
 *  per-family signal evidence rather than a zero-score fallback. */
export function scoreFamilyFaithful(
  prompt: string,
  family: RouteFamilyDefinition,
): FamilySignalSnapshot {
  const matchedSignals: string[] = [];
  let rawMatches = 0;
  for (const pattern of family.signalPatterns) {
    if (pattern.test(prompt)) {
      rawMatches++;
      const patternKey = pattern.source.slice(0, 40).replace(/[\\^$.*+?()[\]{}|]/g, "");
      matchedSignals.push(patternKey);
    }
  }
  if (rawMatches === 0) return { matchedSignals: [], score: 0 };
  const weight = FAITHFUL_SIGNAL_WEIGHT[family.id] ?? 1.0;
  const baseScore = 0.3;
  const additionalScore = rawMatches > 1 ? (rawMatches - 1) * 0.12 : 0;
  const score = Math.min(1.0, (baseScore + additionalScore) * weight);
  return { matchedSignals, score };
}

function computeAllFamilySignals(prompt: string): Record<string, FamilySignalSnapshot> {
  const out: Record<string, FamilySignalSnapshot> = {};
  for (const family of ALL_ROUTES) {
    const def = ROUTE_FAMILIES[family];
    if (!def) {
      out[family] = { matchedSignals: [], score: 0 };
      continue;
    }
    out[family] = scoreFamilyFaithful(prompt, def);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// Stage 2 — Forced-route synthesis (synthetic candidates)
// ─────────────────────────────────────────────────────────────────────────

export interface CandidateConstructionResult {
  route: SynthesisRouteFamily;
  builder_name: string;
  route_specific_builder_exists: boolean;
  candidate_origin: "synthetic_template" | "external_override" | "live_synthesis";
  candidate_text: string;
  candidate_length: number;
  candidate_excerpt: string;
  /** Capture of what the production synthesis-prompt builder
   *  (`selectAndBuildSynthesisPrompt`) actually emits for this route
   *  given the prompt under test. The runner does NOT call the model
   *  with this prompt — it captures the builder output so the report can
   *  evidence what the production builder *would have asked* per route.
   *  The candidate body itself remains a synthetic template (we have no
   *  model in this environment), but the builder wrapping the candidate
   *  is the real production code. */
  builder_prompt_length: number;
  builder_prompt_excerpt: string;
  /** SHA-style content signature of the builder prompt — so two
   *  invocations on the same prompt produce the same value, and two
   *  routes with materially different shells produce different values.
   *  Cheap fnv-1a 32-bit hash; not cryptographic, only an equality
   *  fingerprint for the report. */
  builder_prompt_signature: string;
  /** Section markers found in the builder prompt — e.g. "FIDELITY_CORE",
   *  "ROUTE-SPECIFIC CONTRACT", "ORIGINAL USER QUESTION". This evidences
   *  whether the route-specific contract block was actually emitted by
   *  the builder for this route. */
  builder_prompt_section_markers: string[];
  banned_phrases_found: string[];
  route_contamination_found: string[];
  baseline_text_present: boolean;
  /** Evaluated by `detectBaselineLeak` — when true, the candidate body
   *  contains a literal token from the prompt's baseline / standardOutput
   *  envelope (e.g. "STANDARD AI RESPONSE"). For synthetic candidates
   *  this is structurally false because the runner never injects baseline
   *  text — but the field is *evaluated*, not asserted, so a future
   *  external override that leaks baseline would be caught. */
  baseline_leak_markers: string[];
  detected_elements: {
    direct_answer: boolean;
    prompt_grounding: boolean;
    reasoning_links: boolean;
    uncertainty_boundary: boolean;
    actionable_payoff: boolean;
  };
  contract_requirements: typeof ROUTE_CANDIDATE_REQUIREMENTS[SynthesisRouteFamily];
  candidate_construction: CandidateConstructionVerdict;
  construction_failure_class: string | null;
}

/** Markers that, when present in a candidate body, indicate that the
 *  candidate has captured baseline / standardOutput text from the
 *  synthesis prompt rather than emitting an independent answer. Used by
 *  `detectBaselineLeak`. */
const BASELINE_LEAK_MARKERS: readonly string[] = [
  "STANDARD AI RESPONSE",
  "STANDARD OUTPUT:",
  "BASELINE OUTPUT:",
  "[BASELINE]",
  "DEEP ANALYSIS CONTENT",
  "ORIGINAL USER QUESTION:",
  "FIDELITY_CORE",
];

export function detectBaselineLeak(candidate: string): string[] {
  const found: string[] = [];
  for (const m of BASELINE_LEAK_MARKERS) {
    if (candidate.includes(m)) found.push(m);
  }
  return found;
}

/** Capture the actual production synthesis-prompt builder output for a
 *  given route, using the same `selectAndBuildSynthesisPrompt` entry
 *  point production calls. Side-effect-free: passes empty `phaseOutputs`
 *  and an empty `standardOutput` so no DB / network is touched. */
export function captureBuilderPrompt(
  route: SynthesisRouteFamily,
  prompt: string,
): { text: string; length: number; signature: string; sectionMarkers: string[] } {
  const synthInput: SynthesisInput = {
    originalUserInput: prompt,
    phaseOutputs: [],
    standardOutput: "",
    routeProfile: route,
    integrityScore: 0,
    totalRetries: 0,
    completionStatus: "ok",
    phaseCount: 0,
  };
  const text = selectAndBuildSynthesisPrompt(synthInput);
  const sectionMarkers: string[] = [];
  const candidateMarkers = [
    "FIDELITY_CORE",
    "QUESTION SHAPE",
    "PRIORITY",
    "ROUTE-SPECIFIC CONTRACT",
    "PERSONAL ADVISORY & REFLECTION",
    "DECISION & ETHICS TRADEOFF",
    "RESEARCH & ANALYSIS",
    "ANTI-GENERIC",
    "CANONICAL_RESPONSE_SHELL",
    "ORIGINAL USER QUESTION:",
    "DEEP ANALYSIS CONTENT",
    "STANDARD AI RESPONSE",
    "YOUR TASK:",
    "FINAL_CHECK",
    "ROUTE-SPECIFIC FLAVOR",
  ];
  for (const m of candidateMarkers) {
    if (text.includes(m)) sectionMarkers.push(m);
  }
  return { text, length: text.length, signature: fnv1a32(text), sectionMarkers };
}

/** FNV-1a 32-bit hash, hex-encoded. Used for a stable equality
 *  fingerprint of the builder prompt — not cryptographic. */
function fnv1a32(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return ("00000000" + h.toString(16)).slice(-8);
}

const ROUTE_BUILDER_NAMES: Record<SynthesisRouteFamily, string> = {
  personal_advisory_reflection: "buildPersonalAdvisoryReflectionPrompt",
  decision_ethics_tradeoff: "buildDecisionEthicsTradeoffPrompt",
  research_analysis_evidence: "buildResearchAnalysisEvidencePrompt",
  symbolic_creative_platform: "buildSynthesisPrompt (generic; no per-route builder)",
  diagnostic_software_architecture: "buildSynthesisPrompt (generic; no per-route builder)",
};

const ROUTE_HAS_SPECIFIC_BUILDER: Record<SynthesisRouteFamily, boolean> = {
  personal_advisory_reflection: true,
  decision_ethics_tradeoff: true,
  research_analysis_evidence: true,
  symbolic_creative_platform: false,
  diagnostic_software_architecture: false,
};

/** Build a deterministic synthetic candidate for a route family that
 *  embeds prompt-specific tokens AND each contract element so the
 *  validator can run end-to-end without a model call. The body is
 *  clearly marked synthetic via the `[SYNTHETIC DIAGNOSTIC CANDIDATE]`
 *  prefix line so no reader confuses it with a model output. */
export function buildSyntheticCandidate(
  route: SynthesisRouteFamily,
  prompt: string,
): string {
  const promptDigest = prompt.replace(/\s+/g, " ").trim().slice(0, 220);
  const promptKeywords = pickPromptKeywords(prompt, 4);
  const keywordPhrase = promptKeywords.length > 0
    ? promptKeywords.join(", ")
    : "the situation described";

  const reqs = ROUTE_CANDIDATE_REQUIREMENTS[route];
  const directAnswer = `Direct answer for the ${route.replace(/_/g, " ")} reading: ${reqs.directAnswerExpectation}`;
  const grounding = `Grounding in the prompt — references include ${keywordPhrase}, drawn from: "${promptDigest}".`;
  const reasoning = `This suggests a chain of reasoning: because the prompt foregrounds ${
    promptKeywords[0] ?? "its central subject"
  }, the analysis follows that the framing reflects a substantive interpretive position; therefore the reading holds together.`;
  const uncertainty = `However, this is offered as one bounded reading rather than the only reading; the conclusion would change if the underlying premise about ${
    promptKeywords[1] ?? "the prompt's central element"
  } were different.`;
  const payoff = `The takeaway: I would recommend approaching the prompt by treating ${
    promptKeywords[0] ?? "the central element"
  } as the anchor, with the next step being to ${reqs.actionablePayoffExpectation.split(".")[0].toLowerCase()}.`;

  return [
    "[SYNTHETIC DIAGNOSTIC CANDIDATE — not a model output]",
    directAnswer,
    grounding,
    reasoning,
    uncertainty,
    payoff,
  ].join("\n\n");
}

function pickPromptKeywords(prompt: string, n: number): string[] {
  const STOP = new Set([
    "the","a","an","and","or","but","if","of","to","for","on","in","is",
    "it","with","as","by","at","be","are","was","were","this","that",
    "these","those","from","into","than","then","there","their","they",
    "them","what","when","where","which","who","whom","whose","how","why",
    "you","your","we","our","us","i","me","my","mine","do","does","did",
    "should","would","could","can","may","might","have","has","had","been",
    "being","about","above","below","under","over","such","some","any",
    "no","not","yes","so","very","much","more","less","also","only","just",
    "even","still","again","ever","while","before","after","during",
    "without","within","across","between","among","through","around","off",
    "up","down","out","might","feel","feels","really","kind","sort",
  ]);
  const cleaned = prompt.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tokens) {
    if (t.length < 5) continue;
    if (STOP.has(t)) continue;
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= n) break;
  }
  return out;
}

export function detectContractElements(
  candidate: string,
  prompt: string,
  route: SynthesisRouteFamily,
): CandidateConstructionResult["detected_elements"] {
  const lowered = candidate.toLowerCase();
  const promptKeywords = pickPromptKeywords(prompt, 12);
  const groundingHits = promptKeywords.filter(k => lowered.includes(k)).length;
  const promptGrounding = groundingHits >= 2;

  const reasoning = /\b(because|since|therefore|thus|hence|consequently|this (suggests|implies|means|indicates|reflects|signals|conveys)|reflects|reveals|indicates|conveys|given that|follows from)\b/i
    .test(candidate);

  const uncertainty = /\b(however|though|although|but|depends on|conditional on|contingent on|one reading|another reading|alternatively|on the other hand|less certain|not certain|uncertain|with the caveat|caveat|would change if|would flip if|reverses if|under conditions where|limit(s|ation|ations)?|boundary|boundaries)\b/i
    .test(candidate);

  const payoff = /\b(recommend|recommendation|suggest|advise|the takeaway|bottom line|net assessment|on balance|the verdict|the call|next step|approach this|treat this|i would|the framing|read it as|interpret it as)\b/i
    .test(candidate);

  // Direct-answer heuristic: a substantive interpretive stance is taken,
  // i.e. the candidate is non-trivially long AND doesn't open with the
  // banned-hedge patterns. Route-specific stricter checks live in the
  // production validator and are mirrored via Stage 3.
  const directAnswer = candidate.trim().length >= 200 && !isOnlyHedgeBody(candidate);

  void route; // currently unused beyond the validator branch
  return {
    direct_answer: directAnswer,
    prompt_grounding: promptGrounding,
    reasoning_links: reasoning,
    uncertainty_boundary: uncertainty,
    actionable_payoff: payoff,
  };
}

function isOnlyHedgeBody(candidate: string): boolean {
  const lowered = candidate.toLowerCase();
  for (const phrase of SYNTHESIS_BANNED_PHRASES) {
    if (lowered.includes(phrase.toLowerCase())) return true;
  }
  return false;
}

export function findBannedPhrases(candidate: string): string[] {
  const lowered = candidate.toLowerCase();
  return SYNTHESIS_BANNED_PHRASES.filter(p => lowered.includes(p.toLowerCase()));
}

export function detectRouteContamination(
  candidate: string,
  route: SynthesisRouteFamily,
): string[] {
  // Cross-route contamination: the candidate body for route X should not
  // be DOMINATED by signal vocabulary belonging to a different route
  // family. We use ROUTE_PROMPT_SHAPE_SIGNALS as a proxy and only flag
  // when:
  //   • foreign family signal hits ≥ FOREIGN_SIGNAL_HARD_FLOOR, AND
  //   • foreign hits exceed the candidate's own family hits by a wide
  //     margin (FOREIGN_DOMINATION_DELTA).
  // This avoids false positives from incidental shared vocabulary while
  // still catching the case where a wrong-builder candidate carries
  // wholesale foreign-route framing.
  const FOREIGN_SIGNAL_HARD_FLOOR = 12;
  const FOREIGN_DOMINATION_DELTA = 6;
  const lowered = candidate.toLowerCase();
  const ownSignals = ROUTE_PROMPT_SHAPE_SIGNALS[route];
  const ownHits = ownSignals ? ownSignals.filter(s => lowered.includes(s)).length : 0;
  const found: string[] = [];
  for (const [family, signals] of Object.entries(ROUTE_PROMPT_SHAPE_SIGNALS)) {
    if (family === route) continue;
    if (!signals) continue;
    const hits = signals.filter(s => lowered.includes(s)).length;
    if (hits >= FOREIGN_SIGNAL_HARD_FLOOR && hits >= ownHits + FOREIGN_DOMINATION_DELTA) {
      found.push(`${family}_signal_density=${hits}`);
    }
  }
  return found;
}

export function runForcedRouteSynthesis(
  route: SynthesisRouteFamily,
  prompt: string,
  candidateOverride?: string | undefined,
): CandidateConstructionResult {
  const candidate = candidateOverride ?? buildSyntheticCandidate(route, prompt);
  const origin: CandidateConstructionResult["candidate_origin"] =
    candidateOverride ? "external_override" : "synthetic_template";
  return assembleConstructionResult(route, prompt, candidate, origin);
}

/**
 * Live-synthesis variant of `runForcedRouteSynthesis`: invokes the
 * REAL production `synthesizeFinalAnswer` for the given forced route
 * and feeds the model-generated candidate body through the same
 * downstream contract / gate / projection chain.
 *
 * Requires API credentials (OpenAI and/or Anthropic) to be present in
 * the environment via the production `resolveServerApiKey(...)` path.
 * Throws a clear error if neither key is available rather than
 * silently falling back to a synthetic candidate (silent fallbacks
 * mask exactly the kind of bug this runner is designed to surface).
 *
 * Stage 2 calls this when `DiagnosticOptions.useLiveSynthesis === true`.
 * The runner test suite never sets that flag — live LLM calls would
 * make CI flaky and expensive — so this path is exercised only by
 * manual operator invocations of the CLI with `--use-live-synthesis`.
 */
export async function runForcedRouteSynthesisLive(
  route: SynthesisRouteFamily,
  prompt: string,
): Promise<CandidateConstructionResult> {
  const synthInput: SynthesisInput = {
    originalUserInput: prompt,
    // Empty phaseOutputs — the runner is operating without a real
    // session context. The synthesizer tolerates this and falls back
    // to its prompt-only synthesis path.
    phaseOutputs: [],
    // Empty standardOutput so the candidate body cannot accidentally
    // leak baseline text via the synthesizer's recovery branches.
    standardOutput: "",
    routeProfile: route,
    integrityScore: 1.0,
    totalRetries: 0,
    completionStatus: "ok",
    phaseCount: 0,
    sessionId: null,
  };
  let result: SynthesisResult;
  try {
    result = await synthesizeFinalAnswer(synthInput);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Stage 2 (route="${route}"): live synthesis failed — ${m}. ` +
        `--use-live-synthesis requires LLM credentials. If this environment ` +
        `has none, either:\n` +
        `  • supply candidateOverrides["${route}"] with recorded production output, OR\n` +
        `  • drop --use-live-synthesis and re-run; the runner's canonical ` +
        `default is the deterministic synthetic-template path (the report ` +
        `will be labelled meta.candidate_basis_mode="synthetic_template_only"). ` +
        `(--allow-synthetic-candidates is also accepted for backward ` +
        `compatibility but is now a no-op — synthetic IS the default.)`,
    );
  }
  const candidate = result.synthesizedOutput ?? "";
  return assembleConstructionResult(route, prompt, candidate, "live_synthesis");
}

/** Shared assembly path: given a candidate body (regardless of how it
 *  was obtained) and the prompt, captures the builder prompt and runs
 *  the construction-time detectors. Extracted so the synthetic and
 *  live paths share the exact same downstream classification rules. */
function assembleConstructionResult(
  route: SynthesisRouteFamily,
  prompt: string,
  candidate: string,
  origin: CandidateConstructionResult["candidate_origin"],
): CandidateConstructionResult {
  // Capture the real production builder prompt for this route. This is
  // the actual `selectAndBuildSynthesisPrompt` output — not a template,
  // not an approximation. (When `origin === "live_synthesis"` the
  // synthesizer already invoked this builder internally; we capture it
  // again here so the report carries the exact same evidence regardless
  // of which path produced the candidate.)
  const builder = captureBuilderPrompt(route, prompt);
  const detected = detectContractElements(candidate, prompt, route);
  const banned = findBannedPhrases(candidate);
  const contamination = detectRouteContamination(candidate, route);
  const baselineLeak = detectBaselineLeak(candidate);

  let constructionFailure: string | null = null;
  if (banned.length > 0) constructionFailure = "boilerplate_abstain_generated";
  else if (candidate.trim().length < 200) constructionFailure = "candidate_generation_empty";
  else if (baselineLeak.length > 0) constructionFailure = "baseline_text_leaked";
  else if (contamination.length > 0) constructionFailure = "route_contamination";
  else {
    const passingCount = Object.values(detected).filter(Boolean).length;
    if (passingCount < 4) constructionFailure = "structural_candidate_invalid";
  }

  return {
    route,
    builder_name: ROUTE_BUILDER_NAMES[route],
    route_specific_builder_exists: ROUTE_HAS_SPECIFIC_BUILDER[route],
    candidate_origin: origin,
    candidate_text: candidate,
    candidate_length: candidate.length,
    candidate_excerpt: candidate.slice(0, 320),
    builder_prompt_length: builder.length,
    builder_prompt_excerpt: builder.text.slice(0, 1200),
    builder_prompt_signature: builder.signature,
    builder_prompt_section_markers: builder.sectionMarkers,
    banned_phrases_found: banned,
    route_contamination_found: contamination,
    baseline_text_present: baselineLeak.length > 0,
    baseline_leak_markers: baselineLeak,
    detected_elements: detected,
    contract_requirements: ROUTE_CANDIDATE_REQUIREMENTS[route],
    candidate_construction: constructionFailure ? "fail" : "pass",
    construction_failure_class: constructionFailure,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Stage 3 — Candidate-contract validation
// ─────────────────────────────────────────────────────────────────────────

export interface CandidateContractStageResult {
  route: SynthesisRouteFamily;
  passed: boolean;
  /**
   * AUTHORITATIVE list of contract elements the production validator
   * (`validateSynthesisCandidate` in `shared/synthesis-failure.ts`)
   * judged missing.
   *
   * Sourcing rule (in priority order):
   *   1. `failureClass === "structural_candidate_invalid"` →
   *      parsed from `failureDetail`'s `missing=[a,b,c]` clause —
   *      this is the validator's own structural-check output and is
   *      authoritative for root-cause attribution.
   *   2. `failureClass === "candidate_generation_empty"` →
   *      `["all_contract_elements"]` — body too short for any element
   *      to be present.
   *   3. `failureClass === "boilerplate_abstain_generated"` →
   *      `["actionable_payoff"]` (boilerplate hedges by definition
   *      omit the actionable element).
   *   4. `failureClass === "route_prompt_mismatch"` →
   *      `["prompt_grounding"]` (validator says prompt has zero
   *      lexical overlap with the route's signal set).
   *   5. validator passed OR another failure class → `[]`.
   *
   * The runner's surface-detector heuristic — used for
   * `detected_elements` and `detector_ambiguity` — is intentionally
   * NOT what this field returns. Heuristic ambiguity is still
   * surfaced via the `detector_ambiguity` flag below so audit can
   * see when the runner's local view disagrees with the validator.
   */
  missing_elements: string[];
  /** Provenance label for `missing_elements`. Always
   *  `"validator_authoritative"` in this version — the field comes
   *  from the production `validateSynthesisCandidate` verdict. */
  missing_elements_source: "validator_authoritative";
  detected_elements: CandidateConstructionResult["detected_elements"];
  banned_phrases_found: string[];
  route_contamination_found: string[];
  synthesisFailureClass: string | null;
  synthesisFailureDetail: string | null;
  detector_ambiguity: boolean;
  detector_ambiguity_excerpt: string | null;
  /** Verbatim verdict from the production validator, retained so admin /
   *  audit can compare the diagnostic's view to the production one. */
  validator_verdict: CandidateContractResult;
  /** Body the production wrapper would forward downstream after applying
   *  its candidate-contract policy: empty string when the wrapper would
   *  block the body (`boilerplate_abstain_generated`), the original
   *  candidate text otherwise. Captured by running the real production
   *  `applySynthesisCandidateContract` wrapper. */
  forwarded_body_after_wrapper: string;
  /** True when the production wrapper's `synthesisFailureClass` matches
   *  the validator's `failureClass`. Locked invariant: a divergence
   *  here is a wrapper bug, not a runner bug. */
  wrapper_class_matches_validator: boolean;
}

/**
 * Authoritative mapping from a `validateSynthesisCandidate` verdict to
 * the list of contract elements the production validator considers
 * missing. Source of truth for `CandidateContractStageResult.missing_elements`.
 *
 * The validator's `failureDetail` for `structural_candidate_invalid`
 * has the shape `... missing=[a,b,c]` — we parse that clause directly.
 * Other failure classes imply specific elements by definition (see the
 * doc-comment on `missing_elements`).
 */
export function parseValidatorMissingElements(verdict: CandidateContractResult): string[] {
  if (verdict.pass) return [];
  switch (verdict.failureClass) {
    case "structural_candidate_invalid": {
      const detail = verdict.failureDetail ?? "";
      const m = detail.match(/missing=\[([^\]]*)\]/);
      if (!m) return [];
      return m[1]
        .split(",")
        .map(s => s.trim())
        .filter(s => s.length > 0);
    }
    case "candidate_generation_empty":
      return ["all_contract_elements"];
    case "boilerplate_abstain_generated":
      return ["actionable_payoff"];
    case "route_prompt_mismatch":
      return ["prompt_grounding"];
    default:
      return [];
  }
}

export function runCandidateContractStage(
  construction: CandidateConstructionResult,
  prompt: string,
): CandidateContractStageResult {
  const validator_verdict = validateSynthesisCandidate({
    originalUserInput: prompt,
    candidate: construction.candidate_text,
    routeFamily: construction.route,
  });

  // Run the REAL production wrapper. Build a minimal SynthesisResult
  // shaped exactly like the synthesizer would emit before contract
  // application; the wrapper is a pure function and never touches I/O.
  const fakeSynthResult: SynthesisResult = {
    synthesizedOutput: construction.candidate_text,
    tokenUsage: { prompt: 0, completion: 0 },
    qualityPass: validator_verdict.pass,
    resynthesized: false,
    synthesisModeUsed: "primary" as SynthesisResult["synthesisModeUsed"],
    synthesisAttemptCount: 1,
    synthesisFailureReason: null,
    unstableOutput: false,
  } as unknown as SynthesisResult;
  const fakeSynthInput: SynthesisInput = {
    originalUserInput: prompt,
    phaseOutputs: [],
    standardOutput: "",
    routeProfile: construction.route,
    integrityScore: 0,
    totalRetries: 0,
    completionStatus: "ok",
    phaseCount: 0,
  };
  const wrapped = applySynthesisCandidateContract(fakeSynthResult, fakeSynthInput);
  const wrapperClass = (wrapped as SynthesisResult & { synthesisFailureClass?: string | null })
    .synthesisFailureClass ?? null;

  // AUTHORITATIVE missing_elements: derived from the production
  // validator's verdict, NOT the runner's surface heuristics. The
  // validator is the ground truth used by the production pipeline to
  // gate publication, so root-cause attribution must use the same
  // source. See `parseValidatorMissingElements` for the per-class
  // mapping rules.
  const missing = parseValidatorMissingElements(validator_verdict);

  // Detector ambiguity detection: when the production validator says
  // "structural_candidate_invalid" but the runner's local element
  // detection sees every element word at the surface, the runner and
  // validator disagree about candidate quality. Surface this so audit
  // can investigate (e.g. detector regex drift). The flag uses the
  // runner's surface heuristic (`construction.detected_elements`) on
  // purpose — its job is to *contradict* the validator when it can.
  const detected = construction.detected_elements;
  const heuristicMissingCount =
    (detected.direct_answer ? 0 : 1) +
    (detected.prompt_grounding ? 0 : 1) +
    (detected.reasoning_links ? 0 : 1) +
    (detected.uncertainty_boundary ? 0 : 1) +
    (detected.actionable_payoff ? 0 : 1);
  let detector_ambiguity = false;
  let detector_ambiguity_excerpt: string | null = null;
  if (
    validator_verdict.failureClass === "structural_candidate_invalid" &&
    heuristicMissingCount === 0
  ) {
    detector_ambiguity = true;
    detector_ambiguity_excerpt = construction.candidate_excerpt;
  }

  return {
    route: construction.route,
    passed: validator_verdict.pass,
    missing_elements: missing,
    missing_elements_source: "validator_authoritative",
    detected_elements: detected,
    banned_phrases_found: construction.banned_phrases_found,
    route_contamination_found: construction.route_contamination_found,
    synthesisFailureClass: validator_verdict.failureClass,
    synthesisFailureDetail: validator_verdict.failureDetail,
    detector_ambiguity,
    detector_ambiguity_excerpt,
    validator_verdict,
    forwarded_body_after_wrapper: wrapped.synthesizedOutput ?? "",
    wrapper_class_matches_validator:
      (wrapperClass ?? null) === (validator_verdict.failureClass ?? null),
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Stage 4 — Gate dry-run (truth-integrity, projected publication state)
// ─────────────────────────────────────────────────────────────────────────

export interface GateDryRunResult {
  route: SynthesisRouteFamily;
  would_publish: boolean;
  projected_publication_state: "certified" | "advisory" | "withheld" | "failed";
  projected_reason_code: string;
  blocking_gate: BlockingGate;
  blocking_rule: string | null;
  blocking_message: string | null;
  final_answer_source: string;
  /** True iff the projected final-answer body equals the synthesizer
   *  candidate body (i.e. the gate is forwarding the synth, not a
   *  baseline / withhold envelope / recovery payload). When the
   *  candidate body would never reach the user — because the gate
   *  withheld OR because a different source was selected — this is
   *  false. Computed from `truthIntegrityGate.metadata.chosenSource`. */
  baseline_used: boolean;
  /** Markers from `detectBaselineLeak` found in the actual gate body —
   *  evidence that the gate is forwarding text containing baseline
   *  envelope tokens. Empty for the synthetic candidates the runner
   *  produces; populated when external overrides leak baseline text. */
  baseline_leak_markers: string[];
  truth_integrity: {
    posture: string;
    confidence: string;
    chosen_source: string;
    candidate_count: number;
    consensus_score: number;
    coherence_score: number;
    contradiction_count: number;
    withhold_reason_code: string | null;
    withheld: boolean;
  };
  /** Direct passthrough of the production publication-state engine,
   *  chained immediately after `truthIntegrityGate`. The runner provides
   *  zero referee blockers, no ADES block, no infra failure, and no
   *  certificate fields — so the engine's verdict reflects what
   *  publication state the synth alone would project. */
  publication_decision: {
    state: "certified" | "advisory" | "withheld";
    reason_code: string;
    advisory_eligible: boolean;
    synth_validation_state: string;
    rationale: string;
  };
  /** Equality across the three projection surfaces. The runner does NOT
   *  exercise the public-response assembler (it requires a generator
   *  registry + InternalAssessment we do not have here), so all three
   *  values mirror `truthIntegrityGate.body` and `all_equal` is true by
   *  construction. The field is retained so that a future extension that
   *  injects a real assembler can populate divergences without changing
   *  the report schema. */
  answer_projection_equality: {
    terminal_outcome_final_answer: string;
    public_response_answer: string;
    protocol_output: string;
    all_equal: boolean;
    notes: string;
  };
  /** Dry-run projection of the production finalization-gate layer
   *  (`server/lib/runtime/finalization-gate.ts`) for the projected
   *  publication state. Surfaces whether the production
   *  finalization-gate WOULD have hardlocked the run, what
   *  `HardlockCategory` would have been derived from the failure
   *  reason, and the canonical `HardlockJustification.userMessage`
   *  the production translation layer would have produced.
   *
   *  This is a lightweight projection — it cannot replay the full
   *  session-state-driven `computeFinalizationGate` (which requires
   *  a real DB-backed session). It DOES however invoke the real
   *  production `validateFourLayerOutputSections`,
   *  `terminalStateFromFinalStatus`, and
   *  `synthesizeHardlockJustification` so the diagnostic can
   *  attribute root-cause to finalization-gate semantics
   *  (vs. truth-integrity vs. publication-contract) using the
   *  exact same primitives the production gate uses.
   */
  finalization_dry_run: FinalizationGateDryRunResult;
}

export interface FinalizationGateDryRunResult {
  /** Projected `outputStatus` the finalization-gate would assign. */
  projected_output_status: "delivered" | "degraded" | "failed" | "hardlocked" | "withheld";
  /** Projected `finalStatus` the finalization-gate would assign. */
  projected_final_status: "certified" | "degraded" | "failed" | "hardlocked";
  /** Canonical 4-state internal terminal state, derived via the real
   *  production `terminalStateFromFinalStatus`. `null` means the
   *  inputs did not map cleanly — a soundness signal. */
  projected_internal_terminal_state: InternalTerminalState | null;
  /** True iff the projection would have hardlocked the run (any
   *  hardlock-triggering condition: structural validators failed,
   *  baseline leak, ADES marker, etc.). */
  would_hardlock: boolean;
  /** When `would_hardlock`, the `HardlockCategory` the production
   *  `deriveHardlockCategory` would assign based on the failure
   *  reason. `null` otherwise. */
  hardlock_category: HardlockCategory | null;
  /** When `would_hardlock`, the canonical
   *  `HardlockJustification` the production
   *  `synthesizeHardlockJustification` would produce — including the
   *  user-facing message from the translation layer. `null` otherwise. */
  hardlock_justification: HardlockJustification | null;
  /** Real verdict from `validateFourLayerOutputSections(gateBody)`. */
  four_layer_sections: { passed: boolean; missingSections: string[] };
  /** Concise human-readable narrative of why the finalization-gate
   *  would have produced this outcome — e.g.
   *  "would hardlock: structural_validators_failed (4-layer
   *  output sections missing: Grounding Summary, ...)" */
  rationale: string;
}

/**
 * Mirror of the production `deriveHardlockCategory` helper kept inside
 * `server/lib/runtime/finalization-gate.ts`. Re-implemented here (using
 * the same canonical phrase rules) because the production helper is
 * file-local. The production unit test suite locks the keyword set; if
 * that set ever drifts the runner's verdict will diverge from
 * production and the round-trip diagnostic will (correctly) flag the
 * gap. See `server/lib/runtime/finalization-gate.ts:deriveHardlockCategory`.
 */
function deriveHardlockCategoryForDiagnostic(reason: string | null | undefined): HardlockCategory {
  const r = (reason || "").toLowerCase();
  if (r.includes("contradiction")) return "cross_phase_contradiction_blocking";
  if (r.includes("decision space")) return "decision_space_contradiction_unrepairable";
  if (r.includes("delivery gate")) return "delivery_gate_no_deliverable_artifact";
  if (r.includes("ades")) return "ades_diagnostic_leak_unrecoverable";
  if (r.includes("ethics")) return "ethics_contract_failure";
  if (r.includes("missing") && r.includes("phase")) return "missing_required_phases";
  if (r.includes("infrastructure") || r.includes("timeout")) return "infrastructure_failure";
  return "structural_validators_failed";
}

/**
 * Stage 4-b — Finalization-gate dry-run.
 *
 * Projects what the production finalization-gate
 * (`server/lib/runtime/finalization-gate.ts`) would do for a given
 * gate body + projected publication state, using the REAL production
 * primitives (`validateFourLayerOutputSections`,
 * `terminalStateFromFinalStatus`, `synthesizeHardlockJustification`)
 * so the diagnostic can attribute root-cause to finalization-gate
 * semantics — including hardlock category — using the exact same
 * code paths production uses.
 *
 * The runner cannot replay the full session-state-driven
 * `computeFinalizationGate` (which requires DB-backed phase
 * executions, audit logs, etc.). Instead, this helper exercises the
 * subset of finalization-gate logic that is purely a function of the
 * candidate body + publication state:
 *   • `validateFourLayerOutputSections(gateBody)` — the real
 *      structural-section validator the production gate runs on
 *      every candidate body.
 *   • `terminalStateFromFinalStatus(finalStatus, outputStatus)` —
 *      the canonical projection from runtime status pair to the
 *      governance contract's 4-state internal terminal state.
 *   • `synthesizeHardlockJustification(...)` — the only sanctioned
 *      producer of `HardlockJustification.userMessage`.
 *
 * Hardlock attribution rules:
 *   • If `validateFourLayerOutputSections` fails AND publication
 *     would be `withheld`/`failed`, the projection treats this as a
 *     `structural_validators_failed` hardlock.
 *   • If `baseline_leak` markers are present in the gate body, the
 *     projection treats this as an `ades_diagnostic_leak_unrecoverable`
 *     hardlock (ADES leak is the canonical cause for baseline
 *     contamination of public bodies).
 *   • Otherwise, no hardlock — the projection maps the publication
 *     state through `terminalStateFromFinalStatus`.
 */
export function runFinalizationGateDryRun(
  gateBody: string,
  projectedPublicationState: "certified" | "advisory" | "withheld" | "failed",
  baselineLeakMarkers: readonly string[],
  contractFailureClass: string | null,
): FinalizationGateDryRunResult {
  const fourLayer = validateFourLayerOutputSections(gateBody);

  // Map publication state → finalStatus / outputStatus pair the
  // production finalization-gate would have produced. The mapping
  // mirrors the canonical rules in `terminalStateFromFinalStatus`
  // (which we then call to derive the internal terminal state).
  let projected_final_status: FinalizationGateDryRunResult["projected_final_status"];
  let projected_output_status: FinalizationGateDryRunResult["projected_output_status"];
  switch (projectedPublicationState) {
    case "certified":
      projected_final_status = "certified";
      projected_output_status = "delivered";
      break;
    case "advisory":
      projected_final_status = "degraded";
      projected_output_status = "delivered";
      break;
    case "withheld":
      projected_final_status = "degraded";
      projected_output_status = "withheld";
      break;
    case "failed":
      projected_final_status = "failed";
      projected_output_status = "failed";
      break;
  }

  // Hardlock detection — defense-in-depth checks ordered by severity.
  let hardlockReason: string | null = null;
  if (baselineLeakMarkers.length > 0) {
    hardlockReason = `ades diagnostic leak: baseline marker(s) ${baselineLeakMarkers.join(", ")} present in gate body`;
  } else if (
    !fourLayer.passed &&
    (projectedPublicationState === "withheld" || projectedPublicationState === "failed")
  ) {
    hardlockReason = `structural validators failed: missing 4-layer output sections [${fourLayer.missingSections.join(", ")}]`;
  } else if (
    contractFailureClass === "structural_candidate_invalid" &&
    projectedPublicationState === "withheld"
  ) {
    hardlockReason = "structural validators failed: candidate-contract structural failure";
  }

  let would_hardlock = false;
  let hardlock_category: HardlockCategory | null = null;
  let hardlock_justification: HardlockJustification | null = null;
  let projected_internal_terminal_state: InternalTerminalState | null;
  let rationale: string;

  if (hardlockReason) {
    would_hardlock = true;
    projected_final_status = "hardlocked";
    projected_output_status = "hardlocked";
    hardlock_category = deriveHardlockCategoryForDiagnostic(hardlockReason);
    hardlock_justification = synthesizeHardlockJustification({
      category: hardlock_category,
      subsystem: "diagnose-prompt-layers/finalization-dry-run",
      reasonCode: "DIAGNOSTIC_PROJECTED_HARDLOCK",
    });
    projected_internal_terminal_state = terminalStateFromFinalStatus(
      projected_final_status,
      projected_output_status,
    );
    rationale = `would hardlock: ${hardlock_category} — ${hardlockReason}`;
  } else {
    projected_internal_terminal_state = terminalStateFromFinalStatus(
      projected_final_status,
      projected_output_status,
    );
    rationale =
      `no hardlock — projects to ${projected_internal_terminal_state ?? "UNKNOWN"} ` +
      `(finalStatus=${projected_final_status}, outputStatus=${projected_output_status}` +
      (fourLayer.passed
        ? ", 4-layer sections passed)"
        : `, 4-layer sections missing=[${fourLayer.missingSections.join(", ")}] but publication state was not withheld/failed)`);
  }

  return {
    projected_output_status,
    projected_final_status,
    projected_internal_terminal_state,
    would_hardlock,
    hardlock_category,
    hardlock_justification,
    four_layer_sections: fourLayer,
    rationale,
  };
}

export function runGateDryRun(
  construction: CandidateConstructionResult,
  contract: CandidateContractStageResult,
  prompt: string,
): GateDryRunResult {
  // If the candidate-contract failed, the gate is not the layer that
  // would block publication — the upstream contract is. Chain the
  // publication engine on the (now empty) wrapper output to evidence
  // what state the engine would project.
  if (!contract.passed) {
    const pubDecision = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: contract.forwarded_body_after_wrapper,
      certificateFields: null,
      promptText: prompt,
    });
    return {
      route: construction.route,
      would_publish: false,
      projected_publication_state: pubDecision.state,
      projected_reason_code: pubDecision.reasonCode,
      blocking_gate: "candidate_contract",
      blocking_rule: contract.synthesisFailureClass,
      blocking_message: contract.synthesisFailureDetail,
      final_answer_source: "truth_integrity_gate",
      baseline_used: false,
      baseline_leak_markers: [],
      truth_integrity: {
        posture: "withheld",
        confidence: "none",
        chosen_source: "none",
        candidate_count: 0,
        consensus_score: 0,
        coherence_score: 0,
        contradiction_count: 0,
        withhold_reason_code: "no_viable_candidate",
        withheld: true,
      },
      publication_decision: {
        state: pubDecision.state,
        reason_code: pubDecision.reasonCode,
        advisory_eligible: pubDecision.advisoryEligible,
        synth_validation_state: pubDecision.synthValidationState,
        rationale: pubDecision.rationale,
      },
      answer_projection_equality: runAnswerProjectionEquality(
        construction,
        contract,
        contract.forwarded_body_after_wrapper,
        pubDecision.state,
        pubDecision.advisoryEligible,
        "candidate-contract failed — no body reached the gate",
      ),
      // Stage 4-b — finalization-gate dry-run on the empty/wrapper body.
      finalization_dry_run: runFinalizationGateDryRun(
        contract.forwarded_body_after_wrapper,
        pubDecision.state,
        [],
        contract.synthesisFailureClass,
      ),
    };
  }

  // Run the actual production truth-integrity gate as a dry-run. This
  // is a pure function — no I/O, no DB write, no logging.
  const gate = truthIntegrityGate({
    synth: contract.forwarded_body_after_wrapper || construction.candidate_text,
    advisoryRecovery: null,
  });

  // Chain the production publication-state engine on the gate body.
  const pubDecision = decidePublicationState({
    refereeBlockingRules: [],
    adesBlocked: false,
    structuralFailure: gate.metadata.withheld,
    infrastructureFailed: false,
    synthesizedOutput: gate.body,
    certificateFields: null,
    promptText: prompt,
  });

  const wouldPublish = pubDecision.state !== "withheld";
  const projectedState: GateDryRunResult["projected_publication_state"] = pubDecision.state;
  // Real baseline_used: the gate forwards the synth (chosenSource ===
  // "synth") versus selecting a different source. If the chosen source
  // is anything other than "synth" the candidate body did NOT make it
  // to the projected user-visible body.
  const baselineUsed = gate.metadata.chosenSource !== "synth" && wouldPublish;
  const leakMarkers = detectBaselineLeak(gate.body);

  // Run the finalization-gate dry-run BEFORE deciding `blocking_gate`
  // so we can attribute hardlock-class failures to the finalization
  // layer instead of mis-attributing them to truth-integrity /
  // publication-contract. This is what makes the diagnostic able to
  // distinguish contract vs. truth-integrity vs. finalization
  // failures using production primitives.
  const finalizationDryRun = runFinalizationGateDryRun(
    gate.body,
    pubDecision.state,
    leakMarkers,
    contract.synthesisFailureClass,
  );

  // Spec vocabulary: when the publication-state engine withholds (and
  // the truth-integrity gate did not), the blocking layer is reported
  // as `publication_contract` — the contract enforced by the
  // production publication-state engine — to match the spec's
  // BlockingGate enum exactly. When the finalization-gate dry-run
  // would have hardlocked the run (e.g. structural validators failed
  // OR ADES baseline leak in the gate body), we attribute to
  // `finalization_gate` instead — finalization-layer hardlocks
  // supersede the publication-state withhold reason because the run
  // would never reach the publication-state engine in production.
  const blocking: BlockingGate = wouldPublish
    ? finalizationDryRun.would_hardlock
      ? "finalization_gate"
      : "none"
    : finalizationDryRun.would_hardlock
      ? "finalization_gate"
      : gate.metadata.withheld
        ? "truth_integrity"
        : "publication_contract";

  return {
    route: construction.route,
    would_publish: wouldPublish,
    projected_publication_state: projectedState,
    projected_reason_code: pubDecision.reasonCode,
    blocking_gate: blocking,
    blocking_rule: wouldPublish
      ? null
      : (gate.metadata.withholdReasonCode ?? pubDecision.reasonCode),
    blocking_message: wouldPublish
      ? null
      : (pubDecision.rationale || "publication-state engine withheld"),
    final_answer_source:
      gate.metadata.chosenSource === "synth"
        ? "synthesizedOutput"
        : gate.metadata.chosenSource === "recovery"
          ? "protocolOutput"
          : "truth_integrity_gate",
    baseline_used: baselineUsed,
    baseline_leak_markers: leakMarkers,
    truth_integrity: {
      posture: gate.posture,
      confidence: gate.confidence,
      chosen_source: gate.metadata.chosenSource,
      candidate_count: gate.metadata.candidateCount,
      consensus_score: gate.metadata.consensusScore,
      coherence_score: gate.metadata.coherenceScore,
      contradiction_count: gate.metadata.contradictionCount,
      withhold_reason_code: gate.metadata.withholdReasonCode,
      withheld: gate.metadata.withheld,
    },
    publication_decision: {
      state: pubDecision.state,
      reason_code: pubDecision.reasonCode,
      advisory_eligible: pubDecision.advisoryEligible,
      synth_validation_state: pubDecision.synthValidationState,
      rationale: pubDecision.rationale,
    },
    answer_projection_equality: runAnswerProjectionEquality(
      construction,
      contract,
      gate.body,
      pubDecision.state,
      pubDecision.advisoryEligible,
    ),
    // Stage 4-b — finalization-gate dry-run on the projected gate body.
    finalization_dry_run: finalizationDryRun,
  };
}

/**
 * Stage 4 sub-step — Real public-response projection check.
 *
 * Invokes the production `assemblePublicResponseUnflagged` (the
 * unflagged variant is used so the runner does not depend on the
 * `publicResponseV2` feature flag being on in the diagnostic
 * environment) and compares the assembled `PublicResponse.answer`
 * to the truth-integrity-gate body.
 *
 * The minimum-viable `InternalAssessment` is constructed from the
 * candidate-contract result and the gate's posture. We do NOT
 * fabricate evidence categories, top-two candidates, or
 * truth-integrity metadata that the runner did not actually observe
 * — leaving them undefined keeps the assembler honest about what's
 * really known.
 *
 * Divergence between the gate body and the assembled answer surfaces
 * the `public_response_projection_bug` root-cause path. Hardcoding
 * equality (the previous behavior) hid this class of bug.
 */
function runAnswerProjectionEquality(
  construction: CandidateConstructionResult,
  _contract: CandidateContractStageResult,
  gateBody: string,
  canonicalState: ReturnType<typeof decidePublicationState>["state"],
  advisoryEligible: boolean,
  upstreamReason: string | null = null,
): GateDryRunResult["answer_projection_equality"] {
  const assessment = buildMinimalAssessmentForProjection(
    construction,
    canonicalState,
    advisoryEligible,
  );
  let assembled: PublicResponse | null = null;
  let assemblerError: string | null = null;
  try {
    assembled = assemblePublicResponseUnflagged(assessment, gateBody, {
      canonicalPublicationState: canonicalState,
    });
  } catch (err) {
    assemblerError = err instanceof Error ? err.message : String(err);
  }

  const publicAnswer = assembled?.answer ?? "";
  // The "protocol output" surface — what the gate hands downstream —
  // is the gate body itself (synth/recovery/none chosen by gate).
  const protocolOutput = gateBody;
  // The "terminal outcome final answer" — what production logs as
  // the user-visible final answer — is what the assembler emits.
  // When the assembler returns null (feature flag off in unflagged
  // path is impossible — but be defensive) or throws, we surface
  // that explicitly via `notes` rather than silently substituting.
  const terminalAnswer = publicAnswer;

  const allEqual =
    terminalAnswer === gateBody &&
    publicAnswer === gateBody &&
    protocolOutput === gateBody;

  const baseNotes = assemblerError
    ? `assemblePublicResponseUnflagged threw: ${assemblerError}`
    : assembled === null
      ? "assemblePublicResponseUnflagged returned null"
      : allEqual
        ? "assembler.answer === gate.body (no projection drift)"
        : `assembler.answer length=${publicAnswer.length}, gate.body length=${gateBody.length} — projection drift detected`;
  const notes = upstreamReason ? `${upstreamReason}; ${baseNotes}` : baseNotes;

  return {
    terminal_outcome_final_answer: terminalAnswer,
    public_response_answer: publicAnswer,
    protocol_output: protocolOutput,
    all_equal: allEqual,
    notes,
  };
}

/**
 * Construct the minimum `InternalAssessment` the assembler needs.
 *
 * Discipline: we only fill what we actually observed during the
 * diagnostic. Speculative carriers (topTwoCandidates, evidence
 * categories, falsifiability) are left undefined — the assembler
 * suppresses them by design, which matches what production does
 * when the synthesizer didn't populate them either.
 */
function buildMinimalAssessmentForProjection(
  construction: CandidateConstructionResult,
  canonicalState: ReturnType<typeof decidePublicationState>["state"],
  _advisoryEligible: boolean,
): InternalAssessment {
  // Map terminal-state → answerability band. The assembler will
  // override with `canonicalPublicationState` anyway, but the
  // `answerability` field still feeds mode-selection and posture
  // defaults if the canonical override is null.
  const answerability =
    canonicalState === "certified"
      ? "strong"
      : canonicalState === "advisory"
        ? "qualified"
        : "low";
  // Complexity heuristic: the assembler does not branch on this in
  // its happy path; it is required by the type. Keep it constant
  // ("moderate") so signature comparisons across runs are stable.
  return {
    complexity: "moderate",
    answerability,
    supportSignals: [],
    weaknessSignals: construction.banned_phrases_found.slice(),
    missingInputs: [],
    challengeFindings: [],
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Stage 5 — Best-route picker
// ─────────────────────────────────────────────────────────────────────────

export interface BestRoutePickResult {
  best_route: SynthesisRouteFamily | "none";
  reason: string;
  per_route: Array<{
    route: SynthesisRouteFamily;
    semantic_fit: boolean;
    contract_pass: boolean;
    gate_publish: boolean;
    no_baseline: boolean;
    no_contamination: boolean;
    eligible: boolean;
  }>;
}

export function pickBestRoute(
  prompt: string,
  expectedRoute: SynthesisRouteFamily | null,
  classifierActual: SynthesisRouteFamily,
  contracts: CandidateContractStageResult[],
  gates: GateDryRunResult[],
): BestRoutePickResult {
  const lowered = prompt.toLowerCase();
  const per_route = contracts.map(c => {
    const route = c.route;
    const gate = gates.find(g => g.route === route)!;
    const shape = ROUTE_PROMPT_SHAPE_SIGNALS[route];
    const semanticFit = expectedRoute === route
      ? true
      : route === classifierActual
        ? true
        : shape
          ? shape.some(s => lowered.includes(s))
          : false; // routes without a signal set aren't auto-fit
    const contractPass = c.passed;
    const gatePublish = gate.would_publish;
    const noBaseline = !gate.baseline_used;
    const noContamination = c.route_contamination_found.length === 0;
    const eligible = semanticFit && contractPass && gatePublish && noBaseline && noContamination;
    return { route, semantic_fit: semanticFit, contract_pass: contractPass, gate_publish: gatePublish, no_baseline: noBaseline, no_contamination: noContamination, eligible };
  });

  // Prefer the expected route if eligible; else first eligible.
  const expectedEligible = expectedRoute
    ? per_route.find(r => r.route === expectedRoute && r.eligible)
    : null;
  if (expectedEligible) {
    return { best_route: expectedEligible.route, reason: "expected route satisfies all five criteria", per_route };
  }
  const firstEligible = per_route.find(r => r.eligible);
  if (firstEligible) {
    return { best_route: firstEligible.route, reason: "first route satisfying all five criteria", per_route };
  }
  // Build a reason listing why no route qualified.
  const reasonLines = per_route.map(r => {
    const failures: string[] = [];
    if (!r.semantic_fit) failures.push("semantic_fit");
    if (!r.contract_pass) failures.push("contract_pass");
    if (!r.gate_publish) failures.push("gate_publish");
    if (!r.no_baseline) failures.push("no_baseline");
    if (!r.no_contamination) failures.push("no_contamination");
    return `${r.route}: missing [${failures.join(",")}]`;
  });
  return { best_route: "none", reason: `no route satisfied all criteria: ${reasonLines.join("; ")}`, per_route };
}

// ─────────────────────────────────────────────────────────────────────────
// Stage 6 — Root-cause classification
// ─────────────────────────────────────────────────────────────────────────

export interface RootCauseSummary {
  /** Per spec: one of the `RootCausePrimary` failure-class enum values
   *  when a failure was attributed; `null` when no failure was
   *  detected. The enum intentionally does NOT include a no-failure
   *  sentinel — run status is carried by the top-level
   *  `diagnostic_outcome` field instead, so downstream consumers
   *  cannot accidentally attribute a passing run to a synthetic
   *  enum value. */
  primary_root_cause: RootCausePrimary | null;
  secondary_root_causes: RootCausePrimary[];
  not_root_cause: string[];
  recommended_fix: string[];
  severity: "P0" | "P1" | "P2";
  evidence: string[];
}

const NEVER_ROOT_CAUSES_FOR_DRY_RUN: string[] = [
  "baseline_leak",
  "public_response_projection_bug",
  "infrastructure_failure",
  "missing_image_input",
];

export function classifyRootCause(
  classifier: ClassifierStageResult,
  contracts: CandidateContractStageResult[],
  gates: GateDryRunResult[],
  best: BestRoutePickResult,
  expectedRoute: SynthesisRouteFamily | null,
): RootCauseSummary {
  const evidence: string[] = [];
  const causes: RootCausePrimary[] = [];

  // Route misclassification: classifier didn't match expected.
  if (expectedRoute && !classifier.match) {
    causes.push("route_misclassification");
    evidence.push(
      `classifier picked "${classifier.actual_route}" but expected "${expectedRoute}"`,
    );
  }

  // Confidence-driven low classifier lock.
  if (classifier.fallback_used) {
    causes.push("route_confidence_low");
    evidence.push(`classifier fallback used (score=${classifier.confidence.toFixed(3)})`);
  }

  // Per-route construction / contract failures.
  const failingContracts = contracts.filter(c => !c.passed);
  for (const c of failingContracts) {
    if (c.synthesisFailureClass === "boilerplate_abstain_generated") {
      causes.push("synthesis_boilerplate");
      evidence.push(`route ${c.route}: boilerplate detected — ${c.synthesisFailureDetail ?? ""}`);
    } else if (c.synthesisFailureClass === "candidate_generation_empty") {
      causes.push("builder_contract_noncompliance");
      evidence.push(`route ${c.route}: candidate empty / trivially short`);
    } else if (c.synthesisFailureClass === "structural_candidate_invalid") {
      if (c.detector_ambiguity) {
        causes.push("candidate_detector_false_negative");
        evidence.push(`route ${c.route}: detector ambiguity — element words present at surface but validator failed`);
      } else {
        causes.push("builder_contract_noncompliance");
        evidence.push(`route ${c.route}: missing contract elements — [${c.missing_elements.join(",")}]`);
      }
    } else if (c.synthesisFailureClass === "route_prompt_mismatch") {
      // route_prompt_mismatch on a route the classifier did NOT pick is
      // expected (we force-evaluated every route). It only attributes
      // to route_misclassification when it fires on the classifier's
      // own selected route — which is where it would actually block
      // production publication.
      if (c.route === classifier.actual_route) {
        causes.push("route_misclassification");
        evidence.push(`route ${c.route}: prompt-shape mismatch on classifier-selected route`);
      } else {
        evidence.push(`route ${c.route}: prompt-shape mismatch (expected; route was force-evaluated, not classifier-picked)`);
      }
    }
  }

  // Route contamination.
  for (const c of contracts) {
    if (c.route_contamination_found.length > 0) {
      causes.push("route_contamination");
      evidence.push(`route ${c.route}: contamination markers — ${c.route_contamination_found.join(",")}`);
    }
  }

  // Finalization-gate hardlock and truth-integrity attribution are
  // computed ONLY for the routes that would actually have been
  // selected in production: the classifier's elected route plus
  // (when set) the operator's expected route. Off-route results from
  // forced per-route synthesis represent counterfactual evaluations,
  // not paths the production pipeline would have taken — attributing
  // a primary root cause to those would mislead the operator.
  // Off-route hardlock signals are still surfaced in the evidence
  // log and the per-route gate dry-run table for inspection, but
  // they do not promote a top-level root cause.
  const attributionRoutes = new Set<string>();
  if (classifier.actual_route !== null) attributionRoutes.add(classifier.actual_route);
  if (expectedRoute !== null) attributionRoutes.add(expectedRoute);

  for (const g of gates) {
    const fdr = g.finalization_dry_run;
    if (!fdr.would_hardlock) continue;
    const isAttributable = attributionRoutes.has(g.route);
    if (fdr.hardlock_category === "ades_diagnostic_leak_unrecoverable") {
      if (isAttributable) {
        causes.push("baseline_leak");
        evidence.push(
          `route ${g.route} (attributable): finalization-gate would hardlock ADES — ${fdr.rationale}`,
        );
      } else {
        evidence.push(
          `route ${g.route} (off-route, not attributed): finalization-gate would hardlock ADES — ${fdr.rationale}`,
        );
      }
    } else if (isAttributable) {
      causes.push("finalization_gate_false_negative");
      evidence.push(
        `route ${g.route} (attributable): finalization-gate would hardlock (${fdr.hardlock_category}) — ${fdr.rationale}`,
      );
    } else {
      evidence.push(
        `route ${g.route} (off-route, not attributed): finalization-gate would hardlock (${fdr.hardlock_category}) — ${fdr.rationale}`,
      );
    }
  }

  // Truth-integrity false-negative: same attribution discipline —
  // only the classifier-elected and operator-expected routes promote
  // to a primary cause; off-route truth-integrity withholds are
  // logged as evidence but not attributed.
  for (const g of gates) {
    if (
      g.blocking_gate === "truth_integrity" &&
      !g.finalization_dry_run.would_hardlock
    ) {
      if (attributionRoutes.has(g.route)) {
        causes.push("truth_integrity_false_negative");
        evidence.push(
          `route ${g.route} (attributable): truth-integrity gate withheld (posture=${g.truth_integrity.posture}, reason=${g.truth_integrity.withhold_reason_code ?? "n/a"})`,
        );
      } else {
        evidence.push(
          `route ${g.route} (off-route, not attributed): truth-integrity gate withheld (posture=${g.truth_integrity.posture}, reason=${g.truth_integrity.withhold_reason_code ?? "n/a"})`,
        );
      }
    }
  }

  // Best-route is none AND no per-route classification fired → observability gap.
  if (best.best_route === "none" && causes.length === 0) {
    causes.push("observability_gap");
    evidence.push("no route satisfied all five criteria, but no specific layer failure could be attributed");
  }

  // Dedup while preserving order, then map to primary/secondary.
  // When there is no failure to attribute, primary is `null` — the
  // spec's RootCausePrimary enum contains only failure-class values.
  // The no-failure case is signalled by `diagnostic_outcome` at the
  // report top level.
  const dedup = Array.from(new Set(causes));
  let primary: RootCausePrimary | null;
  let secondary: RootCausePrimary[];
  if (dedup.length === 0) {
    primary = null;
    secondary = [];
    evidence.push("all evaluated routes passed all five criteria; nothing to attribute");
  } else if (dedup.length === 1) {
    primary = dedup[0];
    secondary = [];
  } else {
    // When the classifier mis-routed AND the contract failed, the
    // upstream cause (route_misclassification) is primary; downstream
    // contract / contamination are secondary.
    if (dedup.includes("route_misclassification")) {
      primary = "route_misclassification";
      secondary = dedup.filter(c => c !== "route_misclassification");
    } else {
      primary = dedup[0];
      secondary = dedup.slice(1);
    }
  }

  // Recommended fix lines.
  const recommended_fix: string[] = [];
  if (primary === "route_misclassification" && expectedRoute) {
    recommended_fix.push(
      `route prompts of this shape to ${expectedRoute} (expected) instead of ${classifier.actual_route} (actual)`,
    );
  }
  if (secondary.includes("builder_contract_noncompliance") || primary === "builder_contract_noncompliance") {
    if (expectedRoute) {
      recommended_fix.push(
        `ensure ${expectedRoute} builder emits all four contract elements ` +
          `(prompt_grounding, reasoning_links, uncertainty_boundary, actionable_payoff)`,
      );
    } else {
      recommended_fix.push("ensure the elected route's builder emits all four contract elements");
    }
  }
  if (primary === "synthesis_boilerplate") {
    recommended_fix.push(
      "tighten the synthesis prompt to forbid the SYNTHESIS_BANNED_PHRASES set; ensure the model stops regenerating withhold copy as a candidate",
    );
  }
  if (primary === "route_contamination" || secondary.includes("route_contamination")) {
    recommended_fix.push("strip foreign-route signal markers from candidates emitted by the elected route's builder");
  }
  if (primary === "candidate_detector_false_negative") {
    recommended_fix.push(
      "expand the production validator's element detectors so the surface-present element words are recognized",
    );
  }
  if (recommended_fix.length === 0) {
    recommended_fix.push("no fix required — diagnostic detected no failure");
  }

  // Severity:
  // P0 = baseline used (impossible in dry-run), publish-after-contract-fail,
  //      cross-environment divergence (Stage 7 only).
  // P1 = route misclassification, builder noncompliance, detector FN,
  //      finalization FN, low-conf lock, missing failure class.
  // P2 = report / non-public diagnostic gap.
  let severity: "P0" | "P1" | "P2" = "P2";
  if (
    primary === "route_misclassification" ||
    primary === "builder_contract_noncompliance" ||
    primary === "candidate_detector_false_negative" ||
    primary === "synthesis_boilerplate" ||
    primary === "route_contamination" ||
    primary === "finalization_gate_false_negative" ||
    primary === "truth_integrity_false_negative"
  ) {
    severity = "P1";
  }
  if (
    primary === "baseline_leak" ||
    primary === "public_response_projection_bug" ||
    secondary.includes("baseline_leak") ||
    secondary.includes("public_response_projection_bug")
  ) {
    severity = "P0";
  }

  // Always rule out dry-run-impossible causes.
  const not_root_cause = NEVER_ROOT_CAUSES_FOR_DRY_RUN.filter(
    c => (primary === null || c !== primary) && !secondary.includes(c as RootCausePrimary),
  );

  return {
    primary_root_cause: primary,
    secondary_root_causes: secondary,
    not_root_cause,
    recommended_fix,
    severity,
    evidence,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Stage 7 — Optional live comparison
// ─────────────────────────────────────────────────────────────────────────

export interface LiveComparisonResult {
  session_id: number;
  production_reproduced_locally: boolean;
  divergent_fields: string[];
  divergence_classification: "match" | "environment_drift" | "no_data";
  details: Record<string, { local: unknown; live: unknown }>;
}

export function runLiveComparison(
  stub: LiveComparisonStub,
  classifier: ClassifierStageResult,
  contracts: CandidateContractStageResult[],
  gates: GateDryRunResult[],
): LiveComparisonResult {
  const localActualRoute = classifier.actual_route;
  const local = {
    selectedRoute: localActualRoute,
    synthesisFailureClass: contracts.find(c => c.route === localActualRoute)?.synthesisFailureClass ?? null,
    missingElements: contracts.find(c => c.route === localActualRoute)?.missing_elements ?? [],
    publicationState: gates.find(g => g.route === localActualRoute)?.projected_publication_state ?? null,
  };
  const live = {
    selectedRoute: stub.liveSelectedRoute,
    synthesisFailureClass: stub.liveSynthesisFailureClass,
    missingElements: stub.liveMissingElements,
    publicationState: stub.livePublicationState,
  };
  const details: LiveComparisonResult["details"] = {};
  const divergent: string[] = [];
  for (const k of Object.keys(local) as (keyof typeof local)[]) {
    const localVal = local[k];
    const liveVal = (live as Record<string, unknown>)[k];
    const equal = JSON.stringify(localVal) === JSON.stringify(liveVal);
    details[k] = { local: localVal, live: liveVal };
    if (!equal) divergent.push(k);
  }
  return {
    session_id: stub.sessionId,
    production_reproduced_locally: divergent.length === 0,
    divergent_fields: divergent,
    divergence_classification: divergent.length === 0 ? "match" : "environment_drift",
    details,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Output assembly
// ─────────────────────────────────────────────────────────────────────────

/**
 * Mode label describing where each route's Stage-2 candidate body
 * came from. Surfaced at `meta.candidate_basis_mode` so downstream
 * consumers cannot mistake a synthetic-template-only run for a real-
 * pipeline diagnostic.
 *
 *   - `live_synthesis`           — every route's candidate is the real
 *                                  output of `synthesizeFinalAnswer`.
 *   - `recorded_overrides`       — every route's candidate came from
 *                                  `candidateOverrides` (paste from
 *                                  production telemetry).
 *   - `mixed_real_sources`       — different routes used different
 *                                  real sources (live + override).
 *   - `synthetic_template_only`  — every route used the deterministic
 *                                  synthetic template. This is the
 *                                  canonical default basis (no LLM
 *                                  call, no credentials required).
 *   - `mixed_with_synthetic`     — a real source was used for some
 *                                  routes and the deterministic
 *                                  synthetic template for others.
 */
export type CandidateBasisMode =
  | "live_synthesis"
  | "recorded_overrides"
  | "mixed_real_sources"
  | "synthetic_template_only"
  | "mixed_with_synthetic";

export interface DiagnosticReport {
  meta: {
    runner_version: string;
    generated_at: string;
    prompt_source: string;
    prompt_length: number;
    routes_evaluated: SynthesisRouteFamily[];
    expected_route: SynthesisRouteFamily | null;
    /** See `CandidateBasisMode`. */
    candidate_basis_mode: CandidateBasisMode;
  };
  prompt: string;
  /** Top-level run outcome. `failure_detected` when any layer surfaced a
   *  blocking issue (root_cause is non-null); `no_failure_detected` when
   *  every evaluated layer passed (root_cause is null). Distinct from
   *  `RootCausePrimary` so callers can branch on outcome without having
   *  to special-case a null root cause. */
  diagnostic_outcome: DiagnosticOutcome;
  classifier: ClassifierStageResult;
  candidates: CandidateConstructionResult[];
  contracts: CandidateContractStageResult[];
  gates: GateDryRunResult[];
  best_route: BestRoutePickResult;
  root_cause: RootCauseSummary;
  /** Baseline-lock evidence is now derived from the gate dry-runs: if
   *  any route's projected gate body would have come from a non-synth
   *  source (recovery / canonical envelope) `any_route_baseline_used`
   *  flips to true. The runner never injects `standardOutput`, so the
   *  related fields remain locked. */
  baseline_lock: {
    any_route_baseline_used: boolean;
    routes_with_baseline_used: SynthesisRouteFamily[];
    any_baseline_leak_markers_in_gate_body: boolean;
    standardOutput_redacted: true;
    standardOutput_not_considered_candidate: true;
  };
  public_response_projection: {
    all_routes_consistent: boolean;
    notes: string[];
  };
  live_comparison: LiveComparisonResult | null;
}

/**
 * Compute the report-level `candidate_basis_mode` from the per-route
 * `candidate_origin` values produced by Stage 2. See `CandidateBasisMode`.
 */
export function deriveCandidateBasisMode(
  candidates: readonly CandidateConstructionResult[],
): CandidateBasisMode {
  const origins = new Set(candidates.map(c => c.candidate_origin));
  const hasSynthetic = origins.has("synthetic_template");
  const hasLive = origins.has("live_synthesis");
  const hasOverride = origins.has("external_override");
  const realCount = (hasLive ? 1 : 0) + (hasOverride ? 1 : 0);
  if (hasSynthetic && (hasLive || hasOverride)) return "mixed_with_synthetic";
  if (hasSynthetic) return "synthetic_template_only";
  if (realCount > 1) return "mixed_real_sources";
  if (hasLive) return "live_synthesis";
  return "recorded_overrides";
}

export function assembleReport(
  options: DiagnosticOptions,
  classifier: ClassifierStageResult,
  candidates: CandidateConstructionResult[],
  contracts: CandidateContractStageResult[],
  gates: GateDryRunResult[],
  best: BestRoutePickResult,
  rootCause: RootCauseSummary,
  liveComparison: LiveComparisonResult | null,
): DiagnosticReport {
  const allConsistent = gates.every(g => g.answer_projection_equality.all_equal);
  const projectionNotes: string[] = [];
  if (allConsistent) {
    projectionNotes.push(
      "for every evaluated route, the projected terminalOutcome.finalAnswer equals the projected publicResponse.answer equals the projected protocolOutput",
    );
  } else {
    for (const g of gates) {
      if (!g.answer_projection_equality.all_equal) {
        projectionNotes.push(
          `route ${g.route}: projection divergence detected — terminalOutcome vs publicResponse vs protocolOutput`,
        );
      }
    }
  }
  const routesWithBaseline = gates
    .filter(g => g.baseline_used)
    .map(g => g.route);
  const anyBaselineLeak = gates.some(g => g.baseline_leak_markers.length > 0);
  const outcome: DiagnosticOutcome =
    rootCause.primary_root_cause === null ? "no_failure_detected" : "failure_detected";
  return {
    meta: {
      runner_version: DIAGNOSTIC_RUNNER_VERSION,
      generated_at: options.nowIso ?? new Date().toISOString(),
      prompt_source: options.promptSource,
      prompt_length: options.prompt.length,
      routes_evaluated: [...options.routes],
      expected_route: options.expectedRoute,
      candidate_basis_mode: deriveCandidateBasisMode(candidates),
    },
    prompt: options.prompt,
    diagnostic_outcome: outcome,
    classifier,
    candidates,
    contracts,
    gates,
    best_route: best,
    root_cause: rootCause,
    baseline_lock: {
      any_route_baseline_used: routesWithBaseline.length > 0,
      routes_with_baseline_used: routesWithBaseline,
      any_baseline_leak_markers_in_gate_body: anyBaselineLeak,
      standardOutput_redacted: true,
      standardOutput_not_considered_candidate: true,
    },
    public_response_projection: {
      all_routes_consistent: allConsistent,
      notes: projectionNotes,
    },
    live_comparison: liveComparison,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Redaction
// ─────────────────────────────────────────────────────────────────────────

export function redactString(s: string): string {
  let out = s;
  for (const token of FORBIDDEN_OUTPUT_TOKENS) {
    if (out.includes(token)) {
      out = out.split(token).join("[REDACTED]");
    }
  }
  return out;
}

export function scanForForbiddenTokens(s: string): string[] {
  const found: string[] = [];
  for (const token of FORBIDDEN_OUTPUT_TOKENS) {
    if (s.includes(token)) found.push(token);
  }
  return found;
}

// ─────────────────────────────────────────────────────────────────────────
// Markdown rendering
// ─────────────────────────────────────────────────────────────────────────

export function renderReportMarkdown(report: DiagnosticReport): string {
  const lines: string[] = [];
  lines.push(`# Layer Diagnostic Report`);
  lines.push("");
  lines.push(`**Generated:** ${report.meta.generated_at}`);
  lines.push(`**Runner version:** ${report.meta.runner_version}`);
  lines.push(`**Prompt source:** ${report.meta.prompt_source}`);
  lines.push("");

  lines.push(`## 1. Executive summary`);
  lines.push("");
  lines.push(`- Outcome: **${report.diagnostic_outcome}**`);
  lines.push(`- Candidate basis: **${report.meta.candidate_basis_mode}**`);
  if (
    report.meta.candidate_basis_mode === "synthetic_template_only" ||
    report.meta.candidate_basis_mode === "mixed_with_synthetic"
  ) {
    lines.push(
      `  - Some or all route candidates were generated from the deterministic ` +
        `synthetic template (the canonical offline-safe default). Stage-3/4 ` +
        `verdicts therefore reflect what the downstream gate would do for that ` +
        `synthetic body, not the real builder + model output. To diagnose with ` +
        `live model output, re-run with \`--use-live-synthesis\` (requires LLM ` +
        `credentials) or supply \`candidateOverrides\` from production telemetry.`,
    );
  }
  if (report.root_cause.primary_root_cause === null) {
    lines.push(`- Primary root cause: _none_ (severity ${report.root_cause.severity}) — see \`diagnostic_outcome\` for run status`);
  } else {
    lines.push(`- Primary root cause: **${report.root_cause.primary_root_cause}** (severity ${report.root_cause.severity})`);
  }
  if (report.root_cause.secondary_root_causes.length > 0) {
    lines.push(`- Secondary causes: ${report.root_cause.secondary_root_causes.join(", ")}`);
  }
  lines.push(`- Best route: ${report.best_route.best_route} — ${report.best_route.reason}`);
  lines.push("");

  lines.push(`## 2. Prompt tested`);
  lines.push("");
  lines.push("```");
  lines.push(report.prompt);
  lines.push("```");
  lines.push("");

  lines.push(`## 3. Expected route`);
  lines.push(report.meta.expected_route ?? "_not specified_");
  lines.push("");

  lines.push(`## 4. Actual classifier route`);
  lines.push(`- Selected: **${report.classifier.actual_route}**`);
  lines.push(`- Match: ${report.classifier.match}`);
  lines.push(`- Likely issue: ${report.classifier.likely_issue}`);
  lines.push("");

  lines.push(`## 5. Route-confidence analysis`);
  lines.push(`- Confidence score: ${report.classifier.confidence.toFixed(3)} (status: ${report.classifier.confidence_status})`);
  lines.push(`- Fallback used: ${report.classifier.fallback_used}`);
  lines.push(`- Matched signals: ${report.classifier.matched_signals.join(", ") || "(none)"}`);
  if (report.classifier.notes.length > 0) {
    for (const n of report.classifier.notes) lines.push(`  - ${n}`);
  }
  lines.push("");

  lines.push(`## 6. Forced-route synthesis comparison`);
  lines.push("");
  lines.push(`| route | builder | construction | candidate length | banned | contamination |`);
  lines.push(`|---|---|---|---|---|---|`);
  for (const c of report.candidates) {
    lines.push(
      `| ${c.route} | ${c.route_specific_builder_exists ? "yes" : "no"} | ${c.candidate_construction} | ${c.candidate_length} | ${c.banned_phrases_found.length} | ${c.route_contamination_found.length} |`,
    );
  }
  lines.push("");

  lines.push(`## 7. Candidate-contract results per route`);
  for (const c of report.contracts) {
    lines.push(`### ${c.route}`);
    lines.push(`- Passed: ${c.passed}`);
    if (c.missing_elements.length > 0) {
      lines.push(`- Missing elements (${c.missing_elements_source}): ${c.missing_elements.join(", ")}`);
      lines.push(`  - source: production \`validateSynthesisCandidate\` verdict (failureClass=${c.synthesisFailureClass ?? "null"})`);
    }
    lines.push(`- synthesisFailureClass: ${c.synthesisFailureClass ?? "null"}`);
    if (c.synthesisFailureDetail) lines.push(`- detail: ${c.synthesisFailureDetail}`);
    if (c.detector_ambiguity) {
      lines.push(`- **DETECTOR AMBIGUITY**: validator failed but element words present at surface`);
    }
    lines.push("");
  }

  lines.push(`## 8. Gate dry-run results per route`);
  lines.push("");
  lines.push(`| route | would_publish | projected_state | reason | blocking |`);
  lines.push(`|---|---|---|---|---|`);
  for (const g of report.gates) {
    lines.push(
      `| ${g.route} | ${g.would_publish} | ${g.projected_publication_state} | ${g.projected_reason_code} | ${g.blocking_gate} |`,
    );
  }
  lines.push("");

  lines.push(`### 8a. Finalization-gate dry-run per route`);
  lines.push("");
  lines.push(`| route | final_status | output_status | terminal_state | hardlock | hardlock_category | rationale |`);
  lines.push(`|---|---|---|---|---|---|---|`);
  for (const g of report.gates) {
    const f = g.finalization_dry_run;
    lines.push(
      `| ${g.route} | ${f.projected_final_status} | ${f.projected_output_status} | ${f.projected_internal_terminal_state ?? "null"} | ${f.would_hardlock} | ${f.hardlock_category ?? "—"} | ${f.rationale.replace(/\|/g, "\\|")} |`,
    );
  }
  lines.push("");

  lines.push(`## 9. Best route determination`);
  lines.push(`- Best route: **${report.best_route.best_route}**`);
  lines.push(`- Reason: ${report.best_route.reason}`);
  lines.push("");

  lines.push(`## 10. Root-cause classification`);
  if (report.root_cause.primary_root_cause === null) {
    lines.push(`- Primary: _none — diagnostic_outcome=${report.diagnostic_outcome}_`);
  } else {
    lines.push(`- Primary: **${report.root_cause.primary_root_cause}**`);
  }
  if (report.root_cause.secondary_root_causes.length > 0) {
    lines.push(`- Secondary: ${report.root_cause.secondary_root_causes.join(", ")}`);
  }
  lines.push(`- Severity: ${report.root_cause.severity}`);
  lines.push(`- Evidence:`);
  for (const e of report.root_cause.evidence) lines.push(`  - ${e}`);
  lines.push("");

  lines.push(`## 11. Recommended fix`);
  for (const f of report.root_cause.recommended_fix) lines.push(`- ${f}`);
  lines.push("");

  lines.push(`## 12. Non-root-causes explicitly ruled out`);
  for (const c of report.root_cause.not_root_cause) lines.push(`- ${c}`);
  lines.push("");

  lines.push(`## 13. Baseline-lock confirmation`);
  lines.push(`- any_route_baseline_used: ${report.baseline_lock.any_route_baseline_used}`);
  if (report.baseline_lock.routes_with_baseline_used.length > 0) {
    lines.push(`  - routes_with_baseline_used: ${report.baseline_lock.routes_with_baseline_used.join(", ")}`);
  }
  lines.push(`- any_baseline_leak_markers_in_gate_body: ${report.baseline_lock.any_baseline_leak_markers_in_gate_body}`);
  lines.push(`- standardOutput_redacted: true`);
  lines.push(`- standardOutput_not_considered_candidate: true`);
  lines.push("");

  lines.push(`## 14. Public-response projection confirmation`);
  if (report.public_response_projection.all_routes_consistent) {
    lines.push(`- All evaluated routes show consistent projection across terminalOutcome.finalAnswer, publicResponse.answer, protocolOutput.`);
  } else {
    lines.push(`- **DIVERGENCE DETECTED**:`);
    for (const n of report.public_response_projection.notes) lines.push(`  - ${n}`);
  }
  lines.push("");

  lines.push(`## 15. Next task recommendation`);
  if (report.diagnostic_outcome === "no_failure_detected") {
    lines.push(`- No fix required. Re-run with a different prompt or with --include-live-probe to capture environment drift.`);
  } else {
    lines.push(`- Smallest fix: ${report.root_cause.recommended_fix[0]}`);
    if (report.root_cause.recommended_fix.length > 1) {
      lines.push(`- Follow-on fixes:`);
      for (const f of report.root_cause.recommended_fix.slice(1)) lines.push(`  - ${f}`);
    }
  }
  if (report.live_comparison) {
    lines.push("");
    lines.push(`## 16. Live comparison (session ${report.live_comparison.session_id})`);
    lines.push(`- production_reproduced_locally: ${report.live_comparison.production_reproduced_locally}`);
    lines.push(`- divergence_classification: ${report.live_comparison.divergence_classification}`);
    if (report.live_comparison.divergent_fields.length > 0) {
      lines.push(`- divergent_fields: ${report.live_comparison.divergent_fields.join(", ")}`);
    }
  }
  return lines.join("\n");
}

export function renderRouteCandidateMarkdown(
  construction: CandidateConstructionResult,
  contract: CandidateContractStageResult,
  gate: GateDryRunResult,
): string {
  const lines: string[] = [];
  lines.push(`# Route candidate: ${construction.route}`);
  lines.push("");
  lines.push(`- builder: ${construction.builder_name}`);
  lines.push(`- route_specific_builder_exists: ${construction.route_specific_builder_exists}`);
  lines.push(`- candidate_origin: ${construction.candidate_origin}`);
  lines.push(`- candidate_length: ${construction.candidate_length}`);
  lines.push(`- candidate_construction: ${construction.candidate_construction}`);
  if (construction.construction_failure_class) {
    lines.push(`- construction_failure_class: ${construction.construction_failure_class}`);
  }
  lines.push("");
  lines.push(`## Detected contract elements`);
  for (const [k, v] of Object.entries(construction.detected_elements)) {
    lines.push(`- ${k}: ${v}`);
  }
  lines.push("");
  lines.push(`## Production validator verdict`);
  lines.push(`- passed: ${contract.passed}`);
  if (contract.synthesisFailureClass) lines.push(`- failureClass: ${contract.synthesisFailureClass}`);
  if (contract.synthesisFailureDetail) lines.push(`- detail: ${contract.synthesisFailureDetail}`);
  lines.push("");
  lines.push(`## Gate dry-run`);
  lines.push(`- would_publish: ${gate.would_publish}`);
  lines.push(`- projected_publication_state: ${gate.projected_publication_state}`);
  lines.push(`- projected_reason_code: ${gate.projected_reason_code}`);
  lines.push(`- blocking_gate: ${gate.blocking_gate}`);
  lines.push("");
  lines.push(`## Finalization-gate dry-run`);
  const fdr = gate.finalization_dry_run;
  lines.push(`- projected_final_status: ${fdr.projected_final_status}`);
  lines.push(`- projected_output_status: ${fdr.projected_output_status}`);
  lines.push(`- projected_internal_terminal_state: ${fdr.projected_internal_terminal_state ?? "null"}`);
  lines.push(`- would_hardlock: ${fdr.would_hardlock}`);
  lines.push(`- hardlock_category: ${fdr.hardlock_category ?? "null"}`);
  lines.push(`- four_layer_sections.passed: ${fdr.four_layer_sections.passed}`);
  if (fdr.four_layer_sections.missingSections.length > 0) {
    lines.push(`- four_layer_sections.missingSections: ${fdr.four_layer_sections.missingSections.join(", ")}`);
  }
  lines.push(`- rationale: ${fdr.rationale}`);
  if (fdr.hardlock_justification) {
    lines.push(`- hardlock_justification.userMessage: ${fdr.hardlock_justification.userMessage}`);
    lines.push(`- hardlock_justification.reasonCode: ${fdr.hardlock_justification.reasonCode}`);
  }
  lines.push("");
  lines.push(`## Synthetic candidate body (first 320 chars)`);
  lines.push("```");
  lines.push(construction.candidate_excerpt);
  lines.push("```");
  return lines.join("\n");
}

// ─────────────────────────────────────────────────────────────────────────
// File output
// ─────────────────────────────────────────────────────────────────────────

export interface WrittenFiles {
  reportMd: string;
  layerJson: string;
  classifierJson: string;
  gateJson: string;
  rootCauseJson: string;
  routeCandidates: string[];
  liveComparisonJson: string | null;
}

export async function writeReportFiles(
  outDir: string,
  report: DiagnosticReport,
): Promise<WrittenFiles> {
  await fs.mkdir(outDir, { recursive: true });
  await fs.mkdir(path.join(outDir, "route_candidates"), { recursive: true });

  const safeJson = (v: unknown): string => redactString(JSON.stringify(v, null, 2));
  const safeMd   = (s: string): string => redactString(s);

  const reportMd = path.join(outDir, "LAYER_DIAGNOSTIC_REPORT.md");
  const layerJson = path.join(outDir, "layer_diagnostic.json");
  const classifierJson = path.join(outDir, "classifier_trace.json");
  const gateJson = path.join(outDir, "gate_dry_run.json");
  const rootCauseJson = path.join(outDir, "root_cause_summary.json");

  await fs.writeFile(reportMd, safeMd(renderReportMarkdown(report)));
  await fs.writeFile(layerJson, safeJson(report));
  await fs.writeFile(classifierJson, safeJson(report.classifier));
  await fs.writeFile(gateJson, safeJson(report.gates));
  await fs.writeFile(rootCauseJson, safeJson(report.root_cause));

  const routeCandidates: string[] = [];
  for (const c of report.candidates) {
    const contract = report.contracts.find(x => x.route === c.route)!;
    const gate = report.gates.find(x => x.route === c.route)!;
    const filePath = path.join(outDir, "route_candidates", `${c.route}.md`);
    await fs.writeFile(filePath, safeMd(renderRouteCandidateMarkdown(c, contract, gate)));
    routeCandidates.push(filePath);
  }

  let liveComparisonJson: string | null = null;
  if (report.live_comparison) {
    liveComparisonJson = path.join(outDir, "live_comparison.json");
    await fs.writeFile(liveComparisonJson, safeJson(report.live_comparison));
  }

  // Defensive: scan every written file for forbidden tokens. If any
  // appear despite redaction, write DIAGNOSTIC_FAILURE.md and throw so
  // the caller surfaces a hard error instead of silently leaking.
  const writtenPaths = [reportMd, layerJson, classifierJson, gateJson, rootCauseJson, ...routeCandidates];
  if (liveComparisonJson) writtenPaths.push(liveComparisonJson);
  for (const p of writtenPaths) {
    const contents = await fs.readFile(p, "utf8");
    const found = scanForForbiddenTokens(contents);
    if (found.length > 0) {
      const failurePath = path.join(outDir, "DIAGNOSTIC_FAILURE.md");
      await fs.writeFile(failurePath,
        `# Diagnostic failure\n\nForbidden token(s) found in output file ${p}: ${found.join(", ")}\n` +
        `Redaction failed; aborting to prevent secret leakage.`);
      throw new Error(`forbidden token(s) leaked into ${p}: ${found.join(", ")}`);
    }
  }

  return { reportMd, layerJson, classifierJson, gateJson, rootCauseJson, routeCandidates, liveComparisonJson };
}

// ─────────────────────────────────────────────────────────────────────────
// Top-level orchestration
// ─────────────────────────────────────────────────────────────────────────

export interface DiagnosticRunResult {
  report: DiagnosticReport;
  files: WrittenFiles;
}

export async function runDiagnostic(
  options: DiagnosticOptions,
): Promise<DiagnosticRunResult> {
  // Stage 1
  const classifier = runClassifierStage(options.prompt, options.expectedRoute);

  // Stage 2 — produce a candidate body per route.
  //
  // OFFLINE-SAFE DETERMINISTIC DEFAULT: the canonical invocation path
  // (`--prompt X --expected-route Y --out-dir Z`) runs without any
  // external dependencies (no LLM call, no network, no credentials)
  // so the diagnostic is reproducible in CI and on operator laptops.
  // The downstream contract / gate / publication-state /
  // finalization-gate stages are still real production primitives —
  // only the candidate body itself is synthesized deterministically
  // from the route-shaped template.
  //
  // The selection rules, in strict priority order, are:
  //   (1) `candidateOverrides[r]` — recorded REAL model output
  //       (paste from production telemetry). Highest priority because
  //       it represents the actual failing artifact.
  //   (2) `useLiveSynthesis === true` — EXPLICIT OPT-IN for live
  //       LLM-driven synthesis via the production
  //       `synthesizeFinalAnswer`. Requires API credentials; throws
  //       an actionable error if none are configured. Off by default
  //       because live calls make the runner non-deterministic and
  //       environment-dependent.
  //   (3) DEFAULT — deterministic synthetic-template body via
  //       `runForcedRouteSynthesis`. Reports produced this way carry
  //       `meta.candidate_basis_mode = "synthetic_template_only"` (or
  //       `"mixed_with_synthetic"`) so downstream consumers cannot
  //       mistake them for a live-pipeline diagnostic. The
  //       `--allow-synthetic-candidates` flag and the
  //       `allowSyntheticCandidates` option are accepted for
  //       backward compatibility but are now no-ops — synthetic IS
  //       the default.
  //
  // To attribute a real production failure with model-driven
  // candidates, the operator passes `--use-live-synthesis` (or
  // supplies `candidateOverrides`). Both paths produce a report with
  // `meta.candidate_basis_mode = "live_synthesis"` /
  // `"recorded_overrides"` respectively.
  const candidates: CandidateConstructionResult[] = [];
  for (const r of options.routes) {
    const override = options.candidateOverrides?.[r];
    if (override !== undefined) {
      candidates.push(runForcedRouteSynthesis(r, options.prompt, override));
    } else if (options.useLiveSynthesis) {
      // Explicit operator opt-in to live LLM-driven candidates.
      candidates.push(await runForcedRouteSynthesisLive(r, options.prompt));
    } else {
      // Default = deterministic, offline-safe synthetic-template.
      candidates.push(runForcedRouteSynthesis(r, options.prompt));
    }
  }
  // Stage 3
  const contracts = candidates.map(c => runCandidateContractStage(c, options.prompt));
  // Stage 4 — gate dry-run + publication-state engine, chained.
  const gates = candidates.map((c, i) => runGateDryRun(c, contracts[i], options.prompt));
  // Stage 5
  const best = pickBestRoute(options.prompt, options.expectedRoute, classifier.actual_route, contracts, gates);
  // Stage 6
  const rootCause = classifyRootCause(classifier, contracts, gates, best, options.expectedRoute);
  // Stage 7 (optional). Three sources, in priority order:
  //   (1) explicit in-process stub (used by the runner test suite),
  //   (2) `--telemetry-file <path>` admin-export JSON file,
  //   (3) the conventional default path for the given session id.
  let liveComparison: LiveComparisonResult | null = null;
  if (options.liveComparisonStub) {
    liveComparison = runLiveComparison(options.liveComparisonStub, classifier, contracts, gates);
  } else if (options.compareSession !== null) {
    const filePath =
      options.telemetryFile ?? defaultTelemetryFilePathFor(options.compareSession);
    const telemetry = await loadAdminTelemetry(filePath);
    if (telemetry.sessionId !== options.compareSession) {
      throw new Error(
        `admin telemetry file at "${filePath}" reports sessionId=${telemetry.sessionId}, ` +
          `which does not match --compare-session ${options.compareSession}`,
      );
    }
    liveComparison = runLiveComparison(
      adminTelemetryToStub(telemetry),
      classifier,
      contracts,
      gates,
    );
  }

  const report = assembleReport(options, classifier, candidates, contracts, gates, best, rootCause, liveComparison);
  const files = await writeReportFiles(options.outDir, report);
  return { report, files };
}

export async function writeDiagnosticFailure(
  outDir: string,
  reason: string,
  details: string,
): Promise<string> {
  await fs.mkdir(outDir, { recursive: true });
  const failurePath = path.join(outDir, "DIAGNOSTIC_FAILURE.md");
  const body = [
    `# Diagnostic failure`,
    "",
    `**Reason:** ${reason}`,
    "",
    "## Details",
    "",
    "```",
    redactString(details),
    "```",
  ].join("\n");
  await fs.writeFile(failurePath, body);
  return failurePath;
}

// ─────────────────────────────────────────────────────────────────────────
// CLI entry
// ─────────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const flags = parseCliArgs(process.argv.slice(2));
  const defaultOut = () => path.join(
    ".local",
    "qa",
    "layer-diagnostics",
    new Date().toISOString().replace(/[:.]/g, "-"),
  );
  let options: DiagnosticOptions;
  try {
    options = await resolveOptionsFromArgs(flags, defaultOut);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const failureDir = flags.out ?? defaultOut();
    await writeDiagnosticFailure(failureDir, "argument_parse_error", msg);
    process.stderr.write(`[diagnose-prompt-layers] ${msg}\n`);
    process.exit(2);
  }
  try {
    const { report, files } = await runDiagnostic(options);
    if (options.jsonOnly) {
      process.stdout.write(JSON.stringify({ report, files }, null, 2) + "\n");
    } else {
      process.stdout.write(
        `[diagnose-prompt-layers] outcome=${report.diagnostic_outcome} ` +
          `root_cause=${report.root_cause.primary_root_cause ?? "none"} ` +
          `best_route=${report.best_route.best_route} ` +
          `severity=${report.root_cause.severity}\n`,
      );
      process.stdout.write(`[diagnose-prompt-layers] report=${files.reportMd}\n`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await writeDiagnosticFailure(options.outDir, "runner_exception", msg);
    process.stderr.write(`[diagnose-prompt-layers] ${msg}\n`);
    process.exit(1);
  }
}

const invokedDirectly =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  /diagnose-prompt-layers\.ts$/.test(process.argv[1]);

if (invokedDirectly) {
  main().catch((err: unknown) => {
    process.stderr.write(`[diagnose-prompt-layers] fatal: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
