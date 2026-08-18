import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(
  join(process.cwd(), "server/lib/runtime/phase-controller.ts"),
  "utf8",
);

describe("collective scheduler wiring", () => {
  it("serial dispatch executes the scheduler-selected phase index", () => {
    expect(source).toContain("const runOneSingle = async (phaseId: string, phaseIdx: number)");
    expect(source).toMatch(/opts\?\.rawUserPrompt,\s*phaseIdx, false, undefined,/s);
    expect(source).toContain("runOneSingle(phaseId, phaseIdx)");
    expect(source).toContain("runOneParallel(_tailPhaseId, _tailPhaseIdx)");
  });

  it("only parallel-group invocations delegate progress writes to the coordinator", () => {
    expect(source).toMatch(/const _coordinatorOwnsProgress =\s*_internalGroupPhaseIndex !== undefined && _internalGroupStartIndex !== undefined;/s);
    expect(source).toContain("else if (_coordinatorOwnsProgress && !isHardlocked)");
  });


  it("uses durable completion rather than a stale coordinator index for collective resume", () => {
    expect(source).toContain("const _groupDurablyComplete = group.every((phaseId) => _durablyCompletedPhaseIds.has(phaseId))");
    expect(source).toMatch(/const _indexEligibleGroup = _collectivePlanRuntime\s*\? group\s*:/s);
  });

  it("advances the parallel coordinator after every terminal group disposition", () => {
    expect(source).toContain("const _coordinatorDisposition = classifySchedulerGroupDisposition(groupResults)");
    expect(source).toContain('_coordinatorDisposition === "continue" || _coordinatorDisposition === "continue_with_failures"');
  });

  it("serial tails reuse the group lock instead of contending with their own coordinator", () => {
    expect(source).toContain("const _tailResult = await runOneParallel(_tailPhaseId, _tailPhaseIdx)");
  });

  it("continues independent plan work after a terminal non-lock phase failure", () => {
    expect(source).toContain('action: "phase_group_execution_failed_continuing"');
    expect(source).toContain('if (_groupDisposition === "continue_with_failures")');
    expect(source).toContain('terminal_phase_disposition_continue_independent_plan');
  });

  it("does not count a group done until after successful/degraded disposition", () => {
    const loopStart = source.indexOf("for (let _groupQueueIndex = 0; _groupQueueIndex < groups.length; _groupQueueIndex++)");
    const disposition = source.indexOf("const _groupDisposition = classifySchedulerGroupDisposition", loopStart);
    const increment = source.indexOf("_expoGroupsDoneCount++;", disposition);
    expect(loopStart).toBeGreaterThanOrEqual(0);
    expect(disposition).toBeGreaterThan(loopStart);
    expect(increment).toBeGreaterThan(disposition);
  });
  it("counts degraded terminal progress as completed in route-level compatibility accounting", () => {
    const routesSource = readFileSync(join(process.cwd(), "server/routes.ts"), "utf8");
    expect(routesSource.match(/_ev\.status === "passed" \|\| _ev\.status === "degraded"/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

});
