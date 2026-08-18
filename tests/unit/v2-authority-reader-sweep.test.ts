// Task #1262 — Reader-authority sweep.
// A. Display surfaces import + call getCanonicalFinalAnswer and never
//    read AI-envelope V1 fields directly. Assembler seam:
//    ConfidenceResolutionInput.canonicalFinalAnswer.
// B. Decision-logic files (resolver, phase-controller, finalization-gate,
//    terminal-authority) never use getCanonical* helpers and never read
//    V1 fields. They operate on V2 terminalOutcome only.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, ""))
    .join("\n");
}

function isInString(line: string, idx: number): boolean {
  let inD = false, inS = false, inB = false;
  for (let i = 0; i < idx; i += 1) {
    const ch = line[i];
    if (i > 0 && line[i - 1] === "\\") continue;
    if (ch === '"' && !inS && !inB) inD = !inD;
    else if (ch === "'" && !inD && !inB) inS = !inS;
    else if (ch === "`" && !inD && !inS) inB = !inB;
  }
  return inD || inS || inB;
}

const AI_VAR =
  "(?:ai|AI|sessionAI|aiData|currentAi|currentAI|adaptiveIntelligence|aiObj|aiPayload|aiEnvelope|aiForView|existingAi|existingAI|_qgAi)";
const FORBIDDEN_FIELDS = "(?:finalPublicAnswer|finalPublicAnswerSource|publicationState)";
const V1_DOT_RE = new RegExp(`\\b${AI_VAR}\\.${FORBIDDEN_FIELDS}\\b`);
const V1_BRACKET_RE = new RegExp(
  `\\b${AI_VAR}\\[\\s*(?:["'\`])(?:finalPublicAnswer|finalPublicAnswerSource|publicationState)(?:["'\`])\\s*\\]`,
);
const V1_DESTRUCTURE_RE = new RegExp(
  `\\{[^{}\\n]*\\b(?:finalPublicAnswer|finalPublicAnswerSource|publicationState)\\b[^{}\\n]*\\}\\s*=\\s*${AI_VAR}\\b`,
);

type Hit = {
  file: string;
  lineNo: number;
  kind: "helper-import" | "helper-call" | "v1-read";
  snippet: string;
};

