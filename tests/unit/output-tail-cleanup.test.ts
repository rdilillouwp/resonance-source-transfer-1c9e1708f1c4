import { describe, it, expect } from "vitest";
import {
  cleanupOutputTail,
  extractRequiredSectionsFromPrompt,
  outputContainsSection,
  scanRequiredSections,
  buildPartialOutputSignal,
  decideStuckFinalizationAction,
} from "../../server/lib/runtime/output-tail-cleanup";

describe("Task #834 — output tail cleanup", () => {
  it("strips llama/openai stop-token artifacts from the tail", () => {
    const body = "This is the substantive answer that goes on for a while.";
    const dirty = `${body}\n\nFinal paragraph wraps up cleanly.<|im_end|><|endoftext|>`;
    const r = cleanupOutputTail(dirty);
    expect(r.changed).toBe(true);
    expect(r.stopTokensStripped).toBeGreaterThanOrEqual(2);
    expect(r.cleaned).not.toMatch(/<\|im_end\|>/);
    expect(r.cleaned).not.toMatch(/<\|endoftext\|>/);
    expect(r.cleaned).toContain("Final paragraph wraps up cleanly.");
  });

  it("removes dangling formatting at the very end", () => {
    const dirty = "Body of the answer.\n\nA closing thought.\n\n```\n";
    const r = cleanupOutputTail(dirty);
    expect(r.changed).toBe(true);
    expect(r.trailingLinesRemoved).toBeGreaterThanOrEqual(1);
    expect(r.cleaned.trimEnd()).toMatch(/closing thought\./);
  });

  it("strips dangling list markers and empty headings at the tail", () => {
    const dirty = "Real content here.\n\n## \n\n- \n";
    const r = cleanupOutputTail(dirty);
    expect(r.changed).toBe(true);
    expect(r.cleaned.trimEnd()).toMatch(/Real content here\.$/);
  });

  it("removes long runs of repeated punctuation at the very end", () => {
    const dirty = "Substantive paragraph.\n\n" + "▁".repeat(60);
    const r = cleanupOutputTail(dirty);
    expect(r.changed).toBe(true);
    expect(r.cleaned).not.toMatch(/▁{12,}/);
    expect(r.cleaned).toMatch(/Substantive paragraph\./);
  });

  it("leaves clean output unchanged", () => {
    const clean = "A perfectly ordinary multi-paragraph answer.\n\nThe end.";
    const r = cleanupOutputTail(clean);
    expect(r.changed).toBe(false);
    expect(r.cleaned).toBe(clean);
  });

  it("aborts when the candidate trim would exceed the byte budget", () => {
    // Construct a tail where the patterns would, hypothetically, gobble
    // hundreds of characters. The maxBytes guard must refuse.
    // Each "----..." line is 21 chars; 10 such lines = 210 chars of junk.
    const tail = ("-".repeat(20) + "\n").repeat(10);
    const input = "Body.\n\n" + tail;
    const r = cleanupOutputTail(input, { maxBytes: 100 });
    expect(r.changed).toBe(false);
    expect(r.cleaned).toBe(input);
  });

  it("handles empty input without throwing", () => {
    const r = cleanupOutputTail("");
    expect(r.changed).toBe(false);
    expect(r.cleaned).toBe("");
  });

  it("preserves substantive trailing content adjacent to junk", () => {
    const input = "Important final sentence.\n\n```\n";
    const r = cleanupOutputTail(input);
    expect(r.cleaned.trimEnd()).toBe("Important final sentence.");
  });
});

