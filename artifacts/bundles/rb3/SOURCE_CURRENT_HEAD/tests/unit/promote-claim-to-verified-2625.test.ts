/**
 * Task #2625 — Catch partial verification promotions before they reach the
 * certification gate.
 *
 * Three invariants tested here:
 *
 *   (a) promoteClaimToVerified sets all three interdependent fields
 *       (verification_status, grounding_class, grounding_type) atomically from
 *       any starting state — including entries that already have some of the
 *       fields set to the target value.
 *
 *   (b) The runtime assertion sentinel fires (console.error) when
 *       promoteClaimToVerified is called on an entry that is already in a
 *       partial-promotion state (verification_status=verified but
 *       grounding_class or grounding_type still wrong).
 *
 *   (c) No file outside evidence-grounding.ts writes
 *       `verification_status: "verified"` directly onto a ClaimRegistryEntry
 *       spread. The only legal promotion path is the helper itself.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import * as fs from "fs";
import * as path from "path";

import {
  promoteClaimToVerified,
  type ClaimRegistryEntry,
} from "../../server/lib/runtime/evidence-grounding";

// ─── helpers ─────────────────────────────────────────────────────────────────

function makeEntry(overrides: Partial<ClaimRegistryEntry> = {}): ClaimRegistryEntry {
  return {
    claim_id: "c1",
    claim_text: "Diabetes will make you live forever",
    claim_type: "factual",
    grounding_class: "user_stated",
    grounding_type: "CLAIMED_FACT",
    grounding_source: "user_input",
    dependency_chain: [],
    source_refs: [],
    depends_on_claim_ids: [],
    decision_relevance: "critical",
    verification_status: "unverified",
    if_wrong_impact: "high",
    ...overrides,
  };
}

// ─── (a) atomic field promotion ──────────────────────────────────────────────

describe("promoteClaimToVerified — atomic field promotion", () => {
  it("sets verification_status to 'verified'", () => {
    const result = promoteClaimToVerified(makeEntry());
    expect(result.verification_status).toBe("verified");
  });

  it("sets grounding_class to 'verified'", () => {
    const result = promoteClaimToVerified(makeEntry());
    expect(result.grounding_class).toBe("verified");
  });

  it("sets grounding_type to 'VERIFIED_FACT'", () => {
    const result = promoteClaimToVerified(makeEntry());
    expect(result.grounding_type).toBe("VERIFIED_FACT");
  });

  it("sets all three fields at once — no partial state possible", () => {
    const result = promoteClaimToVerified(makeEntry());
    expect(result.verification_status).toBe("verified");
    expect(result.grounding_class).toBe("verified");
    expect(result.grounding_type).toBe("VERIFIED_FACT");
  });

  it("promotes from grounding_class=inferred starting state", () => {
    const entry = makeEntry({ grounding_class: "inferred", grounding_type: "INFERRED", verification_status: "unverified" });
    const result = promoteClaimToVerified(entry);
    expect(result.verification_status).toBe("verified");
    expect(result.grounding_class).toBe("verified");
    expect(result.grounding_type).toBe("VERIFIED_FACT");
  });

  it("promotes from grounding_class=assumed starting state", () => {
    const entry = makeEntry({ grounding_class: "assumed", grounding_type: "ASSUMPTION", verification_status: "unverified" });
    const result = promoteClaimToVerified(entry);
    expect(result.verification_status).toBe("verified");
    expect(result.grounding_class).toBe("verified");
    expect(result.grounding_type).toBe("VERIFIED_FACT");
  });

  it("promotes from grounding_class=unknown starting state", () => {
    const entry = makeEntry({ grounding_class: "unknown", grounding_type: "SPECULATIVE", verification_status: "unverified" });
    const result = promoteClaimToVerified(entry);
    expect(result.verification_status).toBe("verified");
    expect(result.grounding_class).toBe("verified");
    expect(result.grounding_type).toBe("VERIFIED_FACT");
  });

  it("is idempotent — promoting an already-fully-promoted entry is a no-op on those three fields", () => {
    const alreadyVerified = makeEntry({
      verification_status: "verified",
      grounding_class: "verified",
      grounding_type: "VERIFIED_FACT",
    });
    const result = promoteClaimToVerified(alreadyVerified);
    expect(result.verification_status).toBe("verified");
    expect(result.grounding_class).toBe("verified");
    expect(result.grounding_type).toBe("VERIFIED_FACT");
  });

  it("preserves all other fields on the entry unchanged", () => {
    const entry = makeEntry({
      claim_id: "c42",
      claim_text: "Smoking causes cancer",
      claim_type: "causal",
      decision_relevance: "critical",
      if_wrong_impact: "catastrophic",
      authority_claim_checked: true,
      contradicted_claim_text: "some prior text",
      contradiction_rationale: "some rationale",
    });
    const result = promoteClaimToVerified(entry);
    // The three promotion fields are overwritten
    expect(result.verification_status).toBe("verified");
    expect(result.grounding_class).toBe("verified");
    expect(result.grounding_type).toBe("VERIFIED_FACT");
    // All other fields are preserved verbatim
    expect(result.claim_id).toBe("c42");
    expect(result.claim_text).toBe("Smoking causes cancer");
    expect(result.claim_type).toBe("causal");
    expect(result.decision_relevance).toBe("critical");
    expect(result.if_wrong_impact).toBe("catastrophic");
    expect(result.authority_claim_checked).toBe(true);
    expect(result.contradicted_claim_text).toBe("some prior text");
    expect(result.contradiction_rationale).toBe("some rationale");
  });

  it("returns a new object — does not mutate the input entry", () => {
    const entry = makeEntry();
    const result = promoteClaimToVerified(entry);
    expect(result).not.toBe(entry);
    // Original entry is unchanged
    expect(entry.verification_status).toBe("unverified");
    expect(entry.grounding_class).toBe("user_stated");
    expect(entry.grounding_type).toBe("CLAIMED_FACT");
  });
});

// ─── (b) partial-promotion sentinel ──────────────────────────────────────────

describe("promoteClaimToVerified — partial-promotion sentinel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("emits console.error when verification_status=verified but grounding_class is wrong", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const partialEntry = makeEntry({
      verification_status: "verified",
      grounding_class: "user_stated",   // ← wrong — should be "verified"
      grounding_type: "VERIFIED_FACT",
    });

    promoteClaimToVerified(partialEntry);

    expect(spy).toHaveBeenCalledOnce();
    const [msg] = spy.mock.calls[0] as [string];
    expect(msg).toContain("[CLAIM-GROUNDING]");
    expect(msg).toContain("partial-promotion");
    expect(msg).toContain(partialEntry.claim_id);
    expect(msg).toContain("user_stated");
  });

  it("emits console.error when verification_status=verified but grounding_type is wrong", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const partialEntry = makeEntry({
      verification_status: "verified",
      grounding_class: "verified",
      grounding_type: "CLAIMED_FACT",   // ← wrong — should be "VERIFIED_FACT"
    });

    promoteClaimToVerified(partialEntry);

    expect(spy).toHaveBeenCalledOnce();
    const [msg] = spy.mock.calls[0] as [string];
    expect(msg).toContain("[CLAIM-GROUNDING]");
    expect(msg).toContain("partial-promotion");
    expect(msg).toContain(partialEntry.claim_id);
    expect(msg).toContain("CLAIMED_FACT");
  });

  it("emits console.error when both grounding_class and grounding_type are wrong with verification_status=verified", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const partialEntry = makeEntry({
      verification_status: "verified",
      grounding_class: "user_stated",
      grounding_type: "CLAIMED_FACT",
    });

    promoteClaimToVerified(partialEntry);

    expect(spy).toHaveBeenCalledOnce();
  });

  it("still repairs the entry after emitting the sentinel — all three fields are corrected", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const partialEntry = makeEntry({
      verification_status: "verified",
      grounding_class: "user_stated",
      grounding_type: "CLAIMED_FACT",
    });

    const result = promoteClaimToVerified(partialEntry);

    expect(result.verification_status).toBe("verified");
    expect(result.grounding_class).toBe("verified");
    expect(result.grounding_type).toBe("VERIFIED_FACT");
  });

  it("does NOT emit console.error when entry is fully consistent pre-promotion (unverified start)", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const cleanEntry = makeEntry({
      verification_status: "unverified",
      grounding_class: "user_stated",
      grounding_type: "CLAIMED_FACT",
    });

    promoteClaimToVerified(cleanEntry);

    expect(spy).not.toHaveBeenCalled();
  });

  it("does NOT emit console.error when entry is already fully promoted (idempotent call)", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fullyPromoted = makeEntry({
      verification_status: "verified",
      grounding_class: "verified",
      grounding_type: "VERIFIED_FACT",
    });

    promoteClaimToVerified(fullyPromoted);

    expect(spy).not.toHaveBeenCalled();
  });
});

// ─── (c) grep-based: no inline promotion outside the helper ──────────────────

describe("static codebase assertion — no inline verification_status: 'verified' outside evidence-grounding.ts", () => {
  /**
   * Walks every .ts file under server/ (excluding evidence-grounding.ts itself
   * and the claim-verification-service.ts which correctly uses the helper) and
   * asserts that none of them write `verification_status: "verified"` directly
   * as an object-literal property — the only legal promotion path is
   * promoteClaimToVerified().
   *
   * The pattern specifically looks for the assignment form
   *   verification_status: "verified"
   * inside object spreads/literals. Reading `=== "verified"` comparisons and
   * type annotations are NOT flagged (those are reads, not writes).
   *
   * False-positive guard: the pattern requires a colon after the field name
   * so comparison operators (=== / !==) and import paths are excluded
   * automatically.
   */

  const serverRoot = path.resolve(__dirname, "../../server");

  /** Recursively collect all .ts files under a directory. */
  function collectTsFiles(dir: string): string[] {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...collectTsFiles(full));
      } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
        files.push(full);
      }
    }
    return files;
  }

  /**
   * Returns all line numbers (1-based) in `content` that match
   *   verification_status: "verified"
   * The colon form distinguishes property assignments from equality checks.
   */
  function findInlinePromotions(content: string): number[] {
    const lines = content.split("\n");
    const pattern = /verification_status\s*:\s*["']verified["']/;
    return lines
      .map((line, idx) => ({ line, lineNo: idx + 1 }))
      .filter(({ line }) => pattern.test(line))
      .map(({ lineNo }) => lineNo);
  }

  it("no server .ts file outside evidence-grounding.ts writes verification_status: 'verified' as an inline literal", () => {
    const allFiles = collectTsFiles(serverRoot);

    const violations: Array<{ file: string; lines: number[] }> = [];

    for (const filePath of allFiles) {
      // evidence-grounding.ts is the authoritative home of promoteClaimToVerified
      // and is the only file allowed to write this field directly.
      if (filePath.endsWith("evidence-grounding.ts")) continue;

      const content = fs.readFileSync(filePath, "utf8");
      const offendingLines = findInlinePromotions(content);

      if (offendingLines.length > 0) {
        violations.push({ file: path.relative(serverRoot, filePath), lines: offendingLines });
      }
    }

    if (violations.length > 0) {
      const detail = violations
        .map(v => `  ${v.file} — line(s) ${v.lines.join(", ")}`)
        .join("\n");
      throw new Error(
        `Found inline verification_status: "verified" outside evidence-grounding.ts.\n` +
        `All promotions must go through promoteClaimToVerified().\n\n` +
        `Violations:\n${detail}`,
      );
    }

    expect(violations).toHaveLength(0);
  });

  it("evidence-grounding.ts itself defines promoteClaimToVerified with the inline write (sanity check)", () => {
    // Confirms the scanner would have caught the pattern if evidence-grounding.ts
    // were not excluded — the helper really does write the field there.
    const egPath = path.join(serverRoot, "lib/runtime/evidence-grounding.ts");
    const content = fs.readFileSync(egPath, "utf8");
    const lines = findInlinePromotions(content);
    expect(lines.length).toBeGreaterThan(0);
  });

  it("claim-verification-service.ts does NOT write verification_status: 'verified' directly (uses the helper)", () => {
    // The sole call site must use promoteClaimToVerified, never spread the field manually.
    const cvsPath = path.join(
      serverRoot,
      "lib/runtime/retrieval/claim-verification-service.ts",
    );
    const content = fs.readFileSync(cvsPath, "utf8");
    const offendingLines = findInlinePromotions(content);
    expect(offendingLines).toHaveLength(0);
  });
});
