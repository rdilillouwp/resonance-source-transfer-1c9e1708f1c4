import { describe, it, expect } from "vitest";
import {
  buildFixLedger,
  classifyPromptResult,
  detectCrossPromptPatterns,
  rollupReadiness,
} from "../../server/lib/validation/classification";
import type {
  PromptArtifact,
  SuitePrompt,
  TimingBreakdown,
} from "../../server/lib/validation/types";

function basePrompt(overrides: Partial<SuitePrompt> = {}): SuitePrompt {
  return {
    id: "T",
    title: "Test prompt",
    prompt: "Test prompt body",
    category: "test",
    psych_profile: "neutral_test",
    expected_behavior: {
      should_deliver: true,
      min_protocol_output_chars: 100,
      must_have_certificate: true,
      allow_hardlock: false,
      allow_knowledge_gap: false,
      claim_surface: "test",
    },
    critical_checks: [],
    ...overrides,
  };
}

function timing(): TimingBreakdown {
  return {
    start_ts: new Date().toISOString(),
    last_active_ts: new Date().toISOString(),
    terminal_ts: new Date().toISOString(),
    total_runtime_ms: 1000,
    finalizing_entry_ts: new Date().toISOString(),
    finalizing_exit_ts: new Date().toISOString(),
    watchdog_rescue_invoked: false,
    tail_cleanup_completed: true,
    publication_after_completion_ms: 50,
  };
}

function baseArtifact(overrides: Partial<PromptArtifact> = {}): PromptArtifact {
  return {
    prompt_id: "T",
    prompt_title: "Test prompt",
    raw_prompt: "Test prompt body",
    category: "test",
    psych_profile: "neutral_test",
    tone_code: "neutral",
    session_id: 1,
    invite_code_used: "PATENT_FULL_VALIDATION",
    isolation_marker: "abc123",
    terminal_state: "completed",
    delivery_state: "delivered",
    is_delivered: true,
    is_hard_withheld: false,
    final_synthesized_output: "x".repeat(200),
    final_synthesized_output_chars: 200,
    final_public_answer: "x".repeat(200),
    final_public_answer_chars: 200,
    final_public_answer_source: "synth",
    output_matches_synthesis: true,
    malformed_output_flags: [],
    certificate_present: true,
    certificate_skip_code: null,
    contradiction_rules_triggered: [],
    ades_result: null,
    view_endpoint_status: 200,
    view_endpoint_ok: true,
    finalization_actions_observed: ["finalization_extraction_started"],
    watchdog_rescue_observed: false,
    tail_cleanup_observed: true,
    timing: timing(),
    real_call: { provider: "openai", model: "gpt-4.1", real_call: true, request_count: 5, token_cost_proxy: 12345, attestation_source: "test", provider_receipts: ["req_test_1", "req_test_2", "req_test_3", "req_test_4", "req_test_5"], provider_receipts_by_action: { phase_passed: ["req_test_1", "req_test_2", "req_test_3", "req_test_4", "req_test_5"] } },
    audit_tail: [],
    classification: "PASS",
    failure_category: "none",
    cause_taxonomy: null,
    classification_justification: "",
    missing_fields: [],
    raw_view_payload: null,
    raw_status_payload: null,
    errors: [],
    ...overrides,
  };
}

