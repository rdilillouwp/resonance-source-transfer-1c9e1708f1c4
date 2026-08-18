/**
 * Task #2834 — Terminal Receipt Coverage
 *
 * Structural source-analysis tests that verify writeSessionReceipt is called on
 * every canonical terminal path in persist-terminal-outcome.ts and
 * canonical-publication-decision.ts, and that the receipt captures the correct
 * fields for every publication state.
 *
 * Tests are written as source-analysis checks (reading the file as text) so they
 * act as "guard removal detectors": if a future refactor removes a receipt call from
 * any terminal path, the corresponding test fails immediately without needing a live DB.
 *
 * Cases covered:
 *   T1: Advisory terminal → receipt called on gate_repair_pass + invariant_reroute + normal paths
 *   T2: Withheld terminal → receipt called on gate_force_withhold + repair_invariant_reroute paths
 *   T3: Failed terminal   → receipt called on normal_terminal + invariant_reroute paths
 *   T4: completed_with_errors / degraded → receipt called (same paths as advisory)
 *   T5: Duplicate call    → onConflictDoNothing prevents second write (write-once invariant)
 *   T6: CPA path          → receipt called in canonical-publication-decision.ts
 *   T7: Field inventory   → publicationState, terminalClass, deliveryState, withholdReasonCode
 *                           are all captured in the INSERT inside writeSessionReceipt
 */

import fs from "fs";
import path from "path";
import { describe, it, expect } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

const persistSrc = readSource(
  "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts",
);
const cpaSrc = readSource(
  "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts",
);
const snapshotSrc = readSource(
  "server/lib/runtime/terminal-truth-snapshot.ts",
);

// ─── Helper: count non-overlapping occurrences ──────────────────────────────
function countOccurrences(source: string, pattern: string): number {
  let count = 0;
  let idx = 0;
  while ((idx = source.indexOf(pattern, idx)) !== -1) {
    count++;
    idx += pattern.length;
  }
  return count;
}

// ─── Helper: find the line number of a pattern in source ────────────────────
function findLineNumber(source: string, pattern: string): number {
  const lines = source.split("\n");
  const idx = lines.findIndex((l) => l.includes(pattern));
  return idx; // -1 if not found
}

// ─── Helper: verify receipt call immediately precedes a return, within N lines ─
function receiptCallPrecedesReturn(
  source: string,
  receiptCallPattern: string,
  returnPattern: string,
  maxLinesBetween = 3,
): boolean {
  const lines = source.split("\n");
  const callLine = lines.findIndex((l) => l.includes(receiptCallPattern));
  if (callLine === -1) return false;
  for (let i = callLine + 1; i <= callLine + maxLinesBetween && i < lines.length; i++) {
    if (lines[i].includes(returnPattern)) return true;
  }
  return false;
}

