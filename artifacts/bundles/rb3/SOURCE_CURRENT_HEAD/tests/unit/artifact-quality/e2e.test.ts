// Task #963 — End-to-end artifact-quality fixtures derived from real session
// traces. Each fixture under fixtures/e2e/*.json is a `RunContext` curated
// from an `attached_assets/` trace (sessionId + tracePath in `_source`),
// fed through the live artifact builder + gate, and contract-checked
// against the same rules the synthetic suite enforces.
//
// Inspectable PDF/text/JSON renders are written to
// `test-output/artifact-quality/e2e/` so reviewers can eyeball the output
// of each real-session shape without rerunning the full pipeline.

import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  buildArtifact,
  type RunContext,
} from "../../../server/lib/artifact-quality/build-artifact";
import { renderArtifactAsText } from "../../../server/lib/artifact-quality/export-text";
import { renderArtifactAsPdf } from "../../../server/lib/artifact-quality/export-pdf";
import {
  validateArtifact,
  countWords,
  countSentences,
  BANNED_INTERNAL_VOCABULARY,
  BANNED_LANGUAGE_PATTERNS,
  TIER1_HEDGING_PATTERNS,
  DIRECT_COMMAND_PATTERNS,
  type ArtifactDocument,
  type PublicationState,
} from "../../../shared/artifact-contract";

const FIXTURES_DIR = path.resolve(__dirname, "fixtures/e2e");
const OUT_DIR = path.resolve(process.cwd(), "test-output/artifact-quality/e2e");

interface FixtureSource {
  sessionId: number;
  tracePath: string;
  captured?: string;
  note?: string;
}
type FixtureFile = RunContext & { _source: FixtureSource };

interface LoadedFixture {
  file: string;
  source: FixtureSource;
  context: RunContext;
  expectedFinalState: PublicationState;
  expectedRouteFamily: string;
}

const EXPECTATIONS: Record<string, { finalState: PublicationState; routeFamily: string }> = {
  "certified-decision-944.json":     { finalState: "certified", routeFamily: "decision" },
  "advisory-decision-962.json":      { finalState: "advisory",  routeFamily: "decision" },
  "withheld-cross-phase-10427.json": { finalState: "withheld",  routeFamily: "decision" },
  "ethics-withheld-9998.json":       { finalState: "withheld",  routeFamily: "ethics_tradeoff" },
  "structured-uncertainty-942.json": { finalState: "advisory",  routeFamily: "structured_uncertainty" },
};

function loadFixtures(): LoadedFixture[] {
  const files = fs.readdirSync(FIXTURES_DIR)
    .filter(f => f.endsWith(".json"))
    .sort();
  return files.map(file => {
    const raw = fs.readFileSync(path.join(FIXTURES_DIR, file), "utf8");
    const parsed = JSON.parse(raw) as FixtureFile;
    const { _source, ...context } = parsed;
    const expected = EXPECTATIONS[file];
    if (!expected) {
      throw new Error(
        `Fixture ${file} has no entry in EXPECTATIONS. Add one (and update the README).`,
      );
    }
    return {
      file,
      source: _source,
      context: context as RunContext,
      expectedFinalState: expected.finalState,
      expectedRouteFamily: expected.routeFamily,
    };
  });
}

beforeAll(() => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
});

async function writeRender(name: string, doc: ArtifactDocument, source: FixtureSource): Promise<{ pdfPath: string; txtPath: string; jsonPath: string }> {
  const txt = renderArtifactAsText(doc);
  const pdf = await renderArtifactAsPdf(doc);
  const txtPath = path.join(OUT_DIR, `${name}.txt`);
  const pdfPath = path.join(OUT_DIR, `${name}.pdf`);
  const jsonPath = path.join(OUT_DIR, `${name}.json`);
  const header =
    `# Source session ${source.sessionId} (${source.tracePath})\n` +
    `# Captured ${source.captured ?? "unknown"}\n` +
    (source.note ? `# ${source.note}\n` : "") +
    `\n`;
  fs.writeFileSync(txtPath, header + txt, "utf8");
  fs.writeFileSync(pdfPath, pdf);
  fs.writeFileSync(jsonPath, JSON.stringify({ _source: source, artifact: doc }, null, 2), "utf8");
  return { pdfPath, txtPath, jsonPath };
}

