import { describe, it, expect } from "vitest";
import {
  INTERNAL_TERMINAL_STATES,
  PUBLICATION_STATES,
  PUBLICATION_TRUST_COPY,
  INTEGRITY_FORMULA_VERSION,
  INTEGRITY_FORMULA_WEIGHTS,
  AUDIT_TRACE_ENTRY_VERSION,
  HARDLOCK_CATEGORIES,
  SYSTEM_VERSION,
  INTERNAL_TERMINAL_STATE_LEAK_PATTERNS,
  isInternalTerminalState,
  isHardlockCategory,
  translateToPublic,
  computeIntegrityScore,
  validateRunStateConsistency,
  buildAuditTraceEntry,
  terminalStateFromFinalStatus,
  allowedPublicationStatesForOutputStatus,
  synthesizeHardlockJustification,
  type InternalTerminalState,
} from "../../shared/governance-contract";
import {
  isDeliverableForRouteFamily,
  type RouteFamilyId,
} from "../../server/lib/runtime/route-families";
import {
  ADES_DIAGNOSTIC_LEAK_PATTERNS,
  checkAdesDiagnosticLeak,
  runRouteFamilyAwareDeliveryGate,
  tagArtifact,
} from "../../server/lib/runtime/ades-containment";

describe("Governance contract — canonical types (Task #887)", () => {
  it("INTERNAL_TERMINAL_STATES is the locked set of four", () => {
    expect([...INTERNAL_TERMINAL_STATES].sort()).toEqual([
      "DEGRADED_DECISION",
      "FAILED",
      "HARDLOCK",
      "VALID_DECISION",
    ]);
  });

  it("isInternalTerminalState narrows correctly", () => {
    expect(isInternalTerminalState("VALID_DECISION")).toBe(true);
    expect(isInternalTerminalState("FAILED")).toBe(true);
    expect(isInternalTerminalState("certified")).toBe(false);
    expect(isInternalTerminalState(null)).toBe(false);
    expect(isInternalTerminalState(undefined)).toBe(false);
    expect(isInternalTerminalState(42)).toBe(false);
  });

  it("HARDLOCK_CATEGORIES is non-empty and isHardlockCategory matches", () => {
    expect(HARDLOCK_CATEGORIES.length).toBeGreaterThan(0);
    for (const c of HARDLOCK_CATEGORIES) {
      expect(isHardlockCategory(c)).toBe(true);
    }
    expect(isHardlockCategory("not_a_real_category")).toBe(false);
  });
});

describe("Governance contract — translation layer (dual-state mapping)", () => {
  it("maps every internal state to exactly one public state", () => {
    const seen = new Set<string>();
    for (const internal of INTERNAL_TERMINAL_STATES) {
      const verdict = translateToPublic(internal);
      expect(PUBLICATION_STATES).toContain(verdict.publicationState);
      seen.add(internal);
    }
    expect(seen.size).toBe(INTERNAL_TERMINAL_STATES.length);
  });

  it("VALID_DECISION → certified", () => {
    const v = translateToPublic("VALID_DECISION");
    expect(v.publicationState).toBe("certified");
    expect(v.certified).toBe(true);
    expect(v.advisory).toBe(false);
    expect(v.withheld).toBe(false);
    expect(v.badge).toBe(PUBLICATION_TRUST_COPY.certified.badge);
  });

  it("DEGRADED_DECISION → advisory", () => {
    const v = translateToPublic("DEGRADED_DECISION");
    expect(v.publicationState).toBe("advisory");
    expect(v.advisory).toBe(true);
    expect(v.line).toBe(PUBLICATION_TRUST_COPY.advisory.line);
  });

  it("FAILED and HARDLOCK both → withheld with the same locked copy", () => {
    const failed = translateToPublic("FAILED");
    const hardlock = translateToPublic("HARDLOCK");
    expect(failed.publicationState).toBe("withheld");
    expect(hardlock.publicationState).toBe("withheld");
    expect(failed.line).toBe(PUBLICATION_TRUST_COPY.withheld.line);
    expect(hardlock.line).toBe(PUBLICATION_TRUST_COPY.withheld.line);
  });

  it("translateToPublic copy never contains any internal terminal state strings", () => {
    for (const internal of INTERNAL_TERMINAL_STATES) {
      const v = translateToPublic(internal);
      const all = `${v.badge} ${v.line}`;
      for (const s of INTERNAL_TERMINAL_STATES) {
        expect(all).not.toContain(s);
      }
    }
  });

  it("rejects unknown internal states with a clear error", () => {
    expect(() => translateToPublic("BOGUS" as InternalTerminalState)).toThrow(/governance-contract/);
  });
});

