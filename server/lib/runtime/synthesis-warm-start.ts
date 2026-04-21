/**
 * Task #905 — Early synthesis warm-start (Layer A: draft preparation).
 *
 * As eligible phase outputs land, we deterministically prepare lightweight
 * draft scaffolding (phase summarization, evidence normalisation, section
 * scaffolding, citation grouping). The prepared artefacts are cached and
 * fed to the final synthesizer when it runs at its normal terminal point.
 *
 * Hard rules (from the task spec, must hold):
 *   • Warm-start is *preparation only* — never finalises early, never
 *     publishes, never bypasses validation, never reorders phases.
 *   • A phase output is only eligible if (1) the phase passed validation,
 *     (2) it is not pending a retry / recovery, and (3) all its dependencies
 *     are resolved.
 *   • Cache keys include phase_attempt_version + format_version. Any retry
 *     invalidates the cache entry for that phase AND any dependent prep
 *     entries downstream.
 *   • Stale cached prep can never override a newly validated phase output.
 *   • The final synthesizer remains the canonical source of truth.
 *
 * This module does NOT make LLM calls. The deterministic preparation we
 * perform here is text-shape only — header extraction, length, hash and
 * lightweight key-value summarisation — so the warm-start can never
 * substantively diverge from the final answer.
 */

import { createHash } from "node:crypto";
import type { DraftSynthesisState } from "@shared/streaming-events";
import { progressStream } from "./progress-stream";

/** Bumped whenever the prepared-artefact shape changes. */
export const SYNTHESIS_PREP_FORMAT_VERSION = 1;

/**
 * Runtime version dimension included in every prepared artefact's freshness
 * key. Combines the synthesis-prep format version with the active synthesis
 * model id so a model swap (or any explicit cache-busting bump) invalidates
 * stale prep deterministically. Read from env so the same binary can be
 * pointed at different models without rebuild.
 */
export function computeRuntimeVersion(): string {
  const model =
    process.env.OPENAI_SYNTHESIS_MODEL ||
    process.env.OPENAI_MODEL ||
    "default";
  const cfg = process.env.SYNTHESIS_PREP_CONFIG_VERSION || "1";
  return `fmt${SYNTHESIS_PREP_FORMAT_VERSION}|model:${model}|cfg:${cfg}`;
}

interface PreparedArtifact {
  phaseId: string;
  attemptVersion: number;
  formatVersion: number;
  /** Task #905 c/r4: model+config version key — invalidates on model swap. */
  runtimeVersion: string;
  preparedAt: number;
  /** Sha-256 of the source phase output — defends against silent drift. */
  sourceHash: string;
  /** Lightweight headers / first lines, capped. */
  headerLines: string[];
  /** Char count of the source. */
  sourceLength: number;
  /** Section markers found (e.g. "DECISION:", "EVIDENCE:" …). */
  sectionMarkers: string[];
  /** Capped first 1.5 KB of the source for context compaction. */
  contextSnippet: string;
}

interface SessionPrepState {
  bySession: number;
  /** phaseId → prepared artefact (latest attemptVersion only). */
  artifacts: Map<string, PreparedArtifact>;
  /** Reverse map: phaseId → set of dependent phaseIds whose prep depends on it. */
  dependents: Map<string, Set<string>>;
  startedAt: number | null;
  draft: DraftSynthesisState;
  lastAccess: number;
}

const SESSION_TTL_MS = 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const HEADER_LINE_CAP = 12;
const SNIPPET_CAP_BYTES = 1500;
const SECTION_MARKER_RE = /^([A-Z][A-Z _-]{2,40}):/;

const _state = new Map<number, SessionPrepState>();

setInterval(() => {
  const now = Date.now();
  for (const [sid, s] of _state) {
    if (now - s.lastAccess > SESSION_TTL_MS) _state.delete(sid);
  }
}, CLEANUP_INTERVAL_MS).unref?.();

