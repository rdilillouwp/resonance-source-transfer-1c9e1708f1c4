import { describe, expect, it } from "vitest";
import { assessValidatedCanaryManifest } from "../../../scripts/release-gate-canary-contract";

const nowMs = Date.parse("2026-08-18T06:00:00.000Z");
const head = "a".repeat(40);
const tree = "b".repeat(40);
const fingerprint = "c".repeat(64);
const validManifest = {
  schema_version: 3,
  kind: "authenticated_current_head_canary",
  result: "PASS",
  failure: null,
  git_head: head,
  git_tree: tree,
  source_fingerprint: fingerprint,
  working_tree_dirty: false,
  base_url: "http://127.0.0.1:5055",
  started_at: "2026-08-18T05:00:00.000Z",
  finished_at: "2026-08-18T05:30:00.000Z",
  endpoint_state: "published",
  publication_state: "advisory",
  publication_id: "decision-1",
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

function assess(manifest: unknown) {
  return assessValidatedCanaryManifest({
    manifest,
    expectedHead: head,
    expectedTree: tree,
    expectedSourceFingerprint: fingerprint,
    expectedBaseUrl: "http://127.0.0.1:5055",
    nowMs,
    maxAgeMs: 6 * 60 * 60_000,
  });
}

describe("validated current-HEAD canary manifest", () => {
  it("accepts complete, fresh, exact-current evidence", () => {
    expect(assess(validManifest)).toEqual({ valid: true, errors: [] });
  });

  it("rejects a shallow PASS label without linked evidence", () => {
    const result = assess({
      ...validManifest,
      linked_observability: { auditTrace: true },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toMatch(/outputProvenance/);
    expect(result.errors.join("\n")).toMatch(/canonicalPublication/);
  });

  it("rejects stale, dirty, wrong-source, partial, or non-published evidence", () => {
    const result = assess({
      ...validManifest,
      started_at: "2026-08-16T23:30:00.000Z",
      finished_at: "2026-08-17T00:00:00.000Z",
      working_tree_dirty: true,
      source_fingerprint: "e".repeat(64),
      endpoint_state: "terminal_withheld",
      missing_phase_ids: ["phase_24"],
      distinct_completed_phase_count: 32,
    });
    expect(result.valid).toBe(false);
    const joined = result.errors.join("\n");
    expect(joined).toMatch(/age=/);
    expect(joined).toMatch(/working_tree_dirty/);
    expect(joined).toMatch(/source_fingerprint/);
    expect(joined).toMatch(/endpoint_state/);
    expect(joined).toMatch(/missing_phase_ids/);
  });
});
