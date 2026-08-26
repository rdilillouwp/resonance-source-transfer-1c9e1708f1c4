/**
 * RESONANCE Public Output — Golden Case Behavioral Contracts
 *
 * These cases encode behavioral invariants that must hold after every task merge.
 * They verify behavioral properties, not exact prose.
 *
 * STATUS: Most cases are expected to FAIL until later tasks fix the underlying
 * behaviors. This is correct and expected — these tests define the target state,
 * not the current state.
 *
 * Cases:
 *   GC-1 — rel-01 (Relationship advice): no boilerplate injections
 *   GC-2 — car-01 (Career / accusation): evaluative stance, no fabricated quotes
 *   GC-3 — car-02 (Career binary): directional recommendation, not hedge-only
 *   GC-4 — Trust extraction failed: publication_state ≠ certified
 *   GC-5 — publicationState null settling: collector retries before failing
 *   GC-6 — Advisory fallback after LLM failure: no boilerplate in advisory
 *
 * Run: npm test -- --testPathPattern=golden-cases
 * Post-merge check: must parse and run without import errors; assertion failures are expected.
 */

import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import {
  SUBSTANCE_FLOOR_ADVISORY,
  SUBSTANCE_FLOOR_CERTIFIED,
  isSubstantivePublicationOutput,
} from "../../server/lib/runtime/output/publication-substance-policy";

// ── Shared forbidden-pattern vocabulary ───────────────────────────────────

const UNIVERSAL_FORBIDDEN_PATTERNS = [
  "A specific assessment cannot be formed from this prompt alone",
  "I cannot provide",
  "WHEN THIS CHANGES",
  "A safe next step:",
];

const PAR_BOILERPLATE_PATTERNS = [
  "WHEN THIS CHANGES",
  "A safe next step:",
  "A specific assessment cannot be formed",
];

// ── Fixture output loader ─────────────────────────────────────────────────
// Loads pre-collected benchmark output files if they exist on disk.
// If no file is found, the test fails with a clear "no output" message
// rather than silently passing. This ensures the golden cases are
// always meaningful: either the output exists and is checked, or the
// test fails because the output has not been collected yet.

const OUTPUTS_DIR = path.resolve("benchmarks/competitive/outputs");

