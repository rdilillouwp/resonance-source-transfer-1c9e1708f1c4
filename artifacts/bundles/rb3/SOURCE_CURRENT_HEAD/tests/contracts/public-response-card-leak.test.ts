/**
 * Contract (task #775): the rendered DOM of `PublicResponseCard` must
 * contain NO internal phase, layer, governor, validator, or other engine
 * terminology — across both the preview corpus AND the benchmark
 * walkthrough corpus.
 *
 * Runs in vitest's default `node` environment via `react-dom/server`'s
 * static markup renderer; no jsdom required.
 */

import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  PublicResponseCard,
  CHALLENGE_BLOCK_LABEL_DEFAULT,
  BLOCK_TITLES,
} from "../../client/src/components/PublicResponseCard";
import { PUBLIC_RESPONSE_FIXTURES } from "../../client/src/lib/public-response-fixtures";
import { BANNED_PUBLIC_LANGUAGE } from "../../client/src/lib/banned-public-language";
import type {
  PublicResponse,
  ConfidencePosture,
} from "../../shared/canonical-types";

function render(response: PublicResponse, challengeLabel?: string): string {
  return renderToStaticMarkup(
    createElement(PublicResponseCard, { response, challengeLabel }),
  );
}

function findOffenders(html: string): string[] {
  const offenders: string[] = [];
  for (const pattern of BANNED_PUBLIC_LANGUAGE) {
    pattern.lastIndex = 0;
    const m = pattern.exec(html);
    if (m) offenders.push(`${pattern} matched "${m[0]}"`);
  }
  return offenders;
}

function assertCleanHtml(html: string, label: string) {
  const offenders = findOffenders(html);
  expect(
    offenders,
    `${label}: rendered DOM contained banned terms\n${offenders.join("\n")}`,
  ).toEqual([]);
}

// ---------------------------------------------------------------------------
// Benchmark corpus: pull every walkthrough case and synthesize a
// PublicResponse out of the public-safe fields (idealOutput, missing
// inputs, etc). Renders each through the card and asserts no banned
// strings leak into the resulting DOM.
// ---------------------------------------------------------------------------

interface BenchmarkCase {
  id: string;
  input: string;
  idealOutput?: string;
  recommendedBand?: string;
  violationNotes?: string;
}

const BAND_TO_POSTURE: Record<string, ConfidencePosture> = {
  low: "not_enough_signal",
  qualified: "useful_but_conditional",
  strong: "strongly_supported",
};

function loadBenchmarkCases(): BenchmarkCase[] {
  const path = resolve(__dirname, "../benchmarks/output-corpus/walkthrough-v1.json");
  const raw = readFileSync(path, "utf8");
  const parsed = JSON.parse(raw) as { cases?: BenchmarkCase[] };
  return Array.isArray(parsed.cases) ? parsed.cases : [];
}

