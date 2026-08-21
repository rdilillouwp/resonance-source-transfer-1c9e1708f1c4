import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AnalysisInProgressPanel } from "@/components/home/analysis-in-progress-panel";
import type { PublicStatus } from "@/components/home/types";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

function makeStatus(): PublicStatus {
  return {
    completedCount: 0,
    routePhaseCount: 10,
    synthesisInProgress: false,
    phaseTimeline: [],
  } as PublicStatus;
}

describe("AnalysisInProgressPanel — stalled execution outcome", () => {
  it("shows an interrupted outcome and no ETA after a phase-0 recovery", () => {
    render(
      <AnalysisInProgressPanel
        runState="failed"
        status={makeStatus()}
        elapsedSeconds={602}
        etaSecs="imminent"
        isAdmin={false}
        sessionId={3107}
      />,
    );

    expect(screen.getByTestId("badge-status")).toHaveTextContent("Interrupted");
    expect(screen.getByTestId("text-subheader")).toHaveTextContent(
      "Analysis stopped before a result was ready",
    );
    expect(screen.getByText("Analysis interrupted — output not available")).toBeInTheDocument();
    expect(screen.queryByTestId("text-session-eta")).not.toBeInTheDocument();
    expect(screen.queryByTestId("panel-safe-to-close")).not.toBeInTheDocument();
  });
});