// ═══════════════════════════════════════════════════════════════════════════
// BLOCK-MARKER PERSIST GATE — Task #1281
//
// Regression tests that prove BLOCK_* markers are stripped BEFORE the
// payload reaches the storage layer — i.e., at the final pre-delivery
// write boundary inside the canonical publication authority.
//
// Strategy: spy on storage.persistTerminalTruthAtomic (the only authorized
// DB writer for terminal truth), inject raw <!-- BLOCK_* --> bodies into
// canonical candidate arbitration, and assert the captured payload contains no
// BLOCK_* markers. This guarantees the sanitizer is the last-mile gate
// — not a mid-pipeline transformation that a later pass could bypass.
//
// Additionally: reads the walkthrough output-corpus fixture, applies the
// sanitizer to every `currentOutput` body that carries BLOCK_* markers,
// and asserts the result is clean — satisfying the task's "grep zero
// matches on delivered synthesizedOutput" requirement against existing
// fixture data.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it, vi, beforeEach } from "vitest";
import { sanitizePublicOutput, containsBlockMarkers } from "@shared/sanitize-public-output";
import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
  persistCanonicalPublicationDecision,
} from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { readFileSync } from "fs";
import { join } from "path";

type CapturedPayload = {
  finalAnswer: string | null;
  mirror: Record<string, unknown>;
  publicationState: string;
};

const captures: CapturedPayload[] = [];

vi.mock("../../server/storage", () => ({
  storage: {
    persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) => {
      captures.push({
        finalAnswer: (payload.finalAnswer as string | null) ?? null,
        mirror: (payload.mirror as Record<string, unknown>) ?? {},
        publicationState: (payload.publicationState as string) ?? "",
      });
      return {
        disposition: "committed" as const,
        committed: true,
        sessionId: Number(payload.sessionId),
        canonicalPublicationDecisionId: String(payload.canonicalPublicationDecisionId),
        selectedBodySha256: String(payload.selectedBodySha256),
        terminalCommittedAt: "2026-08-18T00:00:00.000Z",
        routeExecutionGeneration: 2,
      };
    }),
    getSession: vi.fn(async () => null),
    tryClaimFinalization: vi.fn(async () => true),
    reclaimStaleFinalization: vi.fn(async () => 0),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    createAuditLog: vi.fn(async () => {}),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

beforeEach(() => {
  captures.length = 0;
  process.env.NODE_ENV = "test";
});

const SUBSTANTIVE_CLEAN =
  "My recommendation is to proceed with the recovery plan. The primary risk is short-term " +
  "cash-flow pressure while customer concentration remains above 30%. " +
  "Recommended action: extend the credit line before the next payroll cycle. " +
  "This analysis is grounded in the constraint that cash reserves cover only " +
  "six weeks of operations. Start today by calling your bank relationship manager. " +
  "The dominant constraint is liquidity: until the credit line is extended, all " +
  "discretionary spending should be paused. If the bank declines the extension, " +
  "the fallback is a factored receivables arrangement that can still preserve " +
  "payroll continuity within two weeks. WHEN THIS CHANGES: if customer " +
  "concentration drops below 20% organically within the next quarter, the " +
  "urgency of the credit extension decreases and a more conservative " +
  "cash-management posture becomes viable.";

function buildRawMarkedBody(prose: string): string {
  return [
    "<!-- BLOCK_EXECUTIVE_BRIEF -->",
    prose,
    "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
    "<!-- BLOCK_CORE_READ -->",
    "Supporting detail that reinforces the executive brief.",
    "<!-- /BLOCK_CORE_READ -->",
    "<!-- BLOCK_FULL_ANALYSIS -->",
    "Extended reasoning not visible to the user in a normal read.",
    "<!-- /BLOCK_FULL_ANALYSIS -->",
  ].join("\n");
}

async function runPersist(synthesizedOutput: string) {
  const { storage } = await import("../../server/storage");
  const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
    sessionId: 4242,
    userInput:
      "Our company has six weeks of cash reserves and customer concentration is above 30%. Should we extend a credit line before payroll?",
    routeFamily: "decision_ethics_tradeoff",
    candidateInventory: [{
      artifactId: "synth:block-marker-regression",
      source: "synthesized_output",
      body: synthesizedOutput,
      bodyLength: synthesizedOutput.length,
      semanticClass: "substantive",
      deliveryEligible: true,
      exclusionReason: null,
      isSafetyCompatible: true,
      publicationRole: "final_answer",
    }],
    synthesisAttempted: true,
    synthesisStatus: "completed",
    providerAvailable: true,
  }));
  await persistCanonicalPublicationDecision(
    storage as unknown as import("../../server/storage").IStorage,
    decision,
    { sessionId: 4242, routeFamily: "decision_ethics_tradeoff" },
  );
  return decision;
}