function assertContractRules(doc: ArtifactDocument): void {
  const ev = doc.executiveVerdict;
  // Conclusion + why ≤ 2 sentences combined; each ≤ 20 words; share ≤ 25.
  expect(countSentences(ev.conclusionSentence) + countSentences(ev.whySentence))
    .toBeLessThanOrEqual(2);
  expect(countWords(ev.conclusionSentence)).toBeLessThanOrEqual(20);
  expect(countWords(ev.whySentence)).toBeLessThanOrEqual(20);
  expect(countWords(ev.shareLine)).toBeLessThanOrEqual(25);

  const verdictText = ev.conclusionSentence + " " + ev.whySentence;
  for (const p of TIER1_HEDGING_PATTERNS) {
    p.lastIndex = 0;
    expect(p.test(verdictText)).toBe(false);
  }
  for (const p of BANNED_LANGUAGE_PATTERNS) {
    p.lastIndex = 0;
    expect(p.test(verdictText)).toBe(false);
  }

  // Banned internal vocabulary nowhere in any rendered section.
  const fullText = renderArtifactAsText(doc);
  for (const p of BANNED_INTERNAL_VOCABULARY) {
    p.lastIndex = 0;
    expect(p.test(fullText)).toBe(false);
  }

  // Adversary section is always populated (non-empty strings).
  expect(doc.supportingProof.adversary.attack.length).toBeGreaterThan(0);
  expect(doc.supportingProof.adversary.rebuttal.length).toBeGreaterThan(0);

  // Decision/Action Guidance must contain a direct command verb.
  const action = doc.decisionGuidance.recommendedAction;
  const hasCmd = DIRECT_COMMAND_PATTERNS.some(p => { p.lastIndex = 0; return p.test(action); });
  expect(hasCmd).toBe(true);

  // Text export leads with SHARE: line.
  const head = fullText.split("\n").slice(0, 6).join("\n");
  expect(head).toMatch(/^SHARE:/);
}

describe("artifact-quality / e2e fixtures from real session traces", () => {
  const fixtures = loadFixtures();

  it("loads the expected coverage matrix", () => {
    // Per task #963: 3-5 traces, including CERTIFIED, ADVISORY, WITHHELD,
    // ethics, and structured_uncertainty.
    expect(fixtures.length).toBeGreaterThanOrEqual(3);
    expect(fixtures.length).toBeLessThanOrEqual(5);
    const states = new Set(fixtures.map(f => f.expectedFinalState));
    const families = new Set(fixtures.map(f => f.expectedRouteFamily));
    expect(states.has("certified")).toBe(true);
    expect(states.has("advisory")).toBe(true);
    expect(states.has("withheld")).toBe(true);
    expect(families.has("ethics_tradeoff")).toBe(true);
    expect(families.has("structured_uncertainty")).toBe(true);
  });

  for (const fx of loadFixtures()) {
    it(`builds, validates and renders ${fx.file} (session ${fx.source.sessionId})`, async () => {
      // Provenance: every fixture must declare the trace it came from.
      expect(fx.source.sessionId).toBeGreaterThan(0);
      expect(fx.source.tracePath.startsWith("attached_assets/")).toBe(true);

      const result = buildArtifact(fx.context);

      expect(result.finalState).toBe(fx.expectedFinalState);
      expect(result.artifact.state).toBe(fx.expectedFinalState);
      expect(result.artifact.routeFamily).toBe(fx.expectedRouteFamily);
      expect(result.artifact.identifiers.runId).toBe(fx.context.runId);

      // Contract rules — same set the synthetic suite enforces, applied
      // here against artifacts built from real-session shapes.
      assertContractRules(result.artifact);

      // CERTIFIED runs must additionally pass `validateArtifact` cleanly.
      if (result.finalState === "certified") {
        const v = validateArtifact(result.artifact);
        expect(v.valid).toBe(true);
        // Strength stays STRONG only when there are no missing inputs and
        // no unresolved contradictions; the fixture matrix matches that.
        expect(["STRONG", "MODERATE"]).toContain(result.artifact.decisionStrength);
      }

      // WITHHELD runs must lower strength + confidence honestly.
      if (result.finalState === "withheld") {
        expect(result.artifact.decisionStrength).toBe("INSUFFICIENT");
        expect(result.artifact.confidenceLevel).toBe("LOW");
      }

      const baseName = fx.file.replace(/\.json$/, "");
      const paths = await writeRender(baseName, result.artifact, fx.source);
      expect(fs.existsSync(paths.pdfPath)).toBe(true);
      expect(fs.existsSync(paths.txtPath)).toBe(true);
      expect(fs.existsSync(paths.jsonPath)).toBe(true);
      // Sanity: PDF magic header + minimum size.
      const pdfBuf = fs.readFileSync(paths.pdfPath);
      expect(pdfBuf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdfBuf.byteLength).toBeGreaterThan(800);
    });
  }
});
