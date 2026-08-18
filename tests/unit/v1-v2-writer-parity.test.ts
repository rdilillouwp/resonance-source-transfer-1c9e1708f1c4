// ═══════════════════════════════════════════════════════════════════════════
// Task #1255 §2 — V1↔V2 writer-parity contract test.
//
// This is the contract that pins the V2 migration's compatibility-mirror
// guarantee: every value the legacy V1 readers consult on the AI envelope
// (`finalPublicAnswer`, `finalPublicAnswerSource`) must be a byte-identical
// copy of the V2 envelope's authoritative field
// (`terminalOutcome.finalAnswer`, `terminalOutcome.sourceAnswerType`).
//
// Canonical publication authority is the ONLY positive-publication path that
// writes the V1 mirror; this test exercises that path,
// captures the exact mirror dict it ships to the storage layer, and
// asserts the four parity invariants required by Task #1255 §2 + §4:
//
//   1.  mirror.finalPublicAnswer === terminalOutcome.finalAnswer
//   2.  mirror.finalPublicAnswerSource === terminalOutcome.sourceAnswerType
//   3.  mirror.publicResponse.finalAnswer === terminalOutcome.finalAnswer
//   4.  Storage's `finalAnswer` payload (the synth column write) matches
//       terminalOutcome.finalAnswer when chosenSource === "synth".
//
// This is the writer side of Task #1255's parity contract. The matching
// read-side helpers live in `shared/v2-output-authority.ts` and are
// covered by `tests/unit/v2-output-authority.test.ts`.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it, vi, beforeEach, afterAll } from "vitest";
import {
  __resetTerminalOutcomeV2FlagForTests,
  __setTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
  persistCanonicalPublicationDecision,
  type CandidateInventoryEntry,
} from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { committedTerminalTruthReceipt } from "./terminal-truth-write-receipt-fixture";

type CapturedAtomic = {
  mirror: Record<string, unknown>;
  finalAnswer: string | null;
  publicationState: string;
  synthesizedOutputMode: "overwrite" | "preserve_and_mark_stale";
};

const captures: CapturedAtomic[] = [];

