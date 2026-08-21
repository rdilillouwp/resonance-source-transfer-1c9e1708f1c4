import { createHash } from "node:crypto";
import type { PhaseDisposition } from "@shared/schema";
import {
  phaseCognitiveAssessmentSchema,
  type PhaseCognitiveAssessment,
} from "./phase-applicability-contract";
import type { SynthesisObligation } from "./synthesis-obligations";

/**
 * Frozen, internal-only synthesis carrier.  It deliberately contains normalized
 * conclusions rather than phase prose, provider diagnostics, or user input.
 */
export interface ValidatedCognitiveFindings {
  version: 1;
  fingerprint: string;
  findings: Array<{
    phaseId: string;
    dimension: string;
    applicability: "applicable" | "inapplicable" | "uncertain";
    materiality: "none" | "low" | "medium" | "high";
    statement: string;
    disclosure: string | null;
  }>;
  obligations: SynthesisObligation[];
}

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/**
 * Accept only canonical, passed/degraded dispositions whose details contain a
 * valid assessment. Invalid ledger JSON is never a conclusion and is ignored.
 */
export function buildValidatedCognitiveFindingsFromCanonicalDispositions(
  dispositions: readonly PhaseDisposition[],
): ValidatedCognitiveFindings | null {
  const findings: ValidatedCognitiveFindings["findings"] = [];
  for (const row of dispositions) {
    if (!row.isCanonical || (row.disposition !== "passed" && row.disposition !== "degraded")) continue;
    const parsed = phaseCognitiveAssessmentSchema.safeParse(
      (row.details as Record<string, unknown> | null)?.cognitiveAssessment,
    );
    if (!parsed.success || parsed.data.status !== "available") continue;
    const assessment: PhaseCognitiveAssessment = parsed.data;
    for (const dimension of assessment.dimensions) {
      const rationale = dimension.rationale.trim().replace(/\s+/g, " ").slice(0, 600);
      if (!rationale) continue;
      const disclosure = dimension.applicability === "applicable" && dimension.materiality !== "none"
        ? rationale
        : null;
      findings.push({
        phaseId: row.phaseId,
        dimension: dimension.dimension,
        applicability: dimension.applicability,
        materiality: dimension.materiality,
        statement: rationale,
        disclosure,
      });
    }
  }
  if (findings.length === 0) return null;
  findings.sort((a, b) => a.phaseId.localeCompare(b.phaseId) || a.dimension.localeCompare(b.dimension));
  const obligations: SynthesisObligation[] = findings
    .filter((finding) => finding.disclosure)
    .map((finding) => ({
      id: `cognitive_disclosure:${finding.phaseId}:${finding.dimension}`,
      type: "disclose_cognitive_finding",
      source: `cognitive:${finding.phaseId}:${finding.dimension}`,
      description: finding.disclosure!,
      required: true,
    }));
  return { version: 1, fingerprint: sha256({ findings, obligationIds: obligations.map((o) => o.id) }), findings, obligations };
}