describe("Governance contract — integrity formula", () => {
  it("weights sum to 1.0 (locked)", () => {
    const w = INTEGRITY_FORMULA_WEIGHTS;
    expect(w.phaseCompletionRatio + w.contradictionResolutionScore + w.evidenceSupportScore).toBeCloseTo(1.0, 10);
  });

  it("locked weights are exactly 0.4 / 0.3 / 0.3", () => {
    expect(INTEGRITY_FORMULA_WEIGHTS.phaseCompletionRatio).toBe(0.4);
    expect(INTEGRITY_FORMULA_WEIGHTS.contradictionResolutionScore).toBe(0.3);
    expect(INTEGRITY_FORMULA_WEIGHTS.evidenceSupportScore).toBe(0.3);
  });

  it("returns 100 when all components are 1.0", () => {
    const r = computeIntegrityScore({
      phaseCompletionRatio: 1.0,
      contradictionResolutionScore: 1.0,
      evidenceSupportScore: 1.0,
    });
    expect(r.score).toBe(100);
    expect(r.formulaVersion).toBe(INTEGRITY_FORMULA_VERSION);
  });

  it("returns 0 when all components are 0.0", () => {
    const r = computeIntegrityScore({
      phaseCompletionRatio: 0,
      contradictionResolutionScore: 0,
      evidenceSupportScore: 0,
    });
    expect(r.score).toBe(0);
  });

  it("computes the documented formula 0.4*p + 0.3*c + 0.3*e", () => {
    const r = computeIntegrityScore({
      phaseCompletionRatio: 1.0,
      contradictionResolutionScore: 0.5,
      evidenceSupportScore: 0.0,
    });
    // 0.4 + 0.15 + 0 = 0.55 → 55
    expect(r.score).toBe(55);
    expect(r.rawScore).toBeCloseTo(0.55, 10);
  });

  it("clamps out-of-range inputs into [0, 1]", () => {
    const r = computeIntegrityScore({
      phaseCompletionRatio: 5.0,
      contradictionResolutionScore: -1.0,
      evidenceSupportScore: NaN,
    });
    expect(r.components.phaseCompletionRatio.input).toBe(1);
    expect(r.components.contradictionResolutionScore.input).toBe(0);
    expect(r.components.evidenceSupportScore.input).toBe(0);
    expect(r.score).toBe(40);
  });

  it("is deterministic — same inputs produce identical output", () => {
    const inputs = { phaseCompletionRatio: 0.7, contradictionResolutionScore: 0.6, evidenceSupportScore: 0.9 };
    const a = computeIntegrityScore(inputs);
    const b = computeIntegrityScore(inputs);
    expect(a).toEqual(b);
  });
});

