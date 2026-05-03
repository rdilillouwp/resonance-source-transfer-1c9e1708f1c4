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

interface Hit {
  file: string;
  line: number;
  text: string;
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
      return { file: m[1], line: Number(m[2]), text };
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
  // Producers — these synthesize the V1-shaped resolver input *before*
  // the V2 envelope exists; they are dataflow inputs to the chokepoint,
  // not consumer reads of the persisted state.
  "server/lib/runtime/terminal-authority.ts",
  "server/lib/runtime/session-state-transitions.ts",
  // V2 envelope projector — reads its own envelope input (not the V1
  // mirror) when projecting publicationState into the column writer.
  "server/lib/runtime/terminal-outcome/view-projector.ts",
  // Operator alert helper — string-literal mention of the field name in
  // an alert body, not an actual read.
  "server/lib/alerts/mirror-drift-alert.ts",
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
