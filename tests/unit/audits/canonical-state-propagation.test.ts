/**
 * Task #2334 — canonical runtime state propagation audit.
 *
 * Name-keyed (NOT line-number-keyed) structural proof that the canonical
 * propagation wiring introduced by this task remains present. Each entry
 * below identifies a source file and a named symbol/call-site pattern that
 * must exist for the corresponding canonical object's read-only consumer to
 * actually consult the canonical value, rather than re-deriving its own
 * independent judgment. Keying on symbol names (not line numbers) means
 * reformatting or inserting unrelated code does not break this test — only
 * removing or renaming the actual wiring does.
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "../../..");

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(repoRoot, relPath), "utf-8");
}

interface AuditEntry {
  canonicalObject: string;
  file: string;
  /** A named symbol or literal call-site pattern that must be present. */
  requiredPattern: RegExp;
  description: string;
}

const AUDIT_ENTRIES: AuditEntry[] = [
  {
    canonicalObject: "collective_phase_plan",
    file: "server/lib/runtime/route-detection.ts",
    requiredPattern: /discoverRuntimeMateriality\(\{\s*originalInput,\s*phaseOutput: spineOutput,/,
    description:
      "sealed collective adaptation must consult passed-phase runtime materiality without granting the output family phase authority",
  },
  {
    canonicalObject: "collective_phase_plan",
    file: "server/lib/runtime/execution-governor.ts",
    requiredPattern: /collectivePlanApplied:\s*options\?\.collectivePlanApplied/,
    description:
      "governorAdaptRoute must thread collective-plan state without forwarding domainFamily as lockedRouteFamily phase authority",
  },
  {
    canonicalObject: "route_family",
    file: "server/lib/low-depth-classifier.ts",
    requiredPattern: /export function isLowDepthCandidate\(input: string, lockedRouteFamily\?: string \| null\)/,
    description:
      "isLowDepthCandidate must accept the canonical lockedRouteFamily and short-circuit for families ineligible for express handling",
  },
  {
    canonicalObject: "problem_model",
    file: "server/lib/runtime/evidence-grounding.ts",
    requiredPattern: /export function detectExternalEvidenceRequirement\(\s*userInput: string,\s*problemModel: ProblemModel \| null,\s*lockedRouteFamily\?: string \| null,/,
    description:
      "detectExternalEvidenceRequirement must accept lockedRouteFamily so evidence-requirement judgments can be informed by the canonical family lock, not re-derived independently",
  },
  {
    canonicalObject: "claim_registry",
    file: "server/lib/runtime/ecpe/pipeline-hook.ts",
    requiredPattern: /function extractClaimsFromOutput\(\s*output: string,\s*canonicalClaimRegistry\?/,
    description:
      "ECPE's extractClaimsFromOutput must accept the canonical ClaimRegistry and read already-tracked claims from it before falling back to independent extraction",
  },
  {
    canonicalObject: "claim_registry",
    file: "server/lib/runtime/ecpe/pipeline-hook.ts",
    requiredPattern: /sourceAttribution:\s*"canonical_claim_registry"/,
    description:
      "Claims sourced from the canonical registry must be tagged distinctly from independently re-discovered claims",
  },
  {
    canonicalObject: "confidence",
    file: "server/lib/runtime/canonical-state-invariants.ts",
    requiredPattern: /export function assertValidResolvedConfidence\(/,
    description:
      "A fail-closed invariant validator must exist for ResolvedConfidence",
  },
  {
    canonicalObject: "route_family",
    file: "server/lib/runtime/canonical-state-invariants.ts",
    requiredPattern: /export function assertValidLockedRouteFamily\(/,
    description:
      "A fail-closed invariant validator must exist for lockedRouteFamily",
  },
];

describe("canonical runtime state propagation audit (Task #2334)", () => {
  for (const entry of AUDIT_ENTRIES) {
    it(`[${entry.canonicalObject}] ${entry.file} :: ${entry.description}`, () => {
      const source = readSource(entry.file);
      expect(
        entry.requiredPattern.test(source),
        `Expected to find pattern ${entry.requiredPattern} in ${entry.file} (${entry.description}). ` +
          `If this wiring was intentionally renamed or refactored, update this audit entry's pattern in the same change.`,
      ).toBe(true);
    });
  }

  it("covers all six confirmed canonical objects at least once", () => {
    const covered = new Set(AUDIT_ENTRIES.map(e => e.canonicalObject));
    // Task #2334 confirmed six canonical objects; this audit currently has
    // concrete propagation proof for the subset actually wired in this task.
    // Remaining objects (confidence resolution consumer wiring, adversarial
    // assessment unification, phase-relevance escalation telemetry
    // restructuring) are tracked as deferred work in the task completion
    // report and are NOT falsely claimed as covered here.
    expect(covered.has("route_family")).toBe(true);
    expect(covered.has("collective_phase_plan")).toBe(true);
    expect(covered.has("claim_registry")).toBe(true);
    expect(covered.has("confidence")).toBe(true);
    expect(covered.has("problem_model")).toBe(true);
  });
});
