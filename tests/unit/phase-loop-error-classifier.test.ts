/**
 * Tests for the Task #1226 two-class phase-loop safety net.
 *
 * The classifier draws the route/infra line. These tests pin the
 * conservative bias (everything ambiguous → "route") and confirm the
 * narrow infra allow-list fires only on real infra markers.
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

describe("classifyPhaseLoopError — route exception branch", () => {
  it("classifies a generic Error as 'route' (default no-marker case)", () => {
    const c = classifyPhaseLoopError(new Error("synth produced empty body"));
    expect(c.class).toBe("route");
    expect(c.matchedMarker).toBe("default_no_infra_marker_matched");
    expect(c.errorClassName).toBe("Error");
  });

  it("classifies a TypeError null-deref as 'route' (synth shape failure)", () => {
    const c = classifyPhaseLoopError(
      new TypeError("Cannot read properties of null (reading 'finalAnswer')"),
    );
    expect(c.class).toBe("route");
  });

  it("classifies a custom phase-handler error as 'route'", () => {
    class PhaseValidationError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "PhaseValidationError";
      }
    }
    const c = classifyPhaseLoopError(
      new PhaseValidationError("ethics_phase_5: missing uncertainty decomposition"),
    );
    expect(c.class).toBe("route");
    expect(c.errorClassName).toBe("PhaseValidationError");
  });

  it("classifies a non-Error throw (string) as 'route'", () => {
    const c = classifyPhaseLoopError("synth_call_returned_unparseable_json");
    expect(c.class).toBe("route");
  });
});

describe("classifyPhaseLoopError — infra branch (allow-list only)", () => {
  it("classifies a DatabaseError class name as 'infra'", () => {
    class DatabaseError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "DatabaseError";
      }
    }
    const c = classifyPhaseLoopError(new DatabaseError("relation does not exist"));
    expect(c.class).toBe("infra");
    expect(c.matchedMarker).toBe("infra_class_name=DatabaseError");
  });

  it("classifies an ECONNREFUSED message as 'infra'", () => {
    const c = classifyPhaseLoopError(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
    expect(c.class).toBe("infra");
    expect(c.matchedMarker).toBe("infra_message_pattern=\\bECONNREFUSED\\b");
  });

  it("classifies an ENOMEM message as 'infra'", () => {
    const c = classifyPhaseLoopError(new Error("spawn ENOMEM in worker"));
    expect(c.class).toBe("infra");
  });

  it("classifies 'heap out of memory' as 'infra'", () => {
    const c = classifyPhaseLoopError(
      new Error("FATAL ERROR: CALL_AND_RETRY_LAST Allocation failed - JavaScript heap out of memory"),
    );
    expect(c.class).toBe("infra");
  });

  it("classifies a wrapped DB driver error via the cause chain", () => {
    class DrizzleQueryError extends Error {
      constructor(msg: string) {
        super(msg);
        this.name = "DrizzleQueryError";
      }
    }
    const inner = new DrizzleQueryError("connection terminated unexpectedly");
    const outer = new Error("phase 4 storage write failed");
    (outer as Error & { cause?: unknown }).cause = inner;
    const c = classifyPhaseLoopError(outer);
    expect(c.class).toBe("infra");
    expect(c.matchedMarker).toBe("infra_class_name=DrizzleQueryError");
  });

  it("respects an explicit infraFailureClass tag (caller pre-classified)", () => {
    const e = new Error("integration timeout");
    (e as Error & { infraFailureClass?: string }).infraFailureClass = "OPENAI_OUTAGE";
    const c = classifyPhaseLoopError(e);
    expect(c.class).toBe("infra");
    expect(c.matchedMarker).toBe("explicit_infraFailureClass=OPENAI_OUTAGE");
  });

  it("classifies a 'maximum call stack size exceeded' RangeError as 'infra'", () => {
    const c = classifyPhaseLoopError(
      new RangeError("Maximum call stack size exceeded"),
    );
    expect(c.class).toBe("infra");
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
    const wrapper = new EnrichedInfraFailure(c, original, "phase_loop[session=42,phase=ethics_phase_5]");
    expect(wrapper.name).toBe("EnrichedInfraFailure");
    expect(wrapper.infraFailureClass).toBe("infra_class_name=DatabaseError");
    expect(wrapper.originalErrorClassName).toBe("DatabaseError");
    expect(wrapper.originalStack).toBe(original.stack ?? null);
    expect((wrapper as Error & { cause?: unknown }).cause).toBe(original);
    // The classifier should still be able to walk the wrapped error
    // and re-recognize the inner DatabaseError.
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
