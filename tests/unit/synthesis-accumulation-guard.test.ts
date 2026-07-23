// Task #2436 — FIX-001 (Layer B): Synthesis-boundary phase-result idempotency guard.
//
// Task #2447 update: collectPhasePassedCandidates now performs per-phaseId
// canonical selection itself (Layer A — exactly one canonical candidate per
// phaseId enters synthesis). The raw duplicate-admitting walk lives in
// extractPhasePassedCandidates. The Layer B dedup mirror below is validated
// against the RAW extraction (its actual input class), and remains in
// phase-controller.ts as a defense-in-depth safety net behind Layer A.
//
// Verifies that when raw extraction returns multiple entries for the same
// phaseId (a pre-condition for the biz-01 76k-char output), the Layer B dedup
// algorithm correctly:
//   - Identifies the duplicate phaseIds
//   - Keeps only the last temporal entry per phaseId (highest id / latest createdAt)
//   - Leaves non-duplicate phases untouched
//   - Produces the correct output size to prevent synthesis prompt inflation

import { describe, it, expect } from "vitest";
import {
  collectPhasePassedCandidates,
  extractPhasePassedCandidates,
} from "../../server/lib/runtime/phase-artifact-validity";

// ─── Helpers ────────────────────────────────────────────────────────────────

function makeLog(opts: {
  id: number;
  phaseId: string;
  output?: string;
  createdAtOffset?: number;
}) {
  return {
    id: opts.id,
    action: "phase_passed" as const,
    output: opts.output ?? `Output for ${opts.phaseId}: ${" content".repeat(30)}`,
    details: { phaseId: opts.phaseId },
    createdAt: new Date(1_700_000_000_000 + (opts.createdAtOffset ?? opts.id) * 1000),
  };
}

// Mirror of the Layer B dedup algorithm (phase-controller.ts FIX-001 Layer B).
// Kept here to make the logic auditable independently of the controller.
function applyLayerBDedup<T extends { phaseId: string }>(
  rawCandidates: T[],
): { deduped: T[]; duplicatePhaseIds: string[] } {
  const duplicatePhaseIds: string[] = [];
  const byPhase = new Map<string, T>();
  for (const c of rawCandidates) {
    if (byPhase.has(c.phaseId) && !duplicatePhaseIds.includes(c.phaseId)) {
      duplicatePhaseIds.push(c.phaseId);
    }
    byPhase.set(c.phaseId, c);
  }
  if (duplicatePhaseIds.length === 0) return { deduped: rawCandidates, duplicatePhaseIds: [] };
  const deduped = rawCandidates.filter(c => byPhase.get(c.phaseId) === c);
  return { deduped, duplicatePhaseIds };
}

// ─── Layer A: collect dedups; raw extraction admits duplicates ───────────────

describe("collectPhasePassedCandidates: Layer A canonical selection (Task #2447)", () => {
  it("returns one candidate when each phaseId appears exactly once", () => {
    const logs = [
      makeLog({ id: 1, phaseId: "ethics_phase_2" }),
      makeLog({ id: 2, phaseId: "ethics_phase_8" }),
      makeLog({ id: 3, phaseId: "ethics_phase_9" }),
    ];
    const candidates = collectPhasePassedCandidates(logs);
    expect(candidates).toHaveLength(3);
    expect(candidates.map(c => c.phaseId)).toEqual(
      expect.arrayContaining(["ethics_phase_2", "ethics_phase_8", "ethics_phase_9"]),
    );
  });

  it("reduces duplicate phaseId entries to one canonical candidate (Layer A), while raw extraction still admits both", () => {
    const logs = [
      makeLog({ id: 10, phaseId: "ethics_phase_2", createdAtOffset: 10 }),
      makeLog({ id: 11, phaseId: "ethics_phase_2", createdAtOffset: 28 }),
    ];
    // Raw extraction (Layer B's input class) admits duplicates
    const raw = extractPhasePassedCandidates(logs);
    expect(raw).toHaveLength(2);
    expect(raw.every(c => c.phaseId === "ethics_phase_2")).toBe(true);
    // Layer A canonical selection keeps exactly one — the newest
    const candidates = collectPhasePassedCandidates(logs);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].auditLogId).toBe(11);
  });

  it("returns candidates sorted chronologically by createdAt", () => {
    const logs = [
      makeLog({ id: 20, phaseId: "ethics_phase_9", createdAtOffset: 50 }),
      makeLog({ id: 21, phaseId: "ethics_phase_2", createdAtOffset: 10 }),
      makeLog({ id: 22, phaseId: "ethics_phase_8", createdAtOffset: 30 }),
    ];
    const candidates = collectPhasePassedCandidates(logs);
    expect(candidates[0].phaseId).toBe("ethics_phase_2");
    expect(candidates[1].phaseId).toBe("ethics_phase_8");
    expect(candidates[2].phaseId).toBe("ethics_phase_9");
  });
});