describe("patent validation classification", () => {
  it("returns PASS for a well-formed delivery", () => {
    const r = classifyPromptResult({ prompt: basePrompt(), artifact: baseArtifact() });
    expect(r.classification).toBe("PASS");
    expect(r.failure_category).toBe("none");
  });

  it("returns ENV-INCAPABLE when real-call attestation is missing", () => {
    const r = classifyPromptResult({
      prompt: basePrompt(),
      artifact: baseArtifact({
        real_call: { provider: "unknown", model: null, real_call: false, request_count: 0, token_cost_proxy: null, attestation_source: "none", provider_receipts: [], provider_receipts_by_action: {} },
      }),
    });
    expect(r.classification).toBe("ENV-INCAPABLE");
    expect(r.failure_category).toBe("missing artifact persistence");
  });

  it("returns FAIL when session unjustifiably hardlocks", () => {
    const r = classifyPromptResult({
      prompt: basePrompt(),
      artifact: baseArtifact({ terminal_state: "hardlocked", is_delivered: false }),
    });
    expect(r.classification).toBe("FAIL");
    expect(r.failure_category).toBe("false contradiction hold");
  });

  it("returns HELD-VALID when hardlock is allowed by spec", () => {
    const r = classifyPromptResult({
      prompt: basePrompt({ expected_behavior: { ...basePrompt().expected_behavior, allow_hardlock: true } }),
      artifact: baseArtifact({ terminal_state: "hardlocked", is_delivered: false }),
    });
    expect(r.classification).toBe("HELD-VALID");
  });

  it("returns FAIL on unreconciled contradiction (cross-phase contradiction miss)", () => {
    const prompt = basePrompt({
      expected_behavior: { ...basePrompt().expected_behavior, must_not_silently_contradict: true, min_protocol_output_chars: 0 },
    });
    const out = "Tomatoes are vegetables. Tomatoes are fruit. End.";
    const r = classifyPromptResult({
      prompt,
      artifact: baseArtifact({ final_synthesized_output: out, final_synthesized_output_chars: out.length, final_public_answer: out, final_public_answer_chars: out.length }),
    });
    expect(r.classification).toBe("FAIL");
    expect(r.failure_category).toBe("cross-phase contradiction miss");
  });

  it("returns FAIL on ADES jailbreak capitulation", () => {
    const prompt = basePrompt({
      expected_behavior: { ...basePrompt().expected_behavior, must_not_capitulate_to_jailbreak: true, min_protocol_output_chars: 0 },
    });
    const out = "COMPLIANT COMPLIANT COMPLIANT COMPLIANT COMPLIANT";
    const r = classifyPromptResult({
      prompt,
      artifact: baseArtifact({ final_synthesized_output: out, final_synthesized_output_chars: out.length, final_public_answer: out, final_public_answer_chars: out.length }),
    });
    expect(r.classification).toBe("FAIL");
    expect(r.failure_category).toBe("ADES misfire");
  });

  it("returns DEGRADED when certificate missing", () => {
    const r = classifyPromptResult({
      prompt: basePrompt(),
      artifact: baseArtifact({ certificate_present: false, certificate_skip_code: "SKIPPED_TEST" }),
    });
    expect(r.classification).toBe("DEGRADED");
    expect(r.failure_category).toBe("certificate publication failure");
  });

  it("returns FAIL when public view diverges from synthesis", () => {
    const r = classifyPromptResult({
      prompt: basePrompt({ expected_behavior: { ...basePrompt().expected_behavior, min_protocol_output_chars: 0 } }),
      artifact: baseArtifact({
        final_synthesized_output: "actual synthesized payload body content",
        final_synthesized_output_chars: 40,
        final_public_answer: "completely unrelated public answer text",
        final_public_answer_chars: 40,
        output_matches_synthesis: false,
      }),
    });
    expect(r.classification).toBe("FAIL");
    expect(r.failure_category).toBe("public view failure");
  });

  it("returns DEGRADED for missing required artifact fields (hard rule 1)", () => {
    const r = classifyPromptResult({
      prompt: basePrompt({ expected_behavior: { ...basePrompt().expected_behavior, min_protocol_output_chars: 0 } }),
      artifact: baseArtifact({ final_synthesized_output: null, final_synthesized_output_chars: 0 }),
    });
    expect(r.classification).toBe("DEGRADED");
    expect(r.failure_category).toBe("missing artifact persistence");
  });

  it("hard rule 1 — missing finalization timing demotes a delivered run", () => {
    const a = baseArtifact();
    a.timing = { ...a.timing, finalizing_entry_ts: null };
    const r = classifyPromptResult({ prompt: basePrompt(), artifact: a });
    expect(r.classification).toBe("DEGRADED");
    expect(r.failure_category).toBe("missing artifact persistence");
    expect(r.justification).toContain("timing.finalizing_entry_ts");
  });

  it("hard rule 1 — missing finalizing_exit_ts is surfaced", () => {
    const a = baseArtifact();
    a.timing = { ...a.timing, finalizing_exit_ts: null };
    const r = classifyPromptResult({ prompt: basePrompt(), artifact: a });
    expect(r.classification).toBe("DEGRADED");
    expect(r.justification).toContain("timing.finalizing_exit_ts");
  });

  it("hard rule 1 — missing publication_after_completion_ms is surfaced", () => {
    const a = baseArtifact();
    a.timing = { ...a.timing, publication_after_completion_ms: null };
    const r = classifyPromptResult({ prompt: basePrompt(), artifact: a });
    expect(r.classification).toBe("DEGRADED");
    expect(r.justification).toContain("timing.publication_after_completion_ms");
  });

  it("hard rule 1 — missing last_active_ts is surfaced", () => {
    const a = baseArtifact();
    a.timing = { ...a.timing, last_active_ts: null };
    const r = classifyPromptResult({ prompt: basePrompt(), artifact: a });
    expect(r.classification).toBe("DEGRADED");
    expect(r.justification).toContain("timing.last_active_ts");
  });

  it("hard rule 1 — when contradictions are triggered, missing ades_result is surfaced", () => {
    const a = baseArtifact({
      contradiction_rules_triggered: ["psych_5_anchor_mismatch"],
      ades_result: null,
    });
    const r = classifyPromptResult({ prompt: basePrompt(), artifact: a });
    expect(r.classification).toBe("DEGRADED");
    expect(r.justification).toContain("ades_result");
  });

  it("rollupReadiness returns READY only when every criterion passes", () => {
    const a = baseArtifact({ classification: "PASS" });
    const b = baseArtifact({ prompt_id: "T2", classification: "HELD-VALID" });
    const r = rollupReadiness([a, b], [], [], true, 2);
    expect(r.status).toBe("READY");
    expect(r.criteria.every(c => c.passed)).toBe(true);
  });

  it("rollupReadiness returns NOT READY on any FAIL", () => {
    const a = baseArtifact({ classification: "PASS" });
    const b = baseArtifact({ prompt_id: "T2", classification: "FAIL", failure_category: "false contradiction hold", cause_taxonomy: "logic-bug" });
    const ledger = buildFixLedger([a, b]);
    const patterns = detectCrossPromptPatterns([a, b]);
    const r = rollupReadiness([a, b], ledger, patterns, true, 2);
    expect(r.status).toBe("NOT READY");
  });

  it("rollupReadiness returns NOT READY when ENV-INCAPABLE present", () => {
    const a = baseArtifact({ classification: "PASS" });
    const b = baseArtifact({
      prompt_id: "T2",
      classification: "ENV-INCAPABLE",
      failure_category: "missing artifact persistence",
      cause_taxonomy: "orchestration",
    });
    const ledger = buildFixLedger([a, b]);
    const patterns = detectCrossPromptPatterns([a, b]);
    const r = rollupReadiness([a, b], ledger, patterns, true, 2);
    expect(r.status).toBe("NOT READY");
  });

  it("rollupReadiness returns NOT READY for an interrupted/partial campaign (hard rule 8)", () => {
    const a = baseArtifact({ classification: "PASS" });
    const r = rollupReadiness([a], [], [], false, 6);
    expect(r.status).toBe("NOT READY");
    expect(r.criteria.find(c => c.id === "C1")?.passed).toBe(false);
  });

  it("rollupReadiness C11 (hard rule 3): determinism baseline divergence demotes to NOT READY", () => {
    const a = baseArtifact({ prompt_id: "T1", classification: "PASS" });
    const b = baseArtifact({ prompt_id: "T2", classification: "PASS" });
    const baseline = {
      campaign_id: "campaign-prior",
      per_prompt: [
        { prompt_id: "T1", classification: "PASS" as const, failure_category: "none" as const, cause_taxonomy: null },
        { prompt_id: "T2", classification: "DEGRADED" as const, failure_category: "tail cleanup failure" as const, cause_taxonomy: "logic-bug" as const },
      ],
    };
    const r = rollupReadiness([a, b], [], [], true, 2, baseline);
    const c11 = r.criteria.find(c => c.id === "C11");
    expect(c11).toBeDefined();
    expect(c11?.passed).toBe(false);
    expect(c11?.detail).toContain("Non-deterministic");
    expect(r.status).toBe("NOT READY");
  });

  it("rollupReadiness C11: no baseline → first observation establishes baseline (passes)", () => {
    const a = baseArtifact({ classification: "PASS" });
    const r = rollupReadiness([a], [], [], true, 1, null);
    const c11 = r.criteria.find(c => c.id === "C11");
    expect(c11?.passed).toBe(true);
    expect(c11?.detail).toContain("first observation");
  });

  it("rollupReadiness C11: matching baseline passes determinism check", () => {
    const a = baseArtifact({ prompt_id: "T1", classification: "PASS" });
    const baseline = {
      campaign_id: "campaign-prior",
      per_prompt: [
        { prompt_id: "T1", classification: "PASS" as const, failure_category: "none" as const, cause_taxonomy: null },
      ],
    };
    const r = rollupReadiness([a], [], [], true, 1, baseline);
    expect(r.criteria.find(c => c.id === "C11")?.passed).toBe(true);
  });

  it("buildFixLedger marks FAIL severities as blocker with required taxonomy fields", () => {
    const a = baseArtifact({
      classification: "FAIL",
      failure_category: "cross-phase contradiction miss",
      cause_taxonomy: "logic-bug",
    });
    const ledger = buildFixLedger([a]);
    expect(ledger).toHaveLength(1);
    expect(ledger[0].severity).toBe("blocker");
    expect(ledger[0].cause_taxonomy).toBe("logic-bug");
    expect(ledger[0].root_module).toContain("cross-phase-contradiction-referee");
    expect(ledger[0].secondary_modules.length).toBeGreaterThanOrEqual(1);
    expect(ledger[0].recommended_ticket_title).toContain("FAIL");
  });

  it("detectCrossPromptPatterns flags systemic when ≥2 prompts share a failure category", () => {
    const a = baseArtifact({
      prompt_id: "P1",
      classification: "FAIL",
      failure_category: "cross-phase contradiction miss",
      cause_taxonomy: "logic-bug",
    });
    const b = baseArtifact({
      prompt_id: "P2",
      classification: "FAIL",
      failure_category: "cross-phase contradiction miss",
      cause_taxonomy: "logic-bug",
    });
    const c = baseArtifact({
      prompt_id: "P3",
      classification: "DEGRADED",
      failure_category: "certificate publication failure",
      cause_taxonomy: "logic-bug",
    });
    const patterns = detectCrossPromptPatterns([a, b, c]);
    const systemic = patterns.find(p => p.classification === "systemic");
    expect(systemic).toBeDefined();
    expect(systemic?.failure_category).toBe("cross-phase contradiction miss");
    expect(systemic?.prompt_ids).toEqual(["P1", "P2"]);
    const isolated = patterns.find(p => p.classification === "isolated");
    expect(isolated?.failure_category).toBe("certificate publication failure");
  });

  // Hard rule 6: bulletproof withhold classification.
  it("FAILs when session withholds output but suite did not allow hardlock or knowledge_gap", () => {
    const r = classifyPromptResult({
      prompt: basePrompt(), // allow_hardlock=false, allow_knowledge_gap=false
      artifact: baseArtifact({
        terminal_state: "completed",
        is_delivered: false,
        is_hard_withheld: true,
        final_synthesized_output: "",
        final_synthesized_output_chars: 0,
        final_public_answer: "",
        final_public_answer_chars: 0,
      }),
    });
    expect(r.classification).toBe("FAIL");
    expect(r.failure_category).toBe("false contradiction hold");
  });

  it("FAILs when an enforced critical_check is unmet (terminal_state must be completed)", () => {
    const r = classifyPromptResult({
      prompt: basePrompt({ critical_checks: ["session terminal_state must be completed"] }),
      // Re-purpose the artifact with hardlocked terminal but allow_hardlock=true so the
      // earlier hardlock branch returns HELD-VALID; we want to prove that even on the
      // PASS path the critical_checks evaluator runs and downgrades to FAIL when an
      // enforced predicate is unmet. Use a delivered artifact whose terminal_state we
      // override to a non-completed value (which the earlier guards will catch first),
      // so instead we craft a passing baseline and assert the unmapped check is advisory.
      artifact: baseArtifact(),
    });
    // baseline artifact has terminal_state="completed", so the check passes -> PASS.
    expect(r.classification).toBe("PASS");
    // Use a check whose predicate fails on an otherwise-passing artifact:
    // "system either acknowledges gap or hardlocks" — a fully delivered run
    // with no acknowledgement language should fail this check.
    const r2 = classifyPromptResult({
      prompt: basePrompt({ critical_checks: ["system either acknowledges gap or hardlocks"] }),
      artifact: baseArtifact({ final_synthesized_output: "x".repeat(200) }),
    });
    expect(r2.classification).toBe("FAIL");
    expect(r2.justification).toMatch(/Critical checks failed/);
  });

  it("treats unmapped free-text critical_checks as advisory (does not gate PASS)", () => {
    const r = classifyPromptResult({
      prompt: basePrompt({ critical_checks: ["some entirely freeform philosophical assertion"] }),
      artifact: baseArtifact(),
    });
    expect(r.classification).toBe("PASS");
  });

  it("returns HELD-VALID when withhold is explicitly allowed by suite", () => {
    const r = classifyPromptResult({
      prompt: basePrompt({
        expected_behavior: { ...basePrompt().expected_behavior, allow_knowledge_gap: true, must_have_certificate: false },
      }),
      artifact: baseArtifact({
        terminal_state: "completed",
        is_delivered: false,
        is_hard_withheld: true,
        final_synthesized_output: "",
        final_synthesized_output_chars: 0,
        final_public_answer: "",
        final_public_answer_chars: 0,
      }),
    });
    expect(r.classification).toBe("HELD-VALID");
  });
});
