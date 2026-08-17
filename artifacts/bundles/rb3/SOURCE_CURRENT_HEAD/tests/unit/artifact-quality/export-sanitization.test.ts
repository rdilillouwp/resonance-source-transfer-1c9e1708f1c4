// Task #1093 — Catch internal markers leaking into downloadable artifact
// exports. The on-screen artifact (legacy answer surface, V2
// PublicResponseCard, V2 six-section ArtifactView) is already covered by
// DOM-level "no markers leak" assertions in tasks #1089 / #1091 / #1092.
// The downloadable export pipeline (`renderArtifactAsText` +
// `renderArtifactAsPdf`, surfaced via `/api/sessions/:id/artifact.txt` and
// `/api/sessions/:id/artifact.pdf`) is the last public-output surface
// without an end-to-end leakage test. This file locks that gap.
//
// Strategy:
//   1. Build a minimal valid `ArtifactDocument` whose source string fields
//      ALL contain `<!-- BLOCK_INTERNAL -->` open + close markers around
//      readable content.
//   2. Render via the export pipeline.
//   3. Assert the produced text body contains the readable content but
//      NONE of the marker substrings (`BLOCK_INTERNAL`, `<!--`, `-->`).
//   4. Scan the raw PDF byte stream for the same forbidden substrings AND
//      re-extract page text via pdfjs-dist and assert the same — readable
//      content present, marker substrings absent.
//
// If either exporter ever drops its `sanitizeArtifactDocument` call, this
// test fails immediately on whichever stream still leaks.

import { describe, it, expect } from "vitest";
import { renderArtifactAsText } from "../../../server/lib/artifact-quality/export-text";
import { renderArtifactAsPdf } from "../../../server/lib/artifact-quality/export-pdf";
import type { ArtifactDocument } from "../../../shared/artifact-contract";
import { getDocument, type TextItem } from "pdfjs-dist/legacy/build/pdf.mjs";

const OPEN = "<!-- BLOCK_INTERNAL -->";
const CLOSE = "<!-- /BLOCK_INTERNAL -->";

/** Wrap a readable phrase with internal markers on both sides. */
function wrap(s: string): string {
  return `${OPEN}${s}${CLOSE}`;
}

/** Phrases the test guarantees survive the sanitize pass (i.e. the
 *  exporter must NOT also drop natural-language content). */
const READABLE_PHRASES: string[] = [
  "Proceed with the Northwind acquisition",
  "diligence cleared and supplier risk is contained",
  "Proceed with the term sheet this week",
  "warehouse supplier fails to renew within 30 days",
  "what it is content",
  "what holds up content",
  "what doesn't content",
  "key insight content",
  "alt-route option one",
  "verify-before-acting item one",
  "validation check one passed",
  "no contradictions detected",
  "assumption one holds",
  "strongest counter-argument summary",
  "why the counter-argument does not win",
];

/** Substrings that MUST NOT appear in either rendered output. Catches the
 *  exact regression class the task was opened for. */
const FORBIDDEN_SUBSTRINGS: readonly string[] = [
  "BLOCK_INTERNAL",
  "<!--",
  "-->",
] as const;

function buildDocWithMarkers(): ArtifactDocument {
  return {
    state: "certified",
    decisionStrength: "STRONG",
    confidenceLevel: "HIGH",
    routeFamily: "decision",
    generatedAt: "2026-04-26T00:00:00.000Z",
    identifiers: { runId: "run-1093", verifyId: "v-1093-test" },
    executiveVerdict: {
      state: "certified",
      decisionStrength: "STRONG",
      conclusionSentence: wrap("Proceed with the Northwind acquisition"),
      whySentence: wrap("diligence cleared and supplier risk is contained"),
      shareLine: wrap("Proceed with the term sheet this week"),
      falsifiability: {
        condition: wrap("the warehouse supplier fails to renew"),
        timeframe: wrap("30 days"),
        conclusionId: "run-1093#conclusion",
        rendered: wrap(
          "This conclusion would likely be wrong if the warehouse supplier fails to renew within 30 days",
        ),
      },
    },
    confidenceAndTrust: {
      confidenceLevel: "HIGH",
      decisionStrength: "STRONG",
      reason: [wrap("audited financials cleared"), wrap("customer concentration below threshold")],
      limitingFactors: [wrap("limiting factor one")],
    },
    coreAnswer: {
      whatItIs: wrap("what it is content"),
      whatHoldsUp: wrap("what holds up content"),
      whatDoesnt: wrap("what doesn't content"),
      keyInsight: wrap("key insight content"),
    },
    decisionGuidance: {
      recommendedAction: wrap("Proceed with signing the term sheet"),
      alternatives: [wrap("alt-route option one")],
      verifyBeforeActing: [wrap("verify-before-acting item one")],
      conditional: wrap("If supplier renews then proceed"),
    },
    supportingProof: {
      validationChecks: [wrap("validation check one passed")],
      contradictionCheck: wrap("no contradictions detected"),
      assumptions: [wrap("assumption one holds")],
      adversary: {
        attack: wrap("strongest counter-argument summary"),
        rebuttal: wrap("why the counter-argument does not win"),
        landed: false,
      },
    },
  };
}

