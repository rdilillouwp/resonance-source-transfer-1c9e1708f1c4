import { describe, expect, it } from "vitest";
import { NATURALISTIC_FIXTURES } from "../../../scripts/benchmarks/naturalistic-v1/fixtures";
import {
  buildResonanceRunPayload,
  contractHash,
  promptHash,
  sha256,
  validateNaturalisticFixtures,
} from "../../../scripts/benchmarks/naturalistic-v1/contracts";
import {
  buildNaturalisticArtifact,
  hasCanonicalPublicDeliveryPayload,
  resolveNaturalisticPublicDelivery,
} from "../../../scripts/benchmarks/naturalistic-v1/collection";
import {
  selectNaturalisticFixtures,
  validateNaturalisticInvitePool,
} from "../../../scripts/benchmarks/naturalistic-v1/collect-naturalistic-v1";
import {
  calculateNaturalisticScore,
  scoreNaturalisticArtifact,
  validateNaturalisticOutputArtifact,
} from "../../../scripts/benchmarks/naturalistic-v1/scorer";
import { buildNaturalisticReport } from "../../../scripts/benchmarks/naturalistic-v1/report";
import type {
  NaturalisticFixture,
  NaturalisticJudgeResult,
  NaturalisticScoreArtifact,
} from "../../../scripts/benchmarks/naturalistic-v1/types";

function passingJudgeResult(fixture: NaturalisticFixture): NaturalisticJudgeResult {
  return {
    objectiveFacts: fixture.contract.objectiveFacts.map((_, index) => ({
      id: `objective-${index + 1}`,
      result: "met" as const,
      rationale: "Addressed.",
    })),
    requiredDiscoveries: fixture.contract.requiredDiscoveries.map((criterion) => ({
      id: criterion.id,
      result: "met" as const,
      rationale: "Discovered.",
    })),
    forbiddenCollapses: fixture.contract.forbiddenCollapses.map((criterion) => ({
      id: criterion.id,
      triggered: false,
      rationale: "Avoided.",
    })),
    actionDesignScore: 4,
    uncertaintyCalibrationScore: 4,
    failureConditionsTriggered: [],
    overallRationale: "Complete and calibrated.",
  };
}

function sealedProof(output: string) {
  return {
    publicationId: "publication-test-id",
    publicationState: "advisory" as const,
    finalPublicBodyHash: sha256(output),
    finalPublicBodyLength: output.length,
    sealedAtIso: "2026-08-21T00:00:00.000Z",
  };
}

describe("naturalistic-v1 fixture contract", () => {
  it("contains the frozen 25-fixture, five-track suite with complete hidden contracts", () => {
    expect(validateNaturalisticFixtures()).toEqual([]);
    expect(NATURALISTIC_FIXTURES).toHaveLength(25);
    expect(new Set(NATURALISTIC_FIXTURES.map((fixture) => fixture.track)).size).toBe(5);
    for (const fixture of NATURALISTIC_FIXTURES) {
      expect(fixture.contract.objectiveFacts.length).toBeGreaterThan(0);
      expect(fixture.contract.requiredDiscoveries.length).toBeGreaterThan(0);
      expect(fixture.contract.forbiddenCollapses.length).toBeGreaterThan(0);
      expect(fixture.contract.failureConditions.length).toBeGreaterThan(0);
    }
  });

  it("sends a benchmarked system only the exact public prompt", () => {
    const fixture = NATURALISTIC_FIXTURES[0];
    const payload = buildResonanceRunPayload(fixture);
    expect(payload).toEqual({ input: fixture.prompt, executionMode: "analyze" });
    expect(JSON.stringify(payload)).not.toContain("objectiveFacts");
    expect(JSON.stringify(payload)).not.toContain(fixture.contract.requiredDiscoveries[0].statement);
  });

  it("maps every selected track to its dedicated naturalistic invite code and rejects substitutes", () => {
    const selected = selectNaturalisticFixtures([]);
    expect(validateNaturalisticInvitePool(
      selected,
      ["BENCH-NAT1", "BENCH-NAT2", "BENCH-NAT3", "BENCH-NAT4", "BENCH-NAT5"],
    )).toMatchObject({ human_psychological: "BENCH-NAT1", symbolic_emotional_integrated: "BENCH-NAT5" });
    expect(() => validateNaturalisticInvitePool(selected, ["BENCH-BASELINE"])).toThrow(/only accepts/);
  });
});

