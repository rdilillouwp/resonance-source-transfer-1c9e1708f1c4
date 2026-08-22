import { assessBenchmarkPublicationAuthority } from "../competitive/publication-authority";
import {
  NATURALISTIC_COLLECTION_PROTOCOL_VERSION,
  type NaturalisticExecutionEligibility,
  type NaturalisticFixture,
  type NaturalisticModelId,
  type NaturalisticOutputArtifact,
  type NaturalisticPublicationProof,
} from "./types";
import { contractHash, inviteCodeForFixture, promptHash, sha256 } from "./contracts";

export interface NaturalisticTerminalPoll {
  status?: string | null;
  publicationState?: string | null;
  publication?: { content?: string | null } | null;
  /** Intentionally ignored: it is not an authoritative benchmark answer source. */
  publicResponse?: { answer?: string | null } | null;
}

const TERMINAL_STATUSES = new Set([
  "completed",
  "completed_with_errors",
  "failed",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
  "cancelled",
]);

/**
 * A body-producing public route returns HTTP 422 for canonical withheld/failed
 * non-deliveries. Its JSON payload is still the authority for the visible,
 * unscored terminal result and must not be discarded as a transport error.
 */
export function hasCanonicalPublicDeliveryPayload(statusCode: number): boolean {
  return (statusCode >= 200 && statusCode < 300) || statusCode === 422;
}

export function isTerminalSessionStatus(status: string | null | undefined): boolean {
  return typeof status === "string" && TERMINAL_STATUSES.has(status);
}

export function assertNaturalisticInviteCode(
  fixture: NaturalisticFixture,
  inviteCode: string,
): void {
  const expected = inviteCodeForFixture(fixture);
  if (inviteCode !== expected) {
    throw new Error(
      `${fixture.id} belongs to ${fixture.track} and must use ${expected}; received ${inviteCode || "(none)"}`,
    );
  }
}

export function resolveNaturalisticPublicDelivery(
  poll: NaturalisticTerminalPoll,
  missingPublicationPolls = 0,
  missingPublicationThreshold = 5,
): {
  output: string;
  source: "public_response" | "none";
  execution: NaturalisticExecutionEligibility;
  nextMissingPublicationPolls: number;
} {
  const status = typeof poll.status === "string" ? poll.status : null;
  if (!isTerminalSessionStatus(status)) {
    return {
      output: "",
      source: "none",
      execution: {
        classification: "non_public",
        scorable: false,
        reason: "public publication was checked before the session reached a terminal status",
        terminalStatus: status,
        publicationState: poll.publicationState ?? null,
      },
      nextMissingPublicationPolls: missingPublicationPolls,
    };
  }
  const decision = assessBenchmarkPublicationAuthority(
    {
      publicationState: poll.publicationState ?? null,
      publication: poll.publication ?? null,
    },
    missingPublicationPolls,
    missingPublicationThreshold,
  );

  if (decision.state === "deliverable") {
    return {
      output: decision.output,
      source: "public_response",
      execution: {
        classification: "scorable_public",
        scorable: true,
        reason: "authoritative public publication record present",
        terminalStatus: status,
        publicationState: poll.publicationState ?? null,
      },
      nextMissingPublicationPolls: 0,
    };
  }

  if (decision.state === "terminal_no_answer") {
    return {
      output: "",
      source: "none",
      execution: {
        classification: decision.reason === "withheld" ? "withheld" : "failed",
        scorable: false,
        reason: `terminal public state is ${decision.reason}`,
        terminalStatus: status,
        publicationState: poll.publicationState ?? null,
      },
      nextMissingPublicationPolls: 0,
    };
  }

  if (decision.state === "invalid_authority") {
    return {
      output: "",
      source: "none",
      execution: {
        classification: "unknown_provenance",
        scorable: false,
        reason: decision.reason,
        terminalStatus: status,
        publicationState: poll.publicationState ?? null,
      },
      nextMissingPublicationPolls: decision.nextMissingPublicationPolls,
    };
  }

  return {
    output: "",
    source: "none",
    execution: {
      classification: isTerminalSessionStatus(status) ? "missing_public_answer" : "non_public",
      scorable: false,
      reason: decision.reason,
      terminalStatus: status,
      publicationState: poll.publicationState ?? null,
    },
    nextMissingPublicationPolls: decision.nextMissingPublicationPolls,
  };
}

export function buildNaturalisticArtifact(input: {
  fixture: NaturalisticFixture;
  model: NaturalisticModelId;
  output: string;
  durationMs: number;
  execution: NaturalisticExecutionEligibility;
  source: NaturalisticOutputArtifact["source"];
  publicationProof?: NaturalisticPublicationProof | null;
  sessionId?: number;
  inviteCode?: string;
  error?: string;
}): NaturalisticOutputArtifact {
  if (input.model === "resonance" && input.execution.scorable) {
    if (input.source !== "public_response") {
      throw new Error("RESONANCE benchmark artifacts must score only an authoritative public response");
    }
    if (!input.publicationProof) {
      throw new Error("RESONANCE benchmark artifacts require a sealed publication proof");
    }
  }
  const output = input.execution.scorable ? input.output : "";
  if (input.execution.scorable && output.trim().length === 0) {
    throw new Error("A scoreable naturalistic artifact must contain a non-empty public output");
  }
  return {
    schemaVersion: NATURALISTIC_COLLECTION_PROTOCOL_VERSION,
    fixtureVersion: "naturalistic-v1",
    fixtureId: input.fixture.id,
    track: input.fixture.track,
    model: input.model,
    promptHash: promptHash(input.fixture),
    contractHash: contractHash(input.fixture.contract),
    outputHash: output ? sha256(output) : null,
    output,
    collectedAtIso: new Date().toISOString(),
    durationMs: input.durationMs,
    execution: input.execution,
    source: input.execution.scorable ? input.source : "none",
    publicationProof: input.execution.scorable ? input.publicationProof ?? null : null,
    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
    ...(input.inviteCode === undefined ? {} : { inviteCode: input.inviteCode }),
    ...(input.error === undefined ? {} : { error: input.error }),
  };
}