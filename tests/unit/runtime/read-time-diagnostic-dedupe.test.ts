import { beforeEach, describe, expect, it } from "vitest";
import {
  resetReadTimeDiagnosticDedupeForTests,
  shouldEmitReadTimeDiagnostic,
} from "../../../server/lib/runtime/read-time-diagnostic-dedupe";

describe("read-time diagnostic dedupe", () => {
  beforeEach(() => resetReadTimeDiagnosticDedupeForTests());
  it("emits once per unchanged state and again when state changes", () => {
    expect(shouldEmitReadTimeDiagnostic("publication", 1, "A")).toBe(true);
    expect(shouldEmitReadTimeDiagnostic("publication", 1, "A")).toBe(false);
    expect(shouldEmitReadTimeDiagnostic("publication", 1, "B")).toBe(true);
  });
});
