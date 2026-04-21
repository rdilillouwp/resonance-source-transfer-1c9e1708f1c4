// ═══════════════════════════════════════════════════════════════════════════
// INTER-PHASE CONTEXT PACKER — Task #908
//
// Replaces verbose upstream phase narratives in downstream prompts with a
// minimal canonical structured "handoff" that preserves decision-relevant
// meaning exactly. Reduces prompt tokens and continuation pressure without
// changing phase semantics, validator logic, retry classification,
// publication behavior, or instruction-module content.
//
// Strict design rules (see .local/tasks/task-908.md):
//   - DETERMINISTIC packer: no LLM in the path. Pick canonical fields out
//     of the already-produced upstream canonical outputs. Fail loudly via
//     `packed_fields_missing` if the upstream didn't emit a required field.
//   - Versioned schema: `HANDOFF_VERSION` is part of every packed handoff
//     and is folded into the phase-reuse cache key so a schema bump
//     cascades-invalidates stale cached outputs.
//   - Kill switch (`BENCH_DISABLE_PACKING`) is consulted at the call site
//     in phase-controller.ts; when ON, the controller bypasses this packer
//     entirely and routes the FULL canonical upstream output (the raw
//     narrative from `phase_passed` audit logs) to downstream phases —
//     matching the pre-task baseline byte-for-byte.
//   - Repair / retry paths still rehydrate the FULL canonical output from
//     `phase_executions` (see retry-manager.rehydrateFullCanonicalOutputs);
//     packing only changes the DEFAULT prompt, not access to full context.
// ═══════════════════════════════════════════════════════════════════════════

import type { RuntimeSpine } from "./spine-generator";

/**
 * Canonical handoff schema version. Bump when the field set or formatting
 * contract changes. The version tag is:
 *   1) emitted into every packed prompt block as `[HANDOFF v…]`
 *   2) included in the phase-reuse cache key (`handoff_version`)
 *   3) emitted on every `phase_handoff_packed` audit log row
 *
 * Bumping cascades-invalidates every cached phase output stamped with the
 * prior version, so a schema change can never silently feed mismatched
 * upstream context to a downstream phase.
 */
export const HANDOFF_VERSION = "v1.2026-04-21";

/**
 * Canonical fields a downstream phase consumes from an upstream handoff.
 * Mirrors the field set called out in §2 of the task spec:
 *   - decisions:           upstream locks / classifications (tone / tier / legal)
 *   - keyReasoningPoints:  bounded core analytical conclusions
 *   - risksCaveats:        signals the next phase MUST treat as live constraints
 *   - openQuestions:       upstream uncertainty markers (advisory)
 *   - references:          structured ids of prior phases the next stage may
 *                          consult (NOT inlined blobs)
 *
 * Every field is structured and deterministic — no narrative prose.
 */
export interface PhaseHandoff {
  handoff_version: string;
  phaseId: string;
  phaseName: string;
  decisions: Record<string, string>;
  keyReasoningPoints: string[];
  risksCaveats: string[];
  openQuestions: string[];
  references: string[];
  groundingScore?: number;
  groundingFallbackUsed?: boolean;
}

/**
 * Fields the SCHEMA defines on every handoff. Used to populate
 * `packed_fields_present` instrumentation: any schema field that ended up
 * with non-empty content is reported as present, so the benchmark harness
 * can audit which sections were actually populated by upstream.
 */
const SCHEMA_FIELDS: ReadonlyArray<keyof PhaseHandoff> = [
  "decisions",
  "keyReasoningPoints",
  "risksCaveats",
  "openQuestions",
  "references",
];

/**
 * Strictly required upstream content. If any of these is absent at pack
 * time the packer FAILS LOUDLY (throws) rather than fabricating. The
 * intent (per task spec §3) is to surface upstream canonical-output gaps
 * at the schema level — never paper over them in the packer. After a
 * successful pack `packed_fields_missing` is therefore guaranteed empty.
 */
const REQUIRED_CONTENT_FIELDS: ReadonlyArray<keyof PhaseHandoff> = [
  "keyReasoningPoints",
];

