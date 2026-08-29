import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  DURABLE_BENCHMARK_STATE_VERSION,
  DurableBenchmarkStore,
  authorityHash,
  createDurableCell,
  decideDurableResumeAction,
  decryptAuthorizationEnvelope,
  encryptAuthorizationEnvelope,
  inviteFingerprint,
  commitPreparedArtifact,
  prepareJsonArtifact,
  preparedArtifactPath,
  resolveDurableRunRoot,
  sanitizeDurableError,
  type DurableRunRecord,
} from "../../scripts/benchmarks/unified/durable-state";
import type { UnifiedBenchmarkFixture, UnifiedBenchmarkManifest } from "../../scripts/benchmarks/unified/types";
import { validateCompletedDurableRun } from "../../scripts/benchmarks/unified/run";

const temporaryRoots: string[] = [];
const fixture: UnifiedBenchmarkFixture = {
  id: "restart-01",
  section: "historical",
  category: "restart",
  prompt: "Prove restart-safe order collection.",
  sourceVersion: "test-v1",
};

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function temporaryRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "unified-restart-test-"));
  temporaryRoots.push(root);
  return root;
}

function orderCell() {
  return createDurableCell({
    runId: "unified-test-run",
    fixture,
    model: "resonance",
    repetition: 1,
    commitHash: "a".repeat(40),
    inviteCode: "INVITE-SECRET-2877",
  });
}

function minimalManifest(): UnifiedBenchmarkManifest {
  return {
    schemaVersion: "2.1.0",
    runId: "unified-test-run",
    commitHash: "a".repeat(40),
    sourceIdentity: {
      head: "a".repeat(40),
      tree: "b".repeat(40),
      sourceFingerprint: "c".repeat(64),
      workingTreeDirty: false,
    },
    createdAtIso: new Date(0).toISOString(),
    fixtureCatalogHash: "d".repeat(64),
    historicalFixtureVersion: "test",
    realLifeFixtureVersion: "test",
    historicalBaselinePath: null,
    openingInspection: {
      required: false,
      status: "skipped",
      command: null,
      durationMs: null,
      completedAtIso: null,
    },
    methodologyIdentity: {
      version: "1.0.0",
      fixtureCatalogHash: "d".repeat(64),
      rubricVersion: "test",
      rubricHash: "e".repeat(64),
      judgePanelIdentity: "f".repeat(64),
      judgeCalibrationVersion: "test",
      judgeCalibrationHash: "1".repeat(64),
      aggregationVersion: "panel-mean-v1",
      selectedModelSet: ["resonance"],
      repetitionPolicy: { repetitions: 1, historicalCompetitors: "frozen" },
      publicOutputCollectionContractVersion: "owner-public-response-v1",
    },
    judgeAuthority: {
      panelIdentity: "f".repeat(64),
      requestedJudgeA: {
        judgeId: "judge_a",
        requestedProvider: "openai",
        requestedModel: "test-a",
        calibrationVersion: "test",
        calibrationHash: "1".repeat(64),
      },
      requestedJudgeB: {
        judgeId: "judge_b",
        requestedProvider: "anthropic",
        requestedModel: "test-b",
        calibrationVersion: "test",
        calibrationHash: "1".repeat(64),
      },
    },
    config: {
      sections: ["historical"],
      models: ["resonance"],
      repetitions: 1,
      concurrency: 1,
      fixtureIds: ["restart-01"],
      limit: null,
      earlyStopFailures: null,
      historicalCompetitors: "frozen",
      serverMode: "external",
      baseUrl: "https://example.test",
      maxSessionMs: null,
      skipJudges: false,
      skipReadiness: false,
    },
    runtimeContract: {
      resonanceEntryPoint: "/api/public/run",
      publicResponseEntryPoint: "/api/sessions/:id/public-response",
      sameRuntimePathForEveryResonanceOrder: true,
      specialCanaryPath: false,
      specialSmokePath: false,
      specialPilotPath: false,
    },
  };
}

