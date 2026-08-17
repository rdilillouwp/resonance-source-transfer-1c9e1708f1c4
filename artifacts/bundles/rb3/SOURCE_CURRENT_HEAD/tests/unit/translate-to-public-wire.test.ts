// Task #888 (4th-pass review fix): regression test for the wire shape
// returned by translateToPublic(). The server status endpoint surfaces
// the 3-state public verdict to the client as `publicState`, but the
// canonical PublicVerdict shape from shared/governance-contract.ts
// names that field `publicationState`. A previous regression read
// `.publicState` off the verdict and got `undefined`, which forced
// every certified run into the fail-closed withheld-safe Run Outcome
// card on the client. This test pins the field name so any future
// rename is caught at unit-test time.

import { describe, it, expect } from "vitest";
import {
  translateToPublic,
  INTERNAL_TERMINAL_STATES,
} from "../../shared/governance-contract";

describe("translateToPublic — wire shape regression", () => {
  it("exposes the 3-state verdict on `publicationState`, not `publicState`", () => {
    for (const internal of INTERNAL_TERMINAL_STATES) {
      const v = translateToPublic(internal);
      expect((v as any).publicState).toBeUndefined();
      expect(["certified", "advisory", "withheld"]).toContain(v.publicationState);
    }
  });

  it("certified terminal state maps to publicationState='certified'", () => {
    expect(translateToPublic("VALID_DECISION").publicationState).toBe("certified");
  });

  it("degraded terminal state maps to publicationState='advisory'", () => {
    expect(translateToPublic("DEGRADED_DECISION").publicationState).toBe("advisory");
  });

  it("hardlock and failed terminal states map to publicationState='withheld'", () => {
    expect(translateToPublic("HARDLOCK").publicationState).toBe("withheld");
    expect(translateToPublic("FAILED").publicationState).toBe("withheld");
  });
});