export class PhaseHandoffPackError extends Error {
  readonly phaseId: string;
  readonly missingFields: string[];
  constructor(phaseId: string, missingFields: string[]) {
    super(`Phase handoff packer cannot proceed: phase=${phaseId} missing required upstream fields=[${missingFields.join(", ")}]`);
    this.name = "PhaseHandoffPackError";
    this.phaseId = phaseId;
    this.missingFields = missingFields;
  }
}

const MAX_REASONING_POINTS = 8;
const MAX_REASONING_POINT_CHARS = 320;

function isFieldPresent(handoff: PhaseHandoff, field: keyof PhaseHandoff): boolean {
  const v = handoff[field];
  if (v === undefined || v === null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v as Record<string, unknown>).length > 0;
  return true;
}

/**
 * Split keyFindings text into a bounded list of distinct reasoning points.
 * Splits on:
 *   - Markdown bullets (-, *, •)
 *   - Numbered list markers (1., 2., …)
 *   - Hard newlines between paragraphs
 *   - Sentence terminators when none of the above apply
 * Each point is trimmed, capped at MAX_REASONING_POINT_CHARS, and the list
 * is capped at MAX_REASONING_POINTS so a single noisy upstream cannot
 * blow the downstream prompt budget. Pure deterministic transforms — no
 * paraphrase, no model call.
 */
function splitReasoningPoints(keyFindings: string): string[] {
  if (!keyFindings || !keyFindings.trim()) return [];
  const text = keyFindings.trim();
  let parts: string[];
  if (/^[\s]*[-*•]\s+/m.test(text) || /^[\s]*\d+\.\s+/m.test(text)) {
    parts = text
      .split(/\r?\n/)
      .map(l => l.replace(/^[\s]*(?:[-*•]|\d+\.)\s+/, "").trim())
      .filter(l => l.length > 0);
  } else if (/\n\s*\n/.test(text)) {
    parts = text.split(/\n\s*\n/).map(p => p.trim()).filter(p => p.length > 0);
  } else {
    parts = text.split(/(?<=[.!?])\s+(?=[A-Z])/).map(s => s.trim()).filter(s => s.length > 0);
  }
  const capped: string[] = [];
  for (const raw of parts) {
    const trimmed = raw.length > MAX_REASONING_POINT_CHARS
      ? raw.slice(0, MAX_REASONING_POINT_CHARS - 1).trimEnd() + "…"
      : raw;
    if (trimmed) capped.push(trimmed);
    if (capped.length >= MAX_REASONING_POINTS) break;
  }
  return capped;
}

/**
 * Map RuntimeSpine `reloadTriggers` into `risksCaveats` (live constraints
 * the next phase MUST honor) vs `openQuestions` (advisory uncertainty).
 * The split is fixed and deterministic — no judgement calls per-trigger.
 */
function classifyTriggers(reloadTriggers: string[]): { risks: string[]; questions: string[] } {
  const risks: string[] = [];
  const questions: string[] = [];
  for (const t of reloadTriggers) {
    if (t === "validation_failure" || t === "potential_contradiction" || t === "tone_drift") {
      risks.push(t);
    } else if (t === "low_confidence") {
      questions.push(t);
    } else {
      // Unknown triggers default to risks (conservative).
      risks.push(t);
    }
  }
  return { risks, questions };
}

/**
 * Deterministic packer: RuntimeSpine → canonical PhaseHandoff. No LLM.
 * Caller supplies the upstream spine (already extracted from the canonical
 * `phase_passed` output by `extractSpineFromOutput`) plus the list of
 * phaseIds the next stage may consult.
 */
