import { describe, it, expect } from "vitest";
import { extractProtocolAnswer } from "../../shared/protocol-answer";

const PROTOCOL_LEAK_PATTERNS = [
  /phase\s*\d+[a-z]?\b/gi,
  /master\s*index/gi,
  /quarantined?\s*material/gi,
  /thread\s*(closure|completion)/gi,
  /\bthe\s+protocol\b/gi,
  /analysis\s+process/gi,
  /modality\s+check/gi,
  /enforcement\s+(reference|section|log)/gi,
  /suppression\s+(log|section)/gi,
  /correction\s+log/gi,
  /step\s+closure/gi,
  /compiled?\s+(and\s+)?structur/gi,
  /misalignment\s+check/gi,
];

function checkProtocolLeak(text: string): string[] {
  const hits: string[] = [];
  if (!text) return hits;
  for (const p of PROTOCOL_LEAK_PATTERNS) {
    p.lastIndex = 0;
    const m = text.match(p);
    if (m) hits.push(m[0]);
  }
  return hits;
}

const CANONICAL_SHELL = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Based on the analysis, the recommended path forward is clear.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Proceed with the primary option.
WHAT MATTERS MOST: The dominant constraint outweighs alternatives.
WHERE THIS GETS UNSTABLE: If financial position changes by 30%.
WHEN THE ANSWER CHANGES: If new information alters the constraint.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The analysis examined three constraint layers. The structural layer is decisive.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High confidence.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep analysis confirms alignment with stated constraints.
<!-- /BLOCK_DEEP_VIEW -->`;

describe("stress-prompt regression assertions (#745)", () => {
  describe("extractProtocolAnswer", () => {
    it("extracts answer from publicResponse.answer when present", () => {
      const data = { publicResponse: { answer: "public answer body" }, standardOutput: "baseline" };
      const answer = extractProtocolAnswer(data);
      expect(answer).toBe("public answer body");
    });

    it("falls back to protocolOutput when publicResponse is absent", () => {
      const data = { protocolOutput: "protocol output body", standardOutput: "baseline" };
      const answer = extractProtocolAnswer(data);
      expect(answer).toBe("protocol output body");
    });

    it("falls back to synthesizedOutput as last resort", () => {
      const data = { synthesizedOutput: CANONICAL_SHELL, standardOutput: "baseline" };
      const answer = extractProtocolAnswer(data);
      expect(answer).toBe(CANONICAL_SHELL);
    });

    it("returns empty string when no protocol output fields exist", () => {
      const data = { standardOutput: "just baseline" };
      const answer = extractProtocolAnswer(data);
      expect(answer).toBe("");
    });

    it("never falls back to standardOutput", () => {
      const data = { standardOutput: "raw baseline" };
      const answer = extractProtocolAnswer(data);
      expect(answer).toBe("");
      expect(answer).not.toBe("raw baseline");
    });

    it("prefers publicResponse.answer over synthesizedOutput", () => {
      const data = {
        publicResponse: { answer: "gate-approved" },
        synthesizedOutput: "synth body",
        standardOutput: "baseline",
      };
      expect(extractProtocolAnswer(data)).toBe("gate-approved");
    });

    it("returns empty string for null/undefined input", () => {
      expect(extractProtocolAnswer(null)).toBe("");
      expect(extractProtocolAnswer(undefined)).toBe("");
    });

    it("returns empty string for empty publicResponse.answer (falls through)", () => {
      const data = { publicResponse: { answer: "" }, synthesizedOutput: "synth" };
      expect(extractProtocolAnswer(data)).toBe("synth");
    });
  });

  describe("protocol leak detection", () => {
    it("clean output has no leaks", () => {
      expect(checkProtocolLeak(CANONICAL_SHELL)).toHaveLength(0);
    });

    it("detects phase references", () => {
      expect(checkProtocolLeak("In phase 3, the analysis showed...").length).toBeGreaterThan(0);
    });

    it("detects master index references", () => {
      expect(checkProtocolLeak("See the master index for details").length).toBeGreaterThan(0);
    });

    it("detects quarantined material references", () => {
      expect(checkProtocolLeak("quarantined material has been removed").length).toBeGreaterThan(0);
    });

    it("detects thread closure references", () => {
      expect(checkProtocolLeak("thread closure complete").length).toBeGreaterThan(0);
    });

    it("detects enforcement references", () => {
      expect(checkProtocolLeak("see enforcement section for details").length).toBeGreaterThan(0);
    });

    it("detects suppression log references", () => {
      expect(checkProtocolLeak("suppression log entry").length).toBeGreaterThan(0);
    });

    it("detects compiled and structured references", () => {
      expect(checkProtocolLeak("compiled and structured output").length).toBeGreaterThan(0);
    });
  });

  describe("canonical shell structure", () => {
    it("canonical shell contains all required blocks", () => {
      const blocks = ["BLOCK_EXECUTIVE_BRIEF", "BLOCK_CORE_READ", "BLOCK_FULL_ANALYSIS", "BLOCK_CONFIDENCE", "BLOCK_DEEP_VIEW"];
      for (const block of blocks) {
        expect(CANONICAL_SHELL).toContain(`<!-- ${block} -->`);
        expect(CANONICAL_SHELL).toContain(`<!-- /${block} -->`);
      }
    });

    it("BLOCK_CORE_READ contains required sub-headings", () => {
      const headings = ["BOTTOM LINE:", "WHAT MATTERS MOST:", "WHERE THIS GETS UNSTABLE:", "WHEN THE ANSWER CHANGES:"];
      for (const h of headings) {
        expect(CANONICAL_SHELL).toContain(h);
      }
    });
  });
});