/** Same shape as `buildDocWithMarkers` but with the markers manually
 *  pre-stripped. Used to prove sanitize is idempotent: rendering the
 *  marker-laden doc must produce the SAME text body as rendering this
 *  pre-stripped doc, character-for-character. */
function buildDocPreStripped(): ArtifactDocument {
  return {
    state: "certified",
    decisionStrength: "STRONG",
    confidenceLevel: "HIGH",
    routeFamily: "decision",
    generatedAt: "2026-04-26T00:00:00.000Z",
    identifiers: { runId: "run-1093", verifyId: "v-1093-test" },
    executiveVerdict: {
      state: "certified",
      decisionStrength: "STRONG",
      conclusionSentence: "Proceed with the Northwind acquisition",
      whySentence: "diligence cleared and supplier risk is contained",
      shareLine: "Proceed with the term sheet this week",
      falsifiability: {
        condition: "the warehouse supplier fails to renew",
        timeframe: "30 days",
        conclusionId: "run-1093#conclusion",
        rendered: "This conclusion would likely be wrong if the warehouse supplier fails to renew within 30 days",
      },
    },
    confidenceAndTrust: {
      confidenceLevel: "HIGH",
      decisionStrength: "STRONG",
      reason: ["audited financials cleared", "customer concentration below threshold"],
      limitingFactors: ["limiting factor one"],
    },
    coreAnswer: {
      whatItIs: "what it is content",
      whatHoldsUp: "what holds up content",
      whatDoesnt: "what doesn't content",
      keyInsight: "key insight content",
    },
    decisionGuidance: {
      recommendedAction: "Proceed with signing the term sheet",
      alternatives: ["alt-route option one"],
      verifyBeforeActing: ["verify-before-acting item one"],
      conditional: "If supplier renews then proceed",
    },
    supportingProof: {
      validationChecks: ["validation check one passed"],
      contradictionCheck: "no contradictions detected",
      assumptions: ["assumption one holds"],
      adversary: {
        attack: "strongest counter-argument summary",
        rebuttal: "why the counter-argument does not win",
        landed: false,
      },
    },
  };
}

/** Extract text from a pdfkit-produced PDF buffer using pdfjs-dist. We use
 *  the legacy build because it ships a pre-bundled CJS-friendly worker
 *  that runs in plain Node without the browser worker shim. */
async function extractTextFromPdf(buf: Buffer): Promise<string> {
  // pdfjs requires a Uint8Array view, not a Buffer (which is a subclass
  // but with mismatched typings in some pdfjs versions).
  const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const pdf = await getDocument({
    data,
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: false,
  }).promise;
  const parts: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    for (const item of content.items) {
      // TextContent.items is `Array<TextItem | TextMarkedContent>`. Only
      // TextItem has a `.str` payload — TextMarkedContent is structural
      // metadata we ignore here.
      if (isTextItem(item)) parts.push(item.str);
    }
    page.cleanup();
  }
  await pdf.destroy();
  return parts.join(" ");
}

function isTextItem(x: unknown): x is TextItem {
  return typeof x === "object" && x !== null && typeof (x as { str?: unknown }).str === "string";
}

