// Task #2236 (WS8) — registry integrity for the guarantee manifest.
//
// The manifest is only trustworthy if every guarantee actually has a live
// test file behind it. This suite pins:
//   - IDs are unique and sequential G1..G10;
//   - every entry documents claim, P1, P2, and at least one runtime seam;
//   - every referenced test file exists in this directory (a manifest entry
//     can never point at a deleted/renamed test without failing CI).

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GUARANTEES } from "./manifest";

const HERE = path.dirname(fileURLToPath(import.meta.url));

describe("Task #2236 — guarantee manifest integrity", () => {
  it("contains exactly 10 guarantees with unique sequential IDs G1..G10", () => {
    expect(GUARANTEES.length).toBe(10);
    const ids = GUARANTEES.map((g) => g.id);
    expect(new Set(ids).size).toBe(10);
    expect(ids).toEqual(
      Array.from({ length: 10 }, (_, i) => `G${i + 1}`),
    );
  });

  it("every guarantee documents a non-empty claim, P1, P2, title, and seams", () => {
    for (const g of GUARANTEES) {
      expect(g.title.trim().length, `${g.id} title`).toBeGreaterThan(0);
      expect(g.claim.trim().length, `${g.id} claim`).toBeGreaterThan(0);
      expect(g.p1.trim().length, `${g.id} p1`).toBeGreaterThan(0);
      expect(g.p2.trim().length, `${g.id} p2`).toBeGreaterThan(0);
      expect(g.seams.length, `${g.id} seams`).toBeGreaterThan(0);
      for (const seam of g.seams) {
        expect(seam.trim().length, `${g.id} seam name`).toBeGreaterThan(0);
      }
    }
  });

  it("every referenced test file exists in tests/unit/guarantees/", () => {
    for (const g of GUARANTEES) {
      const p = path.join(HERE, g.testFile);
      expect(fs.existsSync(p), `${g.id} → ${g.testFile} missing`).toBe(true);
    }
  });

  it("no two guarantees share a test file", () => {
    const files = GUARANTEES.map((g) => g.testFile);
    expect(new Set(files).size).toBe(files.length);
  });
});
