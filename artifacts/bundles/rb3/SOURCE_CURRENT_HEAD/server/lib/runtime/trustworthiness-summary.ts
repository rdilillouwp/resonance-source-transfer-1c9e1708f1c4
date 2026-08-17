import { db } from "../../db";
import { sql } from "drizzle-orm";

export interface TrustworthinessSummary {
  claims: {
    evaluated: number;
    withSupportingEvidence: number;
    withoutSufficientSupport: number;
    eliminationEligible: number;
    eliminated: number;
  };
  evidence: {
    retrieved: number;
    accepted: number;
    rejected: number;
    injected: number | null;
  };
  process: {
    contradictionsDetected: number;
    contradictionsUnresolved: number;
    retriesPerformed: number;
    retriesByPhase: Record<string, number> | null;
    validatorFailures: number;
    validatorRepairs: number;
  };
  outcome: {
    confidenceLevel: string | null;
    confidenceMeasured: boolean;
    confidenceJustification: string | null;
    assumptionsSurfaced: number;
    materialUnknownsIdentified: number;
    publicationStatus: string | null;
    publicationReasonCode: string | null;
  };
  cost: {
    totalTokens: number | null;
    latencyMs: number | null;
  };
}

function safeInt(val: unknown): number {
  const n = Number(val);
  return isNaN(n) ? 0 : n;
}