export function packPhaseHandoff(spine: RuntimeSpine): PhaseHandoff {
  const decisions: Record<string, string> = {};
  for (const [k, v] of Object.entries(spine.locks)) {
    if (v && typeof v === "string" && v.trim()) {
      decisions[k] = v.trim();
    }
  }
  const { risks, questions } = classifyTriggers(spine.reloadTriggers || []);
  const handoff: PhaseHandoff = {
    handoff_version: HANDOFF_VERSION,
    phaseId: spine.phaseId,
    phaseName: spine.phaseName,
    decisions,
    keyReasoningPoints: splitReasoningPoints(spine.keyFindings || ""),
    risksCaveats: risks,
    openQuestions: questions,
    references: [...(spine.mustConsult || [])],
    groundingScore: spine.groundingScore,
    groundingFallbackUsed: spine.groundingFallbackUsed,
  };

  // Fail loudly on absent required upstream content. Never fabricate.
  const missing: string[] = [];
  for (const f of REQUIRED_CONTENT_FIELDS) {
    if (!isFieldPresent(handoff, f)) missing.push(f as string);
  }
  if (missing.length > 0) {
    throw new PhaseHandoffPackError(spine.phaseId, missing);
  }

  return handoff;
}

export interface PackedFieldReport {
  present: string[];
  missing: string[];
}

/**
 * Compute the `packed_fields_present` / `packed_fields_missing` instrumentation
 * pair from a successfully packed handoff.
 *
 * Contract:
 *   - `present` lists every canonical SCHEMA field that ended up populated
 *     with non-empty content (instrumentation only — never blocking).
 *   - `missing` lists strictly-required fields that are absent. After a
 *     successful `packPhaseHandoff` call this MUST be empty: the packer
 *     throws `PhaseHandoffPackError` if any required field is absent, so
 *     by the time this function runs the required-content invariant has
 *     already been enforced.
 */
export function summarizePackedFields(handoff: PhaseHandoff): PackedFieldReport {
  const present: string[] = [];
  for (const f of SCHEMA_FIELDS) {
    if (isFieldPresent(handoff, f)) present.push(f as string);
  }
  const missing: string[] = [];
  for (const f of REQUIRED_CONTENT_FIELDS) {
    if (!isFieldPresent(handoff, f)) missing.push(f as string);
  }
  return { present, missing };
}

/**
 * Render the canonical handoff into the prompt block downstream phases see.
 * Format is intentionally compact and stable so:
 *   - Token reduction is realized at every consumer site
 *   - Dependency-hash fingerprints are reproducible across runs
 *   - Diffs vs baseline are mechanically auditable
 *
 * The header carries `HANDOFF_VERSION` so future schema bumps are visible
 * to the downstream model and to log inspection.
 */
export function formatHandoffForPrompt(handoff: PhaseHandoff, index: number): string {
  const lines: string[] = [
    `--- Prior Analysis Block ${index + 1} [${handoff.phaseName}] [HANDOFF ${handoff.handoff_version}] ---`,
  ];

  const decisionEntries = Object.entries(handoff.decisions);
  if (decisionEntries.length > 0) {
    const formatted = decisionEntries.map(([k, v]) => `${k}=${v}`).join(" | ");
    lines.push(`DECISIONS: ${formatted}`);
  }

  if (handoff.risksCaveats.length > 0) {
    lines.push(`RISKS: ${handoff.risksCaveats.join(", ")}`);
  }

  if (handoff.openQuestions.length > 0) {
    lines.push(`OPEN: ${handoff.openQuestions.join(", ")}`);
  }

  if (handoff.references.length > 0) {
    lines.push(`REFERENCES: ${handoff.references.join(", ")}`);
  }

  if (handoff.groundingScore !== undefined && handoff.groundingScore < 1.0) {
    lines.push(`ENTITY_OVERLAP: ${(handoff.groundingScore * 100).toFixed(0)}%`);
  }

  if (handoff.keyReasoningPoints.length > 0) {
    lines.push("KEY POINTS:");
    for (const p of handoff.keyReasoningPoints) {
      lines.push(`  - ${p}`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

/**
 * Cheap, deterministic prompt-token estimator (chars/4 heuristic). Used for
 * the `prompt_tokens_before` / `prompt_tokens_after` instrumentation only —
 * the real token cost is recorded by the provider receipt. We need a
 * pre-call estimate that does not depend on the provider tokenizer being
 * loaded.
 */
export function estimatePromptTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}