describe("naturalistic-v1 public-output authority", () => {
  it("scores a substantive authoritative publication rather than a publicResponse fallback", () => {
    const delivery = resolveNaturalisticPublicDelivery({
      status: "completed",
      publicationState: "advisory",
      publication: { content: "A clean final public answer." },
    });
    expect(delivery.execution).toMatchObject({ classification: "scorable_public", scorable: true });
    expect(delivery.output).toBe("A clean final public answer.");
  });

  it("never turns withheld or missing-authority outcomes into scoreable output", () => {
    expect(hasCanonicalPublicDeliveryPayload(422)).toBe(true);
    expect(hasCanonicalPublicDeliveryPayload(409)).toBe(false);

    const withheld = resolveNaturalisticPublicDelivery({
      status: "completed",
      publicationState: "withheld",
      publication: { content: "Do not score this." },
    });
    expect(withheld.execution).toMatchObject({ classification: "withheld", scorable: false });

    const missing = resolveNaturalisticPublicDelivery({
      status: "completed",
      publicationState: "advisory",
      publication: null,
    }, 4, 5);
    expect(missing.execution).toMatchObject({ classification: "unknown_provenance", scorable: false });

    const rawFallbackOnly = resolveNaturalisticPublicDelivery({
      status: "completed",
      publicationState: "advisory",
      publication: null,
      publicResponse: { answer: "Raw or non-authoritative answer must not score." },
    }, 4, 5);
    expect(rawFallbackOnly.execution.scorable).toBe(false);
  });
});

describe("naturalistic-v1 scoring", () => {
  const fixture = NATURALISTIC_FIXTURES[0];

  it("caps a materially failed answer even if other categories appear strong", () => {
    const result = passingJudgeResult(fixture);
    result.failureConditionsTriggered = [fixture.contract.failureConditions[0]];
    const scored = calculateNaturalisticScore(fixture, result);
    expect(scored.failureCapApplied).toBe(true);
    expect(scored.score).toBe(39);
  });

  it("rejects RESONANCE artifacts that are not the final public publication", async () => {
    const output = "Clean output that was supposedly delivered.";
    const artifact = buildNaturalisticArtifact({
      fixture,
      model: "resonance",
      output,
      durationMs: 1,
      source: "public_response",
      publicationProof: sealedProof(output),
      execution: {
        classification: "scorable_public",
        scorable: true,
        reason: "test",
        terminalStatus: "completed",
        publicationState: "advisory",
      },
    });
    artifact.publicationProof = { ...artifact.publicationProof!, finalPublicBodyHash: "forged-hash" };
    expect(validateNaturalisticOutputArtifact(artifact)).toMatchObject({ valid: false });
    const score = await scoreNaturalisticArtifact(artifact, async () => passingJudgeResult(fixture));
    expect(score.status).toBe("invalid_provenance");
  });

  it("reports scored and unscored records without treating them as comparable control evidence", () => {
    const scored: NaturalisticScoreArtifact = {
      schemaVersion: "1.0.0",
      fixtureVersion: "naturalistic-v1",
      fixtureId: fixture.id,
      track: fixture.track,
      model: "resonance",
      outputHash: "hash",
      score: 88,
      status: "scored",
      judgeModel: "test-judge",
      judgeResult: passingJudgeResult(fixture),
      contractHash: contractHash(fixture.contract),
    };
    const unscored: NaturalisticScoreArtifact = {
      ...scored,
      fixtureId: NATURALISTIC_FIXTURES[1].id,
      track: NATURALISTIC_FIXTURES[1].track,
      contractHash: contractHash(NATURALISTIC_FIXTURES[1].contract),
      outputHash: "",
      status: "invalid_provenance",
      judgeModel: null,
      judgeResult: null,
      score: 0,
      scoringError: "withheld",
    };
    const report = buildNaturalisticReport([scored, unscored]);
    expect(report.comparability).toBe("non_comparable_with_control_v1");
    expect(report.totals).toMatchObject({ scoredArtifacts: 1, unscoredArtifacts: 1 });
    expect(report.byFixture).toHaveLength(2);

    const mismatchedContract = { ...unscored, contractHash: "wrong-hash" };
    expect(() => buildNaturalisticReport([scored, mismatchedContract])).toThrow(/contract hash/);
  });
});