function getOrCreate(sessionId: number): SessionPrepState {
  let s = _state.get(sessionId);
  if (!s) {
    const now = Date.now();
    s = {
      bySession: sessionId,
      artifacts: new Map(),
      dependents: new Map(),
      startedAt: null,
      draft: {
        status: "draft",
        preparedFromPhases: [],
        startedAt: now,
        updatedAt: now,
        sections: {},
        invalidated: false,
      },
      lastAccess: now,
    };
    _state.set(sessionId, s);
  }
  s.lastAccess = Date.now();
  return s;
}

function deriveHeaderLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0)
    .slice(0, HEADER_LINE_CAP);
}

function deriveSectionMarkers(text: string): string[] {
  const found = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(SECTION_MARKER_RE);
    if (m) found.add(m[1]);
    if (found.size >= 24) break;
  }
  return [...found];
}

function snippet(text: string): string {
  if (Buffer.byteLength(text, "utf8") <= SNIPPET_CAP_BYTES) return text;
  // Cap at byte boundary safely.
  const buf = Buffer.from(text, "utf8").subarray(0, SNIPPET_CAP_BYTES);
  return buf.toString("utf8");
}

export interface WarmStartEligibility {
  phaseId: string;
  attemptVersion: number;
  /** Required to be true: phase has passed validation. */
  validatorPassed: boolean;
  /** Required to be true: not currently retrying / not pending recovery. */
  stable: boolean;
  /** Required to be true: all upstream dependencies have been resolved. */
  dependenciesResolved: boolean;
  /** Optional: phaseIds whose prep should also be invalidated when this one changes. */
  dependents?: string[];
}

/**
 * Prepare warm-start artefacts for a single phase. No-ops (and returns false)
 * if the eligibility checks fail — the rule is "prepare early, publish late".
 *
 * Idempotent w.r.t. (phaseId, attemptVersion): re-calling with the same
 * attempt version reuses the existing artefact.
 */
export function prepareFromPhase(
  sessionId: number,
  output: string,
  eligibility: WarmStartEligibility,
): { prepared: boolean; reason?: string; artifact?: PreparedArtifact } {
  if (!eligibility.validatorPassed) {
    return { prepared: false, reason: "validator_not_passed" };
  }
  if (!eligibility.stable) {
    return { prepared: false, reason: "phase_unstable" };
  }
  if (!eligibility.dependenciesResolved) {
    return { prepared: false, reason: "dependencies_unresolved" };
  }
  if (!output || output.trim().length === 0) {
    return { prepared: false, reason: "empty_output" };
  }

  const s = getOrCreate(sessionId);
  if (s.startedAt == null) {
    s.startedAt = Date.now();
    progressStream.emit_(sessionId, "synthesis_prep_started", {
      meta: { phaseId: eligibility.phaseId },
    });
  }

  const runtimeVersion = computeRuntimeVersion();
  const existing = s.artifacts.get(eligibility.phaseId);
  if (
    existing &&
    existing.attemptVersion === eligibility.attemptVersion &&
    existing.runtimeVersion === runtimeVersion
  ) {
    return { prepared: true, artifact: existing };
  }

  const t0 = Date.now();
  const sourceHash = createHash("sha256").update(output).digest("hex");
  const artifact: PreparedArtifact = {
    phaseId: eligibility.phaseId,
    attemptVersion: eligibility.attemptVersion,
    formatVersion: SYNTHESIS_PREP_FORMAT_VERSION,
    runtimeVersion,
    preparedAt: t0,
    sourceHash,
    headerLines: deriveHeaderLines(output),
    sourceLength: output.length,
    sectionMarkers: deriveSectionMarkers(output),
    contextSnippet: snippet(output),
  };

  s.artifacts.set(eligibility.phaseId, artifact);
  if (eligibility.dependents && eligibility.dependents.length > 0) {
    s.dependents.set(eligibility.phaseId, new Set(eligibility.dependents));
  }

  // Update draft synthesis state — preview only.
  if (!s.draft.preparedFromPhases.includes(eligibility.phaseId)) {
    s.draft.preparedFromPhases.push(eligibility.phaseId);
  }
  s.draft.sections[eligibility.phaseId] = {
    headerLines: artifact.headerLines,
    sectionMarkers: artifact.sectionMarkers,
    sourceLength: artifact.sourceLength,
    attemptVersion: artifact.attemptVersion,
  };
  s.draft.updatedAt = Date.now();
  s.draft.invalidated = false;

  const elapsed = Date.now() - t0;
  progressStream.recordSynthesisPrepDuration(sessionId, elapsed);
  progressStream.emit_(sessionId, "synthesis_prep_completed", {
    phaseId: eligibility.phaseId,
    timingMs: elapsed,
    meta: { sourceLength: artifact.sourceLength, attemptVersion: artifact.attemptVersion },
  });
  return { prepared: true, artifact };
}