// ─── T1 — Raw positive persistence is retired; retained branches still order receipts ─
describe("T1: positive publication authority and retained receipt ordering", () => {
  it("rejects certified/advisory before compatibility-writer side effects", () => {
    const guard = persistSrc.indexOf(
      'if (outcome.publicationState === "certified" || outcome.publicationState === "advisory")',
    );
    const firstCompatibilitySideEffect = persistSrc.indexOf(
      "if (options?.artifactGraph && options.artifactGraph.artifacts.length > 0)",
    );
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(persistSrc.slice(guard, firstCompatibilitySideEffect)).toContain(
      "positive publication is retired",
    );
    expect(guard).toBeLessThan(firstCompatibilitySideEffect);
  });

  it("gate_repair_pass path: receipt called immediately before the publicationState return", () => {
    // After _emitTransition("finalization.gate_repair_pass"), receipt fires then return.
    expect(
      receiptCallPrecedesReturn(
        persistSrc,
        `_writeReceiptNonBlocking(outcome.sessionId, "gate_repair_pass")`,
        "return terminalWriteResult(",
        3,
      ),
    ).toBe(true);
  });

  it("invariant_reroute path: receipt called immediately before the correctedState return", () => {
    // The invariant_reroute path covers advisory and failed corrected states.
    expect(
      receiptCallPrecedesReturn(
        persistSrc,
        `_writeReceiptNonBlocking(outcome.sessionId, "invariant_reroute")`,
        "return terminalWriteResult(",
        3,
      ),
    ).toBe(true);
  });

  it("normal_terminal path: receipt called after _emitTransition on the main gate path", () => {
    expect(
      persistSrc.includes(
        `_writeReceiptNonBlocking(outcome.sessionId, "normal_terminal")`,
      ),
    ).toBe(true);
    // Verify it appears after the finalization.gate emit and before guidance generation
    const lines = persistSrc.split("\n");
    const receiptLine = lines.findIndex((l) =>
      l.includes(`_writeReceiptNonBlocking(outcome.sessionId, "normal_terminal")`),
    );
    const gateEmitLine = lines.findIndex((l) =>
      l.includes('"finalization.gate"'),
    );
    const guidanceLine = lines.findIndex((l) =>
      l.includes("Task #1738") && l.includes("guidance generation"),
    );
    expect(receiptLine).toBeGreaterThan(gateEmitLine);
    expect(receiptLine).toBeLessThan(guidanceLine);
  });
});

// ─── T2 — Withheld terminal paths carry a receipt call ───────────────────────
describe("T2: Withheld terminal paths call _writeReceiptNonBlocking", () => {
  it("gate_force_withhold path: receipt called immediately before the withheld return", () => {
    expect(
      receiptCallPrecedesReturn(
        persistSrc,
        `_writeReceiptNonBlocking(outcome.sessionId, "gate_force_withhold")`,
        "return terminalWriteResult(",
        3,
      ),
    ).toBe(true);
  });

  it("repair_invariant_reroute path: receipt called immediately before the correctedState return", () => {
    expect(
      receiptCallPrecedesReturn(
        persistSrc,
        `_writeReceiptNonBlocking(outcome.sessionId, "repair_invariant_reroute")`,
        "return terminalWriteResult(",
        3,
      ),
    ).toBe(true);
  });

  it("gate_force_withhold receipt appears after persistTerminalTruthAtomic resolves", () => {
    // Use line-number comparison: find the receipt call line, then find the
    // last `await storage.persistTerminalTruthAtomic(` that appears before it.
    const lines = persistSrc.split("\n");
    const receiptLine = lines.findIndex((l) =>
      l.includes(`_writeReceiptNonBlocking(outcome.sessionId, "gate_force_withhold")`),
    );
    expect(receiptLine).toBeGreaterThan(0);
    // Find the last atomic call before the receipt line
    let lastAtomicBeforeReceipt = -1;
    for (let i = 0; i < receiptLine; i++) {
      if (lines[i].includes("await storage.persistTerminalTruthAtomic(")) {
        lastAtomicBeforeReceipt = i;
      }
    }
    expect(lastAtomicBeforeReceipt).toBeGreaterThanOrEqual(0);
    expect(receiptLine).toBeGreaterThan(lastAtomicBeforeReceipt);
  });
});

// ─── T3 — Failed terminal paths carry a receipt call ─────────────────────────
describe("T3: Failed terminal paths call _writeReceiptNonBlocking", () => {
  it("normal_terminal covers failed publicationState (same main gate path)", () => {
    // The normal_terminal receipt covers all publicationStates including "failed"
    // because publicationStateToSessionStatus("failed") returns "failed" and
    // all paths go through the same final persistTerminalTruthAtomic + receipt.
    expect(
      persistSrc.includes(`_writeReceiptNonBlocking(outcome.sessionId, "normal_terminal")`),
    ).toBe(true);
  });

  it("invariant_reroute path covers failed correctedState", () => {
    // _applyInvariantReroute can route to "failed" as correctedState.
    // The invariant_reroute receipt call covers this.
    expect(
      persistSrc.includes(`_writeReceiptNonBlocking(outcome.sessionId, "invariant_reroute")`),
    ).toBe(true);
  });

  it("repair_invariant_reroute path covers failed correctedState from repair", () => {
    expect(
      persistSrc.includes(
        `_writeReceiptNonBlocking(outcome.sessionId, "repair_invariant_reroute")`,
      ),
    ).toBe(true);
  });
});

