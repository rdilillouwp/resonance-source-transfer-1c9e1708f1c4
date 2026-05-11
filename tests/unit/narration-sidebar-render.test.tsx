import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NarrationSidebar } from "../../client/src/components/shared/narration-sidebar";
import type { NarrationEntry } from "../../shared/canonical-types";

function makeEntry(overrides: Partial<NarrationEntry> = {}): NarrationEntry {
  return {
    id: "test_1",
    kind: "pre_scan",
    phase: null,
    summary: "Pre-scan completed with 2 clarifications.",
    detail: null,
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

describe("NarrationSidebar (#788)", () => {
  it("renders nothing when entries is empty", () => {
    const { container } = render(<NarrationSidebar entries={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("renders nothing when entries is null", () => {
    const { container } = render(<NarrationSidebar entries={null} />);
    expect(container.innerHTML).toBe("");
  });

  it("renders nothing when entries is undefined", () => {
    const { container } = render(<NarrationSidebar entries={undefined} />);
    expect(container.innerHTML).toBe("");
  });

  it("renders the sidebar with entries", () => {
    const entries: NarrationEntry[] = [
      makeEntry({ id: "e1", kind: "pre_scan", summary: "Pre-scan found 2 clarifications." }),
      makeEntry({ id: "e2", kind: "self_correction", summary: "Auto-correction applied." }),
    ];
    render(<NarrationSidebar entries={entries} />);
    expect(screen.getByTestId("section-narration-sidebar")).toBeInTheDocument();
    expect(screen.getByTestId("text-narration-count")).toHaveTextContent("2 steps");
  });

  it("shows singular step count for one entry", () => {
    render(<NarrationSidebar entries={[makeEntry()]} />);
    expect(screen.getByTestId("text-narration-count")).toHaveTextContent("1 step");
  });

  it("displays the title", () => {
    render(<NarrationSidebar entries={[makeEntry()]} title="Custom Title" />);
    expect(screen.getByText("Custom Title")).toBeInTheDocument();
  });

  it("uses default title when none provided", () => {
    render(<NarrationSidebar entries={[makeEntry()]} />);
    expect(screen.getByText("How this answer was reached")).toBeInTheDocument();
  });

  it("renders entry summaries", () => {
    const entries: NarrationEntry[] = [
      makeEntry({ id: "e1", summary: "First step summary." }),
      makeEntry({ id: "e2", summary: "Second step summary." }),
    ];
    render(<NarrationSidebar entries={entries} />);
    expect(screen.getByTestId("narration-summary-e1")).toHaveTextContent("First step summary.");
    expect(screen.getByTestId("narration-summary-e2")).toHaveTextContent("Second step summary.");
  });

  it("renders kind labels for each entry", () => {
    render(<NarrationSidebar entries={[makeEntry({ id: "e1", kind: "evidence_grounding" })]} />);
    expect(screen.getByTestId("narration-kind-e1")).toHaveTextContent("Evidence grounding");
  });

  it("toggles list visibility when header is clicked", () => {
    render(<NarrationSidebar entries={[makeEntry()]} defaultOpen={true} />);
    expect(screen.getByTestId("list-narration-entries")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-toggle-narration"));
    expect(screen.queryByTestId("list-narration-entries")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-toggle-narration"));
    expect(screen.getByTestId("list-narration-entries")).toBeInTheDocument();
  });

  it("starts collapsed when defaultOpen is false", () => {
    render(<NarrationSidebar entries={[makeEntry()]} defaultOpen={false} />);
    expect(screen.queryByTestId("list-narration-entries")).not.toBeInTheDocument();
  });

  it("expands detail on click when detail is present", () => {
    const entry = makeEntry({ id: "e1", detail: "Detailed internal information here." });
    render(<NarrationSidebar entries={[entry]} />);

    expect(screen.queryByTestId("narration-detail-e1")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-narration-expand-e1"));
    expect(screen.getByTestId("narration-detail-e1")).toHaveTextContent("Detailed internal information here.");
  });

  it("does not show detail indicator when detail is null", () => {
    const entry = makeEntry({ id: "e1", detail: null });
    render(<NarrationSidebar entries={[entry]} />);

    fireEvent.click(screen.getByTestId("button-narration-expand-e1"));
    expect(screen.queryByTestId("narration-detail-e1")).not.toBeInTheDocument();
  });

  it("renders all narration kinds with correct labels", () => {
    const kinds: Array<NarrationEntry["kind"]> = [
      "pre_scan", "self_correction", "inevitability", "constraint_extraction",
      "evidence_grounding", "phase_skipped", "fallback", "confidence_backing",
    ];
    const expectedLabels: Record<string, string> = {
      pre_scan: "Pre-scan",
      self_correction: "Self-correction",
      inevitability: "Inevitability check",
      constraint_extraction: "Constraint extraction",
      evidence_grounding: "Evidence grounding",
      phase_skipped: "Phases skipped",
      fallback: "Fallback path",
      confidence_backing: "Confidence backing",
    };
    const entries = kinds.map((kind, i) =>
      makeEntry({ id: `k${i}`, kind, summary: `Summary for ${kind}` }),
    );
    render(<NarrationSidebar entries={entries} />);
    kinds.forEach((kind, i) => {
      expect(screen.getByTestId(`narration-kind-k${i}`)).toHaveTextContent(expectedLabels[kind]);
    });
  });

  it("shows phase label when entry has a phase", () => {
    const entry = makeEntry({ id: "ep", phase: "phase_03", kind: "evidence_grounding" });
    render(<NarrationSidebar entries={[entry]} />);
    expect(screen.getByTestId("narration-kind-ep")).toHaveTextContent("phase_03");
  });
});
