import * as fs from "fs";
import * as os from "os";
import * as path from "path";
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
  runNaturalisticCollection,
  selectNaturalisticFixtures,
  validateNaturalisticInvitePool,
} from "../../../scripts/benchmarks/naturalistic-v1/collect-naturalistic-v1";
import {
  calculateNaturalisticScore,
  runNaturalisticScoring,
  scoreNaturalisticArtifact,
  validateNaturalisticJudgeResult,
  validateNaturalisticOutputArtifact,
} from "../../../scripts/benchmarks/naturalistic-v1/scorer";
import {
  buildNaturalisticReport,
  runNaturalisticReport,
} from "../../../scripts/benchmarks/naturalistic-v1/report";
import type {
  NaturalisticCollectionManifest,
  NaturalisticFixture,
  NaturalisticJudgeResult,
  NaturalisticScoreArtifact,
} from "../../../scripts/benchmarks/naturalistic-v1/types";
import { NATURALISTIC_MODEL_IDS } from "../../../scripts/benchmarks/naturalistic-v1/types";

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

function makeNaturalisticOutputDirectory(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "naturalistic-reuse-"));
  const outputDirectory = path.join(root, "naturalistic-v1", "outputs");
  fs.mkdirSync(outputDirectory, { recursive: true });
  return outputDirectory;
}

function collectionManifestFor(
  fixtureIds: string[],
  models: NaturalisticScoreArtifact["model"][],
): NaturalisticCollectionManifest {
  return {
    schemaVersion: "1.0.0",
    fixtureVersion: "naturalistic-v1",
    collectionRunId: "naturalistic-test-run",
    startedAtIso: "2026-08-21T00:00:00.000Z",
    completedAtIso: "2026-08-21T00:01:00.000Z",
    fixtureIds,
    models,
    inviteCodesByTrack: {
      human_psychological: "BENCH-NAT1",
      quantitative_business: "BENCH-NAT2",
      evidence_causal: "BENCH-NAT3",
      diagnostic_organizational: "BENCH-NAT4",
      symbolic_emotional_integrated: "BENCH-NAT5",
    },
    outputDirectory: "benchmarks/naturalistic-v1/runs/test/outputs",
    cells: fixtureIds.flatMap((fixtureId) => {
      const fixture = NATURALISTIC_FIXTURES.find((candidate) => candidate.id === fixtureId)!;
      return models.map((model) => ({
        fixtureId,
        track: fixture.track,
        model,
        status: "ineligible" as const,
        classification: "withheld" as const,
        outputHash: null,
        reason: "test",
      }));
    }),
  };
}

async function expectExistingArtifactRejection(
  outputDirectory: string,
  expectedMessage: RegExp,
): Promise<void> {
  await expect(runNaturalisticCollection({
    outputDirectory,
    baseUrl: "https://example.invalid",
    models: ["openai"],
    fixtureIds: [NATURALISTIC_FIXTURES[0].id],
    inviteCodes: [],
    overwrite: false,
  })).rejects.toThrow(expectedMessage);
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

    const premature = resolveNaturalisticPublicDelivery({
      status: "in_progress",
      publicationState: "advisory",
      publication: { content: "This must not score yet." },
    });
    expect(premature.execution).toMatchObject({ classification: "non_public", scorable: false });
  });
});