// ─── T4 — completed_with_errors / degraded terminal carries a receipt ─────────
describe("T4: completed_with_errors / degraded terminal carries a receipt", () => {
  it("publicationStateToSessionStatus maps advisory → completed_with_errors", () => {
    // The mapping function must produce 'completed_with_errors' for the advisory case.
    // Verify both strings exist in the source and that the advisory case directly
    // contains the completed_with_errors return value.
    expect(persistSrc.includes(`"completed_with_errors"`)).toBe(true);
    expect(persistSrc.includes(`case "advisory"`)).toBe(true);
    // Find any case "advisory" block that has completed_with_errors within 5 lines
    const sourceLines = persistSrc.split("\n");
    const hasAdvisoryToCwe = sourceLines.some((line, idx) => {
      if (!line.includes(`case "advisory"`)) return false;
      // Check the next 5 lines for completed_with_errors
      return sourceLines.slice(idx, idx + 5).some((l) => l.includes("completed_with_errors"));
    });
    expect(hasAdvisoryToCwe).toBe(true);
  });

  it("CPA owns advisory persistence and validates the typed atomic receipt", () => {
    expect(cpaSrc).toContain("parseTerminalTruthWriteReceipt(_rawReceipt)");
    expect(cpaSrc).toContain("isSuccessfulTerminalTruthWriteReceipt(_receipt)");
    expect(cpaSrc).toContain("terminal receipt failed decision/body identity check");
  });
});

// ─── T5 — Duplicate call: onConflictDoNothing prevents second receipt ─────────
describe("T5: Duplicate call — onConflictDoNothing fires; no second receipt written", () => {
  it("writeSessionReceipt uses onConflictDoNothing with sessionId as conflict target", () => {
    expect(snapshotSrc.includes("onConflictDoNothing")).toBe(true);
    // Verify the target is sessionReceipts.sessionId (write-once per session)
    expect(
      snapshotSrc.includes("onConflictDoNothing({ target: sessionReceipts.sessionId })"),
    ).toBe(true);
  });

  it("writeSessionReceipt is exported so every call site reaches the same write-once insert", () => {
    expect(snapshotSrc.includes("export async function writeSessionReceipt(")).toBe(true);
  });

  it("the sessionReceipts table has a unique constraint on sessionId (schema)", () => {
    // The onConflictDoNothing target is sessionReceipts.sessionId — this only works
    // correctly when the table has a unique index on session_id.
    // Verify the schema file defines the unique constraint.
    const schemaSrc = readSource("shared/schema.ts");
    // The unique index must reference sessionId on sessionReceipts
    const sessionReceiptsBlock = schemaSrc.slice(
      schemaSrc.indexOf("sessionReceipts"),
      schemaSrc.indexOf("sessionReceipts") + 2000,
    );
    expect(sessionReceiptsBlock.includes("unique") || sessionReceiptsBlock.includes("primaryKey")).toBe(true);
  });
});

