import { describe, it, expect } from "vitest";
import { applyFinalLanguageSharpening } from "../../server/lib/runtime/final-language-sharpening";

const PAR_ROUTE = "personal_advisory_reflection";

const GRIEF_OUTPUT = `## What This Is Really About

You're navigating grief at your own pace, and that's not a problem to be solved.

## Where This Gets Complicated

Grief doesn't follow a schedule. The pressure you feel to "move on" often comes from others who are uncomfortable sitting with loss.

## What You Might Be Overlooking

There may be moments where the weight lifts slightly — small islands of normalcy. These aren't betrayals of the person you lost.

## What To Weigh Up

You don't need to choose between honouring your grief and slowly returning to life. Both can coexist.

## Where This Leaves You

Take the time you need. There is no deadline. Grief is not a failure of recovery — it's the shape of love after loss.`;

const DECISION_OUTPUT = `## Bottom Line

You should take the job.

## Why This Is the Right Call

The upside is substantially higher and the downside risk is manageable within your financial runway.

## Main Risk

Culture fit — interview the team lead before accepting.

## Confidence

High. The financial case is clear-cut.

## What To Do Next

Schedule a final call with the hiring manager to confirm start date and equity terms.`;

describe("applyFinalLanguageSharpening — grief domain", () => {
  it("runs without error on grief output with domainSubtype=grief_loss", () => {
    expect(() =>
      applyFinalLanguageSharpening({
        output: GRIEF_OUTPUT,
        routeProfile: PAR_ROUTE,
        lockedRouteFamily: PAR_ROUTE,
        sessionId: null,
        isHighStakesPrompt: false,
        domainSubtype: "grief_loss",
      }),
    ).not.toThrow();
  });

  it("returns an output string for grief content", () => {
    const result = applyFinalLanguageSharpening({
      output: GRIEF_OUTPUT,
      routeProfile: PAR_ROUTE,
      lockedRouteFamily: PAR_ROUTE,
      domainSubtype: "grief_loss",
    });
    expect(typeof result.output).toBe("string");
    expect(result.output.length).toBeGreaterThan(0);
  });

  it("does not corrupt grief output — core content preserved", () => {
    const result = applyFinalLanguageSharpening({
      output: GRIEF_OUTPUT,
      routeProfile: PAR_ROUTE,
      lockedRouteFamily: PAR_ROUTE,
      domainSubtype: "grief_loss",
    });
    expect(result.output).toContain("What This Is Really About");
    expect(result.output).toContain("Where This Gets Complicated");
  });

  it("does not inject 'next step' pressure into grief output", () => {
    const result = applyFinalLanguageSharpening({
      output: GRIEF_OUTPUT,
      routeProfile: PAR_ROUTE,
      lockedRouteFamily: PAR_ROUTE,
      domainSubtype: "grief_loss",
    });
    expect(result.output).not.toMatch(/IMMEDIATE NEXT STEP:/i);
    expect(result.output).not.toMatch(/IMPORTANT: This analysis must state/i);
  });

  it("domainSubtype=null still processes PAR output without error", () => {
    const result = applyFinalLanguageSharpening({
      output: GRIEF_OUTPUT,
      routeProfile: PAR_ROUTE,
      lockedRouteFamily: PAR_ROUTE,
      domainSubtype: null,
    });
    expect(typeof result.output).toBe("string");
  });

  it("non-grief PAR output still runs correctly", () => {
    const result = applyFinalLanguageSharpening({
      output: DECISION_OUTPUT,
      routeProfile: PAR_ROUTE,
      lockedRouteFamily: PAR_ROUTE,
      domainSubtype: "relationship",
    });
    expect(typeof result.output).toBe("string");
    expect(result.output.length).toBeGreaterThan(0);
  });

  it("output does not regress to empty string for any domain", () => {
    for (const subtype of ["grief_loss", "health_ethics_safety", "general", null]) {
      const result = applyFinalLanguageSharpening({
        output: GRIEF_OUTPUT,
        routeProfile: PAR_ROUTE,
        lockedRouteFamily: PAR_ROUTE,
        domainSubtype: subtype,
      });
      expect(result.output.length).toBeGreaterThan(0);
    }
  });
});