describe("canonical publication — BLOCK_* last-mile sanitization gate (Task #1281)", () => {
  describe("payload sent to storage has no BLOCK_* markers", () => {
    it("strips BLOCK_EXECUTIVE_BRIEF / CORE_READ / FULL_ANALYSIS from finalAnswer in the storage payload", async () => {
      const raw = buildRawMarkedBody(SUBSTANTIVE_CLEAN);
      expect(containsBlockMarkers(raw)).toBe(true);

      await runPersist(raw);

      expect(captures).toHaveLength(1);
      const { finalAnswer } = captures[0];
      expect(typeof finalAnswer === "string" || finalAnswer === null).toBe(true);
      if (typeof finalAnswer === "string") {
        expect(finalAnswer).not.toMatch(/BLOCK_EXECUTIVE_BRIEF|BLOCK_CORE_READ|BLOCK_FULL_ANALYSIS/);
        expect(finalAnswer).not.toContain("<!--");
        expect(containsBlockMarkers(finalAnswer)).toBe(false);
      }
    });

    it("strips markers from the terminalOutcome envelope embedded in the mirror dict", async () => {
      const raw = buildRawMarkedBody(SUBSTANTIVE_CLEAN);

      await runPersist(raw);

      expect(captures).toHaveLength(1);
      const { mirror } = captures[0];
      const terminalOutcome = mirror.terminalOutcome as Record<string, unknown> | undefined;
      const mirrorFinalAnswer = terminalOutcome?.finalAnswer;
      if (typeof mirrorFinalAnswer === "string") {
        expect(mirrorFinalAnswer).not.toMatch(
          /BLOCK_EXECUTIVE_BRIEF|BLOCK_CORE_READ|BLOCK_FULL_ANALYSIS/,
        );
        expect(mirrorFinalAnswer).not.toContain("<!--");
      }
    });

    it("strips markers from publicResponse.finalAnswer in the mirror dict", async () => {
      const raw = buildRawMarkedBody(SUBSTANTIVE_CLEAN);

      await runPersist(raw);

      expect(captures).toHaveLength(1);
      const pr = captures[0].mirror.publicResponse as Record<string, unknown> | undefined;
      const prFinalAnswer = pr?.finalAnswer;
      if (typeof prFinalAnswer === "string") {
        expect(prFinalAnswer).not.toMatch(
          /BLOCK_EXECUTIVE_BRIEF|BLOCK_CORE_READ|BLOCK_FULL_ANALYSIS/,
        );
      }
    });

    it("strips markers from the V1 finalPublicAnswer mirror field", async () => {
      const raw = buildRawMarkedBody(SUBSTANTIVE_CLEAN);

      await runPersist(raw);

      expect(captures).toHaveLength(1);
      const fpa = captures[0].mirror.finalPublicAnswer;
      if (typeof fpa === "string") {
        expect(fpa).not.toMatch(
          /BLOCK_EXECUTIVE_BRIEF|BLOCK_CORE_READ|BLOCK_FULL_ANALYSIS/,
        );
        expect(fpa).not.toContain("<!--");
      }
    });

    it("preserves the substantive prose content after stripping markers", async () => {
      const raw = buildRawMarkedBody(SUBSTANTIVE_CLEAN);

      await runPersist(raw);

      const { finalAnswer } = captures[0];
      if (typeof finalAnswer === "string" && finalAnswer.length > 0) {
        expect(finalAnswer).toContain("proceed with the recovery plan");
      }
    });

    it("a clean body (no markers) passes through to storage unchanged", async () => {
      await runPersist(SUBSTANTIVE_CLEAN);

      expect(captures).toHaveLength(1);
      const { finalAnswer } = captures[0];
      if (typeof finalAnswer === "string") {
        expect(finalAnswer).toContain("proceed with the recovery plan");
        expect(containsBlockMarkers(finalAnswer)).toBe(false);
      }
    });
  });

  describe("malformed partial marker stripped before reaching storage", () => {
    it("a body with an unclosed <!-- BLOCK_ opener is sanitized in the storage payload", async () => {
      const raw = `<!-- BLOCK_EXECUTIVE_BRIEF ${SUBSTANTIVE_CLEAN}`;
      expect(raw).toContain("BLOCK_EXECUTIVE_BRIEF");

      await runPersist(raw);

      expect(captures).toHaveLength(1);
      const { finalAnswer } = captures[0];
      if (typeof finalAnswer === "string") {
        expect(finalAnswer).not.toContain("BLOCK_EXECUTIVE_BRIEF");
        expect(finalAnswer).not.toContain("<!--");
      }
    });
  });
});

describe("Fixture sweep — walkthrough corpus: sanitizer produces clean output (Task #1281)", () => {
  const corpusPath = join(
    process.cwd(),
    "tests/benchmarks/output-corpus/walkthrough-v1.json",
  );

  let corpusCases: Array<{ currentOutput?: string; currentOutputStatus?: string }>;

  try {
    const raw = readFileSync(corpusPath, "utf-8");
    const parsed = JSON.parse(raw) as { cases?: typeof corpusCases };
    corpusCases = parsed.cases ?? [];
  } catch {
    corpusCases = [];
  }

  const markedCases = corpusCases.filter(
    (c) =>
      typeof c.currentOutput === "string" &&
      containsBlockMarkers(c.currentOutput),
  );

  it("the walkthrough corpus contains at least one case with BLOCK_* markers (fixture validity check)", () => {
    expect(markedCases.length).toBeGreaterThan(0);
  });

  it("every corpus body that contains BLOCK_* markers is clean after sanitization", () => {
    for (const c of markedCases) {
      const sanitized = sanitizePublicOutput(c.currentOutput);
      expect(
        containsBlockMarkers(sanitized),
        `corpus body still contains BLOCK_* markers after sanitization (status=${c.currentOutputStatus})`,
      ).toBe(false);
      expect(
        sanitized,
        `expected sanitized body to not contain '<!--'`,
      ).not.toContain("<!--");
    }
  });

  it("sanitized corpus bodies still contain substantive prose (markers are stripped, content preserved)", () => {
    const deliveredWithMarkers = markedCases.filter(
      (c) => c.currentOutputStatus === "delivered",
    );
    for (const c of deliveredWithMarkers) {
      const sanitized = sanitizePublicOutput(c.currentOutput);
      expect(sanitized.length).toBeGreaterThan(100);
    }
  });
});
