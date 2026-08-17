// ═══════════════════════════════════════════════════════════════════════════
// Task #1257 — Static guard against direct V1 mirror reads outside the
// canonical authority module. Every read of `finalPublicAnswer`,
// `finalPublicAnswerSource`, or the AI-mirror `publicationState` must
// flow through `shared/v2-output-authority.ts`.
//
// This test enumerates the narrowly documented exceptions (the accessor
// itself, the persist-chokepoint writer, and the writer-parity guard)
// and fails if anyone reintroduces a direct V1 read elsewhere.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

interface Hit {
  file: string;
  line: number;
  text: string;
}

// Task #1260 — file-content cache for marker lookup. The marker scanner
// needs to inspect the lines surrounding each rg hit to honour markers
// placed on a trailing comment OR on the immediately-preceding comment
// block. Cache by absolute file path to avoid re-reading the same file
// once per regex pattern.
const FILE_LINES_CACHE = new Map<string, string[]>();
function fileLines(file: string): string[] {
  let cached = FILE_LINES_CACHE.get(file);
  if (cached) return cached;
  try {
    cached = readFileSync(file, "utf8").split("\n");
  } catch {
    cached = [];
  }
  FILE_LINES_CACHE.set(file, cached);
  return cached;
}

/** True when the rg hit is masked by a `v1-read-allow:<reason>` marker
 *  either on the same line (trailing comment) OR on any comment line
 *  within the 12 lines preceding the hit. The 12-line window is
 *  generous on purpose: many V1-mirror reads sit inside a multi-line
 *  expression whose explanatory comment block is attached to the
 *  enclosing `const X =` declaration, not the read line itself. The
 *  marker is still explicit and reviewer-visible — adding one to a
 *  new V1 read requires deliberate action, which is the protection
 *  the static guard exists to enforce. */
function hasAllowMarker(file: string, lineNumber: number, lineText: string): boolean {
  if (/v1-read-allow\s*:/i.test(lineText)) return true;
  const lines = fileLines(file);
  for (let i = lineNumber - 2; i >= 0 && i >= lineNumber - 12; i--) {
    const prev = lines[i] ?? "";
    const trimmed = prev.trim();
    if (trimmed === "") continue;
    const isComment =
      trimmed.startsWith("//") ||
      trimmed.startsWith("*") ||
      trimmed.startsWith("/*");
    if (isComment && /v1-read-allow\s*:/i.test(prev)) return true;
  }
  return false;
}

function rg(pattern: string): Hit[] {
  let raw = "";
  try {
    raw = execSync(
      `rg --no-heading --line-number --color never --glob '*.{ts,tsx}' '${pattern}' server/ client/ shared/`,
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
  } catch (err) {
    // rg exits non-zero when there are no matches — treat as empty.
    raw = (err as { stdout?: Buffer | string }).stdout?.toString() ?? "";
  }
  return raw
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^([^:]+):(\d+):(.*)$/);
      if (!m) return null;
      const text = m[3];
      // Skip comment-only matches (the regex would otherwise fire on
      // documentation that mentions the field name).
      const trimmed = text.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
        return null;
      }
      const file = m[1];
      const ln = Number(m[2]);
      // Task #1260 — per-line allowlist marker. A line carrying the
      // marker `v1-read-allow:<reason>` either as a trailing comment on
      // the same line OR within the contiguous comment block
      // immediately above is skipped. This narrows the previous
      // file-level allowlist down to specific, documented sites
      // instead of granting an entire decision-logic file blanket
      // exemption. The static guard still fails on any other direct
      // V1 read.
      if (hasAllowMarker(file, ln, text)) return null;
      return { file, line: ln, text };
    })
    .filter(Boolean) as Hit[];
}

