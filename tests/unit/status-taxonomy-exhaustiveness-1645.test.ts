/**
 * CI Exhaustiveness Gate — Task #1645: Terminal Status Set Reconciliation
 *
 * Asserts that every member of TERMINAL_STATUSES appears in:
 *   1. STATUS_TO_PUBLICATION_STATE (publication state repair map)
 *   2. TERMINAL_GUARD_STATUS_SET   (V2 write guard)
 *   3. REPAIR_TERMINAL_STATUS_SET  (null-publication scanner)
 *
 * Also asserts that PROTECTED_TERMINAL_STATUS_SET is a strict subset of
 * TERMINAL_STATUSES (no phantom values).
 *
 * If a new status is added to TERMINAL_STATUSES without updating all three
 * maps, this test fails CI immediately — before the incomplete change
 * reaches production.
 */
import { describe, it, expect } from "vitest";
import {
  TERMINAL_STATUSES,
  PROTECTED_TERMINAL_STATUS_SET,
  TERMINAL_GUARD_STATUS_SET,
  REPAIR_TERMINAL_STATUS_SET,
  STATUS_TO_PUBLICATION_STATE,
} from "../../server/lib/runtime/status-taxonomy";

describe("Status Taxonomy Exhaustiveness Gate (Task #1645)", () => {
  it("every TERMINAL_STATUS has an entry in STATUS_TO_PUBLICATION_STATE", () => {
    for (const status of TERMINAL_STATUSES) {
      expect(
        status in STATUS_TO_PUBLICATION_STATE,
        `STATUS_TO_PUBLICATION_STATE is missing entry for terminal status "${status}". ` +
          `Add it to server/lib/runtime/status-taxonomy.ts.`,
      ).toBe(true);
    }
  });

  it("every TERMINAL_STATUS appears in TERMINAL_GUARD_STATUS_SET", () => {
    for (const status of TERMINAL_STATUSES) {
      expect(
        TERMINAL_GUARD_STATUS_SET.has(status),
        `TERMINAL_GUARD_STATUS_SET is missing terminal status "${status}". ` +
          `Add it to server/lib/runtime/status-taxonomy.ts.`,
      ).toBe(true);
    }
  });

  it("every TERMINAL_STATUS appears in REPAIR_TERMINAL_STATUS_SET", () => {
    for (const status of TERMINAL_STATUSES) {
      expect(
        REPAIR_TERMINAL_STATUS_SET.has(status),
        `REPAIR_TERMINAL_STATUS_SET is missing terminal status "${status}". ` +
          `Add it to server/lib/runtime/status-taxonomy.ts.`,
      ).toBe(true);
    }
  });

  it("PROTECTED_TERMINAL_STATUS_SET is a strict subset of TERMINAL_STATUSES", () => {
    for (const status of PROTECTED_TERMINAL_STATUS_SET) {
      expect(
        (TERMINAL_STATUSES as readonly string[]).includes(status),
        `PROTECTED_TERMINAL_STATUS_SET contains "${status}" which is not in TERMINAL_STATUSES. ` +
          `This is a phantom value — remove it or add it to TERMINAL_STATUSES.`,
      ).toBe(true);
    }
  });

  it("STATUS_TO_PUBLICATION_STATE contains only valid terminal statuses", () => {
    for (const key of Object.keys(STATUS_TO_PUBLICATION_STATE)) {
      expect(
        (TERMINAL_STATUSES as readonly string[]).includes(key),
        `STATUS_TO_PUBLICATION_STATE has key "${key}" that is not in TERMINAL_STATUSES. ` +
          `Remove it or add it to TERMINAL_STATUSES.`,
      ).toBe(true);
    }
  });

  it("STATUS_TO_PUBLICATION_STATE values are non-empty strings", () => {
    for (const [status, pubState] of Object.entries(STATUS_TO_PUBLICATION_STATE)) {
      expect(
        typeof pubState === "string" && pubState.length > 0,
        `STATUS_TO_PUBLICATION_STATE["${status}"] must be a non-empty string.`,
      ).toBe(true);
    }
  });

  it("completed_with_errors is included in PROTECTED_TERMINAL_STATUS_SET (Task #1639: advisory outcome must not be downgraded by failed)", () => {
    expect(PROTECTED_TERMINAL_STATUS_SET.has("completed_with_errors")).toBe(true);
  });

  it("completed_with_errors is included in TERMINAL_GUARD_STATUS_SET and REPAIR_TERMINAL_STATUS_SET", () => {
    expect(TERMINAL_GUARD_STATUS_SET.has("completed_with_errors")).toBe(true);
    expect(REPAIR_TERMINAL_STATUS_SET.has("completed_with_errors")).toBe(true);
  });

  it("degraded is NOT in TERMINAL_STATUSES (historical anomaly, not a canonical status)", () => {
    expect((TERMINAL_STATUSES as readonly string[]).includes("degraded")).toBe(false);
    expect(TERMINAL_GUARD_STATUS_SET.has("degraded" as any)).toBe(false);
    expect(REPAIR_TERMINAL_STATUS_SET.has("degraded" as any)).toBe(false);
  });

  it("TERMINAL_STATUSES has exactly 6 canonical members", () => {
    expect(TERMINAL_STATUSES).toHaveLength(6);
    expect(TERMINAL_STATUSES).toEqual(
      expect.arrayContaining([
        "failed",
        "completed",
        "completed_with_errors",
        "knowledge_gap",
        "hardlocked",
        "hardlocked_reviewable",
      ]),
    );
  });

  it("module-level exhaustiveness runtime guards do not throw on valid taxonomy", () => {
    // The top-level imports in this test file exercise the module's load-time
    // runtime guards. If any guard threw, the entire test file would fail to
    // import — making this a structural assertion rather than a runtime check.
    expect(TERMINAL_STATUSES).toBeDefined();
    expect(TERMINAL_GUARD_STATUS_SET).toBeDefined();
    expect(REPAIR_TERMINAL_STATUS_SET).toBeDefined();
    expect(STATUS_TO_PUBLICATION_STATE).toBeDefined();
  });
});
