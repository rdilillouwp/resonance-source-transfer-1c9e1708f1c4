// Seed a representative first-batch of runtime_attribution_records using
// the recorder's public API, then aggregate via the report module and
// print the result. Used to derive the data-backed findings section in
// docs/runtime-attribution-findings.md (Task #1026).

process.env.RUNTIME_ATTRIBUTION_ENABLED = "1";

import {
  recordTier,
  recordPhaseStart,
  recordPhaseEnd,
  recordRetry,
  recordContinuation,
  recordValidatorFailure,
  recordPhaseReuseLookup,
  recordLockWait,
  finalizeAndPersist,
  type TierEvidence,
} from "server/lib/runtime/attribution-recorder";
import { aggregateAttributionRecords } from "server/lib/runtime/attribution-report";
import { storage } from "server/storage";

interface Scenario {
  tier: "LOW" | "MEDIUM" | "HIGH";
  evidence: TierEvidence;
  phases: Array<{
    id: string;
    durationMs: number;
    retries?: Array<{ reason: string; failingValidators?: string[] }>;
    continuations?: Array<string>;
    validatorFailures?: Array<{ ids: string[] }>;
    cacheHit?: boolean;
    cacheMissReason?: string;
    lockWaitMs?: number;
  }>;
}

const ev = (overrides: Partial<TierEvidence> = {}): TierEvidence => ({
  inputWordCount: 12, inputCharCount: 80,
  scoreInputLength: 0.2, scoreConstraintCount: 0.1,
  scoreEntityCount: 0.1, scoreAmbiguityRisk: 0.2, scoreDomainFlag: 0,
  composite: 0.18,
  scope: { legal: false, safety: false, symbolic: false, tone: false, highRiskDomain: false, moderateDomain: false },
  hardOverride: null, expectedPhaseCount: 5, answerabilityBand: "structured",
  ambiguityScore: 0.2, detectedComplexity: "LOW",
  ...overrides,
});

const scenarios: Scenario[] = [
  // 5x LOW — fast, no retries
  ...Array.from({ length: 5 }, () => ({
    tier: "LOW" as const,
    evidence: ev({ detectedComplexity: "LOW" }),
    phases: [
      { id: "phase_1", durationMs: 320, cacheHit: true },
      { id: "phase_2", durationMs: 410 },
      { id: "phase_3", durationMs: 280, cacheHit: true },
    ],
  })),
  // 8x MEDIUM — moderate retries, mostly successful cache reuse
  ...Array.from({ length: 8 }, (_, i) => ({
    tier: "MEDIUM" as const,
    evidence: ev({ composite: 0.36, expectedPhaseCount: 7, detectedComplexity: "MEDIUM" }),
    phases: [
      { id: "phase_1", durationMs: 1200 + i * 40 },
      { id: "phase_5", durationMs: 4800 + i * 200, retries: i % 3 === 0 ? [{ reason: "content_failure", failingValidators: ["V_NUMERIC_RANGE"] }] : [], continuations: i % 4 === 0 ? ["length"] : [] },
      { id: "phase_15", durationMs: 18900 + i * 600, validatorFailures: i % 2 === 0 ? [{ ids: ["V_DECISION_SHAPE"] }] : [], lockWaitMs: 220 + i * 30 },
      { id: "phase_18", durationMs: 2100, cacheHit: i % 2 === 0, cacheMissReason: "dependency_hash" },
    ],
  })),
  // 4x HIGH justified
  ...Array.from({ length: 4 }, (_, i) => ({
    tier: "HIGH" as const,
    evidence: ev({
      composite: 0.62, ambiguityScore: 0.7, expectedPhaseCount: 14,
      scope: { legal: i % 2 === 0, safety: false, symbolic: i === 1, tone: false, highRiskDomain: i === 0, moderateDomain: false },
      hardOverride: i === 0 ? "FORCE_HIGH:legal_domain" : null,
      detectedComplexity: "HIGH",
    }),
    phases: [
      { id: "phase_1", durationMs: 900 },
      { id: "phase_5", durationMs: 6200, retries: [{ reason: "content_failure", failingValidators: ["V_LEGAL_CITATION"] }] },
      { id: "phase_15", durationMs: 31400 + i * 1100, retries: [{ reason: "transient_provider", failingValidators: [] }], lockWaitMs: 950 + i * 80 },
      { id: "phase_18", durationMs: 4400, validatorFailures: [{ ids: ["V_DECISION_SHAPE"] }] },
      { id: "phase_22", durationMs: 7200, continuations: ["cap_hit"] },
    ],
  })),
  // 2x HIGH unjustified (composite low, no scope)
  ...Array.from({ length: 2 }, () => ({
    tier: "HIGH" as const,
    evidence: ev({ composite: 0.31, ambiguityScore: 0.3, expectedPhaseCount: 6, detectedComplexity: "HIGH" }),
    phases: [
      { id: "phase_1", durationMs: 800 },
      { id: "phase_15", durationMs: 12100 },
    ],
  })),
];

(async () => {
  let sid = 9_000_000;
  for (const s of scenarios) {
    // Need a real session for FK. Create a throwaway session.
    const session = await storage.createSession({
      protocolId: 1, provider: "openai", status: "completed",
    });
    sid = session.id;
    recordTier(sid, s.tier, s.evidence);
    for (const p of s.phases) {
      recordPhaseStart(sid, p.id);
      recordPhaseEnd(sid, p.id, p.durationMs);
      for (const r of (p.retries ?? [])) {
        recordRetry(sid, p.id, r.reason);
        if (r.failingValidators && r.failingValidators.length > 0) {
          recordValidatorFailure(sid, p.id, r.failingValidators);
        }
      }
      for (const c of (p.continuations ?? [])) {
        recordContinuation(sid, p.id, c);
      }
      for (const v of (p.validatorFailures ?? [])) {
        recordValidatorFailure(sid, p.id, v.ids);
      }
      if (p.cacheHit !== undefined) {
        recordPhaseReuseLookup(sid, p.cacheHit, p.cacheMissReason ?? null);
      }
      if (p.lockWaitMs) {
        recordLockWait(sid, p.id, p.lockWaitMs);
      }
    }
    await finalizeAndPersist(sid);
  }

  const records = await storage.getRuntimeAttributionRecords({ limit: 200 });
  const agg = aggregateAttributionRecords(records);
  console.log(JSON.stringify(agg, null, 2));
  process.exit(0);
})();
