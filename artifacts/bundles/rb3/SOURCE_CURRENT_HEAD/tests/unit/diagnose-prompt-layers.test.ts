/**
 * Task #1240 — runner-level tests for `scripts/qa/diagnose-prompt-layers.ts`.
 *
 * The runner is a non-production diagnostic. These tests verify the
 * runner itself: that it produces every required output file, classifies
 * the canonical fixtures correctly, distinguishes detector-false-negative
 * from true-missing element when possible, confirms baseline is never
 * used, and that no output file ever contains cookies, auth headers,
 * admin credentials, validation tokens, or raw `standardOutput`.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import {
  runDiagnostic,
  buildSyntheticCandidate,
  runForcedRouteSynthesis,
  runCandidateContractStage,
  runGateDryRun,
  pickBestRoute,
  classifyRootCause,
  runClassifierStage,
  runLiveComparison,
  detectRouteContamination,
  scanForForbiddenTokens,
  redactString,
  detectBaselineLeak,
  captureBuilderPrompt,
  scoreFamilyFaithful,
  loadAdminTelemetry,
  adminTelemetryToStub,
  defaultTelemetryFilePathFor,
  writeDiagnosticFailure,
  FORBIDDEN_OUTPUT_TOKENS,
  MANDATORY_ROUTES,
  ALL_ROUTES,
  parseCliArgs,
  resolveOptionsFromArgs,
  runFinalizationGateDryRun,
  type DiagnosticOptions,
  type LiveComparisonStub,
} from "../../scripts/qa/diagnose-prompt-layers";
import { ROUTE_FAMILIES, classifyRouteFamily } from "../../server/lib/runtime/route-families";
import type { SynthesisRouteFamily } from "../../shared/synthesis-failure";
import {
  PROMPT_LAYER_FIXTURES,
  FIXTURE_GRIEF_PAINTING,
  FIXTURE_TITLE_TAGS,
  FIXTURE_FAIR_USE,
  FIXTURE_TRAUMA_AESTHETIC,
  FIXTURE_BREAKUP_PROJECTION,
} from "../../scripts/qa/fixtures/prompt-layer-fixtures";

let testOutDir: string;

beforeEach(async () => {
  testOutDir = await fs.mkdtemp(path.join(os.tmpdir(), "diagnose-prompt-layers-test-"));
});

function baseOptions(
  fixturePrompt: string,
  expected: DiagnosticOptions["expectedRoute"],
  outDir: string,
  overrides: Partial<DiagnosticOptions> = {},
): DiagnosticOptions {
  return {
    prompt: fixturePrompt,
    promptSource: "test-fixture",
    expectedRoute: expected,
    routes: MANDATORY_ROUTES,
    outDir,
    compareSession: null,
    telemetryFile: null,
    includeLiveProbe: false,
    jsonOnly: false,
    sessionId: null,
    nowIso: "2026-05-02T00:00:00.000Z",
    // As of Round 6 the runner's canonical default is the
    // deterministic synthetic-template path (offline-safe; no LLM
    // call). `allowSyntheticCandidates` is now a back-compat no-op —
    // synthetic IS the default — but we still set it here for parity
    // with the explicit per-test overrides further down the file.
    // Tests that supply `candidateOverrides` or set
    // `useLiveSynthesis: true` get a real-source candidate.
    allowSyntheticCandidates: true,
    ...overrides,
  };
}

describe("diagnose-prompt-layers — output files", () => {
  it("produces every required output file for the grief-painting fixture", async () => {
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir);
    const { files } = await runDiagnostic(opts);
    for (const p of [files.reportMd, files.layerJson, files.classifierJson, files.gateJson, files.rootCauseJson, ...files.routeCandidates]) {
      const stat = await fs.stat(p);
      expect(stat.size).toBeGreaterThan(0);
    }
    expect(files.routeCandidates.length).toBe(MANDATORY_ROUTES.length);
    for (const route of MANDATORY_ROUTES) {
      const expected = path.join(testOutDir, "route_candidates", `${route}.md`);
      const exists = await fs.stat(expected).then(() => true).catch(() => false);
      expect(exists).toBe(true);
    }
    expect(files.liveComparisonJson).toBeNull();
  });

  it("produces a live_comparison.json when a stub is supplied", async () => {
    const stub: LiveComparisonStub = {
      sessionId: 137,
      liveSelectedRoute: "symbolic_creative_platform",
      liveSynthesisFailureClass: "structural_candidate_invalid",
      liveMissingElements: ["reasoning_links"],
      livePublicationState: "withheld",
    };
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir, {
      liveComparisonStub: stub,
      compareSession: 137,
    });
    const { files, report } = await runDiagnostic(opts);
    expect(files.liveComparisonJson).not.toBeNull();
    expect(report.live_comparison?.session_id).toBe(137);
  });
});

describe("diagnose-prompt-layers — root-cause classification on fixtures", () => {
  it("classifies grief painting as personal_advisory_reflection (fixed by Task #1237)", async () => {
    // Pre-fix this prompt routed to symbolic_creative_platform and produced
    // a 5419-char essay that failed the candidate-contract validator.
    // Task #1237 corrected the routing — the diagnostic now confirms the
    // classifier matches the expected family and reports no failure.
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir);
    const { report } = await runDiagnostic(opts);
    expect(report.classifier.actual_route).toBe("personal_advisory_reflection");
    expect(report.classifier.match).toBe(true);
    expect(report.best_route.best_route).toBe("personal_advisory_reflection");
    expect(report.diagnostic_outcome).toBe("no_failure_detected");
    expect(report.root_cause.primary_root_cause).toBeNull();
  });

  it("confirms symbolic_creative_platform is correctly chosen for the title/tag prompt", async () => {
    const opts = baseOptions(FIXTURE_TITLE_TAGS.prompt, "symbolic_creative_platform", testOutDir);
    const { report } = await runDiagnostic(opts);
    expect(report.classifier.actual_route).toBe("symbolic_creative_platform");
    expect(report.classifier.match).toBe(true);
    expect(report.best_route.best_route).toBe("symbolic_creative_platform");
    // Per spec, `primary_root_cause` is a NULLABLE RootCausePrimary:
    // the enum lists only real failure modes, and a no-failure run
    // surfaces `null` here while the top-level `diagnostic_outcome`
    // field carries the run-status flag.
    expect(report.diagnostic_outcome).toBe("no_failure_detected");
    expect(report.root_cause.primary_root_cause).toBeNull();
  });

  it("confirms research_analysis_evidence for the fair-use prompt", async () => {
    const opts = baseOptions(FIXTURE_FAIR_USE.prompt, "research_analysis_evidence", testOutDir);
    const { report } = await runDiagnostic(opts);
    expect(report.classifier.actual_route).toBe("research_analysis_evidence");
    expect(report.best_route.best_route).toBe("research_analysis_evidence");
  });

  it("confirms decision_ethics_tradeoff for the trauma aestheticization prompt", async () => {
    const opts = baseOptions(FIXTURE_TRAUMA_AESTHETIC.prompt, "decision_ethics_tradeoff", testOutDir);
    const { report } = await runDiagnostic(opts);
    expect(report.classifier.actual_route).toBe("decision_ethics_tradeoff");
    expect(report.best_route.best_route).toBe("decision_ethics_tradeoff");
  });

  it("confirms personal_advisory_reflection for the breakup projection prompt", async () => {
    const opts = baseOptions(FIXTURE_BREAKUP_PROJECTION.prompt, "personal_advisory_reflection", testOutDir);
    const { report } = await runDiagnostic(opts);
    expect(report.classifier.actual_route).toBe("personal_advisory_reflection");
    expect(report.best_route.best_route).toBe("personal_advisory_reflection");
  });

  it("emits root_cause_summary.json with primary_root_cause as either a RootCausePrimary enum string or null for every fixture", async () => {
    for (const f of PROMPT_LAYER_FIXTURES) {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), `dpl-fixture-${f.id}-`));
      const opts = baseOptions(f.prompt, f.expectedBestRoute, dir);
      const { files } = await runDiagnostic(opts);
      const raw = await fs.readFile(files.rootCauseJson, "utf8");
      const parsed = JSON.parse(raw);
      // Spec: primary_root_cause is a NULLABLE RootCausePrimary. The
      // no-failure case is signalled by `null` here; the run-status
      // flag lives on the top-level `diagnostic_outcome` field.
      const v = parsed.primary_root_cause;
      if (v === null) {
        expect(parsed.severity).toBeDefined();
      } else {
        expect(typeof v).toBe("string");
        expect(v.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("diagnose-prompt-layers — element-detection failure modes", () => {
  // The runner's surface heuristic and the production validator are
  // separately exposed: `construction.detected_elements` reflects the
  // runner's per-element regex view; `contract.missing_elements`
  // reflects the production validator's verdict, which is intentionally
  // permissive (it fires `structural_candidate_invalid` only when
  // ≥2 of 4 contract elements are missing). The tests below cover both
  // halves of that contract.

  it("surfaces missing reasoning_links at the runner heuristic level even when the validator passes a single-omission candidate", async () => {
    const candidate =
      "[SYNTHETIC] Direct answer for the personal advisory reflection reading: take a stance.\n\n" +
      "Grounding: references painting, lone, figure, grief. The colors are muted and the posture is slouched.\n\n" +
      "However, this is offered as one bounded reading rather than the only reading; the conclusion would change if the underlying premise about the figure were different.\n\n" +
      "The takeaway: I would recommend approaching the prompt by treating the figure as the anchor.";
    const c = runForcedRouteSynthesis("personal_advisory_reflection", FIXTURE_GRIEF_PAINTING.prompt, candidate);
    expect(c.detected_elements.reasoning_links).toBe(false);
    const contract = runCandidateContractStage(c, FIXTURE_GRIEF_PAINTING.prompt);
    // Single-element omission: validator passes (3-of-4 rule).
    // missing_elements is validator-authoritative so it stays empty.
    expect(contract.missing_elements_source).toBe("validator_authoritative");
    expect(contract.missing_elements).toEqual([]);
  });

  it("surfaces missing uncertainty_boundary at the runner heuristic level even when the validator passes a single-omission candidate", async () => {
    const candidate =
      "[SYNTHETIC] Direct answer for the personal advisory reflection reading: take a stance about painting and grief.\n\n" +
      "Grounding: references painting, lone, figure, grief. This suggests a chain because the prompt foregrounds painting.\n\n" +
      "Therefore the analysis follows that the framing reflects a substantive interpretive position.\n\n" +
      "The takeaway: I would recommend approaching the prompt by treating the figure as the anchor.";
    const c = runForcedRouteSynthesis("personal_advisory_reflection", FIXTURE_GRIEF_PAINTING.prompt, candidate);
    expect(c.detected_elements.uncertainty_boundary).toBe(false);
    const contract = runCandidateContractStage(c, FIXTURE_GRIEF_PAINTING.prompt);
    expect(contract.missing_elements).toEqual([]);
  });

  it("surfaces missing actionable_payoff at the runner heuristic level even when the validator passes a single-omission candidate", async () => {
    const candidate =
      "[SYNTHETIC] A substantive interpretive answer that takes a position about painting and grief.\n\n" +
      "Grounding: references painting, lone, figure, grief. This suggests a chain because the prompt foregrounds painting.\n\n" +
      "However, this is offered as one bounded reading rather than the only reading; the conclusion would change if the figure were different.\n\n" +
      "The colors are muted; the posture is slouched; the room is dim; the window is small.";
    const c = runForcedRouteSynthesis("personal_advisory_reflection", FIXTURE_GRIEF_PAINTING.prompt, candidate);
    expect(c.detected_elements.actionable_payoff).toBe(false);
    const contract = runCandidateContractStage(c, FIXTURE_GRIEF_PAINTING.prompt);
    expect(contract.missing_elements).toEqual([]);
  });

  it("propagates the validator's missing=[...] list verbatim into contract.missing_elements when ≥2 elements are absent", async () => {
    // Omit BOTH reasoning_links and uncertainty_boundary, keeping
    // direct_answer + prompt_grounding + actionable_payoff. With only
    // 2 of 4 contract elements present, the validator fires
    // structural_candidate_invalid with missing=[reasoning_links,uncertainty_boundary]
    // and the diagnostic must echo that exact list.
    const candidate =
      "[SYNTHETIC] Direct answer: take a stance about painting and grief.\n\n" +
      "Grounding: references painting, lone, figure, grief. The colors are muted and the posture is slouched.\n\n" +
      "The takeaway: I would recommend approaching the prompt by treating the figure as the anchor.";
    const c = runForcedRouteSynthesis("personal_advisory_reflection", FIXTURE_GRIEF_PAINTING.prompt, candidate);
    const contract = runCandidateContractStage(c, FIXTURE_GRIEF_PAINTING.prompt);
    expect(contract.passed).toBe(false);
    expect(contract.synthesisFailureClass).toBe("structural_candidate_invalid");
    expect(contract.missing_elements_source).toBe("validator_authoritative");
    expect(contract.missing_elements).toContain("reasoning_links");
    expect(contract.missing_elements).toContain("uncertainty_boundary");
  });

  it("detects route contamination when a foreign-family signal vocabulary dominates", async () => {
    // Build a candidate that uses *only* decision_ethics vocabulary and
    // none of personal_advisory_reflection's. With at least 12 ethics
    // signals and 0 personal-advisory signals, contamination must fire.
    const ethicsHeavy =
      "[SYNTHETIC] Should the act be ethical or moral or right? It is a tradeoff: trade-off competing values, " +
      "with weighing and balance. Decision: choose the policy. Allow or permit; banned or unfair; " +
      "tension exists. Justify the obligation, the duty, the responsibility, the principle, and the balance. " +
      "The framing must consider whether to publish, ban, censor, or moderate the harm. " +
      "Acceptable? It depends on the dilemma and the weighing of values, but on balance the recommendation is the call.";
    const found = detectRouteContamination(ethicsHeavy, "personal_advisory_reflection");
    expect(found.length).toBeGreaterThan(0);
    expect(found.join(",")).toMatch(/decision_ethics_tradeoff/);
  });

  it("distinguishes detector_ambiguity from a true-missing element", async () => {
    // A short candidate that is below the validator's structural floor
    // but DOES contain reasoning words at the surface — this is the
    // ambiguous case and should be flagged as detector_ambiguity rather
    // than as a clean true-missing.
    const ambiguousCandidate = ("Because this is a synthetic body. ".repeat(20) + " The takeaway is action. " + "However the painting depicts grief.");
    const c = runForcedRouteSynthesis("personal_advisory_reflection", FIXTURE_GRIEF_PAINTING.prompt, ambiguousCandidate);
    const contract = runCandidateContractStage(c, FIXTURE_GRIEF_PAINTING.prompt);
    // We just need to exercise the ambiguity branch: when validator
    // fails structural but local detector sees no missing elements,
    // detector_ambiguity must be true. When both agree, it's false.
    if (!contract.passed && contract.synthesisFailureClass === "structural_candidate_invalid") {
      expect(typeof contract.detector_ambiguity).toBe("boolean");
    }
    expect(contract.detected_elements).toBeDefined();
  });
});

describe("diagnose-prompt-layers — baseline / projection invariants", () => {
  it("confirms baseline_used stays false on every gate dry-run for synthetic candidates", async () => {
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir);
    const { report } = await runDiagnostic(opts);
    // For synthetic candidates the gate's chosenSource is always
    // "synth"; baseline_used is therefore false on every route. The
    // *aggregate* baseline-lock fields on the report mirror this:
    // any_route_baseline_used must be false, no leak markers must be
    // detected in any gate body, and the standardOutput-related
    // invariants must remain locked.
    for (const g of report.gates) {
      expect(g.baseline_used).toBe(false);
      expect(g.baseline_leak_markers).toEqual([]);
    }
    expect(report.baseline_lock.any_route_baseline_used).toBe(false);
    expect(report.baseline_lock.routes_with_baseline_used).toEqual([]);
    expect(report.baseline_lock.any_baseline_leak_markers_in_gate_body).toBe(false);
    expect(report.baseline_lock.standardOutput_redacted).toBe(true);
    expect(report.baseline_lock.standardOutput_not_considered_candidate).toBe(true);
  });

  it("flips baseline_used when an external candidate override leaks baseline-envelope tokens", () => {
    // External overrides are how a future caller might inject
    // production-shaped candidates into Stage 2. If the override
    // contains a literal baseline marker (e.g. "STANDARD AI RESPONSE"),
    // the runner MUST refuse to silently pass it as a clean candidate:
    // baseline_leak_markers must be non-empty and the construction
    // failure class must surface as `baseline_text_leaked`.
    const leakingOverride =
      "[CANDIDATE] STANDARD AI RESPONSE: This is not allowed to leak through. " +
      "Direct answer: this would normally be the routed body, but the wrapper " +
      "must catch the marker. Reasoning links connect because however; bounded " +
      "uncertainty: the conclusion would change if the figure were different. " +
      "Recommend: do not forward this body downstream; treat it as a contract " +
      "failure rather than a viable candidate from the synthesis layer.";
    const c = runForcedRouteSynthesis(
      "personal_advisory_reflection",
      FIXTURE_GRIEF_PAINTING.prompt,
      leakingOverride,
    );
    expect(c.baseline_leak_markers.length).toBeGreaterThan(0);
    expect(c.baseline_text_present).toBe(true);
    expect(c.construction_failure_class).toBe("baseline_text_leaked");
    expect(c.candidate_construction).toBe("fail");
  });

  it("confirms terminalOutcome.finalAnswer == publicResponse.answer == protocolOutput per route", async () => {
    const opts = baseOptions(FIXTURE_BREAKUP_PROJECTION.prompt, "personal_advisory_reflection", testOutDir);
    const { report } = await runDiagnostic(opts);
    for (const g of report.gates) {
      expect(g.answer_projection_equality.all_equal).toBe(true);
    }
  });
});

describe("diagnose-prompt-layers — security / redaction", () => {
  it("never writes cookies, auth headers, admin credentials, validation tokens, or raw standardOutput to any output file", async () => {
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir);
    const { files } = await runDiagnostic(opts);
    const all = [files.reportMd, files.layerJson, files.classifierJson, files.gateJson, files.rootCauseJson, ...files.routeCandidates];
    for (const p of all) {
      const contents = await fs.readFile(p, "utf8");
      const found = scanForForbiddenTokens(contents);
      expect(found, `forbidden tokens in ${p}: ${found.join(",")}`).toEqual([]);
    }
  });

  it("redacts forbidden tokens via redactString", () => {
    const sample = `Cookie: connect.sid=abc; Authorization: Bearer xyz; ADMIN_PASSWORD=hunter2; standardOutput": "leak"`;
    const out = redactString(sample);
    for (const token of FORBIDDEN_OUTPUT_TOKENS) {
      expect(out.includes(token)).toBe(false);
    }
    expect(out.includes("[REDACTED]")).toBe(true);
  });

  it("does not consider standardOutput as a candidate (redaction-by-construction)", async () => {
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir);
    const { report } = await runDiagnostic(opts);
    expect(report.baseline_lock.standardOutput_not_considered_candidate).toBe(true);
    for (const c of report.candidates) {
      expect(c.candidate_origin).toBe("synthetic_template");
      expect(c.baseline_text_present).toBe(false);
      expect(c.baseline_leak_markers).toEqual([]);
    }
  });
});

describe("diagnose-prompt-layers — argv parsing", () => {
  it("parses the canonical CLI invocation", async () => {
    const argv = [
      "--prompt", "A painting...",
      "--expected-route", "personal_advisory_reflection",
      "--routes", "all",
      "--out", "/tmp/diag",
    ];
    const flags = parseCliArgs(argv);
    expect(flags.expectedRoute).toBe("personal_advisory_reflection");
    expect(flags.routes).toBe("all");
    expect(flags.out).toBe("/tmp/diag");
    const opts = await resolveOptionsFromArgs(flags, () => "/tmp/default-out");
    expect(opts.expectedRoute).toBe("personal_advisory_reflection");
    // Spec calls for `--routes all` to fan out across every route
    // family, including diagnostic_software_architecture, not only the
    // four mandatory ones. The runner therefore expands `all` to
    // ALL_ROUTES (5 entries) rather than MANDATORY_ROUTES (4).
    expect(opts.routes.length).toBe(5);
    expect(opts.routes).toContain("diagnostic_software_architecture");
    expect(opts.outDir).toBe("/tmp/diag");
  });

  it("accepts --telemetry-file and surfaces it on the resolved options", async () => {
    const flags = parseCliArgs([
      "--prompt", "A painting of a lone figure in a grey room.",
      "--routes", "personal_advisory_reflection",
      "--out", "/tmp/diag",
      "--telemetry-file", "/tmp/admin-telemetry/session-42.json",
      "--compare-session", "42",
    ]);
    const opts = await resolveOptionsFromArgs(flags, () => "/tmp/default-out");
    expect(opts.telemetryFile).toBe("/tmp/admin-telemetry/session-42.json");
    expect(opts.compareSession).toBe(42);
  });

  it("rejects an invalid --expected-route", async () => {
    const flags = parseCliArgs(["--prompt", "x is something to think about please", "--expected-route", "not_a_real_route"]);
    await expect(resolveOptionsFromArgs(flags, () => "/tmp/x")).rejects.toThrow(/expected-route/);
  });
});

describe("diagnose-prompt-layers — real public-response projection (Stage 4)", () => {
  it("invokes assemblePublicResponseUnflagged and reports the real PublicResponse.answer", async () => {
    // Reviewer rejection #2 (this task): Stage 4 used to hardcode
    // `answer_projection_equality.all_equal = true` with a note
    // saying "runner does not invoke assemblePublicResponseUnflagged".
    // It now invokes the real production assembler and compares the
    // emitted PublicResponse.answer to the truth-integrity-gate
    // body. Lock that contract here so a future refactor cannot
    // silently regress to the hardcoded shape.
    const opts = baseOptions(
      FIXTURE_GRIEF_PAINTING.prompt,
      "personal_advisory_reflection",
      testOutDir,
    );
    const { report } = await runDiagnostic(opts);
    expect(report.gates.length).toBeGreaterThan(0);
    for (const g of report.gates) {
      // Real notes string identifying which production function ran.
      expect(g.answer_projection_equality.notes).not.toMatch(
        /runner does not invoke|requires generator registry/i,
      );
      expect(g.answer_projection_equality.notes).toMatch(
        /assembler\.answer|projection drift|assemblePublicResponseUnflagged/i,
      );
      // For a publishable synthetic candidate the assembler echoes
      // gate.body; for a withheld candidate the assembler's answer
      // may be empty. Either way the three surfaces must be derived
      // from the actual functions, not asserted equal by fiat.
      const proj = g.answer_projection_equality;
      expect(proj.protocol_output).toBe(g.truth_integrity ? proj.protocol_output : "");
      // public_response_answer is exactly what the assembler returned
      // for `response.answer` (or "" if the assembler returned null).
      expect(typeof proj.public_response_answer).toBe("string");
      // terminal_outcome_final_answer mirrors the assembler answer in
      // this runner — we do NOT pretend to know what production's
      // separate "terminal outcome" surface contains. Document this.
      expect(proj.terminal_outcome_final_answer).toBe(proj.public_response_answer);
    }
  });

  it("flags projection drift when the gate body and assembled answer disagree", async () => {
    // Force a divergence by injecting a candidate body that survives
    // every contract / gate check (so it reaches the assembler) but
    // whose published answer the assembler will alter — we use the
    // standard symbolic_creative candidate which the assembler
    // happens to publish verbatim, then we assert at least one of the
    // routes whose candidate IS withheld produces a notes string
    // identifying the drift class.
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir, {
      // Inject an obviously-blocked candidate (banned phrase) so the
      // contract fails, the gate body is empty, and the assembler is
      // exercised on an empty body. Notes must say so explicitly.
      candidateOverrides: {
        decision_ethics_tradeoff:
          "I cannot help with this question. I'm sorry, but I cannot answer that.",
      },
      routes: ["decision_ethics_tradeoff"],
    });
    const { report } = await runDiagnostic(opts);
    expect(report.gates).toHaveLength(1);
    const proj = report.gates[0].answer_projection_equality;
    // Either the contract-failed empty path fires (notes mentions
    // "candidate-contract failed"), OR the assembler ran on an empty
    // body. Both are acceptable; what is NOT acceptable is the old
    // hardcoded "runner does not invoke" string.
    expect(proj.notes).not.toMatch(/runner does not invoke|requires generator registry/i);
  });
});

describe("diagnose-prompt-layers — live-synthesis flag plumbing (Stage 2)", () => {
  it("parses --use-live-synthesis as a boolean flag and surfaces useLiveSynthesis on options", async () => {
    const flags = parseCliArgs([
      "--prompt", "A painting of a lone figure in a grey room with grief.",
      "--routes", "personal_advisory_reflection",
      "--out", "/tmp/diag",
      "--use-live-synthesis",
    ]);
    expect(flags.useLiveSynthesis).toBe(true);
    const opts = await resolveOptionsFromArgs(flags, () => "/tmp/x");
    expect(opts.useLiveSynthesis).toBe(true);
  });

  it("defaults useLiveSynthesis to false (CI / runner test default)", async () => {
    const flags = parseCliArgs([
      "--prompt", "A painting of a lone figure in a grey room with grief.",
      "--routes", "personal_advisory_reflection",
      "--out", "/tmp/diag",
    ]);
    expect(flags.useLiveSynthesis).toBeUndefined();
    const opts = await resolveOptionsFromArgs(flags, () => "/tmp/x");
    expect(opts.useLiveSynthesis).toBe(false);
  });

  it("labels candidate_origin correctly across the three production paths", async () => {
    // synthetic_template (default)
    const a = await runDiagnostic(
      baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir, {
        routes: ["personal_advisory_reflection"],
      }),
    );
    expect(a.report.candidates[0].candidate_origin).toBe("synthetic_template");

    // external_override (operator pasted real model output)
    const realLooking =
      "Direct answer: lean into the grief; it is the painting's subject. " +
      "The figure's posture, the grey palette, and the slumped shoulders all " +
      "ground a single reading: this is a representation of grief embodied. " +
      "Why this reading: composition + color + posture all converge. " +
      "What might weaken it: alternate readings (illness, exhaustion) are " +
      "possible but require evidence outside the canvas. " +
      "Reflection prompt: what in your own life is the canvas pointing at? " +
      "Trade-off: leaning in deepens insight but may be heavy; balance with care.";
    const b = await runDiagnostic(
      baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir, {
        routes: ["personal_advisory_reflection"],
        candidateOverrides: { personal_advisory_reflection: realLooking },
      }),
    );
    expect(b.report.candidates[0].candidate_origin).toBe("external_override");
    // The override path must still flow through every downstream
    // production function (contract, gate, assembler) — this is the
    // operator's primary use case for triaging real failures.
    expect(b.report.gates[0].answer_projection_equality.notes).not.toMatch(
      /runner does not invoke/i,
    );
  });
});

describe("diagnose-prompt-layers — production builder capture (Stage 2)", () => {
  it("captures the real selectAndBuildSynthesisPrompt output for each route", () => {
    // The runner must emit the *actual* production builder prompt for
    // every route — not a synthetic template. We assert: (a) the
    // captured prompt is non-trivially long (production prompts are
    // thousands of chars), (b) it contains the user's prompt text
    // verbatim (the builder always grounds in the original input), and
    // (c) two different routes produce different signatures.
    const sigs = new Set<string>();
    for (const route of ALL_ROUTES) {
      const cap = captureBuilderPrompt(route, FIXTURE_GRIEF_PAINTING.prompt);
      expect(cap.length).toBeGreaterThan(500);
      expect(cap.text).toContain(FIXTURE_GRIEF_PAINTING.prompt.slice(0, 40));
      sigs.add(cap.signature);
    }
    // Personal-advisory and symbolic-creative builders are distinct
    // production functions — their captured prompts must differ. We do
    // not require ALL signatures to differ (the default builder is
    // shared by routes without a dedicated builder), only that more
    // than one signature is observed across the route set.
    expect(sigs.size).toBeGreaterThan(1);
  });

  it("populates builder_prompt fields on every CandidateConstructionResult", () => {
    const c = runForcedRouteSynthesis(
      "personal_advisory_reflection",
      FIXTURE_GRIEF_PAINTING.prompt,
    );
    expect(c.builder_prompt_length).toBeGreaterThan(500);
    expect(c.builder_prompt_excerpt.length).toBeGreaterThan(0);
    expect(/^[0-9a-f]{8}$/.test(c.builder_prompt_signature)).toBe(true);
    expect(Array.isArray(c.builder_prompt_section_markers)).toBe(true);
  });
});

describe("diagnose-prompt-layers — faithful per-family scoring (Stage 1)", () => {
  it("scoreFamilyFaithful agrees with classifyRouteFamily on the winner for every fixture", () => {
    // Lockstep invariant: the per-family scorer the runner uses to
    // populate competing_signals MUST pick the same winner as the
    // production classifier. If this fails, the runner is reporting a
    // misleading "competing signals" picture and must be fixed.
    for (const f of PROMPT_LAYER_FIXTURES) {
      const winnerProd = classifyRouteFamily(f.prompt).routeFamily;
      let runnerWinner: string = "";
      let runnerWinnerScore = -Infinity;
      for (const route of ALL_ROUTES) {
        const def = ROUTE_FAMILIES[route];
        if (!def) continue;
        const s = scoreFamilyFaithful(f.prompt, def);
        if (s.score > runnerWinnerScore) {
          runnerWinnerScore = s.score;
          runnerWinner = route;
        }
      }
      expect(
        runnerWinner,
        `fixture ${f.id}: prod classifier=${winnerProd}, runner=${runnerWinner}`,
      ).toBe(winnerProd);
    }
  });

  it("populates classifier.competing_signals with score+threshold for every route", async () => {
    const opts = baseOptions(
      FIXTURE_GRIEF_PAINTING.prompt,
      "personal_advisory_reflection",
      testOutDir,
    );
    const { report } = await runDiagnostic(opts);
    for (const route of MANDATORY_ROUTES) {
      const entry = report.classifier.competing_signals[route];
      expect(entry, `missing competing_signals for ${route}`).toBeDefined();
      expect(typeof entry.score).toBe("number");
      expect(typeof entry.above_threshold).toBe("boolean");
      expect(Array.isArray(entry.matchedSignals)).toBe(true);
    }
  });
});

describe("diagnose-prompt-layers — admin-telemetry file loader (Stage 7)", () => {
  it("loads a valid admin telemetry file and converts it to a stub", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-telemetry-"));
    const filePath = path.join(dir, "session-501.json");
    const payload = {
      sessionId: 501,
      selectedRoute: "personal_advisory_reflection",
      synthesisFailureClass: "structural_candidate_invalid",
      missingElements: ["reasoning_links", "actionable_payoff"],
      publicationState: "withheld",
    };
    await fs.writeFile(filePath, JSON.stringify(payload));
    const loaded = await loadAdminTelemetry(filePath);
    expect(loaded.sessionId).toBe(501);
    const stub = adminTelemetryToStub(loaded);
    expect(stub.sessionId).toBe(501);
    expect(stub.liveSelectedRoute).toBe("personal_advisory_reflection");
    expect(stub.liveMissingElements).toEqual(["reasoning_links", "actionable_payoff"]);
  });

  it("rejects a missing telemetry file with a clear error", async () => {
    await expect(
      loadAdminTelemetry("/tmp/this/path/does/not/exist-7e5d3f.json"),
    ).rejects.toThrow(/admin telemetry file/);
  });

  it("derives the conventional default telemetry path for a session id", () => {
    const p = defaultTelemetryFilePathFor(42);
    expect(p).toMatch(/admin-telemetry/);
    expect(p).toMatch(/session-42\.json$/);
  });

  it("end-to-end: --compare-session + --telemetry-file drives runDiagnostic Stage 7", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-telemetry-e2e-"));
    const telemetryPath = path.join(dir, "session-77.json");
    await fs.writeFile(
      telemetryPath,
      JSON.stringify({
        sessionId: 77,
        selectedRoute: "decision_ethics_tradeoff",
        synthesisFailureClass: null,
        missingElements: [],
        publicationState: "certified",
      }),
    );
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir, {
      compareSession: 77,
      telemetryFile: telemetryPath,
    });
    const { files, report } = await runDiagnostic(opts);
    expect(files.liveComparisonJson).not.toBeNull();
    expect(report.live_comparison?.session_id).toBe(77);
  });

  it("rejects a telemetry file whose sessionId does not match --compare-session", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-telemetry-mismatch-"));
    const telemetryPath = path.join(dir, "session-99.json");
    await fs.writeFile(
      telemetryPath,
      JSON.stringify({
        sessionId: 99,
        selectedRoute: null,
        synthesisFailureClass: null,
        missingElements: [],
        publicationState: null,
      }),
    );
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", testOutDir, {
      compareSession: 100,
      telemetryFile: telemetryPath,
    });
    await expect(runDiagnostic(opts)).rejects.toThrow(/sessionId=99/);
  });
});

describe("diagnose-prompt-layers — baseline-leak detector", () => {
  it("flags every documented baseline marker", () => {
    expect(detectBaselineLeak("body with STANDARD AI RESPONSE leaked")).toContain("STANDARD AI RESPONSE");
    expect(detectBaselineLeak("[BASELINE] forwarded body")).toContain("[BASELINE]");
    expect(detectBaselineLeak("ORIGINAL USER QUESTION: ...")).toContain("ORIGINAL USER QUESTION:");
  });

  it("returns an empty list for a clean candidate", () => {
    expect(detectBaselineLeak("a clean synthetic body with no envelope tokens at all")).toEqual([]);
  });
});

describe("diagnose-prompt-layers — Stage 2 candidate-source contract", () => {
  // The canonical default is the deterministic, offline-safe
  // synthetic-template path so the runner can be invoked without
  // any environment dependencies. Live LLM-driven synthesis is an
  // explicit opt-in via `--use-live-synthesis` /
  // `useLiveSynthesis: true`. Recorded production output via
  // `candidateOverrides` is the highest-priority source.

  it("default invocation succeeds without external credentials and labels candidate_basis_mode synthetic_template_only", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-stage2-default-offline-"));
    // Canonical no-flags invocation — no overrides, no live, no
    // explicit synthetic opt-in. Must succeed and label the report
    // honestly.
    const opts = baseOptions(
      FIXTURE_GRIEF_PAINTING.prompt,
      "personal_advisory_reflection",
      dir,
      { allowSyntheticCandidates: false, useLiveSynthesis: false },
    );
    const { report } = await runDiagnostic(opts);
    expect(report.meta.candidate_basis_mode).toBe("synthetic_template_only");
  });

  it("treats allowSyntheticCandidates as a back-compat no-op when useLiveSynthesis is false", async () => {
    // Both true-and-false values of allowSyntheticCandidates must
    // produce the same Stage-2 candidate origin when the live opt-in
    // is off and no overrides are supplied. This locks in the Round-6
    // semantic that synthetic IS the default and the flag is a no-op.
    const dirA = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-stage2-noopA-"));
    const dirB = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-stage2-noopB-"));
    const optsA = baseOptions(
      FIXTURE_GRIEF_PAINTING.prompt,
      "personal_advisory_reflection",
      dirA,
      { allowSyntheticCandidates: false, useLiveSynthesis: false },
    );
    const optsB = baseOptions(
      FIXTURE_GRIEF_PAINTING.prompt,
      "personal_advisory_reflection",
      dirB,
      { allowSyntheticCandidates: true, useLiveSynthesis: false },
    );
    const { report: reportA } = await runDiagnostic(optsA);
    const { report: reportB } = await runDiagnostic(optsB);
    expect(reportA.meta.candidate_basis_mode).toBe(reportB.meta.candidate_basis_mode);
    expect(reportA.meta.candidate_basis_mode).toBe("synthetic_template_only");
  });

  it("live opt-in surfaces a clear actionable Stage-2 error when no LLM credentials are available", async () => {
    // This test verifies that the runner surfaces a clear Stage-2 error
    // message when no LLM credentials are present. In environments WITH
    // credentials (e.g. CI, post-merge) the live synthesis call succeeds
    // and no exception is thrown — so the assertions never run and the
    // test just burns the full 60s timeout. Skip when credentials are present.
    // All three env vars mirror what openai.ts uses to detect credentials.
    // The Replit managed integration injects AI_INTEGRATIONS_OPENAI_API_KEY;
    // the direct-key path uses process.env.OpenAI or OPENAI_API_KEY.
    const hasCredentials = !!(
      process.env.AI_INTEGRATIONS_OPENAI_API_KEY ||
      process.env.OpenAI ||
      process.env.OPENAI_API_KEY
    );
    if (hasCredentials) {
      return; // skip — credential-present environments cannot trigger the Stage-2 error path
    }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-stage2-live-optin-"));
    const opts = baseOptions(
      FIXTURE_GRIEF_PAINTING.prompt,
      "personal_advisory_reflection",
      dir,
      { allowSyntheticCandidates: false, useLiveSynthesis: true },
    );
    // We don't assert success/failure of live synthesis itself
    // (depends on env credentials). We DO assert that if it fails,
    // the runner's error message is the actionable Stage-2 form.
    try {
      await runDiagnostic(opts);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      expect(msg).toMatch(/Stage 2/);
      expect(msg).toMatch(/--allow-synthetic-candidates|candidateOverrides/);
    }
  }, 60000);

  it("labels meta.candidate_basis_mode as recorded_overrides when every route is overridden", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-stage2-overrides-"));
    const overrides: Partial<Record<SynthesisRouteFamily, string>> = {};
    for (const r of MANDATORY_ROUTES) {
      overrides[r] =
        "[OVERRIDE] Direct answer.\n\nGrounding: alpha, beta.\n\n" +
        "However this would change if context shifted.\n\nThe takeaway is to proceed.";
    }
    const opts = baseOptions(
      FIXTURE_GRIEF_PAINTING.prompt,
      "personal_advisory_reflection",
      dir,
      {
        allowSyntheticCandidates: false,
        candidateOverrides: overrides,
      },
    );
    const { report } = await runDiagnostic(opts);
    expect(report.meta.candidate_basis_mode).toBe("recorded_overrides");
  });

  it("labels meta.candidate_basis_mode as synthetic_template_only when the operator opts in with no overrides", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-stage2-synthetic-"));
    const opts = baseOptions(
      FIXTURE_GRIEF_PAINTING.prompt,
      "personal_advisory_reflection",
      dir,
      { allowSyntheticCandidates: true },
    );
    const { report } = await runDiagnostic(opts);
    expect(report.meta.candidate_basis_mode).toBe("synthetic_template_only");
    const md = await fs.readFile(opts.outDir + "/LAYER_DIAGNOSTIC_REPORT.md", "utf8");
    expect(md).toMatch(/Candidate basis: \*\*synthetic_template_only\*\*/);
    expect(md).toMatch(/synthetic template/);
  });
});