describe("Governance contract — run-state consistency validator", () => {
  it("accepts a fully-consistent VALID_DECISION tuple", () => {
    const r = validateRunStateConsistency({
      internalTerminalState: "VALID_DECISION",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
      publicationState: "certified",
    });
    expect(r.valid).toBe(true);
    expect(r.violations).toEqual([]);
  });

  it("accepts a fully-consistent DEGRADED_DECISION tuple", () => {
    const r = validateRunStateConsistency({
      internalTerminalState: "DEGRADED_DECISION",
      status: "completed_with_errors",
      finalStatus: "degraded",
      outputStatus: "degraded",
      publicationState: "advisory",
    });
    expect(r.valid).toBe(true);
  });

  it("rejects internal=VALID_DECISION but public=withheld (the RUN-10266 bug)", () => {
    const r = validateRunStateConsistency({
      internalTerminalState: "VALID_DECISION",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
      publicationState: "withheld",
    });
    expect(r.valid).toBe(false);
    expect(r.violations.join(" ")).toMatch(/translates to publicationState='certified'/);
  });

  it("rejects internal=HARDLOCK but finalStatus=certified", () => {
    const r = validateRunStateConsistency({
      internalTerminalState: "HARDLOCK",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
      publicationState: "withheld",
    });
    expect(r.valid).toBe(false);
    expect(r.violations.join(" ")).toMatch(/requires finalStatus in \[hardlocked\]/);
  });

  it("rejects an unknown internalTerminalState", () => {
    const r = validateRunStateConsistency({
      internalTerminalState: "BOGUS" as InternalTerminalState,
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
      publicationState: "certified",
    });
    expect(r.valid).toBe(false);
    expect(r.violations[0]).toMatch(/not in the canonical set/);
  });

  it("rejects resolver-forced-withhold: internal=DEGRADED but outputStatus='withheld'", () => {
    // The resolver-forced-withhold bug class: the system internally produced
    // a degraded decision (advisory) but the resolver chose to withhold the
    // rendering. Without rule-4 enforcement, this would persist as
    // {terminalState=DEGRADED_DECISION, publicationState=advisory} while the
    // user actually sees a withheld message. The validator must reject it.
    const r = validateRunStateConsistency({
      internalTerminalState: "DEGRADED_DECISION",
      status: "completed_with_errors",
      finalStatus: "degraded",
      outputStatus: "withheld",
      publicationState: "advisory",
    });
    expect(r.valid).toBe(false);
    expect(r.violations.join(" ")).toMatch(/outputStatus='withheld' is only allowed for publicationState in \[withheld\]/);
  });

  it("rejects internal=VALID but outputStatus='withheld'", () => {
    const r = validateRunStateConsistency({
      internalTerminalState: "VALID_DECISION",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "withheld",
      publicationState: "certified",
    });
    expect(r.valid).toBe(false);
    expect(r.violations.join(" ")).toMatch(/outputStatus='withheld'/);
  });

  // ─── Task #1025 — matrix-derived outputStatus → publicationState set ───
  // The previous validator enforced `delivered → certified` as a single-value
  // projection. The canonical state-machine matrix legitimately allows
  // (completed_with_errors, degraded, delivered) — the ADVISORY_TRUST_DEGRADED
  // write where the run produced a body but did not certify. The new
  // validator derives the SET of allowed publicationStates per outputStatus
  // from the canonical matrix, so `delivered` admits {certified, advisory}.

  it("Task #1025: accepts the trust-degraded advisory delivered tuple", () => {
    // The exact tuple atomicFinalizeSession writes for ADVISORY_TRUST_DEGRADED.
    const r = validateRunStateConsistency({
      internalTerminalState: "DEGRADED_DECISION",
      status: "completed_with_errors",
      finalStatus: "degraded",
      outputStatus: "delivered",
      publicationState: "advisory",
    });
    expect(r.valid).toBe(true);
    expect(r.violations).toEqual([]);
  });

  it("Task #1025: accepts the certified+delivered tuple (clean run)", () => {
    const r = validateRunStateConsistency({
      internalTerminalState: "VALID_DECISION",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
      publicationState: "certified",
    });
    expect(r.valid).toBe(true);
  });

  it("Task #1025: accepts the knowledge_gap+withheld tuple", () => {
    const r = validateRunStateConsistency({
      internalTerminalState: "FAILED",
      status: "knowledge_gap",
      finalStatus: "knowledge_gap",
      outputStatus: "withheld",
      publicationState: "withheld",
    });
    expect(r.valid).toBe(true);
  });

  it("Task #1025: allowedPublicationStatesForOutputStatus('delivered') = {certified, advisory}", () => {
    const set = allowedPublicationStatesForOutputStatus("delivered");
    expect(set).not.toBeNull();
    expect(Array.from(set!).sort()).toEqual(["advisory", "certified"]);
  });

  it("Task #1025: allowedPublicationStatesForOutputStatus('withheld') = {withheld}", () => {
    const set = allowedPublicationStatesForOutputStatus("withheld");
    expect(set).not.toBeNull();
    expect(Array.from(set!)).toEqual(["withheld"]);
  });

  it("Task #1025: allowedPublicationStatesForOutputStatus('degraded') = {advisory}", () => {
    const set = allowedPublicationStatesForOutputStatus("degraded");
    expect(set).not.toBeNull();
    expect(Array.from(set!)).toEqual(["advisory"]);
  });

  it("Task #1025: lockdown — no active write-path module imports the obsolete delivered→certified projection", async () => {
    // Acceptance check from the task plan: no active write-path validation
    // may use `OUTPUT_STATUS_TO_PUBLIC.delivered = "certified"` or any
    // equivalent rule. `delivered` is an output-availability state, not a
    // certification state. This grep-style test scans the entire active
    // source tree (server/, shared/, scripts/, client/) and asserts that
    // the obsolete export names appear ONLY inside the `governance-contract`
    // file (where they survive as historical comments in the rewrite
    // preamble). Any new code that imports or invokes them will trip this
    // guard.
    const fs = await import("node:fs/promises");
    const path = await import("node:path");

    async function* walk(dir: string): AsyncGenerator<string> {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name === "node_modules" || e.name.startsWith(".")) continue;
          yield* walk(full);
        } else if (e.isFile() && /\.(ts|tsx|js|mjs|cjs)$/.test(e.name)) {
          yield full;
        }
      }
    }

    const roots = ["server", "shared", "scripts", "client"];
    const offenders: { file: string; line: number; text: string }[] = [];
    const obsoletePatterns = [
      /\bOUTPUT_STATUS_TO_PUBLIC\b/,
      /\bpublicationStateFromOutputStatus\b/,
    ];
    // The single file allowed to mention these names — and only inside its
    // explanatory comment block describing what was removed.
    const allowedFile = path.normalize("shared/governance-contract.ts");

    for (const root of roots) {
      try {
        await fs.access(root);
      } catch {
        continue;
      }
      for await (const file of walk(root)) {
        const rel = path.relative(".", file);
        const content = await fs.readFile(file, "utf8");
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (!obsoletePatterns.some(p => p.test(line))) continue;
          // Allow occurrence inside the historical-comment block of the
          // governance-contract module itself. Anywhere else is an offender.
          if (rel === allowedFile) {
            const trimmed = line.trim();
            if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
              continue;
            }
          }
          offenders.push({ file: rel, line: i + 1, text: line.trim() });
        }
      }
    }

    expect(
      offenders,
      `Active write-path code references the obsolete delivered→certified projection:\n${offenders
        .map(o => `  ${o.file}:${o.line}  ${o.text}`)
        .join("\n")}`,
    ).toEqual([]);
  });

  it("Task #1025: every canonical finalStatus has a FINAL_STATUS_TO_PUBLIC mapping (drift guard)", async () => {
    // Invariant: the matrix-derived OUTPUT_STATUS_TO_ALLOWED_PUBLIC silently
    // skips any combo whose finalStatus has no FINAL_STATUS_TO_PUBLIC entry
    // (`if (!pub) continue` in governance-contract.ts). That `continue` is a
    // safety hatch, but it would mask a future canonical addition to the
    // matrix that introduced an unmapped finalStatus. This test catches that
    // drift by asserting every canonical finalStatus IS represented in the
    // derived set for at least one of its outputStatuses.
    const { CANONICAL_TERMINAL_COMBINATIONS } = await import("../../shared/session-state-machine");
    for (const combo of CANONICAL_TERMINAL_COMBINATIONS) {
      for (const os of combo.outputStatuses) {
        const set = allowedPublicationStatesForOutputStatus(os);
        expect(set, `outputStatus '${os}' (from finalStatus='${combo.finalStatus}') should appear in OUTPUT_STATUS_TO_ALLOWED_PUBLIC`).not.toBeNull();
        expect(set!.size, `outputStatus '${os}' should map to a non-empty publicationState set`).toBeGreaterThan(0);
      }
    }
  });

  it("Task #1025: allowedPublicationStatesForOutputStatus is matrix-derived (no hardcoded delivered→certified-only rule)", () => {
    // Lockdown: the obsolete projection `delivered → certified` (single value)
    // must NOT come back. The set MUST contain advisory as well, because the
    // canonical matrix allows (completed_with_errors, degraded, delivered).
    // This test prevents silent regression to the pre-#1025 behavior.
    const set = allowedPublicationStatesForOutputStatus("delivered");
    expect(set?.has("advisory")).toBe(true);
    expect(set?.has("certified")).toBe(true);
    expect(set?.size).toBe(2);
  });

  it("strict mode rejects missing publicationState when internalTerminalState is set", () => {
    const r = validateRunStateConsistency(
      {
        internalTerminalState: "VALID_DECISION",
        status: "completed",
        finalStatus: "certified",
        outputStatus: "delivered",
        publicationState: null,
      },
      { strict: true },
    );
    expect(r.valid).toBe(false);
    expect(r.violations.join(" ")).toMatch(/strict mode: publicationState is required/);
  });

  it("non-strict mode tolerates missing publicationState (back-compat)", () => {
    const r = validateRunStateConsistency({
      internalTerminalState: "VALID_DECISION",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
      publicationState: null,
    });
    expect(r.valid).toBe(true);
  });

  it("delegates to the canonical combination matrix when status tuple is set", () => {
    // status='completed' requires finalStatus='certified', not 'degraded'
    const r = validateRunStateConsistency({
      internalTerminalState: "DEGRADED_DECISION",
      status: "completed",
      finalStatus: "degraded",
      outputStatus: "degraded",
      publicationState: "advisory",
    });
    expect(r.valid).toBe(false);
    expect(r.violations.join(" ")).toMatch(/canonical combination invalid/);
  });
});

