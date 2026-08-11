/**
 * Side-effect-free benchmark publication authority.
 *
 * Session status and publicResponse.answer are observability fields, not answer
 * authority.  A controlled arm is scorable only when a substantive terminal
 * publication state has a write-once publication record with usable bytes.
 */

export type BenchmarkPublicationDecision =
  | {
      state: "pending";
      output: "";
      nextMissingPublicationPolls: number;
      reason: string;
    }
  | {
      state: "deliverable";
      output: string;
      nextMissingPublicationPolls: 0;
      reason: null;
    }
  | {
      state: "terminal_no_answer";
      output: "";
      nextMissingPublicationPolls: 0;
      reason: "withheld" | "failed";
    }
  | {
      state: "invalid_authority";
      output: "";
      nextMissingPublicationPolls: number;
      reason: "terminal_without_publication_record";
    };

export interface BenchmarkPublicationPollLike {
  publicationState?: string | null;
  publication?: { content?: string | null } | null;
  /** Deliberately ignored as an answer source. */
  publicResponse?: { answer?: string | null } | null;
}

const SUBSTANTIVE_STATES = new Set(["certified", "advisory"]);
const NO_ANSWER_STATES = new Set(["withheld", "failed"]);

export function assessBenchmarkPublicationAuthority(
  poll: BenchmarkPublicationPollLike,
  missingPublicationPolls: number,
  missingPublicationThreshold: number,
): BenchmarkPublicationDecision {
  const publicationState = poll.publicationState ?? "";

  if (NO_ANSWER_STATES.has(publicationState)) {
    return {
      state: "terminal_no_answer",
      output: "",
      nextMissingPublicationPolls: 0,
      reason: publicationState as "withheld" | "failed",
    };
  }

  if (!SUBSTANTIVE_STATES.has(publicationState)) {
    return {
      state: "pending",
      output: "",
      nextMissingPublicationPolls: 0,
      reason: "terminal publication authority not yet available",
    };
  }

  const body = poll.publication?.content ?? "";
  if (body.trim().length >= 10) {
    return {
      state: "deliverable",
      output: body,
      nextMissingPublicationPolls: 0,
      reason: null,
    };
  }

  const next = missingPublicationPolls + 1;
  if (next >= missingPublicationThreshold) {
    return {
      state: "invalid_authority",
      output: "",
      nextMissingPublicationPolls: next,
      reason: "terminal_without_publication_record",
    };
  }

  return {
    state: "pending",
    output: "",
    nextMissingPublicationPolls: next,
    reason: "substantive terminal state is waiting for its publication record",
  };
}