vi.mock("../../server/storage", () => ({
  storage: {
    persistTerminalTruthAtomic: vi.fn(
      async (payload: Record<string, unknown>) => {
        captures.push({
          mirror: payload.mirror as Record<string, unknown>,
          finalAnswer: (payload.finalAnswer as string | null) ?? null,
          publicationState: payload.publicationState as string,
          synthesizedOutputMode:
            (payload.synthesizedOutputMode as
              | "overwrite"
              | "preserve_and_mark_stale"
              | undefined) ?? "overwrite",
        });
        return committedTerminalTruthReceipt(payload);
      },
    ),
    getSession: vi.fn(async () => null),
    tryClaimFinalization: vi.fn(async () => true),
    reclaimStaleFinalization: vi.fn(async () => 0),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    createAuditLog: vi.fn(async () => {}),
    updateSessionAdaptiveIntelligence: vi.fn(async () => {}),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

beforeEach(() => {
  captures.length = 0;
  __setTerminalOutcomeV2FlagForTests(true);
});

afterAll(() => {
  __resetTerminalOutcomeV2FlagForTests();
});

// Body must be ≥750 chars to satisfy the Task #1358 CERTIFIED/ADVISORY_OUTPUT_COLLAPSE floor
// that checkPublicationStateInvariants and persistTerminalOutcome now enforce.
const SUBSTANTIVE =
  "My recommendation is to proceed with market expansion after the regulatory filing date is confirmed. " +
  "The primary risk is excessive customer concentration, which creates revenue dependency on a single cohort. " +
  "Diversify the pipeline during the opening sales cycle with a secondary prospect cadence targeting several " +
  "new accounts. This analysis is grounded in the constraint that burn rate exceeds " +
  "projected inflow in the later planning period if concentration does not decrease. Start today by " +
  "scheduling the first pipeline review with the sales lead. " +
  "Secondary consideration: the regulatory environment across multiple target regions " +
  "is shifting in ways that favour early movers. Timely execution positions the company ahead " +
  "of the compliance window and creates a meaningful advantage over competitors who wait. " +
  "Resource allocation for this initiative should be ring-fenced at the board level to " +
  "prevent mid-cycle reprioritisation from collapsing the timeline. The single most " +
  "important near-term action is confirming the regulatory filing date.";

function candidate(source: "synthesized_output" | "bounded_composite"): CandidateInventoryEntry {
  return {
    artifactId: `${source}:writer-parity`,
    source,
    body: SUBSTANTIVE,
    bodyLength: SUBSTANTIVE.length,
    semanticClass: source === "synthesized_output" ? "certified" : "bounded",
    deliveryEligible: true,
    exclusionReason: null,
    isSafetyCompatible: true,
    publicationRole: "final_answer",
  };
}

async function runFixture(state: "certified" | "advisory" | "withheld") {
  const { storage } = await import("../../server/storage");
  const evidence = buildTerminalDecisionEvidence({
    sessionId: 9999,
    userInput: "Should we expand into the EU market given current burn?",
    routeFamily: null,
    candidateInventory:
      state === "certified" ? [candidate("synthesized_output")]
      : state === "advisory" ? [candidate("bounded_composite")]
      : [],
    synthesisAttempted: state === "certified",
    synthesisStatus: state === "certified" ? "completed" : "skipped_with_reason",
    providerAvailable: true,
    missingCriticalInputs: state === "withheld" ? ["current regulatory filing date"] : [],
  });
  const decision = decideCanonicalPublication(evidence);
  expect(decision.publicationState).toBe(state);
  await persistCanonicalPublicationDecision(
    storage as unknown as import("../../server/storage").IStorage,
    decision,
    { sessionId: 9999 },
  );
  return decision;
}

describe("Task #1255 §2 — V1↔V2 writer parity", () => {
  it("certified: V1 mirror fields are byte-identical to the V2 envelope", async () => {
    const decision = await runFixture("certified");
    expect(captures).toHaveLength(1);
    const cap = captures[0];
    const v2 = cap.mirror.terminalOutcome as {
      finalAnswer: string;
      sourceAnswerType: string;
    };

    // Invariant 1 — finalPublicAnswer mirror parity.
    expect(cap.mirror.finalPublicAnswer).toBe(v2.finalAnswer);

    // Invariant 2 — source-label mirror parity.
    expect(cap.mirror.finalPublicAnswerSource).toBe(v2.sourceAnswerType);

    // Invariant 3 — publicResponse envelope agrees with V2.
    const pr = cap.mirror.publicResponse as { finalAnswer: string };
    expect(pr.finalAnswer).toBe(v2.finalAnswer);

    // Invariant 4 — synth column body matches V2 finalAnswer when chosen.
    expect(cap.finalAnswer).toBe(v2.finalAnswer);
    expect(cap.publicationState).toBe("certified");

    // Sanity — the resolver and the captured mirror share the same body.
    expect(v2.finalAnswer).toContain("My recommendation is to proceed");
    expect(decision.publicationState).toBe("certified");
  });

  it("withheld (clarification): mirror still copies V2's withhold body verbatim", async () => {
    await runFixture("withheld");
    expect(captures).toHaveLength(1);
    const cap = captures[0];
    const v2 = cap.mirror.terminalOutcome as {
      finalAnswer: string;
      sourceAnswerType: string;
    };
    expect(cap.mirror.finalPublicAnswer).toBe(v2.finalAnswer);
    expect(cap.mirror.finalPublicAnswerSource).toBe(v2.sourceAnswerType);
    expect(cap.publicationState).toBe("withheld");
  });

  it("advisory: mirror copies V2 envelope body verbatim", async () => {
    await runFixture("advisory");
    expect(captures).toHaveLength(1);
    const cap = captures[0];
    const v2 = cap.mirror.terminalOutcome as {
      finalAnswer: string;
      sourceAnswerType: string;
    };
    expect(cap.mirror.finalPublicAnswer).toBe(v2.finalAnswer);
    expect(cap.mirror.finalPublicAnswerSource).toBe(v2.sourceAnswerType);
    expect(cap.publicationState).toBe("advisory");
  });
});