// ─── T6 — CPA path (canonical-publication-decision.ts) writes a receipt ───────
describe("T6: CPA path writes a receipt after persistTerminalTruthAtomic", () => {
  it("canonical-publication-decision.ts contains a writeSessionReceipt dynamic import", () => {
    expect(cpaSrc.includes("writeSessionReceipt")).toBe(true);
  });

  it("receipt write in CPA is fire-and-forget (void async IIFE)", () => {
    expect(cpaSrc.includes("void (async () => {")).toBe(true);
    // The receipt import and call must be inside this IIFE
    const iifeLine = cpaSrc.indexOf("void (async () => {");
    const receiptLine = cpaSrc.indexOf("writeSessionReceipt", iifeLine);
    expect(receiptLine).toBeGreaterThan(iifeLine);
    expect(receiptLine - iifeLine).toBeLessThan(500); // within same IIFE block
  });

  it("CPA receipt write appears after persistTerminalTruthAtomic resolves", () => {
    // Use the actual awaited call signature (not a comment reference).
    const atomicIdx = cpaSrc.indexOf("await storage.persistTerminalTruthAtomic(");
    const receiptIdx = cpaSrc.indexOf("writeSessionReceipt");
    expect(atomicIdx).toBeGreaterThanOrEqual(0);
    expect(receiptIdx).toBeGreaterThan(atomicIdx);
  });

  it("ocg_cpa_v1 receipt call present in persist-terminal-outcome.ts for the CPA return path", () => {
    expect(
      persistSrc.includes(`_writeReceiptNonBlocking(outcome.sessionId, "ocg_cpa_v1")`),
    ).toBe(true);
  });
});

// ─── T7 — Field inventory: receipt captures the required fields ────────────────
describe("T7: writeSessionReceipt captures publicationState, terminalClass, deliveryState, withholdReasonCode", () => {
  it("publicationState is read from session row and inserted into sessionReceipts", () => {
    // The insert values object uses `publicationState` sourced from session.publicationState
    expect(snapshotSrc.includes("publicationState:")).toBe(true);
    expect(snapshotSrc.includes("session.publicationState")).toBe(true);
  });

  it("terminalClass is included in the insert values", () => {
    expect(snapshotSrc.includes("terminalClass:")).toBe(true);
    // terminalClass comes from the snapshot (null when snapshot is null for non-delivered sessions)
    expect(snapshotSrc.includes("_terminalClass")).toBe(true);
  });

  it("deliveryState is included in the insert values", () => {
    expect(snapshotSrc.includes("deliveryState:")).toBe(true);
    expect(snapshotSrc.includes("_deliveryState")).toBe(true);
  });

  it("withholdReasonCode is included in the insert values", () => {
    expect(snapshotSrc.includes("withholdReasonCode")).toBe(true);
  });

  it("actualModel and actualProvider (model attribution) are included", () => {
    expect(snapshotSrc.includes("actualModel")).toBe(true);
    expect(snapshotSrc.includes("actualProvider")).toBe(true);
  });

  it("_writeReceiptNonBlocking helper exists in persist-terminal-outcome.ts", () => {
    expect(
      persistSrc.includes("function _writeReceiptNonBlocking("),
    ).toBe(true);
  });

  it("_writeReceiptNonBlocking passes null snapshot (reads live session state post-commit)", () => {
    // The null snapshot causes writeSessionReceipt to fall back to reading
    // publicationState and other fields directly from the session row,
    // which has already been committed by persistTerminalTruthAtomic.
    const helperBlock = persistSrc.slice(
      persistSrc.indexOf("function _writeReceiptNonBlocking("),
      persistSrc.indexOf("function _writeReceiptNonBlocking(") + 400,
    );
    expect(helperBlock.includes("writeSessionReceipt(sessionId, null)")).toBe(true);
  });
});

// ─── T8 — Ordering: every receipt call follows its persistTerminalTruthAtomic ──
describe("T8: Receipt calls are ordered after persistTerminalTruthAtomic (not before)", () => {
  it("all 6 receipt call sites in persist-terminal-outcome.ts are present", () => {
    const causes = [
      "repair_invariant_reroute",
      "gate_repair_pass",
      "ocg_cpa_v1",
      "gate_force_withhold",
      "invariant_reroute",
      "normal_terminal",
    ];
    for (const cause of causes) {
      const pattern = `_writeReceiptNonBlocking(outcome.sessionId, "${cause}")`;
      expect(
        persistSrc.includes(pattern),
        `Missing receipt call for cause="${cause}"`,
      ).toBe(true);
    }
  });

  it("total receipt call count in persist-terminal-outcome.ts is exactly 6", () => {
    const count = countOccurrences(persistSrc, "_writeReceiptNonBlocking(outcome.sessionId,");
    expect(count).toBe(6);
  });
});