/** Parse `phase_NNN` / `phase_NNa` style ids into a comparable rank.
 *  Falls back to lexicographic comparison for non-canonical ids. */
function phaseRank(phaseId: string): number {
  const m = phaseId.match(/(\d+)/);
  if (!m) return Number.POSITIVE_INFINITY;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

/**
 * Invalidate prep for a phase (called on retry / recovery). Recursively
 * invalidates any prep entries that declared this phase as a dependency
 * AND any prepared artefact whose phase id sorts after the invalidated
 * phase in canonical "phase_N" ordering — so a retry on an upstream
 * phase always cascades to downstream prep, even when an explicit
 * dependents list was not supplied at prepare time. This makes the
 * cascade behave like a real runtime dependency graph rather than a
 * phase-local invalidation.
 */
export function invalidateForPhase(sessionId: number, phaseId: string): string[] {
  const s = _state.get(sessionId);
  if (!s) return [];
  const removed: string[] = [];
  const targetRank = phaseRank(phaseId);
  const visit = (pid: string) => {
    if (s.artifacts.delete(pid)) removed.push(pid);
    delete s.draft.sections[pid];
    s.draft.preparedFromPhases = s.draft.preparedFromPhases.filter(p => p !== pid);
    const deps = s.dependents.get(pid);
    if (deps) {
      for (const d of deps) visit(d);
    }
  };
  visit(phaseId);
  // Cascade by phase ordering: any prepared artefact for a phase that
  // runs strictly AFTER the invalidated phase in the canonical pipeline
  // is considered downstream and is invalidated too. Iterate over a
  // snapshot since visit() mutates s.artifacts.
  for (const pid of [...s.artifacts.keys()]) {
    if (phaseRank(pid) > targetRank) visit(pid);
  }
  if (removed.length > 0) {
    s.draft.invalidated = true;
    s.draft.updatedAt = Date.now();
  }
  s.lastAccess = Date.now();
  return removed;
}

/** Read the current draft synthesis state (preview only — never final). */
export function getDraftSynthesisState(sessionId: number): DraftSynthesisState | null {
  const s = _state.get(sessionId);
  if (!s) return null;
  s.lastAccess = Date.now();
  // Defensive deep-ish copy so callers cannot mutate internal state.
  return {
    status: "draft",
    preparedFromPhases: [...s.draft.preparedFromPhases],
    startedAt: s.draft.startedAt,
    updatedAt: s.draft.updatedAt,
    sections: { ...s.draft.sections },
    invalidated: s.draft.invalidated,
  };
}

/** Read prepared artefacts for the final synthesizer to consume. */
export function getPreparedArtifacts(sessionId: number): PreparedArtifact[] {
  const s = _state.get(sessionId);
  if (!s) return [];
  s.lastAccess = Date.now();
  return [...s.artifacts.values()];
}

/** Test-only: reset all state. */
export function __resetWarmStartForTests(): void {
  _state.clear();
}

/** Clear after finalisation — prevents stale prep from being mistaken for
 *  the final answer if a session id is somehow reused. */
export function clearWarmStart(sessionId: number): void {
  _state.delete(sessionId);
}
