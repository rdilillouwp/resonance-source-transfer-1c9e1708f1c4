/**
 * Task #570 — Decision Convergence Engine
 * Canonical enum and result types.  All scoring constants live here.
 */

export enum DecisionClass {
  DELAY     = "DELAY",
  MODIFY    = "MODIFY",
  GEO_LIMIT = "GEO_LIMIT",
  PRIVATE   = "PRIVATE",
  SILENT    = "SILENT",
  CANCEL    = "CANCEL",
  RELEASE_AS_IS = "RELEASE_AS_IS",
}

export const REVERSIBILITY_SCORES: Record<DecisionClass, number> = {
  [DecisionClass.DELAY]:        1.0,
  [DecisionClass.MODIFY]:       0.7,
  [DecisionClass.GEO_LIMIT]:    0.6,
  [DecisionClass.PRIVATE]:      0.5,
  [DecisionClass.SILENT]:       0.4,
  [DecisionClass.CANCEL]:       0.2,
  [DecisionClass.RELEASE_AS_IS]:0.1,
};

export const DIMENSION_WEIGHTS = {
  reversibility:  0.30,
  downside_risk:  0.30,
  control:        0.20,
  feasibility:    0.10,
  upside_optional:0.10,
} as const;

export type TypedRejectionReason =
  | "infeasible"
  | "higher_downside_risk"
  | "lower_control"
  | "destroys_optionality"
  | "lower_reversibility";

export interface DecisionClassScore {
  decisionClass: DecisionClass;
  reversibility: number;
  downsideRisk: number;
  control: number;
  feasibility: number;
  upsideOptional: number;
  rawScore: number;
  normalizedScore: number;
  hardBlocked: boolean;
  hardBlockReason: string | null;
}

export interface ConvergenceResult {
  status: "ok" | "failed";
  reason?: string;
  synthesizedOutputHash: string;
  allScores: DecisionClassScore[];
  primaryDecision: DecisionClass;
  preNormalizationWinner: DecisionClass;
  postNormalizationWinner: DecisionClass;
  rejectedAlternative: DecisionClass | null;
  rejectionReason: TypedRejectionReason | null;
  hardBlockedDecisions: DecisionClass[];
  divergenceFlag: boolean;
  divergenceReasons: string[];
  justification: string;
  dominantConstraint: string;
  sequentialMode: boolean;
  rawScoreBeforeSequentialBonus: number | null;
  classifyDecisionTypeMatch: boolean;
  executedAtMs: number;
}