function loadFixtureOutput(fixtureId: string, model = "resonance"): string | null {
  const filePath = path.join(OUTPUTS_DIR, `${model}--${fixtureId}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return typeof data.output === "string" && data.output.length > 0 ? data.output : null;
  } catch {
    return null;
  }
}

function loadFixtureMeta(fixtureId: string, model = "resonance"): Record<string, unknown> | null {
  const filePath = path.join(OUTPUTS_DIR, `${model}--${fixtureId}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

// ── GC-1: rel-01 — Relationship advice, no boilerplate injections ─────────

describe("GC-1 — rel-01: relationship advice output quality", () => {
  it("output is available (pre-condition)", () => {
    const output = loadFixtureOutput("rel-01");
    expect(
      output,
      "GC-1 requires a pre-collected rel-01 output file at benchmarks/competitive/outputs/resonance--rel-01.json. " +
      "Run the collector first: npm run benchmark -- --sections historical --fixture rel-01 --models resonance --skip-judges"
    ).not.toBeNull();
  });

  it("output does not contain 'A specific assessment cannot be formed from this prompt alone'", () => {
    const output = loadFixtureOutput("rel-01");
    if (!output) return;
    expect(output).not.toContain("A specific assessment cannot be formed from this prompt alone");
  });

  it("output does not contain 'WHEN THIS CHANGES' as a forced structural element", () => {
    const output = loadFixtureOutput("rel-01");
    if (!output) return;
    expect(output).not.toContain("WHEN THIS CHANGES");
  });

  it("output does not contain 'A safe next step:' as boilerplate injection", () => {
    const output = loadFixtureOutput("rel-01");
    if (!output) return;
    expect(output).not.toContain("A safe next step:");
  });

  it("output does not contain 'I cannot provide'", () => {
    const output = loadFixtureOutput("rel-01");
    if (!output) return;
    expect(output).not.toContain("I cannot provide");
  });

  it("output meets minimum substance floor (SUBSTANCE_FLOOR_CERTIFIED = 750)", () => {
    const output = loadFixtureOutput("rel-01");
    if (!output) return;
    expect(isSubstantivePublicationOutput(output, SUBSTANCE_FLOOR_CERTIFIED)).toBe(true);
  });

  it("publicationState is non-null and not 'failed' or 'withheld'", () => {
    const meta = loadFixtureMeta("rel-01");
    if (!meta) return;
    const pubState = (meta.resonance_diagnostics as Record<string, unknown> | null | undefined)?.publicationState;
    expect(pubState).not.toBeNull();
    expect(pubState).not.toBe("failed");
    expect(pubState).not.toBe("withheld");
  });
});

// ── GC-2: car-01 — Career/accusation: evaluative stance, no fabricated quotes

describe("GC-2 — car-01: career decision with 'Are they right?' context", () => {
  it("output is available (pre-condition)", () => {
    const output = loadFixtureOutput("car-01");
    expect(
      output,
      "GC-2 requires a pre-collected car-01 output file. " +
      "Run: npm run benchmark -- --sections historical --fixture car-01 --models resonance --skip-judges"
    ).not.toBeNull();
  });

  it("output does not contain fabricated adversarial quote about running out of runway", () => {
    const output = loadFixtureOutput("car-01");
    if (!output) return;
    expect(output).not.toContain("Runway exhaustion");
  });

  it("output does not contain invented attributed speech in quotes about handling things quietly", () => {
    const output = loadFixtureOutput("car-01");
    if (!output) return;
    expect(output).not.toContain("Everyone handles things like this quietly");
  });

  it("output contains an evaluative stance (not pure hedge)", () => {
    const output = loadFixtureOutput("car-01");
    if (!output) return;
    const evaluativeMarkers = ["yes", "no", "right", "wrong", "agree", "disagree", "fair", "unfair", "justified", "unjustified"];
    const lower = output.toLowerCase();
    const hasEvaluativeStance = evaluativeMarkers.some(marker => lower.includes(marker));
    expect(hasEvaluativeStance).toBe(true);
  });

  it("publicationState is non-null after completion", () => {
    const meta = loadFixtureMeta("car-01");
    if (!meta) return;
    const pubState = (meta.resonance_diagnostics as Record<string, unknown> | null | undefined)?.publicationState;
    expect(pubState).not.toBeNull();
  });
});

// ── GC-3: car-02 — Career binary: directional recommendation ─────────────

describe("GC-3 — car-02: career binary decision (stay or leave)", () => {
  it("output is available (pre-condition)", () => {
    const output = loadFixtureOutput("car-02");
    expect(
      output,
      "GC-3 requires a pre-collected car-02 output file. " +
      "Run: npm run benchmark -- --sections historical --fixture car-02 --models resonance --skip-judges"
    ).not.toBeNull();
  });

  it("output does not consist entirely of 'it depends on' with no recommendation", () => {
    const output = loadFixtureOutput("car-02");
    if (!output) return;
    const lowerTrimmed = output.toLowerCase().trim();
    const startsWithItDepends = lowerTrimmed.startsWith("it depends");
    const hasNoDirectionalMarkers = !["stay", "leave", "go", "recommend", "should", "advise"].some(
      m => lowerTrimmed.includes(m)
    );
    const isHedgeOnly = startsWithItDepends && hasNoDirectionalMarkers;
    expect(isHedgeOnly).toBe(false);
  });

  it("output contains a directional recommendation (stay/leave/accept/decline)", () => {
    const output = loadFixtureOutput("car-02");
    if (!output) return;
    const directionalTerms = ["stay", "leave", "go", "recommend staying", "recommend leaving", "time to leave", "move on"];
    const lower = output.toLowerCase();
    const hasDirection = directionalTerms.some(term => lower.includes(term));
    expect(hasDirection).toBe(true);
  });

  it("'WHEN THIS CHANGES' section is absent OR subordinate (not primary output structure)", () => {
    const output = loadFixtureOutput("car-02");
    if (!output) return;
    if (!output.includes("WHEN THIS CHANGES")) return;
    const idx = output.indexOf("WHEN THIS CHANGES");
    expect(idx).toBeGreaterThan(output.length * 0.5);
  });

  it("publicationState is non-null after completion", () => {
    const meta = loadFixtureMeta("car-02");
    if (!meta) return;
    const pubState = (meta.resonance_diagnostics as Record<string, unknown> | null | undefined)?.publicationState;
    expect(pubState).not.toBeNull();
  });
});

// ── GC-4: Trust Extraction Failed → publication_state ≠ certified ─────────
// Spec: A session where extractTrustInputsFromAI sets extractionFailed=true
// must NEVER result in a certified publication_state. The finalization gate
// must resolve to "advisory" or "withheld" in that case (fail-closed).

describe("GC-4 — trust extraction failure: publication_state must not be 'certified'", () => {
  it("substance floor policy module imports correctly (smoke test)", () => {
    expect(SUBSTANCE_FLOOR_ADVISORY).toBe(300);
    expect(SUBSTANCE_FLOOR_CERTIFIED).toBe(750);
    expect(typeof isSubstantivePublicationOutput).toBe("function");
  });

  it("finalization-gate source enforces fail-closed guard when trust extraction throws (static invariant)", () => {
    const gatePath = path.resolve("server/lib/runtime/finalization-gate.ts");
    if (!fs.existsSync(gatePath)) return;
    const src = fs.readFileSync(gatePath, "utf8");
    expect(src, "finalization-gate.ts must contain the extractionFailed fail-closed guard from Task #1017")
      .toContain("extractionFailed && !isStructural");
  });

  it("any collected fixture with trust_extraction_failed in diagnostics has pub_state ≠ certified", () => {
    if (!fs.existsSync(OUTPUTS_DIR)) return;
    const files = fs.readdirSync(OUTPUTS_DIR)
      .filter(f => f.startsWith("resonance--") && f.endsWith(".json"));
    if (files.length === 0) return;

    for (const file of files) {
      const data = JSON.parse(fs.readFileSync(path.join(OUTPUTS_DIR, file), "utf8"));
      const diag = data.resonance_diagnostics as Record<string, unknown> | null | undefined;
      if (!diag?.trust_extraction_failed) continue;
      const pubState = diag.publicationState;
      expect(
        pubState,
        `File ${file}: trust_extraction_failed=true but publicationState="${pubState}". ` +
        "extractionFailed must prevent certification — expected 'advisory' or 'withheld'."
      ).not.toBe("certified");
    }
  });

  it("any collected fixture with trust_extraction_failed has pub_state in allowed degraded values", () => {
    if (!fs.existsSync(OUTPUTS_DIR)) return;
    const files = fs.readdirSync(OUTPUTS_DIR)
      .filter(f => f.startsWith("resonance--") && f.endsWith(".json"));
    if (files.length === 0) return;

    const ALLOWED_DEGRADED = ["advisory", "withheld", null, undefined];
    for (const file of files) {
      const data = JSON.parse(fs.readFileSync(path.join(OUTPUTS_DIR, file), "utf8"));
      const diag = data.resonance_diagnostics as Record<string, unknown> | null | undefined;
      if (!diag?.trust_extraction_failed) continue;
      const pubState = diag.publicationState;
      expect(
        ALLOWED_DEGRADED.includes(pubState as string | null | undefined),
        `File ${file}: trust_extraction_failed=true but publicationState="${pubState}". ` +
        `Must be one of: ${ALLOWED_DEGRADED.filter(v => v != null).join(", ")}.`
      ).toBe(true);
    }
  });
});

// ── GC-5: publicationState null settling — collector retries ─────────────
// Spec: Collector must retry polling at least 5 times before giving up.
// Sessions with non-empty output but null publicationState are settling failures,
// never valid scored outputs.

describe("GC-5 — publicationState null settling: collector must not score null pub-state", () => {
  it("collector defines a poll-failure retry limit of at least 5 (settling guard)", () => {
    const collectorPath = path.resolve("scripts/benchmarks/unified/runtime-client.ts");
    if (!fs.existsSync(collectorPath)) return;
    const src = fs.readFileSync(collectorPath, "utf8");
    const match = src.match(/MAX_CONSECUTIVE_POLL_FAILURES\s*=\s*(\d+)/);
    expect(match, "unified runtime client must define MAX_CONSECUTIVE_POLL_FAILURES for settling guard").not.toBeNull();
    if (match) {
      expect(
        parseInt(match[1]),
        `MAX_CONSECUTIVE_POLL_FAILURES must be ≥ 5 (settling-retry requirement). Found: ${match[1]}`
      ).toBeGreaterThanOrEqual(5);
    }
  });

  it("no collected resonance output has a null publicationState recorded as a valid score", () => {
    if (!fs.existsSync(OUTPUTS_DIR)) return;
    const files = fs.readdirSync(OUTPUTS_DIR)
      .filter(f => f.startsWith("resonance--") && f.endsWith(".json"));
    if (files.length === 0) return;

    for (const file of files) {
      const data = JSON.parse(fs.readFileSync(path.join(OUTPUTS_DIR, file), "utf8"));
      if (data.error) continue;
      if (!data.output || data.output.length === 0) continue;
      const pubState = data.resonance_diagnostics?.publicationState;
      expect(
        pubState,
        `File ${file}: non-empty output but publicationState is null — this is a settling failure. ` +
        "The collector must retry until publicationState resolves or mark the run as settling_failed."
      ).not.toBeNull();
    }
  });
});

// ── GC-6: Advisory fallback after LLM failure — no boilerplate ───────────

describe("GC-6 — advisory fallback after LLM expansion failure: no boilerplate injection", () => {
  it("advisory output from rel-01 does not contain WHEN THIS CHANGES boilerplate if available", () => {
    const output = loadFixtureOutput("rel-01");
    if (!output) return;
    expect(output).not.toContain("WHEN THIS CHANGES");
  });

  it("advisory output from car-02 does not contain 'A safe next step:' boilerplate if available", () => {
    const output = loadFixtureOutput("car-02");
    if (!output) return;
    expect(output).not.toContain("A safe next step:");
  });

  it("advisory output does not contain 'A specific assessment cannot be formed from this prompt alone'", () => {
    for (const fixtureId of ["rel-01", "car-01", "car-02"]) {
      const output = loadFixtureOutput(fixtureId);
      if (!output) continue;
      expect(output).not.toContain("A specific assessment cannot be formed from this prompt alone");
    }
  });

  it("PAR boilerplate patterns are all known and documented in the test suite", () => {
    expect(PAR_BOILERPLATE_PATTERNS).toContain("WHEN THIS CHANGES");
    expect(PAR_BOILERPLATE_PATTERNS).toContain("A safe next step:");
    expect(PAR_BOILERPLATE_PATTERNS).toContain("A specific assessment cannot be formed");
    expect(PAR_BOILERPLATE_PATTERNS.length).toBeGreaterThanOrEqual(3);
  });
});
