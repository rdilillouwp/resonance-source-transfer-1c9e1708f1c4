// Task #1058 (post-architect-rev16-rev2) — unit test for the API-level
// enforcement of the V2 single-writer invariant on `legacyWritePhaseProgressStatus`.
//
// The build-guard (`scripts/check-terminal-writer-uniqueness.ts`) exempts
// this helper from per-callsite V2 gating because it is not a terminal-truth
// writer. The exemption is only safe if the helper itself refuses terminal
// statuses at runtime. These tests pin that contract: a regression that
// removes the synchronous Zod validation will fail here.
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("../../server/storage", () => ({
  storage: {
    updateSessionStatus: vi.fn().mockResolvedValue(undefined),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock("../../server/db", () => ({
  db: {},
}));

import { legacyWritePhaseProgressStatus } from "../../server/lib/runtime/terminal-outcome/legacy-fallback";
import { storage } from "../../server/storage";

describe("legacyWritePhaseProgressStatus — API-level V2 enforcement", () => {
  beforeEach(() => {
    (storage.updateSessionStatus as ReturnType<typeof vi.fn>).mockClear();
  });

  test.each([
    "in_progress",
    "phase_1_in_progress",
    "phase_2_started",
    "phase_3_completed",
    "phase_9_skipped",
    "phase_15_in_progress",
  ])("accepts non-terminal phase-progress status %s", async (status) => {
    await expect(
      legacyWritePhaseProgressStatus(123, status, 4),
    ).resolves.toBeUndefined();
    expect(storage.updateSessionStatus).toHaveBeenCalledWith(123, status, 4);
  });

  test.each([
    "failed",
    "hardlocked",
    "completed_with_errors",
    "completed",
    "withheld",
    "delivered",
  ])("rejects terminal status %s without forwarding to storage", async (status) => {
    await expect(
      legacyWritePhaseProgressStatus(123, status, 4),
    ).rejects.toThrow();
    expect(storage.updateSessionStatus).not.toHaveBeenCalled();
  });

  test("rejects ad-hoc strings that don't match the lifecycle pattern", async () => {
    await expect(
      legacyWritePhaseProgressStatus(123, "phase_1", 4),
    ).rejects.toThrow();
    await expect(
      legacyWritePhaseProgressStatus(123, "running", 4),
    ).rejects.toThrow();
    await expect(legacyWritePhaseProgressStatus(123, "", 4)).rejects.toThrow();
    expect(storage.updateSessionStatus).not.toHaveBeenCalled();
  });
});
