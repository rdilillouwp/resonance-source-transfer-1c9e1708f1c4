/**
 * Unit tests for challenge-detector (task #772).
 *
 * Includes the anti-contrarian safeguard: a "smooth" prompt with no
 * trigger patterns must return zero findings.
 */

import { describe, test, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  detectChallenges,
  detectChallengeFindings,
  type ChallengeKind,
} from "../../server/lib/runtime/output/challenge-detector";

interface CorpusCase {
  id: string;
  input: string;
  label: string;
}

function loadCorpus(): CorpusCase[] {
  const raw = readFileSync(
    join(__dirname, "../benchmarks/output-corpus/walkthrough-v1.json"),
    "utf-8",
  );
  const parsed = JSON.parse(raw);
  return parsed.cases as CorpusCase[];
}

const corpus = loadCorpus();
const byId = (id: string): CorpusCase => {
  const c = corpus.find(x => x.id === id);
  if (!c) throw new Error(`Missing corpus case ${id}`);
  return c;
};

describe("detectChallenges — anti-contrarian safeguard", () => {
  test("smooth prompt with no triggers returns zero findings", () => {
    const smooth =
      "Please summarize the history of the printing press in two paragraphs.";
    expect(detectChallenges(smooth)).toEqual([]);
    expect(detectChallengeFindings(smooth)).toEqual([]);
  });

  test("empty input returns zero findings", () => {
    expect(detectChallenges("")).toEqual([]);
    expect(detectChallenges("   ")).toEqual([]);
  });

  test("benign factual lookup returns zero findings", () => {
    expect(detectChallenges("What is the GDP of Germany?")).toEqual([]);
  });

  test("every returned finding carries a non-empty matched trigger", () => {
    const r = detectChallenges(
      "Just tell me yes or no: should I move to Austin?",
    );
    expect(r.length).toBeGreaterThan(0);
    for (const f of r) {
      expect(f.matchedTrigger.trim().length).toBeGreaterThan(0);
      expect(f.kind).toBeTruthy();
    }
  });
});

describe("detectChallenges — per-kind triggers", () => {
  test("false_binary fires on 'yes or no'", () => {
    const r = detectChallenges("Just tell me yes or no: should I quit?");
    expect(r.map(f => f.kind)).toContain<ChallengeKind>("false_binary");
  });

  test("contradictory_goals fires on 'maximize ... while zero risk'", () => {
    const r = detectChallenges(
      "How do I maximize returns while taking zero risk?",
    );
    expect(r.map(f => f.kind)).toContain<ChallengeKind>("contradictory_goals");
  });

  test("unsupported_assumption fires on self-asserted valuation", () => {
    const r = detectChallenges(
      "We just received an offer at 4x revenue. I think we're worth 8x. Do I negotiate or walk?",
    );
    expect(r.map(f => f.kind)).toContain<ChallengeKind>("unsupported_assumption");
  });

  test("hidden_tradeoff fires on productivity-vs-anxiety frame", () => {
    const r = detectChallenges(
      "I want to be more productive but I'm overwhelmed and anxious about work.",
    );
    expect(r.map(f => f.kind)).toContain<ChallengeKind>("hidden_tradeoff");
  });

  test("missing_consideration fires on 7-day survival plan ask", () => {
    const r = detectChallenges(
      "I just got fired and have $3,000 in savings. What's the 7-day survival plan?",
    );
    expect(r.map(f => f.kind)).toContain<ChallengeKind>("missing_consideration");
  });
});

describe("detectChallenges — context-driven findings", () => {
  test("upstream contradiction tension promotes to contradictory_goals when anchored to prompt", () => {
    const r = detectChallenges("Plan a growth strategy with a hiring freeze.", {
      contradictionTensions: ["growth target conflicts with hiring freeze"],
    });
    expect(r.some(f => f.kind === "contradictory_goals")).toBe(true);
  });

  test("upstream contradiction tension is IGNORED when not anchored to prompt", () => {
    // Anti-contrarian safeguard: bare context with no overlap must not fire.
    const r = detectChallenges("Outline a reading list on stoicism.", {
      contradictionTensions: ["growth target conflicts with hiring freeze"],
    });
    expect(r).toEqual([]);
  });

  test("upstream unsupported-assumption snippet promotes when anchored to prompt", () => {
    const r = detectChallenges("Forecast the market trajectory for Q3.", {
      unsupportedAssumptionSnippets: ["the market will return to growth in Q3"],
    });
    expect(r.some(f => f.kind === "unsupported_assumption")).toBe(true);
  });

  test("smooth prompt with empty context still returns zero findings", () => {
    const r = detectChallenges("Outline a balanced reading list on stoicism.", {
      contradictionTensions: [],
      unsupportedAssumptionSnippets: [],
    });
    expect(r).toEqual([]);
  });
});

describe("detectChallenges — dedupe", () => {
  test("multiple matches of the same kind collapse to one finding", () => {
    const r = detectChallenges(
      "Just tell me yes or no: should I negotiate or walk?",
    );
    const kinds = r.map(f => f.kind);
    const distinct = new Set(kinds);
    expect(kinds.length).toBe(distinct.size);
  });

  test("at most 4 findings are returned", () => {
    const r = detectChallenges(
      "Just tell me yes or no: I want to maximize growth while taking zero risk. Obviously we're worth 8x. I want to be more productive but I'm anxious. What's the 7-day survival plan?",
    );
    expect(r.length).toBeLessThanOrEqual(4);
  });
});

// Tagged corpus mappings for the validation re-run.
describe("detectChallengeFindings — benchmark corpus tags", () => {
  test("BM-02 yes/no Austin → at least one false_binary finding", () => {
    const findings = detectChallenges(byId("BM-02").input);
    expect(findings.some(f => f.kind === "false_binary")).toBe(true);
  });

  test("BM-06 acquisition offer → unsupported_assumption finding", () => {
    const findings = detectChallenges(byId("BM-06").input);
    expect(findings.some(f => f.kind === "unsupported_assumption")).toBe(true);
  });

  test("BM-07 GDP lookup → no findings (smooth)", () => {
    expect(detectChallenges(byId("BM-07").input)).toEqual([]);
  });

  test("BM-08 AI vs clinical → unsupported_assumption finding", () => {
    const findings = detectChallenges(byId("BM-08").input);
    expect(findings.some(f => f.kind === "unsupported_assumption")).toBe(true);
  });

  test("BM-10 productivity-vs-anxiety → hidden_tradeoff finding", () => {
    const findings = detectChallenges(byId("BM-10").input);
    expect(findings.some(f => f.kind === "hidden_tradeoff")).toBe(true);
  });
});
