import { describe, expect, it } from "vitest";
import {
  assessDeploymentApprovalReceipt,
  createDeploymentApprovalReceipt,
  DEFAULT_DEPLOYMENT_APPROVAL_RECEIPT_PATH,
  deploymentApprovalPayloadSha256,
  releaseGateOutputIsAuthoritativePass,
  type DeploymentApprovalReceipt,
} from "../../../scripts/readiness/deployment-approval-contract";

const nowMs = Date.parse("2026-08-18T06:00:00.000Z");
const maxAgeMs = 6 * 60 * 60_000;
const source = {
  head: "a".repeat(40),
  tree: "b".repeat(40),
  sourceFingerprint: "c".repeat(64),
  dirty: false,
};
const manifestSha256 = "e".repeat(64);
const validManifest = {
  schema_version: 3,
  kind: "authenticated_current_head_canary",
  result: "PASS",
  failure: null,
  git_head: source.head,
  git_tree: source.tree,
  source_fingerprint: source.sourceFingerprint,
  working_tree_dirty: false,
  base_url: "http://127.0.0.1:5055",
  started_at: "2026-08-18T05:00:00.000Z",
  finished_at: "2026-08-18T05:30:00.000Z",
  endpoint_state: "published",
  publication_state: "advisory",
  publication_id: "decision-45602",
  public_answer_sha256: "d".repeat(64),
  session_id: 45602,
  planned_phase_count: 33,
  distinct_completed_phase_count: 33,
  collective_plan_complete: true,
  phase_route_matches_plan: true,
  missing_phase_ids: [],
  failed_phase_ids: [],
  phase_executor_passed_count: 24,
  attributed_phase_record_count: 24,
  timing_record_count: 24,
  linked_observability: {
    auditTrace: true,
    outputProvenance: true,
    ownerPhaseModels: true,
    phaseTimings: true,
    modelAttribution: true,
    canonicalPublication: true,
  },
};

function receipt(): DeploymentApprovalReceipt {
  return createDeploymentApprovalReceipt({
    source,
    generatedAtMs: nowMs,
    expiresAtMs: nowMs + maxAgeMs,
    canaryManifest: validManifest,
    canaryManifestPath: "artifacts/readiness/run/02_runtime/00_canary_manifest.json",
    canaryManifestSha256: manifestSha256,
    canaryBaseUrl: validManifest.base_url,
    canaryMaxAgeMs: maxAgeMs,
    maxApprovalLifetimeMs: maxAgeMs,
  });
}

function rehash(value: DeploymentApprovalReceipt): DeploymentApprovalReceipt {
  const { receipt_sha256: _old, ...payload } = value;
  return { ...payload, receipt_sha256: deploymentApprovalPayloadSha256(payload) };
}

function assess(
  approval: unknown,
  options: {
    manifest?: unknown;
    manifestSha256?: string | null;
    currentSource?: typeof source;
    atMs?: number;
  } = {},
) {
  return assessDeploymentApprovalReceipt({
    receipt: approval,
    canaryManifest: options.manifest ?? validManifest,
    actualCanaryManifestSha256: options.manifestSha256 === undefined ? manifestSha256 : options.manifestSha256,
    currentSource: options.currentSource ?? source,
    nowMs: options.atMs ?? nowMs,
    maxApprovalLifetimeMs: maxAgeMs,
    expectedCanaryMaxAgeMs: maxAgeMs,
  });
}

describe("P0 deployment approval authority", () => {
  it("stores the default approval receipt in private readiness storage", () => {
    expect(DEFAULT_DEPLOYMENT_APPROVAL_RECEIPT_PATH)
      .toBe(".local/readiness/CURRENT_DEPLOYMENT_APPROVAL.json");
  });

  it("accepts only the full RELEASE_READY release-gate verdict", () => {
    expect(releaseGateOutputIsAuthoritativePass(0, "\u001b[32m VERDICT: RELEASE_READY\u001b[0m\n", "")).toBe(true);
    expect(releaseGateOutputIsAuthoritativePass(0, "VERDICT: RELEASE_READY_WITH_LIMITATIONS\n", "")).toBe(false);
    expect(releaseGateOutputIsAuthoritativePass(1, "VERDICT: RELEASE_READY\n", "")).toBe(false);
    expect(releaseGateOutputIsAuthoritativePass(0, "checks passed\n", "")).toBe(false);
  });

  it("accepts only a fresh receipt bound to exact source and exact validated canary bytes", () => {
    expect(assess(receipt())).toEqual({ valid: true, errors: [] });
  });

  it("rejects an absent receipt", () => {
    expect(assess(null).errors).toContain("deployment approval receipt is missing or not an object");
  });

  it("rejects an expired receipt even when every PASS label remains present", () => {
    const expired = receipt();
    expired.generated_at = "2026-08-17T23:00:00.000Z";
    expired.expires_at = "2026-08-18T05:59:59.000Z";
    expect(assess(rehash(expired)).errors).toContain("deployment approval is expired");
  });

  it.each([
    ["head", { git_head: "f".repeat(40) }, /git_head=/],
    ["tree", { git_tree: "f".repeat(40) }, /git_tree=/],
    ["source fingerprint", { source_fingerprint: "f".repeat(64) }, /source_fingerprint/],
  ])("rejects a receipt for the wrong %s even if its checksum is recomputed", (_label, patch, expected) => {
    const wrong = Object.assign(receipt(), patch);
    expect(assess(rehash(wrong)).errors.join("\n")).toMatch(expected);
  });

  it("rejects changed source after readiness", () => {
    const changedSource = { ...source, sourceFingerprint: "f".repeat(64), dirty: true };
    const errors = assess(receipt(), { currentSource: changedSource }).errors.join("\n");
    expect(errors).toMatch(/current deploy source is dirty/);
    expect(errors).toMatch(/source_fingerprint does not match/);
  });

  it("rejects missing or hash-mismatched canary bytes", () => {
    expect(assess(receipt(), { manifest: null, manifestSha256: null }).errors.join("\n"))
      .toMatch(/manifest bytes are missing/);
    expect(assess(receipt(), { manifestSha256: "f".repeat(64) }).errors.join("\n"))
      .toMatch(/manifest hash does not match/);
  });

  it("rejects a semantically invalid canary even when the receipt hash matches", () => {
    const invalidManifest = {
      ...validManifest,
      endpoint_state: "terminal_withheld",
      distinct_completed_phase_count: 32,
      missing_phase_ids: ["phase_24"],
    };
    const errors = assess(receipt(), { manifest: invalidManifest }).errors.join("\n");
    expect(errors).toMatch(/validated canary: endpoint_state=/);
    expect(errors).toMatch(/validated canary: distinct_completed_phase_count=/);
    expect(errors).toMatch(/validated canary: missing_phase_ids/);
  });

  it("rejects receipt field tampering and path traversal", () => {
    const tampered = receipt();
    tampered.readiness.release_gate = "FAIL" as "PASS";
    expect(assess(tampered).errors.join("\n")).toMatch(/receipt_sha256 does not match/);
    expect(assess(tampered).errors.join("\n")).toMatch(/release gate is not PASS/);

    const traversal = receipt();
    traversal.validated_canary.manifest_path = "../forged-canary.json";
    expect(assess(rehash(traversal)).errors.join("\n")).toMatch(/safe repository-relative path/);
  });
});
