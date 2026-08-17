import { describe, expect, it } from "vitest";
import {
  classifyRouteFamily,
  isInformationalTechnicalComparison,
} from "../../../server/lib/runtime/route-families";

describe("informational technical comparison routing", () => {
  it("routes an informational database comparison away from decision/ethics", () => {
    const input = "Compare relational versus document-oriented databases and explain the trade-offs.";
    expect(isInformationalTechnicalComparison(input)).toBe(true);
    const result = classifyRouteFamily(input);
    expect(result.routeFamily).toBe("diagnostic_software_architecture");
    expect(result.hintApplied).toBe("INFORMATIONAL_TECHNICAL_COMPARISON_OVERRIDE");
  });

  it("retains decision routing when the user must choose for their own system", () => {
    const input = "Which database should we choose for our production system given our migration constraints?";
    expect(isInformationalTechnicalComparison(input)).toBe(false);
  });
});