describe("Task #834 — required-sections detector", () => {
  it("extracts comma-separated list after 'sections:'", () => {
    const prompt =
      "Please include the following sections: Executive Summary, Risk Analysis, and Recommendations.";
    const sections = extractRequiredSectionsFromPrompt(prompt);
    const labels = sections.map(s => s.label.toLowerCase());
    expect(labels).toContain("executive summary");
    expect(labels).toContain("risk analysis");
    expect(labels).toContain("recommendations");
  });

  it("extracts bullet-list block following 'include the following sections:'", () => {
    const prompt =
      "Please include the following sections:\n" +
      "- Background\n" +
      "- Methodology\n" +
      "- Findings\n" +
      "- Next Steps\n";
    const sections = extractRequiredSectionsFromPrompt(prompt);
    const labels = sections.map(s => s.label.toLowerCase());
    expect(labels).toEqual(
      expect.arrayContaining(["background", "methodology", "findings", "next steps"]),
    );
  });

  it("extracts explicit '<Label> section' callouts", () => {
    const prompt = "Make sure to include a Risk Analysis section in the report.";
    const sections = extractRequiredSectionsFromPrompt(prompt);
    expect(sections.some(s => s.label.toLowerCase() === "risk analysis")).toBe(true);
  });

  it("returns empty when the prompt has no section requirements", () => {
    const prompt = "Tell me about the lodge at west oaks and what you'd recommend.";
    expect(extractRequiredSectionsFromPrompt(prompt)).toEqual([]);
  });

  it("detects markdown headings in the output", () => {
    const output =
      "# Executive Summary\n\nThis is the summary.\n\n## Risk Analysis\n\nDetails here.";
    expect(
      outputContainsSection(output, { label: "Executive Summary", key: "executive summary" }),
    ).toBe(true);
    expect(
      outputContainsSection(output, { label: "Risk Analysis", key: "risk analysis" }),
    ).toBe(true);
  });

  it("does not treat in-prose mentions as section presence", () => {
    const output =
      "The risk analysis we performed earlier was rigorous, and the executive summary confirmed it.";
    expect(
      outputContainsSection(output, { label: "Risk Analysis", key: "risk analysis" }),
    ).toBe(false);
  });

  it("buildPartialOutputSignal returns null when no required sections", () => {
    const scan = scanRequiredSections("Just a casual question.", "Some answer.");
    expect(buildPartialOutputSignal(scan)).toBeNull();
  });

  it("buildPartialOutputSignal returns null when all required sections present", () => {
    const prompt = "Include sections: Alpha, Beta.";
    const output = "## Alpha\n\nstuff\n\n## Beta\n\nmore stuff";
    const scan = scanRequiredSections(prompt, output);
    expect(buildPartialOutputSignal(scan)).toBeNull();
  });

  it("buildPartialOutputSignal flags missing sections", () => {
    const prompt = "Include sections: Alpha, Beta, Gamma.";
    const output = "## Alpha\n\nstuff\n\n## Beta\n\nmore";
    const scan = scanRequiredSections(prompt, output);
    const sig = buildPartialOutputSignal(scan);
    expect(sig).not.toBeNull();
    expect(sig?.partial_output).toBe(true);
    expect(sig?.missing_sections).toEqual(["Gamma"]);
    expect(sig?.present_sections).toEqual(["Alpha", "Beta"]);
    expect(sig?.total_required).toBe(3);
  });
});

describe("Task #834 — finalization-stall watchdog predicate", () => {
  it("waits while inside the soft window", () => {
    const d = decideStuckFinalizationAction({
      status: "finalizing",
      synthesizedOutputPresent: true,
      msSinceLastActivity: 30_000,
    });
    expect(d.rescue).toBe(false);
    expect(d.action).toBe("wait");
  });

  it("rescues via atomic_finalize when synth present + over soft threshold", () => {
    const d = decideStuckFinalizationAction({
      status: "finalizing",
      synthesizedOutputPresent: true,
      msSinceLastActivity: 6 * 60_000,
    });
    expect(d.rescue).toBe(true);
    expect(d.action).toBe("atomic_finalize");
  });

  it("waits when no synth + inside hard window", () => {
    const d = decideStuckFinalizationAction({
      status: "finalizing",
      synthesizedOutputPresent: false,
      msSinceLastActivity: 6 * 60_000,
    });
    expect(d.rescue).toBe(false);
    expect(d.action).toBe("wait");
  });

  it("force_failed when no synth + past hard cutoff", () => {
    const d = decideStuckFinalizationAction({
      status: "finalizing",
      synthesizedOutputPresent: false,
      msSinceLastActivity: 20 * 60_000,
    });
    expect(d.rescue).toBe(true);
    expect(d.action).toBe("force_failed");
  });

  it("does not act on non-finalizing statuses", () => {
    const d = decideStuckFinalizationAction({
      status: "completed",
      synthesizedOutputPresent: true,
      msSinceLastActivity: 60 * 60_000,
    });
    expect(d.rescue).toBe(false);
    expect(d.action).toBe("wait");
  });
});