describe("Governance contract — audit trace entries", () => {
  it("buildAuditTraceEntry stamps version, ts, seq, kind", () => {
    const e = buildAuditTraceEntry(0, "phase_start", "execution-governor", { phaseId: "p1" });
    expect(e.seq).toBe(0);
    expect(e.kind).toBe("phase_start");
    expect(e.subsystem).toBe("execution-governor");
    expect(e.payload).toEqual({ phaseId: "p1" });
    expect(e.v).toBe(AUDIT_TRACE_ENTRY_VERSION);
    expect(typeof e.ts).toBe("string");
    expect(() => new Date(e.ts).toISOString()).not.toThrow();
  });

  it("entries are JSON-serializable", () => {
    const e = buildAuditTraceEntry(7, "publication_state_decided", "finalization-gate", {
      decided: "advisory",
    });
    expect(() => JSON.parse(JSON.stringify(e))).not.toThrow();
  });
});

describe("Governance contract — system version locking", () => {
  it("SYSTEM_VERSION exposes all locked subsystem versions", () => {
    expect(SYSTEM_VERSION.governanceContract).toBeDefined();
    expect(SYSTEM_VERSION.integrityFormula).toBe(INTEGRITY_FORMULA_VERSION);
    expect(SYSTEM_VERSION.auditTraceEntry).toBe(AUDIT_TRACE_ENTRY_VERSION);
  });
});