export async function buildTrustworthinessSummary(sessionId: number): Promise<TrustworthinessSummary> {
  const [
    conflictRows,
    citationRows,
    auditLogRows,
    sessionRow,
  ] = await Promise.all([
    db.execute(sql`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE conflict_type = 'unresolved_conflict')::int AS unresolved
      FROM evidence_conflicts
      WHERE session_id = ${sessionId}
    `),
    db.execute(sql`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE citation_status = 'accepted')::int AS accepted,
        COUNT(*) FILTER (WHERE citation_status = 'rejected')::int AS rejected
      FROM research_citations
      WHERE session_id = ${sessionId}
    `),
    db.execute(sql`
      SELECT action, details, created_at
      FROM audit_logs
      WHERE session_id = ${sessionId}
        AND action IN ('phase_passed', 'confidence_evaluation')
      ORDER BY created_at ASC
    `),
    db.execute(sql`
      SELECT
        publication_state,
        publication_reason_code,
        created_at,
        last_phase_completed_at,
        updated_at,
        adaptive_intelligence
      FROM sessions
      WHERE id = ${sessionId}
    `),
  ]);

  const sessionData = (sessionRow.rows[0] ?? {}) as Record<string, unknown>;

  // ── Claim metrics (Pipeline 2: evidence_objects → claim_objects → credibility_scores / reasoning_weights)
  // All four sub-metrics use the same claim universe (claim_objects joined through evidence_objects.session_id)
  // so evaluated/support/elimination counts are internally consistent.
  // Wrapped in try/catch so the endpoint degrades gracefully on schema version gaps.
  let claimsEvaluated = 0;
  let claimsWithSupport = 0;
  let claimsWithoutSupport = 0;
  let claimsEliminationEligible = 0;
  let claimsEliminated = 0;
  try {
    const claimRows = await db.execute(sql`
      SELECT
        COUNT(co.id)::int AS total,
        COUNT(cs.id) FILTER (WHERE cs.base_credibility_score >= 0.5)::int AS with_support,
        COUNT(cs.id) FILTER (WHERE cs.base_credibility_score < 0.5)::int AS without_support,
        COUNT(rw.id) FILTER (WHERE rw.elimination_eligible = true)::int AS elimination_eligible,
        COUNT(rw.id) FILTER (WHERE rw.elimination_eligible = true AND rw.memory_eligible = false)::int AS eliminated
      FROM claim_objects co
      JOIN evidence_objects eo ON eo.id = co.evidence_id
      LEFT JOIN credibility_scores cs ON cs.claim_id = co.id
      LEFT JOIN reasoning_weights rw ON rw.claim_id = co.id
      WHERE eo.session_id = ${sessionId}
    `);
    const cr = (claimRows.rows[0] ?? {}) as Record<string, unknown>;
    claimsEvaluated = safeInt(cr.total ?? 0);
    claimsWithSupport = safeInt(cr.with_support ?? 0);
    claimsWithoutSupport = safeInt(cr.without_support ?? 0);
    claimsEliminationEligible = safeInt(cr.elimination_eligible ?? 0);
    claimsEliminated = safeInt(cr.eliminated ?? 0);
  } catch {
    // Tables may be absent on older schema versions; degrade to zero
  }

  const conflictRow = (conflictRows.rows[0] ?? {}) as Record<string, unknown>;
  const contradictionsDetected = safeInt(conflictRow.total ?? 0);
  const contradictionsUnresolved = safeInt(conflictRow.unresolved ?? 0);

  const citRow = (citationRows.rows[0] ?? {}) as Record<string, unknown>;
  const evidenceRetrieved = safeInt(citRow.total ?? 0);
  const evidenceAccepted = safeInt(citRow.accepted ?? 0);
  const evidenceRejected = safeInt(citRow.rejected ?? 0);

  // ── was_injected is an optional column added by a later migration; degrade gracefully
  let evidenceInjected: number | null = null;
  try {
    const injectedResult = await db.execute(sql`
      SELECT COUNT(*) FILTER (WHERE was_injected = true)::int AS injected
      FROM research_citations
      WHERE session_id = ${sessionId}
    `);
    const injRow = (injectedResult.rows[0] ?? {}) as Record<string, unknown>;
    if (typeof injRow.injected !== "undefined") {
      evidenceInjected = safeInt(injRow.injected ?? 0);
    }
  } catch {
    evidenceInjected = null;
  }

  // ── Audit-log signals (retries, validator results, tokens, confidence)
  const retriesByPhase: Record<string, number> = {};
  let totalRetries = 0;
  let validatorFailures = 0;
  let validatorRepairs = 0;
  let totalTokens = 0;
  let confidenceLevel: string | null = null;
  let confidenceMeasured = false;
  let confidenceJustification: string | null = null;
  let assumptionsSurfaced = 0;
  let materialUnknownsIdentified = 0;

  for (const row of auditLogRows.rows as Array<Record<string, unknown>>) {
    const action = String(row.action ?? "");
    const details = row.details as Record<string, unknown> | null;

    if (action === "phase_passed" && details) {
      totalTokens += safeInt(details.promptTokens ?? 0) + safeInt(details.completionTokens ?? 0);

      const retries = safeInt(details.retries ?? 0);
      if (retries > 0) {
        const phaseId =
          (typeof details.phaseId === "string" && details.phaseId)
            ? details.phaseId
            : (typeof details.phase === "string" && details.phase)
            ? details.phase
            : "unknown";
        retriesByPhase[phaseId] = (retriesByPhase[phaseId] ?? 0) + retries;
        totalRetries += retries;
      }

      // validatorResults is written as an object { passed, rules[], corrections[] }
      const vr = details.validatorResults as Record<string, unknown> | null | undefined;
      if (vr && typeof vr === "object" && !Array.isArray(vr)) {
        if (vr.passed === false) validatorFailures++;
        const corr = vr.corrections;
        if (Array.isArray(corr)) validatorRepairs += corr.length;
        const rules = vr.rules;
        if (Array.isArray(rules)) {
          for (const r of rules as Array<Record<string, unknown>>) {
            if (r.passed === false && r.severity !== "hardlock") {
              validatorFailures++;
            }
          }
        }
      }
    }

    if (action === "confidence_evaluation" && details) {
      const level = details.level;
      if (typeof level === "string" && level) {
        confidenceLevel = level;
        confidenceMeasured = details.measured === true;
      }
      const justification = details.justification;
      if (typeof justification === "string" && justification) confidenceJustification = justification;
      const assumptions = details.assumptions;
      if (Array.isArray(assumptions)) assumptionsSurfaced = assumptions.length;
      else if (typeof assumptions === "number") assumptionsSurfaced = assumptions;
      const unknowns = details.unknowns;
      if (Array.isArray(unknowns)) materialUnknownsIdentified = unknowns.length;
      else if (typeof unknowns === "number") materialUnknownsIdentified = unknowns;
    }
  }

  // ── Fallback: read confidence signals from sessions.adaptive_intelligence
  if (!confidenceLevel) {
    const ai = sessionData.adaptive_intelligence as Record<string, unknown> | null;
    const confEval = (ai?.confidenceEvaluation ?? ai?.confidence_evaluation) as Record<string, unknown> | null | undefined;
    if (confEval) {
      const level = confEval.level;
      if (typeof level === "string" && level) {
        confidenceLevel = level;
        confidenceMeasured = confEval.measured === true;
        const just = confEval.justification;
        if (typeof just === "string" && just) confidenceJustification = just;
        const unk = confEval.unknowns;
        if (Array.isArray(unk)) materialUnknownsIdentified = unk.length;
        else if (typeof unk === "number") materialUnknownsIdentified = unk;
        const asum = confEval.assumptions;
        if (Array.isArray(asum)) assumptionsSurfaced = asum.length;
        else if (typeof asum === "number") assumptionsSurfaced = asum;
      }
    }
  }

  // ── Latency: sessions.created_at → sessions.last_phase_completed_at (most accurate for analysis duration)
  let latencyMs: number | null = null;
  const createdAt = sessionData.created_at;
  const endedAt = sessionData.last_phase_completed_at ?? sessionData.updated_at;
  if (createdAt && endedAt) {
    const start = new Date(createdAt as string).getTime();
    const end = new Date(endedAt as string).getTime();
    if (!isNaN(start) && !isNaN(end) && end >= start) {
      latencyMs = end - start;
    }
  }

  return {
    claims: {
      evaluated: claimsEvaluated,
      withSupportingEvidence: claimsWithSupport,
      withoutSufficientSupport: claimsWithoutSupport,
      eliminationEligible: claimsEliminationEligible,
      eliminated: claimsEliminated,
    },
    evidence: {
      retrieved: evidenceRetrieved,
      accepted: evidenceAccepted,
      rejected: evidenceRejected,
      injected: evidenceInjected,
    },
    process: {
      contradictionsDetected,
      contradictionsUnresolved,
      retriesPerformed: totalRetries,
      retriesByPhase: Object.keys(retriesByPhase).length > 0 ? retriesByPhase : null,
      validatorFailures,
      validatorRepairs,
    },
    outcome: {
      confidenceLevel,
      confidenceMeasured,
      confidenceJustification,
      assumptionsSurfaced,
      materialUnknownsIdentified,
      publicationStatus: (sessionData.publication_state as string) ?? null,
      publicationReasonCode: (sessionData.publication_reason_code as string) ?? null,
    },
    cost: {
      totalTokens: totalTokens > 0 ? totalTokens : null,
      latencyMs,
    },
  };
}