function scan(file: string): Hit[] {
  const src = stripComments(read(file));
  const lines = src.split("\n");
  const out: Hit[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const ln = lines[i];
    if (!ln.trim()) continue;
    if (
      /from\s+["']@shared\/v2-output-authority["']/.test(ln) ||
      /from\s+["'](?:\.\.\/)+shared\/v2-output-authority["']/.test(ln) ||
      /import\(\s*["']@shared\/v2-output-authority["']\s*\)/.test(ln) ||
      /^\s*getCanonical(?:FinalAnswer|FinalAnswerSource|PublicationState|FinalAnswerTagged),?\s*$/.test(ln)
    ) {
      out.push({ file, lineNo: i + 1, kind: "helper-import", snippet: ln.trim() });
    }
    if (
      /\bgetCanonicalFinalAnswer\s*\(/.test(ln) ||
      /\bgetCanonicalFinalAnswerSource\s*\(/.test(ln) ||
      /\bgetCanonicalPublicationState\s*\(/.test(ln) ||
      /\bgetCanonicalFinalAnswerTagged\s*\(/.test(ln)
    ) {
      out.push({ file, lineNo: i + 1, kind: "helper-call", snippet: ln.trim() });
    }
    const m1 = V1_DOT_RE.exec(ln);
    if (m1 && !isInString(ln, m1.index)) {
      out.push({ file, lineNo: i + 1, kind: "v1-read", snippet: ln.trim() });
      continue;
    }
    const m2 = V1_BRACKET_RE.exec(ln);
    if (m2 && !isInString(ln, m2.index)) {
      out.push({ file, lineNo: i + 1, kind: "v1-read", snippet: ln.trim() });
      continue;
    }
    const m3 = V1_DESTRUCTURE_RE.exec(ln);
    if (m3 && !isInString(ln, m3.index)) {
      out.push({ file, lineNo: i + 1, kind: "v1-read", snippet: ln.trim() });
    }
  }
  return out;
}

const DECISION_FILES = [
  "server/lib/runtime/final-answer-resolver.ts",
  "server/lib/runtime/phase-controller.ts",
  "server/lib/runtime/finalization-gate.ts",
  "server/lib/runtime/terminal-authority.ts",
];

const ACTIVE_PUBLICATION_SURFACES = [
  "server/lib/runtime/output/public-response-for-session.ts",
  "server/lib/runtime/output/artifact-for-session.ts",
];

const V2_COMPATIBILITY_SURFACES = [
  "client/src/pages/admin/ip-assessment.tsx",
];

const DISPLAY_SURFACES = [
  ...ACTIVE_PUBLICATION_SURFACES,
  ...V2_COMPATIBILITY_SURFACES,
];

// ──────────── A. Display surfaces ────────────
describe("Task #1262 — A. display surfaces use the canonical helper and do not read V1 directly", () => {
  it.each(ACTIVE_PUBLICATION_SURFACES)("%s resolves the immutable active publication", (file) => {
    const src = stripComments(read(file));
    expect(src).toMatch(/from\s+["']\.\.\/canonical-public-delivery["']/);
    expect(src).toMatch(/resolveCanonicalPublicDelivery\s*\(/);
    expect(src).toMatch(/getActivePublicationRecord\s*\(/);
  });

  it.each(V2_COMPATIBILITY_SURFACES)("%s imports + calls getCanonicalFinalAnswer", (file) => {
    const src = stripComments(read(file));
    expect(src).toMatch(/from\s+["']@shared\/v2-output-authority["']/);
    expect(src).toMatch(/getCanonicalFinalAnswer\s*\(/);
  });

  it.each(DISPLAY_SURFACES)(
    "%s contains no direct AI-envelope reads of finalPublicAnswer/finalPublicAnswerSource/publicationState",
    (file) => {
      const v1 = scan(file).filter((h) => h.kind === "v1-read");
      expect(
        v1,
        `direct V1 envelope reads in display surface ${file}:\n` +
          v1.map((h) => `  :${h.lineNo} ${h.snippet}`).join("\n"),
      ).toEqual([]);
    },
  );

  it("public-response-assembler.ts consumes the canonical-typed confidenceResolution seam", () => {
    const src = stripComments(read("server/lib/runtime/output/public-response-assembler.ts"));
    expect(src).toMatch(/ConfidenceResolutionInput\b/);
    expect(src).toMatch(/\bconfidenceResolution\b/);
  });

  it("ConfidenceResolutionInput exposes the canonicalFinalAnswer field", () => {
    const src = stripComments(
      read("server/lib/runtime/output/confidence-resolution-layer.ts"),
    );
    expect(src).toMatch(/export interface ConfidenceResolutionInput\b[\s\S]*?\bcanonicalFinalAnswer\b/);
  });

  it("public-response-for-session.ts projects the exact canonical delivery body", () => {
    const src = stripComments(
      read("server/lib/runtime/output/public-response-for-session.ts"),
    );
    expect(src).toMatch(/resolveCanonicalPublicDelivery\s*\(session,\s*activePublication\)/);
    expect(src).toMatch(/projectCanonicalPublicResponse\s*\(delivery\)/);
    expect(src).toMatch(/answer:\s*delivery\.body/);
  });
});

// ──────────── B. Decision-logic files (strict invariant) ────────────
describe("Task #1262 — B. decision-logic files never use canonical helpers or read V1 fields", () => {
  it.each(DECISION_FILES)(
    "%s contains zero `getCanonical*` imports or calls",
    (file) => {
      const helperHits = scan(file).filter(
        (h) => h.kind === "helper-import" || h.kind === "helper-call",
      );
      expect(
        helperHits,
        `decision-logic file ${file} must not import/call any canonical reader. ` +
          `Use a local V2-only \`terminalOutcome\` read instead.\n` +
          helperHits.map((h) => `  :${h.lineNo} [${h.kind}] ${h.snippet}`).join("\n"),
      ).toEqual([]);
    },
  );

  it.each(DECISION_FILES)(
    "%s contains zero direct AI-envelope V1 reads (finalPublicAnswer / finalPublicAnswerSource / publicationState)",
    (file) => {
      const v1 = scan(file).filter((h) => h.kind === "v1-read");
      expect(
        v1,
        `decision-logic file ${file} must not read AI-envelope V1 fields. ` +
          `Read \`terminalOutcome.finalAnswer\` / \`terminalOutcome.sourceAnswerType\` / ` +
          `\`terminalOutcome.publicationState\` directly instead.\n` +
          v1.map((h) => `  :${h.lineNo} ${h.snippet}`).join("\n"),
      ).toEqual([]);
    },
  );
});
