import { describe, expect, it } from "vitest";
import { assessBenchmarkPublicationAuthority } from "../../scripts/benchmarks/competitive/publication-authority";

describe("benchmark publication authority", () => {
  it("never falls back to publicResponse.answer before a publication is sealed", () => {
    const decision = assessBenchmarkPublicationAuthority(
      {
        publicationState: null,
        publication: null,
        publicResponse: { answer: "provisional bytes that must not be scored" },
      },
      0,
      3,
    );
    expect(decision.state).toBe("pending");
    expect(decision.output).toBe("");
  });

  it("requires a write-once publication record for certified/advisory output", () => {
    const first = assessBenchmarkPublicationAuthority(
      {
        publicationState: "certified",
        publication: null,
        publicResponse: { answer: "canonical-looking but unsealed bytes" },
      },
      0,
      2,
    );
    expect(first.state).toBe("pending");
    const second = assessBenchmarkPublicationAuthority(
      { publicationState: "certified", publication: null },
      first.nextMissingPublicationPolls,
      2,
    );
    expect(second.state).toBe("invalid_authority");
  });

  it("returns only publication.content as deliverable bytes", () => {
    const decision = assessBenchmarkPublicationAuthority(
      {
        publicationState: "advisory",
        publication: { content: "sealed advisory answer" },
        publicResponse: { answer: "different provisional answer" },
      },
      0,
      3,
    );
    expect(decision.state).toBe("deliverable");
    expect(decision.output).toBe("sealed advisory answer");
  });

  it("treats withheld and failed as terminal product outcomes with no answer", () => {
    expect(
      assessBenchmarkPublicationAuthority({ publicationState: "withheld" }, 0, 3).state,
    ).toBe("terminal_no_answer");
    expect(
      assessBenchmarkPublicationAuthority({ publicationState: "failed" }, 0, 3).state,
    ).toBe("terminal_no_answer");
  });
});