function benchmarkCaseToResponse(c: BenchmarkCase): PublicResponse {
  const posture =
    (c.recommendedBand && BAND_TO_POSTURE[c.recommendedBand]) ?? "useful_but_conditional";
  // Split idealOutput into a primary paragraph + bullet-style follow-ons.
  const lines = (c.idealOutput ?? "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const answer = lines[0] ?? c.input;
  const tail = lines.slice(1);
  return {
    answer,
    confidencePosture: posture,
    confidenceReason:
      "Synthesized from benchmark corpus walkthrough for leak-test rendering.",
    whyImLeaningThisWay: tail.length > 0 ? tail : undefined,
    whatINeedFromYouNext:
      posture === "not_enough_signal" || posture === "useful_but_conditional"
        ? ["What is the binding constraint here?"]
        : undefined,
  };
}

describe("Contract: PublicResponseCard renders no internal labels", () => {
  for (const fixture of PUBLIC_RESPONSE_FIXTURES) {
    it(`preview fixture "${fixture.id}" renders only public-safe language`, () => {
      assertCleanHtml(render(fixture.response), `preview:${fixture.id}`);
    });
  }

  const benchmarkCases = loadBenchmarkCases();
  it("benchmark corpus is non-empty (sanity)", () => {
    expect(benchmarkCases.length).toBeGreaterThan(0);
  });
  for (const c of benchmarkCases) {
    it(`benchmark case "${c.id}" renders only public-safe language`, () => {
      assertCleanHtml(render(benchmarkCaseToResponse(c)), `benchmark:${c.id}`);
    });
  }

  it("renders the canonical seven-block headings in order (when fields populate)", () => {
    const fixture = PUBLIC_RESPONSE_FIXTURES.find((f) => f.id === "qualified-business")!;
    const html = render(fixture.response);
    const ordered = [
      BLOCK_TITLES.answer,
      `${BLOCK_TITLES.posture}:`,
      BLOCK_TITLES.why,
      BLOCK_TITLES.weakens,
      CHALLENGE_BLOCK_LABEL_DEFAULT,
      // disagreement block sits between challenge and change — only renders
      // when the optional `disagreement` field is present (task #964).
      BLOCK_TITLES.change,
      BLOCK_TITLES.next,
    ].map((s) => s.replace(/'/g, "&#x27;"));
    let cursor = 0;
    for (const heading of ordered) {
      const idx = html.indexOf(heading, cursor);
      expect(idx, `expected "${heading}" to appear after position ${cursor}`).toBeGreaterThanOrEqual(0);
      cursor = idx + heading.length;
    }
  });

  it("failure-state preserves canonical block order for any blocks present", () => {
    // Build a synthetic failure case that DOES populate every block, to
    // prove the canonical order is preserved (failure styling is a frame
    // and per-block emphasis only — never a reorder/relabel).
    const populated: PublicResponse = {
      answer: "Stabilize information first; the choice belongs in week two.",
      confidencePosture: "not_enough_signal",
      confidenceReason: "Numbers needed for the call aren't on the page.",
      whyImLeaningThisWay: ["Sequencing buys optionality cheaply."],
      whatWeakensThisAnswer: ["Cash on hand is unknown."],
      whatYouMayBeGettingWrong: ["The 72-hour window is for stabilization, not strategy."],
      whatWouldChangeThisAnswer: ["A confirmed runway figure."],
      whatINeedFromYouNext: ["Current cash on hand."],
    };
    const html = render(populated);
    const ordered = [
      "Held back honestly",
      BLOCK_TITLES.answer,
      `${BLOCK_TITLES.posture}:`,
      BLOCK_TITLES.why,
      BLOCK_TITLES.weakens,
      CHALLENGE_BLOCK_LABEL_DEFAULT,
      BLOCK_TITLES.change,
      BLOCK_TITLES.next,
    ].map((s) => s.replace(/'/g, "&#x27;"));
    let cursor = 0;
    for (const heading of ordered) {
      const idx = html.indexOf(heading, cursor);
      expect(idx, `expected "${heading}" after pos ${cursor}`).toBeGreaterThanOrEqual(0);
      cursor = idx + heading.length;
    }
  });

  it("failure-state surfaces the held-back banner above the seven blocks", () => {
    const fixture = PUBLIC_RESPONSE_FIXTURES.find((f) => f.id === "low-honest-failure")!;
    const html = render(fixture.response);
    const banner = html.indexOf("Held back honestly");
    const posture = html.indexOf(BLOCK_TITLES.posture);
    expect(banner).toBeGreaterThanOrEqual(0);
    expect(posture).toBeGreaterThan(banner);
  });

  it("disagreement block (task #964) renders between challenge and change blocks", () => {
    const fixture = PUBLIC_RESPONSE_FIXTURES.find((f) => f.id === "edge-disagreement")!;
    const html = render(fixture.response);
    const ordered = [
      `${BLOCK_TITLES.posture}:`,
      BLOCK_TITLES.weakens,
      BLOCK_TITLES.disagreement,
      BLOCK_TITLES.change,
    ].map((s) => s.replace(/'/g, "&#x27;"));
    let cursor = 0;
    for (const heading of ordered) {
      const idx = html.indexOf(heading, cursor);
      expect(idx, `expected "${heading}" after pos ${cursor}`).toBeGreaterThanOrEqual(0);
      cursor = idx + heading.length;
    }
    // Both paths and the resolution must be in the rendered DOM.
    expect(html).toContain("Path A");
    expect(html).toContain("Path B");
    expect(html).toContain("Resolution");
    assertCleanHtml(html, "disagreement-fixture");
  });

  it("disagreement block is OMITTED when the field is absent (rare-signal rule)", () => {
    const fixture = PUBLIC_RESPONSE_FIXTURES.find((f) => f.id === "qualified-business")!;
    const html = render(fixture.response);
    expect(html).not.toContain(BLOCK_TITLES.disagreement);
  });

  it("challenge block uses the configured label", () => {
    const fixture = PUBLIC_RESPONSE_FIXTURES.find((f) => f.id === "edge-many-challenges")!;
    const customLabel = "Worth pushing back on";
    const html = render(fixture.response, customLabel);
    expect(html).toContain(customLabel);
    expect(html).not.toContain(CHALLENGE_BLOCK_LABEL_DEFAULT);
  });

  it("never renders an empty supporting block when its field is missing", () => {
    const fixture = PUBLIC_RESPONSE_FIXTURES.find((f) => f.id === "edge-missing-fields")!;
    const html = render(fixture.response);
    expect(html).not.toContain(BLOCK_TITLES.why.replace(/'/g, "&#x27;"));
    expect(html).not.toContain(BLOCK_TITLES.weakens);
    expect(html).not.toContain(BLOCK_TITLES.next);
    expect(html).not.toContain(CHALLENGE_BLOCK_LABEL_DEFAULT);
  });
});