// Files where direct V1 reads are deliberate and documented. The list
// is **narrow** — only files that genuinely need to touch the V1 mirror
// fields (the accessor, the chokepoint, the parity guard, and the two
// producers that synthesize the TerminalOutcome input from upstream
// signals) are allowlisted. Anything else MUST go through the canonical
// accessor.
const ALLOWLIST = new Set<string>([
  // Authority module (definition site of the fields and accessors).
  "shared/v2-output-authority.ts",
  // Writer chokepoint (constructs both V2 envelope and V1 mirror).
  "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts",
  // Writer-parity guard (asserts mirror == V2 by reading both).
  "server/lib/runtime/storage-boundary/check-v1-mirror-legacy-writer.ts",
  // V2 envelope projector — reads its own envelope input (not the V1
  // mirror) when projecting publicationState into the column writer.
  "server/lib/runtime/terminal-outcome/view-projector.ts",
  // Operator alert helper — string-literal mention of the field name in
  // an alert body, not an actual read.
  "server/lib/alerts/mirror-drift-alert.ts",
  // Benchmark harvester — canonical capture point for persisting V1 mirror
  // fields into benchmark diagnostic payloads. This is a one-way archival
  // read at session teardown, not a runtime consumer of the V1 mirror.
  // The read is bounded to extractDiagnosticPayload() which only runs
  // after the session is terminal and the V2 envelope has already been
  // written. No routing, delivery, or publication decision is made here.
  "server/lib/runtime/benchmark-harvester.ts",
  // Task #1260 — `terminal-authority.ts` and `session-state-transitions.ts`
  // are NO LONGER on the file-level allowlist. They are V2-bypassed at
  // their entry points (legacy V1-rollback paths only); any direct V1
  // reads remaining in those files must be annotated with the per-line
  // `v1-read-allow:<reason>` marker. This narrows the static guard so
  // it actually protects the four decision-logic files named in the
  // task spec from regressions, instead of granting them blanket
  // exemption.
]);

const SAFE_PREFIXES = [
  "tests/",
  "scripts/",
];

function isAllowed(file: string): boolean {
  if (ALLOWLIST.has(file)) return true;
  return SAFE_PREFIXES.some((p) => file.startsWith(p));
}

// Variable names that commonly hold the AI envelope; member-access reads
// of `finalPublicAnswer` / `finalPublicAnswerSource` through any of these
// names are flagged.
const AI_VAR_NAMES = [
  "ai",
  "AI",
  "sessionAI",
  "aiData",
  "viewAiData",
  "currentAi",
  "currentAI",
  "effectiveData",
  "_qgAi",
  "qgAI",
  "qgAI2",
  // Round-6: variables observed in routes.ts /view and finalization-gate.
  "aiForView",
  "existingAi",
  "existingAI",
  "aiObj",
  "_aiObj",
  "aiPayload",
  "aiEnvelope",
  "envelope",
  "adaptiveIntelligence",
];

function findDirectReads(field: "finalPublicAnswer" | "finalPublicAnswerSource"): Hit[] {
  const memberAccess = rg(`\\b(${AI_VAR_NAMES.join("|")})\\.${field}\\b`);
  const bracketAccess = rg(`\\b(${AI_VAR_NAMES.join("|")})\\[["']${field}["']\\]`);
  const adaptiveIntel = rg(`\\.adaptiveIntelligence\\.${field}\\b`);
  return [...memberAccess, ...bracketAccess, ...adaptiveIntel].filter(
    (h) => !isAllowed(h.file) && !/\.(test|spec)\./.test(h.file),
  );
}