describe("naturalistic-v1 collection reuse", () => {
  it("fails closed and preserves an existing corrupt artifact instead of recollecting it", async () => {
    const outputDirectory = makeNaturalisticOutputDirectory();
    const fixture = NATURALISTIC_FIXTURES[0];
    const artifactPath = path.join(outputDirectory, `openai--${fixture.id}.json`);
    const corrupt = "{ this is not JSON";
    fs.writeFileSync(artifactPath, corrupt);

    try {
      await expectExistingArtifactRejection(outputDirectory, /could not be parsed as JSON/);
      expect(fs.readFileSync(artifactPath, "utf8")).toBe(corrupt);
    } finally {
      fs.rmSync(path.dirname(path.dirname(outputDirectory)), { recursive: true, force: true });
    }
  });

  it("fails closed and preserves a structurally invalid existing artifact instead of recollecting it", async () => {
    const outputDirectory = makeNaturalisticOutputDirectory();
    const fixture = NATURALISTIC_FIXTURES[0];
    const artifactPath = path.join(outputDirectory, `openai--${fixture.id}.json`);
    const invalid = {
      ...buildNaturalisticArtifact({
        fixture,
        model: "openai",
        output: "Existing direct model answer.",
        durationMs: 1,
        source: "external_model",
        execution: {
          classification: "scorable_public",
          scorable: true,
          reason: "external direct response",
          terminalStatus: null,
          publicationState: "external",
        },
      }),
      source: "none",
    };
    const serialized = JSON.stringify(invalid);
    fs.writeFileSync(artifactPath, serialized);

    try {
      await expectExistingArtifactRejection(outputDirectory, /failed naturalistic provenance validation/);
      expect(fs.readFileSync(artifactPath, "utf8")).toBe(serialized);
    } finally {
      fs.rmSync(path.dirname(path.dirname(outputDirectory)), { recursive: true, force: true });
    }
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

  it("records valid ineligible artifacts as unscored without invoking a judge", async () => {
    const artifact = buildNaturalisticArtifact({
      fixture,
      model: "resonance",
      output: "",
      durationMs: 1,
      source: "none",
      execution: {
        classification: "withheld",
        scorable: false,
        reason: "no safe public answer",
        terminalStatus: "hardlocked",
        publicationState: "withheld",
      },
    });
    expect(validateNaturalisticOutputArtifact(artifact)).toMatchObject({ valid: true });
    let invoked = false;
    const score = await scoreNaturalisticArtifact(artifact, async () => {
      invoked = true;
      return passingJudgeResult(fixture);
    });
    expect(score).toMatchObject({ status: "unscored", score: 0 });
    expect(invoked).toBe(false);
  });

  it("rejects malformed runtime artifacts and control-shaped model identifiers", () => {
    const artifact = buildNaturalisticArtifact({
      fixture,
      model: "resonance",
      output: "",
      durationMs: 1,
      source: "none",
      execution: {
        classification: "collection_error",
        scorable: false,
        reason: "provider unavailable",
        terminalStatus: null,
        publicationState: null,
      },
    });
    const malformed = { ...artifact, execution: undefined };
    expect(validateNaturalisticOutputArtifact(malformed as never).valid).toBe(false);
    const controlShaped = { ...artifact, model: "control-v1" };
    expect(validateNaturalisticOutputArtifact(controlShaped as never).valid).toBe(false);
  });

  it("returns validation errors instead of throwing for malformed judge JSON", () => {
    expect(() => validateNaturalisticJudgeResult(fixture, {
      objectiveFacts: undefined,
      requiredDiscoveries: [],
      forbiddenCollapses: [],
      actionDesignScore: 0,
      uncertaintyCalibrationScore: 0,
      failureConditionsTriggered: [],
      overallRationale: "",
    } as never)).not.toThrow();
    expect(validateNaturalisticJudgeResult(fixture, {
      objectiveFacts: undefined,
      requiredDiscoveries: [],
      forbiddenCollapses: [],
      actionDesignScore: 0,
      uncertaintyCalibrationScore: 0,
      failureConditionsTriggered: [],
      overallRationale: "",
    } as never)).toContain("objectiveFacts must be an array");
  });

  it("reports scored and unscored records without treating them as comparable control evidence", () => {
    const scored: NaturalisticScoreArtifact = {
      schemaVersion: "1.0.0",
      fixtureVersion: "naturalistic-v1",
      fixtureId: fixture.id,
      track: fixture.track,
      model: "resonance",
      outputHash: sha256("scored output"),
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

    const mixedControlRecord = { ...scored, model: "control-v1" };
    expect(() => buildNaturalisticReport([mixedControlRecord as never])).toThrow(/non-naturalistic model/);
  });
});

describe("naturalistic-v1 report coverage", () => {
  const fixture = NATURALISTIC_FIXTURES[0];
  const baseScore: NaturalisticScoreArtifact = {
    schemaVersion: "1.0.0",
    fixtureVersion: "naturalistic-v1",
    fixtureId: fixture.id,
    track: fixture.track,
    model: "openai",
    outputHash: "",
    score: 0,
    status: "unscored",
    judgeModel: null,
    judgeResult: null,
    contractHash: contractHash(fixture.contract),
    scoringError: "test",
  };

  it("fails closed and identifies every manifest-required score cell missing from an interrupted full cohort", () => {
    const manifest = collectionManifestFor(
      NATURALISTIC_FIXTURES.map((candidate) => candidate.id),
      [...NATURALISTIC_MODEL_IDS],
    );
    let message = "";
    try {
      buildNaturalisticReport([baseScore], manifest);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("missing required score cells:");
    expect(message).toContain(`anthropic:${fixture.id}`);
    expect(message).toContain(`resonance:${NATURALISTIC_FIXTURES.at(-1)!.id}`);
  });

  it("rejects duplicate score artifacts rather than collapsing them into one covered cell", () => {
    const manifest = collectionManifestFor([fixture.id], ["openai"]);
    expect(() => buildNaturalisticReport([baseScore, { ...baseScore }], manifest)).toThrow(
      /duplicate model\/fixture score cell/,
    );
  });

  it("rejects malformed collection manifest cells and mismatched score provenance", () => {
    const malformedManifest = collectionManifestFor([fixture.id], ["openai"]);
    delete (malformedManifest.cells[0] as Partial<typeof malformedManifest.cells[0]>).reason;
    expect(() => buildNaturalisticReport([baseScore], malformedManifest)).toThrow(
      /requires valid fixture, model, track, status, classification, outputHash, and reason fields/,
    );

    const mismatchedManifest = collectionManifestFor([fixture.id], ["openai"]);
    mismatchedManifest.cells[0] = {
      ...mismatchedManifest.cells[0],
      status: "collected",
      classification: "scorable_public",
      outputHash: "a".repeat(64),
    };
    const mismatchedScore: NaturalisticScoreArtifact = {
      ...baseScore,
      outputHash: "b".repeat(64),
      score: 80,
      status: "scored",
      judgeModel: "test-judge",
      judgeResult: passingJudgeResult(fixture),
    };
    expect(() => buildNaturalisticReport([mismatchedScore], mismatchedManifest)).toThrow(
      /score output hashes do not match collection manifest/,
    );

    const inconsistentManifest = collectionManifestFor([fixture.id], ["openai"]);
    inconsistentManifest.cells[0] = {
      ...inconsistentManifest.cells[0],
      classification: "scorable_public",
      outputHash: "a".repeat(64),
    };
    expect(() => buildNaturalisticReport([baseScore], inconsistentManifest)).toThrow(
      /ineligible collection manifest cell must be a non-scoreable non-error outcome/,
    );
  });

  it("reports a complete deliberately scoped collection as partial with its selected fixture and model scope", () => {
    const manifest = collectionManifestFor([fixture.id], ["openai"]);
    const report = buildNaturalisticReport([baseScore], manifest);
    expect(report.coverage).toMatchObject({
      status: "partial_scope",
      selectedScope: { fixtureIds: [fixture.id], models: ["openai"] },
      expectedCells: 1,
      observedCells: 1,
    });
  });

  it("carries a validated collection manifest through scoring so the file-backed report enforces its selected scope", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "naturalistic-manifest-pipeline-"));
    const runDirectory = path.join(root, "naturalistic-v1", "runs", "test");
    const inputsDirectory = path.join(runDirectory, "outputs");
    const scoresDirectory = path.join(runDirectory, "scores");
    const reportDirectory = path.join(runDirectory, "report");
    fs.mkdirSync(inputsDirectory, { recursive: true });
    const output = buildNaturalisticArtifact({
      fixture,
      model: "openai",
      output: "",
      durationMs: 1,
      source: "none",
      execution: {
        classification: "collection_error",
        scorable: false,
        reason: "test collection error",
        terminalStatus: null,
        publicationState: null,
      },
    });
    const manifest = collectionManifestFor([fixture.id], ["openai"]);
    manifest.cells[0] = {
      ...manifest.cells[0],
      status: "error",
      classification: "collection_error",
    };
    fs.writeFileSync(path.join(inputsDirectory, `openai--${fixture.id}.json`), JSON.stringify(output));
    fs.writeFileSync(
      path.join(inputsDirectory, "naturalistic-collection-manifest.json"),
      JSON.stringify(manifest),
    );

    try {
      await runNaturalisticScoring({ inputsDirectory, outputDirectory: scoresDirectory, overwrite: false });
      expect(fs.existsSync(path.join(scoresDirectory, "naturalistic-collection-manifest.json"))).toBe(true);
      const report = runNaturalisticReport({ scoresDirectory, outputDirectory: reportDirectory });
      expect(report.coverage).toMatchObject({
        status: "partial_scope",
        selectedScope: { fixtureIds: [fixture.id], models: ["openai"] },
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});