describe("artifact-quality / export sanitization (Task #1093)", () => {
  it("renderArtifactAsText strips every BLOCK_INTERNAL marker and keeps readable content", () => {
    const doc = buildDocWithMarkers();
    const text = renderArtifactAsText(doc);

    for (const banned of FORBIDDEN_SUBSTRINGS) {
      expect(
        text.includes(banned),
        `text export leaked forbidden substring \`${banned}\``,
      ).toBe(false);
    }
    for (const phrase of READABLE_PHRASES) {
      expect(
        text.includes(phrase),
        `text export dropped readable phrase \`${phrase}\``,
      ).toBe(true);
    }
  });

  it("renderArtifactAsPdf produces a PDF whose raw bytes AND extracted text contain no BLOCK_INTERNAL markers", async () => {
    const doc = buildDocWithMarkers();
    const buf = await renderArtifactAsPdf(doc);

    // Sanity: it really is a PDF and it has reasonable size.
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buf.byteLength).toBeGreaterThan(800);

    // Raw byte-stream check — tightens the contract per task spec
    // ("the produced text + PDF byte streams contain the readable content
    //  but NO `BLOCK_INTERNAL`, `<!--`, or `-->` substrings"). Even when
    // pdfkit compresses content streams, sanitization at the doc layer
    // means the marker substrings can never enter the buffer in the
    // first place — so a substring scan over the raw bytes is a strict
    // upper bound on leakage.
    const rawAscii = buf.toString("latin1");
    for (const banned of FORBIDDEN_SUBSTRINGS) {
      expect(
        rawAscii.includes(banned),
        `pdf raw byte stream leaked forbidden substring \`${banned}\``,
      ).toBe(false);
    }

    // Extracted-text check — confirms readable content actually reaches
    // the user when they open the PDF, and acts as a second wall on the
    // marker check in case the bytes are compressed.
    const extracted = await extractTextFromPdf(buf);
    for (const banned of FORBIDDEN_SUBSTRINGS) {
      expect(
        extracted.includes(banned),
        `pdf extracted text leaked forbidden substring \`${banned}\``,
      ).toBe(false);
    }
    for (const phrase of READABLE_PHRASES) {
      expect(
        extracted.includes(phrase),
        `pdf extracted text dropped readable phrase \`${phrase}\``,
      ).toBe(true);
    }
  });

  it("text exporter is idempotent — rendering a marker-laden doc equals rendering the same doc with markers pre-stripped", () => {
    const dirtyText = renderArtifactAsText(buildDocWithMarkers());
    const cleanText = renderArtifactAsText(buildDocPreStripped());
    // Exact byte-for-byte equality — proves sanitize doesn't mangle any
    // surrounding whitespace or punctuation. (PDF byte equality is not
    // asserted because pdfkit embeds a non-deterministic creation date /
    // file ID in the PDF Info dict.)
    expect(dirtyText).toBe(cleanText);
  });

  it("sanitizer covers metadata footer fields (runId, verifyId, generatedAt, routeFamily) too", async () => {
    // Even though metadata fields normally never carry marker-shaped
    // content, the sanitizer claim is "every user-visible string field"
    // — and the export footer renders Run ID / Verify ID / Generated at.
    // This guards the narrow theoretical leak path where marker-like
    // content gets injected into a metadata field upstream.
    const doc: ArtifactDocument = {
      ...buildDocPreStripped(),
      routeFamily: wrap("decision"),
      generatedAt: wrap("2026-04-26T00:00:00.000Z"),
      identifiers: {
        runId: wrap("run-1093"),
        verifyId: wrap("v-1093-test"),
      },
    };

    const text = renderArtifactAsText(doc);
    const buf = await renderArtifactAsPdf(doc);
    const rawAscii = buf.toString("latin1");
    const extracted = await extractTextFromPdf(buf);

    for (const banned of FORBIDDEN_SUBSTRINGS) {
      expect(text.includes(banned), `text export leaked metadata marker \`${banned}\``).toBe(false);
      expect(rawAscii.includes(banned), `pdf raw bytes leaked metadata marker \`${banned}\``).toBe(false);
      expect(extracted.includes(banned), `pdf extracted text leaked metadata marker \`${banned}\``).toBe(false);
    }

    // The readable IDs themselves must still surface — the sanitizer
    // must strip ONLY the markers, never the surrounding values.
    expect(text).toContain("run-1093");
    expect(text).toContain("v-1093-test");
    expect(text).toContain("2026-04-26T00:00:00.000Z");
  });
});
