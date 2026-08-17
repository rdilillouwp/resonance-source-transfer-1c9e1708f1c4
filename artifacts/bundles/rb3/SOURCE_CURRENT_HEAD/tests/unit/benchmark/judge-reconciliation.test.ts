/**
 * Task #2661 — Tests for reconcileJudgeKeys from judge-reconciliation.ts
 */

import { describe, it, expect } from "vitest";
import {
  reconcileJudgeKeys,
  type JudgeRecord,
} from "../../../scripts/benchmarks/competitive/judge-reconciliation";

function makeRecord(
  key: string,
  judge: "A" | "B" | "consensus",
  parsedOk = true,
  producerOk = true,
): JudgeRecord {
  return { key, judge, parsedOk, producerExclusionOk: producerOk };
}

describe("reconcileJudgeKeys", () => {
  it("empty inputs → ok", () => {
    const result = reconcileJudgeKeys(new Set(), [], [], []);
    expect(result.status).toBe("ok");
    expect(result.findings).toHaveLength(0);
    expect(result.totalExpectedKeys).toBe(0);
    expect(result.totalJudgeARecords).toBe(0);
    expect(result.totalJudgeBRecords).toBe(0);
    expect(result.totalConsensusRecords).toBe(0);
    expect(result.failureCount).toBe(0);
  });

  it("complete set → ok", () => {
    const key = "fixture1::gpt-4o::raw::1::claim1::q1";
    const expectedKeys = new Set([key]);
    const judgeA = [makeRecord(key, "A")];
    const judgeB = [makeRecord(key, "B")];
    const consensus = [makeRecord(key, "consensus")];

    const result = reconcileJudgeKeys(expectedKeys, judgeA, judgeB, consensus);
    expect(result.status).toBe("ok");
    expect(result.findings).toHaveLength(0);
    expect(result.totalExpectedKeys).toBe(1);
    expect(result.totalJudgeARecords).toBe(1);
    expect(result.totalJudgeBRecords).toBe(1);
    expect(result.totalConsensusRecords).toBe(1);
  });

  it("missing judge A → failed with missing_judge_a", () => {
    const key = "fixture1::gpt-4o::raw::1::claim1::q1";
    const expectedKeys = new Set([key]);
    const judgeB = [makeRecord(key, "B")];
    const consensus = [makeRecord(key, "consensus")];

    const result = reconcileJudgeKeys(expectedKeys, [], judgeB, consensus);
    expect(result.status).toBe("failed");
    const issues = result.findings.map((f) => f.issue);
    expect(issues).toContain("missing_judge_a");
  });

  it("missing judge B → failed with missing_judge_b", () => {
    const key = "fixture1::gpt-4o::raw::1::claim1::q1";
    const expectedKeys = new Set([key]);
    const judgeA = [makeRecord(key, "A")];
    const consensus = [makeRecord(key, "consensus")];

    const result = reconcileJudgeKeys(expectedKeys, judgeA, [], consensus);
    expect(result.status).toBe("failed");
    const issues = result.findings.map((f) => f.issue);
    expect(issues).toContain("missing_judge_b");
  });

  it("missing consensus → failed with missing_consensus", () => {
    const key = "fixture1::gpt-4o::raw::1::claim1::q1";
    const expectedKeys = new Set([key]);
    const judgeA = [makeRecord(key, "A")];
    const judgeB = [makeRecord(key, "B")];

    const result = reconcileJudgeKeys(expectedKeys, judgeA, judgeB, []);
    expect(result.status).toBe("failed");
    const issues = result.findings.map((f) => f.issue);
    expect(issues).toContain("missing_consensus");
  });

  it("duplicate judge A → failed with duplicate_key", () => {
    const key = "fixture1::gpt-4o::raw::1::claim1::q1";
    const expectedKeys = new Set([key]);
    const judgeA = [makeRecord(key, "A"), makeRecord(key, "A")];
    const judgeB = [makeRecord(key, "B")];
    const consensus = [makeRecord(key, "consensus")];

    const result = reconcileJudgeKeys(expectedKeys, judgeA, judgeB, consensus);
    expect(result.status).toBe("failed");
    const issues = result.findings.map((f) => f.issue);
    expect(issues).toContain("duplicate_key");
  });

  it("orphaned consensus → failed with orphaned_consensus", () => {
    const key = "fixture1::gpt-4o::raw::1::claim1::q1";
    // Key is in expectedKeys but no judgeA and no judgeB records exist for it
    const expectedKeys = new Set([key]);
    const consensus = [makeRecord(key, "consensus")];

    const result = reconcileJudgeKeys(expectedKeys, [], [], consensus);
    expect(result.status).toBe("failed");
    const issues = result.findings.map((f) => f.issue);
    expect(issues).toContain("orphaned_consensus");
  });

  it("invalid parse → failed with invalid_parse", () => {
    const key = "fixture1::gpt-4o::raw::1::claim1::q1";
    const expectedKeys = new Set([key]);
    const judgeA = [makeRecord(key, "A", false, true)]; // parsedOk=false
    const judgeB = [makeRecord(key, "B")];
    const consensus = [makeRecord(key, "consensus")];

    const result = reconcileJudgeKeys(expectedKeys, judgeA, judgeB, consensus);
    expect(result.status).toBe("failed");
    const issues = result.findings.map((f) => f.issue);
    expect(issues).toContain("invalid_parse");
  });

  it("producer exclusion violation → failed with producer_exclusion_violation", () => {
    const key = "fixture1::gpt-4o::raw::1::claim1::q1";
    const expectedKeys = new Set([key]);
    const judgeA = [makeRecord(key, "A", true, false)]; // producerOk=false
    const judgeB = [makeRecord(key, "B")];
    const consensus = [makeRecord(key, "consensus")];

    const result = reconcileJudgeKeys(expectedKeys, judgeA, judgeB, consensus);
    expect(result.status).toBe("failed");
    const issues = result.findings.map((f) => f.issue);
    expect(issues).toContain("producer_exclusion_violation");
  });

  it("unexpected key → failed with unexpected_key", () => {
    const knownKey = "fixture1::gpt-4o::raw::1::claim1::q1";
    const unknownKey = "fixture-x::gpt-4o::raw::1::claim1::q1";
    const expectedKeys = new Set([knownKey]);

    // Record for a key not in expectedKeys
    const judgeA = [makeRecord(unknownKey, "A")];
    const judgeB = [makeRecord(knownKey, "B")];
    const consensus = [makeRecord(knownKey, "consensus")];

    const result = reconcileJudgeKeys(expectedKeys, judgeA, judgeB, consensus);
    expect(result.status).toBe("failed");
    const issues = result.findings.map((f) => f.issue);
    expect(issues).toContain("unexpected_key");
  });

  it("multiple issues in one run → all findings reported", () => {
    const key1 = "fixture1::gpt-4o::raw::1::claim1::q1";
    const key2 = "fixture2::gpt-4o::raw::1::claim1::q1";
    const unknownKey = "fixture-x::gpt-4o::raw::1::claim1::q1";
    const expectedKeys = new Set([key1, key2]);

    // key1: missing judgeB, key2: duplicate judgeA, unknownKey: unexpected
    const judgeA = [
      makeRecord(key1, "A"),
      makeRecord(key2, "A"),
      makeRecord(key2, "A"), // duplicate
      makeRecord(unknownKey, "A"), // unexpected
    ];
    const judgeB = [
      // key1: missing judge B intentionally
      makeRecord(key2, "B"),
    ];
    const consensus = [
      makeRecord(key1, "consensus"),
      makeRecord(key2, "consensus"),
    ];

    const result = reconcileJudgeKeys(expectedKeys, judgeA, judgeB, consensus);
    expect(result.status).toBe("failed");
    expect(result.findings.length).toBeGreaterThan(1);

    const issues = result.findings.map((f) => f.issue);
    expect(issues).toContain("missing_judge_b");
    expect(issues).toContain("duplicate_key");
    expect(issues).toContain("unexpected_key");
  });
});
