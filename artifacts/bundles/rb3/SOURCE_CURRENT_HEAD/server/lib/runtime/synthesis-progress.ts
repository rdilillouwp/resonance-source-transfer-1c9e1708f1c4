import type { SynthesisStep } from "@shared/canonical-types";
import {
  sanitizeSynthesisStepName,
  sanitizeSynthesisStepSummary,
  getSynthesisStepDescriptor,
} from "@shared/public-mappings";

export type { SynthesisStep };

interface SessionEntry {
  steps: SynthesisStep[];
  byId: Map<string, SynthesisStep>;
  lastAccess: number;
}

const sessionSteps = new Map<number, SessionEntry>();

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const TTL_MS = 30 * 60 * 1000;
const MAX_STEPS_PER_SESSION = 60;

setInterval(() => {
  const now = Date.now();
  for (const [sid, entry] of sessionSteps) {
    if (now - entry.lastAccess > TTL_MS) {
      sessionSteps.delete(sid);
    }
  }
}, CLEANUP_INTERVAL_MS);

function getOrCreate(sessionId: number): SessionEntry {
  let entry = sessionSteps.get(sessionId);
  if (!entry) {
    entry = { steps: [], byId: new Map(), lastAccess: Date.now() };
    sessionSteps.set(sessionId, entry);
  }
  entry.lastAccess = Date.now();
  return entry;
}

/**
 * Begin a step (status = "running"). All step names are resolved through
 * the public-mappings layer, so internal identifiers can never leak. The
 * `name` argument (if provided) is ignored when a mapping exists.
 */
export function beginSynthesisStep(
  sessionId: number | null | undefined,
  id: string,
  _name?: string,
): string | null {
  if (sessionId == null) return null;
  const entry = getOrCreate(sessionId);
  const publicName = sanitizeSynthesisStepName(id);
  if (entry.byId.has(id)) {
    const existing = entry.byId.get(id)!;
    existing.status = "running";
    existing.name = publicName;
    existing.startedAt = Date.now();
    existing.completedAt = undefined;
    existing.sanitizedSummary = undefined;
    existing.count = undefined;
    return id;
  }
  if (entry.steps.length >= MAX_STEPS_PER_SESSION) return null;
  const step: SynthesisStep = {
    id,
    name: publicName,
    status: "running",
    startedAt: Date.now(),
  };
  entry.steps.push(step);
  entry.byId.set(id, step);
  return id;
}

function resolveSummary(
  id: string,
  opts?: { sanitizedSummary?: string; count?: { current: number; total: number }; verdict?: string; detail?: string },
): string | undefined {
  if (opts?.sanitizedSummary) return sanitizeSynthesisStepSummary(opts.sanitizedSummary);
  const desc = getSynthesisStepDescriptor(id);
  if (desc?.buildSummary) {
    const built = desc.buildSummary({
      count: opts?.count?.current,
      total: opts?.count?.total,
      verdict: opts?.verdict,
      detail: opts?.detail,
    });
    return sanitizeSynthesisStepSummary(built);
  }
  return undefined;
}

export function completeSynthesisStep(
  sessionId: number | null | undefined,
  id: string,
  opts?: { sanitizedSummary?: string; count?: { current: number; total: number }; verdict?: string; detail?: string },
): void {
  if (sessionId == null) return;
  const entry = sessionSteps.get(sessionId);
  if (!entry) return;
  const step = entry.byId.get(id);
  if (!step) return;
  step.status = "complete";
  step.completedAt = Date.now();
  const summary = resolveSummary(id, opts);
  if (summary) step.sanitizedSummary = summary;
  if (opts?.count) step.count = opts.count;
  entry.lastAccess = Date.now();
}

export function failSynthesisStep(
  sessionId: number | null | undefined,
  id: string,
  opts?: { sanitizedSummary?: string; verdict?: string; detail?: string },
): void {
  if (sessionId == null) return;
  const entry = sessionSteps.get(sessionId);
  if (!entry) return;
  const step = entry.byId.get(id);
  if (!step) return;
  step.status = "failed";
  step.completedAt = Date.now();
  const summary = resolveSummary(id, opts);
  if (summary) step.sanitizedSummary = summary;
  entry.lastAccess = Date.now();
}

/**
 * Update a running step's progress count without completing it. Summaries are
 * routed through the public-mappings sanitizer.
 */
export function updateSynthesisStepProgress(
  sessionId: number | null | undefined,
  id: string,
  count: { current: number; total: number },
  sanitizedSummary?: string,
): void {
  if (sessionId == null) return;
  const entry = sessionSteps.get(sessionId);
  if (!entry) return;
  const step = entry.byId.get(id);
  if (!step) return;
  step.count = count;
  const summary = sanitizedSummary
    ? sanitizeSynthesisStepSummary(sanitizedSummary)
    : resolveSummary(id, { count });
  if (summary) step.sanitizedSummary = summary;
  entry.lastAccess = Date.now();
}

export function getSynthesisProgress(sessionId: number): SynthesisStep[] {
  const entry = sessionSteps.get(sessionId);
  if (!entry) return [];
  entry.lastAccess = Date.now();
  return entry.steps.map(s => ({ ...s }));
}

export function clearSynthesisProgress(sessionId: number): void {
  sessionSteps.delete(sessionId);
}

export function lockSynthesisProgress(sessionId: number): void {
  const entry = sessionSteps.get(sessionId);
  if (!entry) return;
  for (const step of entry.steps) {
    if (step.status === "running") {
      step.status = "complete";
      step.completedAt = Date.now();
    }
  }
}

export function scheduleSynthesisProgressCleanup(sessionId: number, delayMs: number = 5 * 60 * 1000): void {
  setTimeout(() => sessionSteps.delete(sessionId), delayMs);
}
