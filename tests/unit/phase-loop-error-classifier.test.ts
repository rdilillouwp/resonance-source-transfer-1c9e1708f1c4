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
} from "../../server/lib/runtime/phase-loop-error-classifier";

describe("classifyPhaseLoopError — route exception branch (allow-list only)", () => {
  it("classifies DecisionRecoveryValidationError as 'route'", () => {
    class DecisionRecoveryValidationError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "DecisionRecoveryValidationError";
      }
    }
    const c = classifyPhaseLoopError(
      new DecisionRecoveryValidationError("decision failed validation: missing rationale"),
    );
    expect(c.class).toBe("route");
    expect(c.matchedMarker).toBe("route_class_name=DecisionRecoveryValidationError");
  });

  it("classifies PhaseHandoffPackError as 'route'", () => {
    class PhaseHandoffPackError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "PhaseHandoffPackError";
      }
    }
    const c = classifyPhaseLoopError(new PhaseHandoffPackError("missing field: candidates"));
    expect(c.class).toBe("route");
    expect(c.matchedMarker).toBe("route_class_name=PhaseHandoffPackError");
  });

  it("classifies ForbiddenStateError as 'route'", () => {
    class ForbiddenStateError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "ForbiddenStateError";
      }
    }
    const c = classifyPhaseLoopError(new ForbiddenStateError("forbidden state in candidate"));
    expect(c.class).toBe("route");
  });

  it("classifies a synthesis-empty message as 'route' even on a generic Error", () => {
    const c = classifyPhaseLoopError(new Error("synthesis returned undefined for candidate idx 0"));
    expect(c.class).toBe("route");
    expect(c.matchedMarker).toMatch(/^route_message_pattern=/);
  });

  it("classifies 'candidate selection returned []' as 'route'", () => {
    const c = classifyPhaseLoopError(new Error("candidate selection returned [] in decision-ethics"));
    expect(c.class).toBe("route");
  });

  it("classifies 'no viable candidates' as 'route'", () => {
    const c = classifyPhaseLoopError(new Error("no viable candidates after gate"));
    expect(c.class).toBe("route");
  });

  it("classifies 'forbidden state' message as 'route' on generic Error", () => {
    const c = classifyPhaseLoopError(new Error("Forbidden state in synthesis output"));
    expect(c.class).toBe("route");
  });

  it("classifies 'truth integrity violation' as 'route'", () => {
    const c = classifyPhaseLoopError(new Error("truth integrity violation: candidate exceeds gate"));
    expect(c.class).toBe("route");
  });

  it("classifies 'decision-ethics guard' marker as 'route' (Task #1226 Fix #1)", () => {
    const c = classifyPhaseLoopError(new Error("decision-ethics guard: missing top candidate"));
    expect(c.class).toBe("route");
    expect(c.matchedMarker).toMatch(/^route_message_pattern=/);
  });

  it("respects an explicit routeFailureClass tag", () => {
    const e = new Error("route-tagged failure");
    (e as Error & { routeFailureClass?: string }).routeFailureClass = "MANUAL_TAG";
    const c = classifyPhaseLoopError(e);
    expect(c.class).toBe("route");
    expect(c.matchedMarker).toBe("explicit_routeFailureClass=MANUAL_TAG");
  });

  it("recognizes a wrapped route exception via the cause chain", () => {
    class ForbiddenStateError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "ForbiddenStateError";
      }
    }
    const inner = new ForbiddenStateError("violation in candidate");
    const outer = new Error("phase 7 storage write failed");
    (outer as Error & { cause?: unknown }).cause = inner;
    const c = classifyPhaseLoopError(outer);
    expect(c.class).toBe("route");
    expect(c.matchedMarker).toBe("route_class_name=ForbiddenStateError");
  });
});

describe("classifyPhaseLoopError — infra default branch (everything not on route allow-list)", () => {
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