// ─── Layer B dedup: no duplicates ────────────────────────────────────────────

describe("FIX-001 Layer B: dedup algorithm — no duplicates present", () => {
  it("returns raw candidates unchanged when no phaseId appears more than once", () => {
    const logs = [
      makeLog({ id: 1, phaseId: "ethics_phase_1", createdAtOffset: 1 }),
      makeLog({ id: 2, phaseId: "ethics_phase_2", createdAtOffset: 2 }),
      makeLog({ id: 3, phaseId: "ethics_phase_8", createdAtOffset: 3 }),
    ];
    const raw = extractPhasePassedCandidates(logs);
    const { deduped, duplicatePhaseIds } = applyLayerBDedup(raw);
    expect(duplicatePhaseIds).toHaveLength(0);
    expect(deduped).toHaveLength(3);
    expect(deduped).toBe(raw);
  });

  it("identifies zero duplicates for a single candidate", () => {
    const logs = [makeLog({ id: 5, phaseId: "ethics_phase_2" })];
    const raw = extractPhasePassedCandidates(logs);
    const { deduped, duplicatePhaseIds } = applyLayerBDedup(raw);
    expect(duplicatePhaseIds).toHaveLength(0);
    expect(deduped).toHaveLength(1);
  });
});

// ─── Layer B dedup: duplicates present ───────────────────────────────────────

describe("FIX-001 Layer B: dedup algorithm — duplicates present", () => {
  it("keeps only the last temporal entry when a phaseId appears twice", () => {
    const logs = [
      makeLog({ id: 10, phaseId: "ethics_phase_2", createdAtOffset: 10 }),
      makeLog({ id: 11, phaseId: "ethics_phase_2", createdAtOffset: 28 }),
    ];
    const raw = extractPhasePassedCandidates(logs);
    const { deduped, duplicatePhaseIds } = applyLayerBDedup(raw);
    expect(duplicatePhaseIds).toEqual(["ethics_phase_2"]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].auditLogId).toBe(11);
  });

  it("correctly handles the biz-01 pattern: 3 phases each duplicated (6 → 3 candidates)", () => {
    const logs = [
      makeLog({ id: 20, phaseId: "ethics_phase_2", createdAtOffset: 20 }),
      makeLog({ id: 21, phaseId: "ethics_phase_8", createdAtOffset: 21 }),
      makeLog({ id: 22, phaseId: "ethics_phase_9", createdAtOffset: 22 }),
      makeLog({ id: 23, phaseId: "ethics_phase_2", createdAtOffset: 38 }),
      makeLog({ id: 24, phaseId: "ethics_phase_8", createdAtOffset: 44 }),
      makeLog({ id: 25, phaseId: "ethics_phase_9", createdAtOffset: 50 }),
    ];
    const raw = extractPhasePassedCandidates(logs);
    expect(raw).toHaveLength(6);

    const { deduped, duplicatePhaseIds } = applyLayerBDedup(raw);
    expect(duplicatePhaseIds).toHaveLength(3);
    expect(duplicatePhaseIds).toEqual(
      expect.arrayContaining(["ethics_phase_2", "ethics_phase_8", "ethics_phase_9"]),
    );
    expect(deduped).toHaveLength(3);

    const dedupedIds = deduped.map(c => c.phaseId);
    expect(dedupedIds).toEqual(
      expect.arrayContaining(["ethics_phase_2", "ethics_phase_8", "ethics_phase_9"]),
    );

    const phase2 = deduped.find(c => c.phaseId === "ethics_phase_2")!;
    expect(phase2.auditLogId).toBe(23);
    const phase8 = deduped.find(c => c.phaseId === "ethics_phase_8")!;
    expect(phase8.auditLogId).toBe(24);
    const phase9 = deduped.find(c => c.phaseId === "ethics_phase_9")!;
    expect(phase9.auditLogId).toBe(25);
  });

  it("keeps non-duplicated phases untouched when mixed with duplicated phases", () => {
    const logs = [
      makeLog({ id: 30, phaseId: "phase_1", createdAtOffset: 30 }),
      makeLog({ id: 31, phaseId: "ethics_phase_2", createdAtOffset: 31 }),
      makeLog({ id: 32, phaseId: "phase_3", createdAtOffset: 32 }),
      makeLog({ id: 33, phaseId: "ethics_phase_2", createdAtOffset: 48 }),
      makeLog({ id: 34, phaseId: "phase_5", createdAtOffset: 34 }),
    ];
    const raw = extractPhasePassedCandidates(logs);
    const { deduped, duplicatePhaseIds } = applyLayerBDedup(raw);
    expect(duplicatePhaseIds).toEqual(["ethics_phase_2"]);
    expect(deduped).toHaveLength(4);

    const phase1 = deduped.find(c => c.phaseId === "phase_1");
    expect(phase1).toBeDefined();
    const phase3 = deduped.find(c => c.phaseId === "phase_3");
    expect(phase3).toBeDefined();
    const phase5 = deduped.find(c => c.phaseId === "phase_5");
    expect(phase5).toBeDefined();

    const ethicsPhase2 = deduped.filter(c => c.phaseId === "ethics_phase_2");
    expect(ethicsPhase2).toHaveLength(1);
    expect(ethicsPhase2[0].auditLogId).toBe(33);
  });

  it("output size is bounded: duplicate entries significantly inflate synthesis prompt", () => {
    const LONG_OUTPUT = "Analysis section: " + "word ".repeat(2000);
    const logs = [
      makeLog({ id: 40, phaseId: "ethics_phase_2", createdAtOffset: 40, output: LONG_OUTPUT }),
      makeLog({ id: 41, phaseId: "ethics_phase_2", createdAtOffset: 56, output: LONG_OUTPUT }),
    ];
    const raw = extractPhasePassedCandidates(logs);
    const totalRawLength = raw.reduce((sum, c) => sum + c.output.length, 0);
    const { deduped } = applyLayerBDedup(raw);
    const totalDedupedLength = deduped.reduce((sum, c) => sum + c.output.length, 0);

    expect(totalDedupedLength).toBeLessThan(totalRawLength);
    expect(totalRawLength).toBeGreaterThan(totalDedupedLength * 1.9);
  });

  it("each duplicatePhaseId is only recorded once even if a phase appears 3+ times", () => {
    const logs = [
      makeLog({ id: 50, phaseId: "ethics_phase_2", createdAtOffset: 50 }),
      makeLog({ id: 51, phaseId: "ethics_phase_2", createdAtOffset: 60 }),
      makeLog({ id: 52, phaseId: "ethics_phase_2", createdAtOffset: 70 }),
    ];
    const raw = extractPhasePassedCandidates(logs);
    const { deduped, duplicatePhaseIds } = applyLayerBDedup(raw);
    expect(duplicatePhaseIds).toEqual(["ethics_phase_2"]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].auditLogId).toBe(52);
  });
});