describe("Governance contract — output-boundary patterns", () => {
  it("INTERNAL_TERMINAL_STATE_LEAK_PATTERNS only includes underscored identifiers", () => {
    // FAILED and HARDLOCK are common English words and intentionally excluded
    // from regex-based scanning to avoid false positives on user content.
    const expected = INTERNAL_TERMINAL_STATES.filter((s) => s.includes("_"));
    expect(INTERNAL_TERMINAL_STATE_LEAK_PATTERNS.length).toBe(expected.length);
    expect(expected).toContain("VALID_DECISION");
    expect(expected).toContain("DEGRADED_DECISION");
  });

  it("ADES_DIAGNOSTIC_LEAK_PATTERNS now also flags VALID_DECISION / DEGRADED_DECISION leaks", () => {
    const sample = "The system reports VALID_DECISION on this run.";
    const r = checkAdesDiagnosticLeak(sample);
    expect(r.hasLeak).toBe(true);
    expect(r.leakedPatterns.some(p => p.includes("VALID_DECISION"))).toBe(true);
  });

  it("does NOT false-positive on the bare words FAILED / HARDLOCK in user content", () => {
    expect(checkAdesDiagnosticLeak("My deployment FAILED last night.").hasLeak).toBe(false);
    expect(checkAdesDiagnosticLeak("Use a HARDLOCK on the front door.").hasLeak).toBe(false);
  });

  it("Clean public-facing copy passes the leak scanner", () => {
    const v = translateToPublic("HARDLOCK");
    const r = checkAdesDiagnosticLeak(`${v.badge} ${v.line}`);
    expect(r.hasLeak).toBe(false);
  });

  it("ADES leak scanner still flags the original ADES enforcement strings", () => {
    expect(checkAdesDiagnosticLeak("ades_blocking_withhold_required").hasLeak).toBe(true);
    expect(checkAdesDiagnosticLeak("[ADES] state").hasLeak).toBe(true);
  });
});

