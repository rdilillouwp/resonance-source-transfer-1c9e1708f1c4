/**
 * Tests for the Task #1226 two-class phase-loop safety net.
 *
 * The classifier draws the route/infra line. These tests pin the
 * conservative bias (everything ambiguous → "infra"; only narrow
 * ROUTE allow-list markers fire as "route").
 *
 * The accompanying `EnrichedInfraFailure` wrapper preserves the original
 * error and stack so admin diagnostics keep enough breadcrumbs to
 * distinguish a true infra incident from a route exception.
 */
import { describe, it, expect } from "vitest";
import {
  classifyPhaseLoopError,
  EnrichedInfraFailure,
  RequiredPhaseContractValidationError,
  isRequiredPhaseContractValidationError,
} from "../../server/lib/runtime/phase-loop-error-classifier";

describe("classifyPhaseLoopError — structured validator route failures only", () => {
  it("accepts only an approved structured routeFailureClass tag", () => {
    const e = new Error("route-tagged failure");
    (e as Error & { routeFailureClass?: string }).routeFailureClass = "COMPOSITION_INTEGRITY_FAILURE";
    const c = classifyPhaseLoopError(e);
    expect(c.class).toBe("route");
    expect(c.matchedMarker).toBe("explicit_routeFailureClass=COMPOSITION_INTEGRITY_FAILURE");
  });

  it("recognizes an approved structured route failure through the cause chain", () => {
    const inner = new RequiredPhaseContractValidationError(
      "phase_7",
      "major_failure",
      "semantic validator rejected the candidate",
    );
    const outer = new Error("phase 7 storage write failed");
    (outer as Error & { cause?: unknown }).cause = inner;
    const c = classifyPhaseLoopError(outer);
    expect(c.class).toBe("route");
    expect(c.matchedMarker).toBe("explicit_routeFailureClass=REQUIRED_PHASE_CONTRACT_VALIDATION");
  });

  it("preserves the required failure fields and bounded contract issues", () => {
    const issues = [{
      category: "cross_field" as const,
      code: "PHASE_REQUEST_REQUIRES_MATERIAL_APPLICABILITY",
      path: "$.cognitiveAssessment.dimensions[0].requestedPhaseIds",
      message: "Downstream phase requests require applicable medium/high materiality",
    }];
    const error = new RequiredPhaseContractValidationError(
      "phase_7",
      "CONTRACT_INVALID",
      "required cognitive assessment remained invalid after retry exhaustion",
      issues,
    );

    expect(error.phaseId).toBe("phase_7");
    expect(error.semanticVerdict).toBe("CONTRACT_INVALID");
    expect(error.reason).toContain("retry exhaustion");
    expect(error.issues).toBe(issues);
    expect(isRequiredPhaseContractValidationError(error)).toBe(true);
    expect(classifyPhaseLoopError(error)).toMatchObject({
      class: "route",
      matchedMarker: "explicit_routeFailureClass=REQUIRED_PHASE_CONTRACT_VALIDATION",
    });
  });

  it("detects a required contract failure through a generic wrapper", () => {
    const inner = new RequiredPhaseContractValidationError(
      "phase_9b",
      "CONTRACT_INVALID",
      "materiality-only violation",
    );
    const outer = new Error("phase worker wrapper", { cause: inner });
    expect(isRequiredPhaseContractValidationError(outer)).toBe(true);
  });
});

describe("classifyPhaseLoopError — infra default branch (every unstructured failure)", () => {
  it("classifies a vanilla Error with no markers as 'infra' (DEFAULT)", () => {
    const c = classifyPhaseLoopError(new Error("something unexpected went wrong"));
    expect(c.class).toBe("infra");
    expect(c.matchedMarker).toBe("default_no_route_marker_matched");
  });

  it("classifies a TypeError null-deref as 'infra' (default — was 'route' before flip)", () => {
    const c = classifyPhaseLoopError(
      new TypeError("Cannot read properties of null (reading 'finalAnswer')"),
    );
    expect(c.class).toBe("infra");
  });

  it("classifies an unknown custom Error class as 'infra'", () => {
    class WeirdNewError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "WeirdNewError";
      }
    }
    const c = classifyPhaseLoopError(new WeirdNewError("some new error"));
    expect(c.class).toBe("infra");
    expect(c.errorClassName).toBe("WeirdNewError");
  });

  it("classifies a non-Error throw (string) as 'infra'", () => {
    const c = classifyPhaseLoopError("synth_call_returned_unparseable_json");
    expect(c.class).toBe("infra");
  });

  it("does not promote a legacy route-like class name or message to route", () => {
    class ForbiddenStateError extends Error {
      constructor() {
        super("hard withhold: forbidden state in synthesis output");
        this.name = "ForbiddenStateError";
      }
    }
    expect(classifyPhaseLoopError(new ForbiddenStateError()).class).toBe("infra");
  });

  it("classifies a DatabaseError as 'infra' (default; no route marker)", () => {
    class DatabaseError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "DatabaseError";
      }
    }
    const c = classifyPhaseLoopError(new DatabaseError("relation does not exist"));
    expect(c.class).toBe("infra");
  });

  it("classifies an ECONNREFUSED message as 'infra' (default)", () => {
    const c = classifyPhaseLoopError(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
    expect(c.class).toBe("infra");
  });

  it("respects an explicit infraFailureClass tag (caller pre-classified)", () => {
    const e = new Error("integration timeout");
    (e as Error & { infraFailureClass?: string }).infraFailureClass = "OPENAI_OUTAGE";
    const c = classifyPhaseLoopError(e);
    expect(c.class).toBe("infra");
    expect(c.matchedMarker).toBe("explicit_infraFailureClass=OPENAI_OUTAGE");
  });

  it("explicit infraFailureClass DOMINATES even when a route allow-list pattern would match", () => {
    // Even though the message matches a route pattern, an explicit infra
    // tag from a caller wins (caller knows best).
    const e = new Error("synthesis returned undefined for candidate index 0");
    (e as Error & { infraFailureClass?: string }).infraFailureClass = "DOWNSTREAM_OOM";
    const c = classifyPhaseLoopError(e);
    expect(c.class).toBe("infra");
    expect(c.matchedMarker).toBe("explicit_infraFailureClass=DOWNSTREAM_OOM");
  });
});

describe("EnrichedInfraFailure wrapper", () => {
  it("preserves the original error class name and stack on the cause chain", () => {
    class DatabaseError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "DatabaseError";
      }
    }
    const original = new DatabaseError("connection refused");
    const c = classifyPhaseLoopError(original);
    const wrapper = new EnrichedInfraFailure(
      c,
      original,
      "phase_loop[session=42,phase=ethics_phase_5]",
    );
    expect(wrapper.name).toBe("EnrichedInfraFailure");
    expect(wrapper.infraFailureClass).toBe("default_no_route_marker_matched");
    expect(wrapper.originalErrorClassName).toBe("DatabaseError");
    expect(wrapper.originalStack).toBe(original.stack ?? null);
    expect((wrapper as Error & { cause?: unknown }).cause).toBe(original);
    const reclassified = classifyPhaseLoopError(wrapper);
    expect(reclassified.class).toBe("infra");
  });

  it("re-throw → re-classify cycle preserves the infra verdict", () => {
    const original = new Error("ENOMEM during synth");
    const c = classifyPhaseLoopError(original);
    const wrapper = new EnrichedInfraFailure(c, original, "ctx");
    const reclassified = classifyPhaseLoopError(wrapper);
    expect(reclassified.class).toBe("infra");
  });
});