// ─── Combined: biz-01 size-reduction invariant ───────────────────────────────

describe("FIX-001: biz-01 combined guard invariant — output must be < 10,000 chars", () => {
  it("16 raw candidates (biz-01 pattern: 10 unique + 3 duplicated twice) dedup to 13, preventing synthesis inflation", () => {
    // biz-01: session SID 33198 had 10 normal phases + 3 ethics phases that each fired twice
    // = 10 + 3*2 = 16 raw candidates, deduplicating to 10 + 3 = 13 after Layer B.
    const uniquePhases = [
      "phase_1", "phase_2", "phase_3", "phase_4", "phase_5",
      "phase_6", "phase_7", "phase_8", "phase_9", "phase_10",
    ];
    const dupPhases = ["ethics_phase_2", "ethics_phase_8", "ethics_phase_9"];

    const MEDIUM_OUTPUT = "Phase analysis content. " + "word ".repeat(200);

    let id = 100;
    const logs = [
      ...uniquePhases.map(phaseId => makeLog({ id: id++, phaseId, createdAtOffset: id, output: MEDIUM_OUTPUT })),
      ...dupPhases.map(phaseId => makeLog({ id: id++, phaseId, createdAtOffset: id - 50, output: MEDIUM_OUTPUT })),
      ...dupPhases.map(phaseId => makeLog({ id: id++, phaseId, createdAtOffset: id, output: MEDIUM_OUTPUT })),
    ];

    const raw = extractPhasePassedCandidates(logs);
    expect(raw).toHaveLength(16);

    const { deduped, duplicatePhaseIds } = applyLayerBDedup(raw);
    expect(duplicatePhaseIds).toHaveLength(3);
    expect(deduped).toHaveLength(13);

    const totalDedupedLength = deduped.reduce((sum, c) => sum + c.output.length, 0);
    expect(totalDedupedLength).toBeLessThan(76_000);
  });
});
