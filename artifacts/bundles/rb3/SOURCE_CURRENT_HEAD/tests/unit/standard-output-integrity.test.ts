import { describe, it, expect } from "vitest";
import { validateCompletionInvariants } from "../../server/lib/runtime/session-state-guards";

describe("Standard-output integrity (Task #764 critical path)", () => {
  it("rejects a completed session without standardOutput", () => {
    const v = validateCompletionInvariants({ status: "completed", standardOutput: null });
    expect(v).toHaveLength(1);
    expect(v[0].field).toBe("standardOutput");
    expect(v[0].reason).toMatch(/cannot be saved as completed/);
  });

  it("rejects a completed session with empty/whitespace standardOutput", () => {
    expect(validateCompletionInvariants({ status: "completed", standardOutput: "" })).toHaveLength(1);
    expect(validateCompletionInvariants({ status: "completed", standardOutput: "   \n  " })).toHaveLength(1);
  });

  it("accepts a completed session with non-empty standardOutput", () => {
    const v = validateCompletionInvariants({
      status: "completed",
      standardOutput: "Final answer payload.",
    });
    expect(v).toEqual([]);
  });

  it("applies the same anchor check to completed_with_errors", () => {
    expect(
      validateCompletionInvariants({ status: "completed_with_errors", standardOutput: null }),
    ).toHaveLength(1);
    expect(
      validateCompletionInvariants({
        status: "completed_with_errors",
        standardOutput: "Partial baseline.",
      }),
    ).toEqual([]);
  });

  it("does NOT enforce the anchor on non-completion statuses", () => {
    expect(
      validateCompletionInvariants({ status: "in_progress", standardOutput: null }),
    ).toEqual([]);
    expect(
      validateCompletionInvariants({ status: "failed", standardOutput: null }),
    ).toEqual([]);
    expect(
      validateCompletionInvariants({ status: "knowledge_gap", standardOutput: null }),
    ).toEqual([]);
  });
});