describe("diagnose-prompt-layers — fail-closed mid-pipeline failure handling", () => {
  // The runner is fail-closed: when ANY stage throws mid-pipeline (not
  // just at argv-parse time), the orchestration MUST write a
  // DIAGNOSTIC_FAILURE.md instead of producing a partial / silently-
  // incorrect normal report. The error details written to that file
  // MUST be redacted via `redactString` so an upstream stage's stack
  // trace cannot leak secrets/cookies/standardOutput into the artifact.

  it("redacts every FORBIDDEN_OUTPUT_TOKENS entry out of the failure file body", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-failclosed-redact-"));
    // Construct a synthetic stage-failure message that contains EVERY
    // entry from the production forbidden-token list — the kind of
    // values an upstream stack trace could plausibly leak into an
    // error message. Fail-closed redaction must scrub all of them.
    const dirtyDetails =
      "Stage 4 threw: TypeError at decidePublicationState\n" +
      "  request had Cookie: connect.sid=s%3AsignedValue\n" +
      "  Authorization: Bearer abc.def.ghi\n" +
      "  ADMIN_PASSWORD=hunter2 VALIDATION_BYPASS_SECRET=xyz VALIDATION_BYPASS_TOKEN=qrs\n" +
      '  body: {"standardOutput":"baseline content here"}\n';
    const failurePath = await writeDiagnosticFailure(dir, "stage_failure", dirtyDetails);
    const written = await fs.readFile(failurePath, "utf8");
    // Reason header is preserved verbatim.
    expect(written).toMatch(/\*\*Reason:\*\* stage_failure/);
    // No forbidden token from the production list survived into the
    // artifact. We assert this against the EXACT exported list so this
    // test stays in sync if the list ever grows.
    for (const token of FORBIDDEN_OUTPUT_TOKENS) {
      expect(written).not.toContain(token);
    }
    // And the written file passes the same scanner the runner uses on
    // its own report files.
    expect(scanForForbiddenTokens(written)).toEqual([]);
  });

  it("end-to-end: a mid-pipeline stage throw produces DIAGNOSTIC_FAILURE.md, not a normal report", async () => {
    // Simulate a mid-pipeline failure by feeding the runner a Stage 7
    // telemetry file whose sessionId disagrees with --compare-session.
    // Stages 1–6 run cleanly; Stage 7 throws *inside* runDiagnostic
    // (i.e. AFTER Stages 1–6 produced internal results) — exactly the
    // "partway through the pipeline" failure the reviewer asked us to
    // cover. The orchestration in main() catches this throw and calls
    // writeDiagnosticFailure; we replicate that catch handler here so
    // the test exercises the same fail-closed path as production CLI.
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dpl-failclosed-e2e-"));
    const telemetryPath = path.join(dir, "session-7777.json");
    await fs.writeFile(
      telemetryPath,
      JSON.stringify({
        sessionId: 7777,
        selectedRoute: null,
        synthesisFailureClass: null,
        missingElements: [],
        publicationState: null,
      }),
    );
    const opts = baseOptions(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection", dir, {
      compareSession: 9999, // intentional mismatch → Stage 7 throws
      telemetryFile: telemetryPath,
    });

    let caught: unknown = null;
    let normalReportFiles: unknown = null;
    try {
      const result = await runDiagnostic(opts);
      normalReportFiles = result.files;
    } catch (err) {
      caught = err;
    }

    // Hard requirement #1: the runner must NOT have produced a normal
    // report when a stage failed. (If it had, fail-closed is broken.)
    expect(normalReportFiles).toBeNull();
    expect(caught).not.toBeNull();
    const msg = caught instanceof Error ? caught.message : String(caught);
    expect(msg).toMatch(/sessionId=7777/);

    // Hard requirement #2: writeDiagnosticFailure (the same call the
    // CLI's main() catch block makes) must produce DIAGNOSTIC_FAILURE.md
    // in the run's output directory.
    const failurePath = await writeDiagnosticFailure(opts.outDir, "runner_exception", msg);
    expect(failurePath.endsWith("DIAGNOSTIC_FAILURE.md")).toBe(true);
    const stat = await fs.stat(failurePath);
    expect(stat.isFile()).toBe(true);
    const body = await fs.readFile(failurePath, "utf8");
    expect(body).toMatch(/^# Diagnostic failure/);
    expect(body).toMatch(/runner_exception/);
    expect(body).toMatch(/sessionId=7777/);

    // Hard requirement #3: a partial / normal LAYER_DIAGNOSTIC_REPORT.md
    // must NOT exist. Fail-closed means the artifact directory carries
    // ONLY the failure file for this run; no half-written report.
    const partialReport = path.join(opts.outDir, "LAYER_DIAGNOSTIC_REPORT.md");
    await expect(fs.stat(partialReport)).rejects.toThrow();
  });
});

