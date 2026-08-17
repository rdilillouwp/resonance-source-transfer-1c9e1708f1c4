// Task #2236 (WS8) — Acceptance harness for user-visible guarantees.
//
// This manifest is the single registry mapping each user-visible guarantee
// (the claims RESONANCE makes on results pages, certificates, and public
// verification surfaces) to:
//   P1 — the runtime seam that CAUSALLY produces the guarantee (real work,
//        not a label stamped after the fact), and
//   P2 — the locked-receipt seam from which the guarantee is PROVABLE after
//        the session has completed (re-checkable without re-running work).
//
// Every entry's `testFile` must exist in this directory and exercise the
// listed seams directly (imported runtime exports — no copies, no mocks of
// the seam under test). `manifest.test.ts` enforces registry integrity.

export interface GuaranteeEntry {
  /** Stable ID G1..G10. */
  id: string;
  title: string;
  /** The user-visible claim being guaranteed. */
  claim: string;
  /** P1 — causal production: which runtime decision produces the claim. */
  p1: string;
  /** P2 — receipt provability: how the claim is re-checkable afterwards. */
  p2: string;
  /** Exported runtime seams exercised by the test file. */
  seams: string[];
  /** Test file name inside tests/unit/guarantees/. */
  testFile: string;
}

export const GUARANTEES: GuaranteeEntry[] = [
  {
    id: "G1",
    title: "Published label matches the persisted body",
    claim:
      "A result labeled certified/advisory/withheld/failed always carries a body consistent with that label — no certified stubs, no withheld rows hiding substantive answers, no advisory without a logged degradation reason.",
    p1: "checkPublicationStateInvariants evaluates the exact (publicationState, body, causes) triple at the persist boundary and recommends reroute on contradiction.",
    p2: "assertValidPublicationOutcome fail-closes (throws) before any contradictory terminal outcome row can be written, so every persisted receipt satisfies the triple.",
    seams: [
      "checkPublicationStateInvariants",
      "assertValidPublicationOutcome",
    ],
    testFile: "g01-publication-state-invariants.test.ts",
  },
  {
    id: "G2",
    title: "Certified only when no active trust degradation",
    claim:
      "The certified badge is only granted when no deterministic trust-degradation signal is active; stochastic observability signals cannot flip certification.",
    p1: "isCertificationForbidden / shouldForceDegraded consume TrustInputs built from real phase execution and return the binary that gates certification.",
    p2: "The gate is a pure function of the receipt's trust inputs — the same inputs re-produce the same forbidden/force verdict deterministically.",
    seams: [
      "buildTrustInputs",
      "isCertificationForbidden",
      "shouldForceDegraded",
    ],
    testFile: "g02-certification-gate.test.ts",
  },
  {
    id: "G3",
    title: "Proof chain is deterministic and tamper-evident",
    claim:
      "Each session's proof chain is reproducible from its phase records and any tampering with a step breaks verification at that step.",
    p1: "buildLogicalPhaseProofChain / buildCanonicalProofChain hash each phase's real input/output into a linked chain during execution.",
    p2: "verifyCanonicalProofChain recomputes the chain from the receipt and fails closed on any mismatch (step, length, or root); v5 hashes exclude timestamps so re-verification is bit-stable.",
    seams: [
      "buildLogicalPhaseProofChain",
      "buildCanonicalProofChain",
      "verifyCanonicalProofChain",
      "computeLogicalPhaseHash",
    ],
    testFile: "g03-proof-chain.test.ts",
  },
  {
    id: "G4",
    title: "Receipt re-verification never fabricates",
    claim:
      "Public verification re-checks the stored proof against stored phase rows; missing or malformed proof content yields an explicit failure, never a fabricated pass.",
    p1: "recomputeAndVerifySessionProof reads the session's real phase-execution rows and recomputes every hash.",
    p2: "Missing session, missing hashes, mixed proof versions, or tampered stored hashes all produce valid=false with an explicit reason — the verifier cannot return valid=true without matching stored content.",
    seams: ["recomputeAndVerifySessionProof"],
    testFile: "g04-proof-recheck-fail-closed.test.ts",
  },
  {
    id: "G5",
    title: "No cross-session reuse of provider work",
    claim:
      "Each session's answer is produced by work performed for that session — byte-identical concurrent requests from different sessions never share an upstream provider call.",
    p1: "coalesceInFlight keys in-flight coalescing by session scope; unknown session identity fails closed (bypasses coalescing entirely).",
    p2: "Coalescer metrics record originator/waiter/bypass counts, so the no-cross-session property is observable per process.",
    seams: [
      "coalesceInFlight",
      "getCoalescerMetrics",
      "resetCoalescerMetrics",
      "__resetInFlightForTests",
    ],
    testFile: "g05-coalescer-session-scope.test.ts",
  },
  {
    id: "G6",
    title: "Unearned downgrades strip recommendation language",
    claim:
      "When a session is downgraded to advisory without earning a recommendation, the delivered body contains no definitive recommendation or high-confidence language.",
    p1: "rewriteToAdvisory (earned=false) deterministically rewrites recommendation/confidence language and replaces executive-brief and confidence blocks.",
    p2: "assertAdvisoryInvariant re-checks the final body against the forbidden vocabulary and throws if certified language survived the downgrade.",
    seams: [
      "rewriteToAdvisory",
      "assertAdvisoryInvariant",
      "isNonDecisionAdvisoryFamilyString",
    ],
    testFile: "g06-unearned-downgrade.test.ts",
  },
  {
    id: "G7",
    title: "One publication truth across all surfaces",
    claim:
      "The result page, report state, and public outcome all derive from the same locked terminal outcome — a session cannot show certified on one surface and advisory on another.",
    p1: "The V2 terminal-outcome envelope is the single authority; getCanonicalPublicationState/getCanonicalFinalAnswerSource ignore stale V1 columns whenever the envelope exists.",
    p2: "computeReportStateSnapshotFirst and derivePublicOutcomeForSession both project from the locked snapshot/envelope, so all surfaces agree by construction.",
    seams: [
      "getCanonicalPublicationState",
      "getCanonicalFinalAnswerSource",
      "hasV2TerminalOutcome",
      "computeReportStateSnapshotFirst",
      "derivePublicOutcomeForSession",
    ],
    testFile: "g07-label-identity.test.ts",
  },
  {
    id: "G8",
    title: "Contradictory terminal states cannot be recorded",
    claim:
      "Snapshots and source labels that contradict the delivered outcome (e.g. delivered despite failed checkpoint, withhold envelope labeled as advisory) are rejected, not silently persisted.",
    p1: "validateSnapshotFields + detectForbiddenStateCombinations reject structurally invalid or contradictory snapshots at write time.",
    p2: "assertSourceLabelInvariants fail-closes in test/dev and returns an explicit violation object in production — the contradiction is always surfaced, never dropped.",
    seams: [
      "assertSourceLabelInvariants",
      "validateSnapshotFields",
      "detectForbiddenStateCombinations",
    ],
    testFile: "g08-snapshot-truth.test.ts",
  },
  {
    id: "G9",
    title: "Trust signals causally drive the publication outcome",
    claim:
      "Flipping a real trust-degradation signal changes the published outcome for otherwise-identical work — the label is a function of measured trust, not of presentation.",
    p1: "resolveCanonicalPublication maps the session's AI blob + synthesized output through the trust gates to the (publicationState, finalStatus, outputStatus) tuple.",
    p2: "The resolver is pure over its inputs: the same receipt reproduces the same tuple, and trust-extraction failure fail-closes to non-certified.",
    seams: ["resolveCanonicalPublication"],
    testFile: "g09-trust-differential.test.ts",
  },
  {
    id: "G10",
    title: "Earned recommendations survive an advisory downgrade",
    claim:
      "When a recommendation was legitimately earned before a non-substantive downgrade, the delivered advisory keeps the recommendation with measured confidence instead of gutting it.",
    p1: "rewriteToAdvisory (earned=true) preserves recommendation language and the executive brief while converting confidence claims to measured form.",
    p2: "assertAdvisoryInvariant with recommendationEarned=true admits preserved recommendation language but still rejects unmeasured high-confidence claims.",
    seams: ["rewriteToAdvisory", "assertAdvisoryInvariant"],
    testFile: "g10-earned-recommendations.test.ts",
  },
];