describe("Governance contract — route-family-aware delivery gate", () => {
  const families: RouteFamilyId[] = [
    "symbolic_creative_platform",
    "decision_ethics_tradeoff",
    "diagnostic_software_architecture",
    "research_analysis_evidence",
    "personal_advisory_reflection",
  ];

  it("user_final_answer is deliverable in every route family", () => {
    for (const f of families) {
      expect(isDeliverableForRouteFamily("user_final_answer", f)).toBe(true);
    }
  });

  it("withhold_message is deliverable in every route family", () => {
    for (const f of families) {
      expect(isDeliverableForRouteFamily("withhold_message", f)).toBe(true);
    }
  });

  it("user_partial_answer is deliverable for ethics (embed_uncertainty)", () => {
    expect(isDeliverableForRouteFamily("user_partial_answer", "decision_ethics_tradeoff")).toBe(true);
  });

  it("user_partial_answer is deliverable for diagnostic / research / advisory (conditional)", () => {
    expect(isDeliverableForRouteFamily("user_partial_answer", "diagnostic_software_architecture")).toBe(true);
    expect(isDeliverableForRouteFamily("user_partial_answer", "research_analysis_evidence")).toBe(true);
    expect(isDeliverableForRouteFamily("user_partial_answer", "personal_advisory_reflection")).toBe(true);
  });

  it("user_partial_answer is NOT deliverable on the open creative family (must withhold instead)", () => {
    // Symbolic/creative routes use fallbackPolicy='open' for their primary
    // output but must NOT emit a governance partial-answer fallback — a
    // degraded creative result must withhold to avoid misleading rendering.
    expect(isDeliverableForRouteFamily("user_partial_answer", "symbolic_creative_platform")).toBe(false);
  });

  it("translateToPublic and computeIntegrityScore are deterministic across repeated calls (replay property)", () => {
    // Determinism property: for any fixed inputs, the contract surface must
    // produce byte-identical outputs across N calls. This is the patent
    // claim of "deterministic governance translation" — any drift would
    // mean the public verdict depends on hidden state.
    const fixedInputs = {
      phaseCompletionRatio: 7 / 9,
      contradictionResolutionScore: 0.85,
      evidenceSupportScore: 0.7,
    };
    const baseScore = computeIntegrityScore(fixedInputs);
    const baseTranslation = translateToPublic("VALID_DECISION");
    // Sanity: the formula is non-trivial under the locked weights
    // (0.4/0.3/0.3) — score must be >0 and <100.
    expect(baseScore.score).toBeGreaterThan(0);
    expect(baseScore.score).toBeLessThan(100);
    for (let i = 0; i < 50; i++) {
      const score = computeIntegrityScore(fixedInputs);
      expect(score).toEqual(baseScore);
      const t = translateToPublic("VALID_DECISION");
      expect(t).toEqual(baseTranslation);
    }
    // Cross-state determinism: each terminal state has a single fixed translation.
    for (const ts of INTERNAL_TERMINAL_STATES) {
      const a = translateToPublic(ts);
      const b = translateToPublic(ts);
      expect(a).toEqual(b);
    }
  });

  it("non-deliverable artifact classes never pass the route-family gate", () => {
    for (const cls of ["audit_note", "internal_enforcement_diagnostic", "phase_intermediate", "quality_gate_note", "system_error_template"] as const) {
      for (const f of families) {
        expect(isDeliverableForRouteFamily(cls, f)).toBe(false);
      }
    }
  });

  it("runRouteFamilyAwareDeliveryGate accepts a clean user_partial_answer for ethics", () => {
    const a = tagArtifact(
      "Considering the available evidence, a tentative recommendation is X with the following caveats…",
      "user_partial_answer",
      "validated_public_decision_output",
    );
    const r = runRouteFamilyAwareDeliveryGate([a], "decision_ethics_tradeoff");
    expect(r.approved).toBe(true);
    expect(r.selectedArtifact?.artifactClass).toBe("user_partial_answer");
  });

  it("runRouteFamilyAwareDeliveryGate rejects ADES-leaking content even if class permits", () => {
    const a = tagArtifact(
      "Result: VALID_DECISION reached after ades_ok scan",
      "user_partial_answer",
      "validated_public_decision_output",
    );
    const r = runRouteFamilyAwareDeliveryGate([a], "decision_ethics_tradeoff");
    expect(r.approved).toBe(false);
    expect(r.overwritePrevented).toBe(true);
  });

  it("runRouteFamilyAwareDeliveryGate rejects audit_note in every family", () => {
    const a = tagArtifact("internal note", "audit_note", "validated_public_decision_output");
    for (const f of families) {
      const r = runRouteFamilyAwareDeliveryGate([a], f);
      expect(r.approved).toBe(false);
    }
  });
});