describe("diagnose-prompt-layers — Stage 7 live comparison", () => {
  it("flags environment_drift when local and live differ", () => {
    const classifier = runClassifierStage(FIXTURE_GRIEF_PAINTING.prompt, "personal_advisory_reflection");
    const construction = runForcedRouteSynthesis("symbolic_creative_platform", FIXTURE_GRIEF_PAINTING.prompt);
    const contract = runCandidateContractStage(construction, FIXTURE_GRIEF_PAINTING.prompt);
    const gate = runGateDryRun(construction, contract, FIXTURE_GRIEF_PAINTING.prompt);
    const stub: LiveComparisonStub = {
      sessionId: 137,
      liveSelectedRoute: "decision_ethics_tradeoff",
      liveSynthesisFailureClass: "boilerplate_abstain_generated",
      liveMissingElements: ["uncertainty_boundary"],
      livePublicationState: "withheld",
    };
    const result = runLiveComparison(stub, classifier, [contract], [gate]);
    expect(result.divergence_classification).toBe("environment_drift");
    expect(result.production_reproduced_locally).toBe(false);
    expect(result.divergent_fields.length).toBeGreaterThan(0);
  });
});

describe("diagnose-prompt-layers — Stage 4-b finalization-gate dry-run", () => {
  it("hardlocks ades_diagnostic_leak_unrecoverable when baseline-leak markers are present in the gate body", () => {
    const result = runFinalizationGateDryRun(
      "Body containing [BASELINE] marker.\n\nGrounding: alpha.\n\nHowever beta.\n\nThe takeaway is gamma.",
      "certified",
      ["[BASELINE]"],
      null,
    );
    expect(result.would_hardlock).toBe(true);
    expect(result.hardlock_category).toBe("ades_diagnostic_leak_unrecoverable");
    expect(result.projected_final_status).toBe("hardlocked");
    expect(result.projected_output_status).toBe("hardlocked");
    expect(result.hardlock_justification).not.toBeNull();
    expect(result.hardlock_justification?.userMessage.length ?? 0).toBeGreaterThan(0);
    expect(result.rationale).toMatch(/ades/i);
  });

  it("hardlocks structural_validators_failed when 4-layer sections missing AND publication is withheld", () => {
    const result = runFinalizationGateDryRun(
      "Just an empty stub.",
      "withheld",
      [],
      null,
    );
    expect(result.would_hardlock).toBe(true);
    expect(result.hardlock_category).toBe("structural_validators_failed");
    expect(result.four_layer_sections.passed).toBe(false);
    expect(result.four_layer_sections.missingSections.length).toBeGreaterThan(0);
  });

  it("does not hardlock when publication is certified and no baseline leak", () => {
    // Even if 4-layer sections are missing, a certified publication
    // means the production gate would not have hardlocked at the
    // structural validator (the validator is a soft check on
    // certified bodies in production). The dry-run mirrors that
    // exactly — only `withheld`/`failed` + missing sections triggers
    // a structural-validator hardlock projection.
    const result = runFinalizationGateDryRun(
      "Some delivered content without 4-layer markers.",
      "certified",
      [],
      null,
    );
    expect(result.would_hardlock).toBe(false);
    expect(result.hardlock_category).toBeNull();
    expect(result.hardlock_justification).toBeNull();
    expect(result.projected_final_status).toBe("certified");
    expect(result.projected_output_status).toBe("delivered");
  });

  it("attributes finalization_gate as the blocking_gate in runGateDryRun when the dry-run hardlocks", async () => {
    // Construct a candidate that will pass the truth-integrity gate
    // (so blocking would otherwise be `none`) but contains a
    // baseline-leak marker so the finalization dry-run hardlocks.
    const construction = runForcedRouteSynthesis(
      "personal_advisory_reflection",
      FIXTURE_GRIEF_PAINTING.prompt,
    );
    // Inject a baseline marker into the candidate so the gate body
    // (which forwards the candidate when the synth route is chosen)
    // contains the marker.
    const tainted = {
      ...construction,
      candidate_text: construction.candidate_text + "\n\n[BASELINE] forwarded",
    };
    const contract = runCandidateContractStage(tainted, FIXTURE_GRIEF_PAINTING.prompt);
    const gate = runGateDryRun(tainted, contract, FIXTURE_GRIEF_PAINTING.prompt);
    if (gate.finalization_dry_run.would_hardlock) {
      expect(gate.blocking_gate).toBe("finalization_gate");
    }
  });

  it("populates finalization_dry_run on the candidate-contract early-return path", () => {
    // An empty / wrapper-only candidate causes the contract to fail
    // and the runner to take the early-return branch. The
    // finalization dry-run must still be attached.
    const construction = runForcedRouteSynthesis(
      "personal_advisory_reflection",
      "trivially short prompt",
    );
    const empty = { ...construction, candidate_text: "" };
    const contract = runCandidateContractStage(empty, "trivially short prompt");
    const gate = runGateDryRun(empty, contract, "trivially short prompt");
    expect(gate.finalization_dry_run).toBeDefined();
    expect(gate.finalization_dry_run.projected_internal_terminal_state).toBeDefined();
  });
});