describe("Task #1257 — V1 mirror direct-read static guard", () => {
  it("no consumer outside the allowlist reads finalPublicAnswer (member, bracket, or nested-via-adaptiveIntelligence)", () => {
    const hits = findDirectReads("finalPublicAnswer");
    if (hits.length > 0) {
      // eslint-disable-next-line no-console
      console.error(
        "Direct V1 reads of finalPublicAnswer found outside allowlist:\n" +
          hits.map((h) => `  ${h.file}:${h.line}: ${h.text.trim()}`).join("\n"),
      );
    }
    expect(hits).toHaveLength(0);
  });

  it("no consumer outside the allowlist reads finalPublicAnswerSource (member, bracket, or nested-via-adaptiveIntelligence)", () => {
    const hits = findDirectReads("finalPublicAnswerSource");
    if (hits.length > 0) {
      // eslint-disable-next-line no-console
      console.error(
        "Direct V1 reads of finalPublicAnswerSource found outside allowlist:\n" +
          hits.map((h) => `  ${h.file}:${h.line}: ${h.text.trim()}`).join("\n"),
      );
    }
    expect(hits).toHaveLength(0);
  });

  it("no consumer outside the allowlist reads publicationState off the AI envelope directly", () => {
    const memberAccess = rg(`\\b(${AI_VAR_NAMES.join("|")})\\.publicationState\\b`);
    const bracketAccess = rg(`\\b(${AI_VAR_NAMES.join("|")})\\[["']publicationState["']\\]`);
    const adaptiveIntel = rg(`\\.adaptiveIntelligence\\.publicationState\\b`);
    const hits = [...memberAccess, ...bracketAccess, ...adaptiveIntel].filter(
      (h) => !isAllowed(h.file) && !/\.(test|spec)\./.test(h.file),
    );
    if (hits.length > 0) {
      // eslint-disable-next-line no-console
      console.error(
        "Direct V1 reads of publicationState found outside allowlist:\n" +
          hits.map((h) => `  ${h.file}:${h.line}: ${h.text.trim()}`).join("\n"),
      );
    }
    expect(hits).toHaveLength(0);
  });

  it("no consumer outside the allowlist reads finalPublicAnswer/Source via helper-style getAiField/get(...)", () => {
    // Catches `getAiField<...>(x, "finalPublicAnswer")`,
    // `getField(x, "finalPublicAnswerSource")`, `pick(x, "finalPublicAnswer")` etc.
    const hits = rg(
      `(get|pick|read|fetch)\\w*\\([^)]*["']finalPublicAnswer(Source)?["']`,
    ).filter((h) => !isAllowed(h.file) && !/\.(test|spec)\./.test(h.file));
    if (hits.length > 0) {
      // eslint-disable-next-line no-console
      console.error(
        "Helper-style V1 reads found outside allowlist:\n" +
          hits.map((h) => `  ${h.file}:${h.line}: ${h.text.trim()}`).join("\n"),
      );
    }
    expect(hits).toHaveLength(0);
  });

  it("no consumer outside the allowlist branches directly on terminalOutcome.finalAnswer / sourceAnswerType / publicationState", () => {
    // The V2 envelope must also be read through the canonical accessor.
    // Reading `terminalOutcome.finalAnswer` directly bypasses the
    // FORCE_V1_FALLBACK rollback path and the byte-equality contract.
    const fields = ["finalAnswer", "sourceAnswerType", "publicationState"];
    const hits = fields
      .flatMap((f) => rg(`\\.terminalOutcome\\??\\.${f}\\b`))
      .filter((h) => !isAllowed(h.file) && !/\.(test|spec)\./.test(h.file));
    if (hits.length > 0) {
      // eslint-disable-next-line no-console
      console.error(
        "Direct V2 envelope reads found outside allowlist:\n" +
          hits.map((h) => `  ${h.file}:${h.line}: ${h.text.trim()}`).join("\n"),
      );
    }
    expect(hits).toHaveLength(0);
  });

  it("no consumer outside the allowlist destructures finalPublicAnswer/Source from an AI-shaped object", () => {
    // Catches `const { finalPublicAnswer } = ai;` and similar destructure
    // forms that bracket/member access wouldn't catch.
    const hits = rg(
      `\\{[^}]*\\bfinalPublicAnswer(Source)?\\b[^}]*\\}\\s*=\\s*(${AI_VAR_NAMES.join("|")})\\b`,
    ).filter((h) => !isAllowed(h.file) && !/\.(test|spec)\./.test(h.file));
    if (hits.length > 0) {
      // eslint-disable-next-line no-console
      console.error(
        "Destructured V1 reads found outside allowlist:\n" +
          hits.map((h) => `  ${h.file}:${h.line}: ${h.text.trim()}`).join("\n"),
      );
    }
    expect(hits).toHaveLength(0);
  });
});
