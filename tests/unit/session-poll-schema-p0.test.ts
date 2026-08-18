import { describe, expect, it } from "vitest";
import { SessionPollResponseSchema } from "../../shared/session-poll-schema";

const published = {
  endpointState: "published" as const,
  status: "completed",
  publicationState: "certified" as const,
  publicResponse: {
    answer: "Choose the lower-risk option.",
    presentation: { resolvedPublicAnswer: "Choose the lower-risk option." },
  },
  publication: {
    publicationId: "decision-1",
    content: "Choose the lower-risk option.",
    publicationState: "certified" as const,
  },
};

describe("public poll endpoint state contract", () => {
  it("accepts a pending response only without publication state or answer bytes", () => {
    expect(SessionPollResponseSchema.parse({
      endpointState: "pending",
      status: "in_progress",
      publicationState: null,
      publicResponse: null,
      publication: null,
    }).endpointState).toBe("pending");
  });

  it("accepts a published response only when the sealed tuple and exact bytes agree", () => {
    expect(SessionPollResponseSchema.parse(published).endpointState).toBe("published");
    expect(SessionPollResponseSchema.parse({
      ...published,
      status: "completed_with_errors",
      publicationState: "advisory",
      publication: { ...published.publication, publicationState: "advisory" },
    }).endpointState).toBe("published");
  });

  it("accepts explicit failed, withheld, and integrity-error terminal responses without bytes", () => {
    expect(SessionPollResponseSchema.parse({
      endpointState: "terminal_failed",
      status: "failed",
      publicationState: "failed",
      publicResponse: null,
      publication: null,
    }).endpointState).toBe("terminal_failed");
    expect(SessionPollResponseSchema.parse({
      endpointState: "terminal_withheld",
      status: "knowledge_gap",
      publicationState: "withheld",
      publicResponse: null,
      publication: null,
    }).endpointState).toBe("terminal_withheld");
    expect(SessionPollResponseSchema.parse({
      endpointState: "terminal_withheld",
      status: "hardlocked_reviewable",
      publicationState: "withheld",
      publicResponse: null,
      publication: null,
    }).endpointState).toBe("terminal_withheld");
    expect(SessionPollResponseSchema.parse({
      endpointState: "terminal_integrity_error",
      status: "completed",
      publicationState: "certified",
      publicResponse: null,
      publication: null,
    }).endpointState).toBe("terminal_integrity_error");
  });

  it("never permits either hardlock class to masquerade as a published or failed answer", () => {
    expect(() => SessionPollResponseSchema.parse({
      ...published,
      status: "hardlocked_reviewable",
      publicationState: "advisory",
      publication: { ...published.publication, publicationState: "advisory" },
    })).toThrow();
    expect(() => SessionPollResponseSchema.parse({
      endpointState: "terminal_failed",
      status: "hardlocked",
      publicationState: "failed",
      publicResponse: null,
      publication: null,
    })).toThrow();
  });

  it("rejects an implicit or unknown endpoint state", () => {
    expect(() => SessionPollResponseSchema.parse({ status: "failed" })).toThrow();
    expect(() => SessionPollResponseSchema.parse({ endpointState: "done", status: "failed" })).toThrow();
  });

  it("rejects answer bytes from every non-published endpoint state", () => {
    for (const payload of [
      { endpointState: "pending", status: "in_progress", publicationState: null },
      { endpointState: "terminal_failed", status: "failed", publicationState: "failed" },
      { endpointState: "terminal_withheld", status: "knowledge_gap", publicationState: "withheld" },
      { endpointState: "terminal_integrity_error", status: "completed", publicationState: "certified" },
    ]) {
      expect(() => SessionPollResponseSchema.parse({
        ...payload,
        publicResponse: { answer: "leaked" },
        publication: null,
      })).toThrow();
    }
  });

  it("rejects a pending label on a canonical terminal row", () => {
    expect(() => SessionPollResponseSchema.parse({
      endpointState: "pending",
      status: "completed",
      publicationState: null,
      publicResponse: null,
      publication: null,
    })).toThrow();
  });

  it("rejects mismatched publication state, status, or body bytes", () => {
    expect(() => SessionPollResponseSchema.parse({ ...published, status: "completed_with_errors" })).toThrow();
    expect(() => SessionPollResponseSchema.parse({
      ...published,
      publication: { ...published.publication, publicationState: "advisory" },
    })).toThrow();
    expect(() => SessionPollResponseSchema.parse({
      ...published,
      publication: { ...published.publication, content: "different bytes" },
    })).toThrow();
    expect(() => SessionPollResponseSchema.parse({
      ...published,
      publicResponse: {
        ...published.publicResponse,
        presentation: { resolvedPublicAnswer: "different bytes" },
      },
    })).toThrow();
  });

  it("rejects published state without an immutable publication id and body", () => {
    expect(() => SessionPollResponseSchema.parse({ ...published, publication: null })).toThrow();
    expect(() => SessionPollResponseSchema.parse({
      ...published,
      publication: { publicationId: "", content: "", publicationState: "certified" },
    })).toThrow();
  });
});