describe("restart-safe unified benchmark state", () => {
  it("encrypts authorization without persisting invite, cookie, CSRF, or session token plaintext", () => {
    const invite = "INVITE-SECRET-2877";
    const cookieHeader = "resonance_csrf=CSRF-SECRET; resonance_session=SESSION-SECRET";
    const encrypted = encryptAuthorizationEnvelope(
      "unified-test-run",
      "order-cell",
      invite,
      { cookieHeader, csrfToken: "CSRF-SECRET" },
    );
    const serialized = JSON.stringify({
      inviteFingerprint: inviteFingerprint(invite),
      authorization: encrypted,
    });
    expect(serialized).not.toContain(invite);
    expect(serialized).not.toContain("SESSION-SECRET");
    expect(serialized).not.toContain("CSRF-SECRET");
    expect(decryptAuthorizationEnvelope("unified-test-run", "order-cell", invite, encrypted)).toEqual({
      cookieHeader,
      csrfToken: "CSRF-SECRET",
    });
    expect(() => decryptAuthorizationEnvelope("unified-test-run", "order-cell", "WRONG", encrypted)).toThrow();
  });

  it("maps every interruption boundary to a non-duplicating resume action", () => {
    const cell = orderCell();
    expect(decideDurableResumeAction({
      cell,
      answerArtifactExists: false,
      scoreArtifactExists: false,
    })).toBe("submit");
    expect(decideDurableResumeAction({
      cell: { ...cell, state: "authorization_checkpointed" },
      answerArtifactExists: false,
      scoreArtifactExists: false,
    })).toBe("submit");
    expect(decideDurableResumeAction({
      cell: { ...cell, state: "submission_in_flight" },
      answerArtifactExists: false,
      scoreArtifactExists: false,
    })).toBe("recover_uncertain_submission");
    expect(decideDurableResumeAction({
      cell: { ...cell, state: "collecting", sessionId: 123 },
      answerArtifactExists: false,
      scoreArtifactExists: false,
    })).toBe("poll_existing_session");
    expect(decideDurableResumeAction({
      cell: { ...cell, state: "artifact_prepared", sessionId: 123, answerHash: "a".repeat(64) },
      answerArtifactExists: true,
      scoreArtifactExists: false,
    })).toBe("reuse_answer");
    const judge = createDurableCell({
      runId: cell.runId,
      fixture,
      model: "judge_panel",
      repetition: 1,
      commitHash: cell.commitHash,
      kind: "judge",
    });
    expect(decideDurableResumeAction({
      cell: { ...judge, state: "judging" },
      answerArtifactExists: false,
      scoreArtifactExists: false,
    })).toBe("run_judges");
    expect(decideDurableResumeAction({
      cell: { ...judge, state: "artifact_prepared", scoreHash: "b".repeat(64) },
      answerArtifactExists: false,
      scoreArtifactExists: true,
    })).toBe("reuse_score");
  });

  it("blocks corrupt submitted cells instead of guessing or submitting again", () => {
    const cell = orderCell();
    expect(decideDurableResumeAction({
      cell: { ...cell, state: "submitted", sessionId: null },
      answerArtifactExists: false,
      scoreArtifactExists: false,
    })).toBe("block");
    expect(decideDurableResumeAction({
      cell: { ...cell, state: "completed", answerHash: "bad" },
      answerArtifactExists: false,
      scoreArtifactExists: false,
    })).toBe("block");
  });

  it("uses an exclusive renewable lease and only permits stale reclamation", async () => {
    const root = temporaryRoot();
    const first = new DurableBenchmarkStore(root, "unified-test-run", "owner-one");
    const second = new DurableBenchmarkStore(root, "unified-test-run", "owner-two");
    expect(await first.acquireLease(1_000, 100)).toBe("acquired");
    await expect(second.acquireLease(1_050, 100)).rejects.toThrow(/currently owns/i);
    expect(await second.acquireLease(1_101, 100)).toBe("reclaimed");
    expect(() => first.assertLeaseOwned(1_102)).toThrow(/no longer owns/i);
    first.releaseLease();
    const lease = JSON.parse(fs.readFileSync(path.join(root, "unified-test-run", "coordinator-lease.json"), "utf8"));
    expect(lease.ownerId).toBe("owner-two");
    second.releaseLease();
  });

  it("writes restrictive atomic run and cell records and resumes the same logical run", () => {
    const root = temporaryRoot();
    const store = new DurableBenchmarkStore(root, "unified-test-run", "owner");
    const manifest = minimalManifest();
    const record: DurableRunRecord = {
      schemaVersion: DURABLE_BENCHMARK_STATE_VERSION,
      runId: manifest.runId,
      manifest,
      authorityHash: authorityHash({
        commitHash: manifest.commitHash,
        tree: manifest.sourceIdentity.tree,
        sourceFingerprint: manifest.sourceIdentity.sourceFingerprint,
        trackedBenchmarkSourceHashes: {},
        fixtureCatalogHash: manifest.fixtureCatalogHash,
        methodologyIdentity: manifest.methodologyIdentity,
        judgeAuthority: manifest.judgeAuthority,
        config: manifest.config,
        logicalRunId: manifest.runId,
      }),
      resumed: false,
      resumeEvents: [],
      createdAtIso: new Date(0).toISOString(),
      updatedAtIso: new Date(0).toISOString(),
      completion: null,
    };
    store.initialize(record);
    store.saveCell(orderCell());
    expect(DurableBenchmarkStore.activeRunId(root)).toBe("unified-test-run");
    expect(store.loadRun().runId).toBe("unified-test-run");
    expect(store.readCell(orderCell().cellId)?.orderKey).toBe(orderCell().orderKey);
    expect(fs.statSync(path.join(root, "active-run.json")).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.join(root, "unified-test-run", "cells", `${orderCell().cellId}.json`)).mode & 0o777).toBe(0o600);
  });

  it("rejects a corrupt sealed completion before treating the logical run as complete", () => {
    const root = temporaryRoot();
    const store = new DurableBenchmarkStore(root, "unified-test-run", "owner");
    const manifest = minimalManifest();
    const record: DurableRunRecord = {
      schemaVersion: DURABLE_BENCHMARK_STATE_VERSION,
      runId: manifest.runId,
      manifest,
      authorityHash: "a".repeat(64),
      resumed: true,
      resumeEvents: [],
      createdAtIso: new Date(0).toISOString(),
      updatedAtIso: new Date(0).toISOString(),
      completion: {
        schemaVersion: DURABLE_BENCHMARK_STATE_VERSION,
        runId: manifest.runId,
        status: "completed",
        ownershipState: "completion_sealed",
        resumed: true,
        authorityHash: "a".repeat(64),
        manifestHash: "b".repeat(64),
        cellCount: 0,
        completedCellCount: 0,
        judgedPanelCount: 0,
        artifacts: [],
        completionHash: "c".repeat(64),
        completedAtIso: new Date(0).toISOString(),
      },
    };
    store.initialize(record);
    expect(() => validateCompletedDurableRun(
      store,
      store.loadRun(),
      "a".repeat(64),
      manifest.commitHash,
    )).toThrow(/manifest or completion hash/i);
  });

  it("rejects ephemeral and out-of-workspace live run roots", () => {
    expect(() => resolveDurableRunRoot("/tmp/benchmark-live-state")).toThrow(/workspace|temporary/i);
    expect(() => resolveDurableRunRoot("../outside-workspace")).toThrow(/workspace/i);
  });

  it("seals an artifact hash before exposing the final file across a simulated restart", () => {
    const root = temporaryRoot();
    const finalPath = path.join(root, "answers", "answer.json");
    const artifact = { runId: "unified-test-run", output: "durable answer" };
    prepareJsonArtifact(finalPath, artifact);
    expect(fs.existsSync(finalPath)).toBe(false);
    expect(fs.existsSync(preparedArtifactPath(finalPath))).toBe(true);
    commitPreparedArtifact(finalPath);
    expect(JSON.parse(fs.readFileSync(finalPath, "utf8"))).toEqual(artifact);
    expect(fs.existsSync(preparedArtifactPath(finalPath))).toBe(false);
  });

  it("redacts credential-shaped values from durable failures", () => {
    const secret = "INVITE-SECRET-2877";
    const redacted = sanitizeDurableError(
      new Error(`invite=${secret}; resonance_session=SESSION; authorization=Bearer`),
      [secret],
    );
    expect(redacted).not.toContain(secret);
    expect(redacted).not.toContain("SESSION");
    expect(redacted).toContain("[REDACTED]");
  });
});