// ─── Task #1823A Part 1 — Advisory state vocabulary formal mapping ─────────
import {
  OUTPUT_STATUS,
  PUBLICATION_STATE_TO_OUTPUT_STATUSES,
  canonicalOutputStatusesFor,
  isOutputStatusLegalForPublicationState,
} from "../../shared/session-state-machine";

describe("Part 1 — canonical publication-state → output-status mapping", () => {
  it("PUBLICATION_STATE_TO_OUTPUT_STATUSES covers all three publication states", () => {
    expect(Object.keys(PUBLICATION_STATE_TO_OUTPUT_STATUSES).sort()).toEqual([
      "advisory",
      "certified",
      "withheld",
    ]);
  });

  it("certified maps to {delivered, certified_legacy} only", () => {
    const allowed = canonicalOutputStatusesFor("certified");
    expect(allowed).toContain(OUTPUT_STATUS.DELIVERED);
    expect(allowed).toContain(OUTPUT_STATUS.CERTIFIED_LEGACY);
    expect(allowed).not.toContain(OUTPUT_STATUS.DEGRADED);
    expect(allowed).not.toContain(OUTPUT_STATUS.WITHHELD);
    expect(allowed).not.toContain(OUTPUT_STATUS.FAILED);
  });

  it("advisory maps to {delivered, degraded} — both legal per CANONICAL_TERMINAL_COMBINATIONS", () => {
    const allowed = canonicalOutputStatusesFor("advisory");
    expect(allowed).toContain(OUTPUT_STATUS.DELIVERED);
    expect(allowed).toContain(OUTPUT_STATUS.DEGRADED);
    // advisory does NOT permit delivered certified_legacy, withheld, hardlocked, or failed
    expect(allowed).not.toContain(OUTPUT_STATUS.CERTIFIED_LEGACY);
    expect(allowed).not.toContain(OUTPUT_STATUS.WITHHELD);
    expect(allowed).not.toContain(OUTPUT_STATUS.HARDLOCKED);
    expect(allowed).not.toContain(OUTPUT_STATUS.FAILED);
  });

  it("withheld maps to {withheld, hardlocked, failed} — the three non-delivery terminal states", () => {
    const allowed = canonicalOutputStatusesFor("withheld");
    expect(allowed).toContain(OUTPUT_STATUS.WITHHELD);
    expect(allowed).toContain(OUTPUT_STATUS.HARDLOCKED);
    expect(allowed).toContain(OUTPUT_STATUS.FAILED);
    // withheld does NOT permit any delivered/degraded form
    expect(allowed).not.toContain(OUTPUT_STATUS.DELIVERED);
    expect(allowed).not.toContain(OUTPUT_STATUS.DEGRADED);
    expect(allowed).not.toContain(OUTPUT_STATUS.CERTIFIED_LEGACY);
  });

  it("isOutputStatusLegalForPublicationState returns true for all legal combinations", () => {
    expect(isOutputStatusLegalForPublicationState("certified", "delivered")).toBe(true);
    // CERTIFIED_LEGACY maps to the string "certified" (backward-compat), not "certified_legacy"
    expect(isOutputStatusLegalForPublicationState("certified", OUTPUT_STATUS.CERTIFIED_LEGACY)).toBe(true);
    expect(isOutputStatusLegalForPublicationState("advisory", "delivered")).toBe(true);
    expect(isOutputStatusLegalForPublicationState("advisory", "degraded")).toBe(true);
    expect(isOutputStatusLegalForPublicationState("withheld", "withheld")).toBe(true);
    expect(isOutputStatusLegalForPublicationState("withheld", "hardlocked")).toBe(true);
    expect(isOutputStatusLegalForPublicationState("withheld", "failed")).toBe(true);
  });

  it("isOutputStatusLegalForPublicationState rejects all cross-state violations", () => {
    // certified cannot be degraded, withheld, hardlocked, failed
    expect(isOutputStatusLegalForPublicationState("certified", "degraded")).toBe(false);
    expect(isOutputStatusLegalForPublicationState("certified", "withheld")).toBe(false);
    expect(isOutputStatusLegalForPublicationState("certified", "hardlocked")).toBe(false);
    expect(isOutputStatusLegalForPublicationState("certified", "failed")).toBe(false);
    // advisory cannot be certified (legacy), withheld, hardlocked, failed
    expect(isOutputStatusLegalForPublicationState("advisory", OUTPUT_STATUS.CERTIFIED_LEGACY)).toBe(false);
    expect(isOutputStatusLegalForPublicationState("advisory", "withheld")).toBe(false);
    expect(isOutputStatusLegalForPublicationState("advisory", "hardlocked")).toBe(false);
    expect(isOutputStatusLegalForPublicationState("advisory", "failed")).toBe(false);
    // withheld cannot be delivered, degraded, or certified (legacy)
    expect(isOutputStatusLegalForPublicationState("withheld", "delivered")).toBe(false);
    expect(isOutputStatusLegalForPublicationState("withheld", "degraded")).toBe(false);
    expect(isOutputStatusLegalForPublicationState("withheld", OUTPUT_STATUS.CERTIFIED_LEGACY)).toBe(false);
  });

  it("the internal 'advisory' outputStatus value is NOT present in any canonical mapping", () => {
    // The internal CanonicalPublicationOutcome.outputStatus="advisory" used in
    // canonical-publication-decision.ts is a private interim signal — it must
    // NEVER appear as a DB column value. This test asserts it is absent from
    // all three canonical publication state mappings.
    const allAllowed = [
      ...canonicalOutputStatusesFor("certified"),
      ...canonicalOutputStatusesFor("advisory"),
      ...canonicalOutputStatusesFor("withheld"),
    ];
    expect(allAllowed).not.toContain("advisory" as never);
  });

  it("every entry in PUBLICATION_STATE_TO_OUTPUT_STATUSES is a non-empty array", () => {
    for (const [state, statuses] of Object.entries(PUBLICATION_STATE_TO_OUTPUT_STATUSES)) {
      expect(Array.isArray(statuses)).toBe(true);
      expect((statuses as string[]).length).toBeGreaterThan(0);
      // No empty strings or null values
      for (const s of statuses as string[]) {
        expect(typeof s).toBe("string");
        expect(s.length).toBeGreaterThan(0);
      }
    }
  });
});
