/**
 * Release-gate adapter for the only permitted live pre-release artifact.
 * The historical filename remains only to avoid a broad import-path churn;
 * it no longer accepts standalone canary manifests.
 */
import {
  assessOfficialBenchmarkReceipt,
  type EvidenceAssessment,
  type SourceRuntimeProvenance,
} from "./benchmarks/competitive/official-live-evidence";

export type ValidatedOfficialBenchmarkAssessment = EvidenceAssessment;

export function assessValidatedOfficialBenchmarkReceipt(input: {
  receipt: unknown;
  expectedHead: string;
  expectedTree: string;
  expectedSourceFingerprint: string;
  expectedBaseUrl: string;
  nowMs: number;
  maxAgeMs: number;
}): ValidatedOfficialBenchmarkAssessment {
  const expectedSource: SourceRuntimeProvenance = {
    git_head: input.expectedHead,
    git_tree: input.expectedTree,
    source_fingerprint: input.expectedSourceFingerprint,
    working_tree_dirty: false,
    base_url: input.expectedBaseUrl.replace(/\/$/, ""),
    deployed_commit: input.expectedHead,
  };
  return assessOfficialBenchmarkReceipt({
    receipt: input.receipt,
    expectedSource,
    nowMs: input.nowMs,
    maxAgeMs: input.maxAgeMs,
  });
}