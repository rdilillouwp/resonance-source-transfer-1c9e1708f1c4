/**
 * tests/unit/patent-canonical-location.test.ts
 *
 * Guardrail (task #1136): the ADES patent project must live at
 * `patent_publication_state/` at the repo root — NOT under
 * `.local/patent/`. Replit's system gitignore (`/etc/.gitignore`)
 * excludes `.local/`, and the platform's per-task auto-commit cannot
 * enroll a previously-ignored directory's contents into a fresh commit,
 * so any patent edits made under `.local/patent/` get silently dropped
 * on the way to `main`. Tasks #1099, #1110, #1120, #1132 and #1133 all
 * lost work this way; commits 733e6ade and c5f7bed6 ("Re-run §112
 * review on patched patent draft") shipped to `main` carrying *only*
 * benchmark JSON changes because the patent file edits they describe
 * never reached the tree.
 *
 * This test fails the build if either:
 *   (a) any required canonical patent file is missing from
 *       `patent_publication_state/`, or
 *   (b) anyone has re-introduced editable content under
 *       `.local/patent/` (the path is supposed to remain empty so it
 *       can never silently absorb work again).
 *
 * If you are intentionally retiring this guardrail, do it together
 * with `patent_publication_state/README.md` and the corresponding
 * `.gitignore` comment, not in isolation.
 */

import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const CANONICAL = path.join(ROOT, "patent_publication_state");
const FORBIDDEN = path.join(ROOT, ".local", "patent");

const REQUIRED_CANONICAL_FILES = [
  "PATENT_DRAFT.md",
  "INVENTION_DISCLOSURE.md",
  "INVENTION_SCOPE_ANALYSIS.md",
  "SECTION_112_REVIEW_MEMO.md",
  "README.md",
] as const;

const REQUIRED_CANONICAL_FIGURES = [
  "DRAWINGS.pdf",
  "fig_01.svg",
  "fig_02.svg",
  "fig_03.svg",
  "fig_04.svg",
  "fig_05.svg",
  "fig_06.svg",
] as const;

describe("patent project canonical location (task #1136)", () => {
  it("keeps every required filing artifact under patent_publication_state/", () => {
    expect(
      existsSync(CANONICAL),
      "patent_publication_state/ must exist at the repo root — it is the " +
        "tracked, version-controlled location for the ADES patent project.",
    ).toBe(true);

    const missing = REQUIRED_CANONICAL_FILES.filter(
      (f) => !existsSync(path.join(CANONICAL, f)),
    );
    expect(
      missing,
      `patent_publication_state/ is missing required filing artifacts: ` +
        `${missing.join(", ")}. Restore them so they survive a fresh ` +
        `checkout from main.`,
    ).toEqual([]);
  });

  it("keeps every required FIG. 1–FIG. 6 figure under patent_publication_state/figures/", () => {
    const figuresDir = path.join(CANONICAL, "figures");
    expect(existsSync(figuresDir)).toBe(true);

    const missing = REQUIRED_CANONICAL_FIGURES.filter(
      (f) => !existsSync(path.join(figuresDir, f)),
    );
    expect(
      missing,
      `patent_publication_state/figures/ is missing required figures: ` +
        `${missing.join(", ")}. Re-render with figures/_render.mjs.`,
    ).toEqual([]);
  });

  it("does not allow editable patent content under .local/patent/", () => {
    if (!existsSync(FORBIDDEN)) return;

    // The path may exist as an empty directory left over from cleanup;
    // that is harmless. Anything else is a regression of task #1136.
    const entries = readdirSync(FORBIDDEN).filter(
      (name) => !name.startsWith("."),
    );

    if (entries.length === 0) return;

    const offenders = entries.map((name) => {
      const full = path.join(FORBIDDEN, name);
      const kind = statSync(full).isDirectory() ? "dir" : "file";
      return `${kind} .local/patent/${name}`;
    });

    throw new Error(
      `task #1136 regression: editable patent content was found under ` +
        `.local/patent/. Replit's system gitignore excludes .local/, so ` +
        `the platform's auto-commit will silently drop these edits on the ` +
        `way to main. Move them to patent_publication_state/ instead. ` +
        `Offenders: ${offenders.join(", ")}.`,
    );
  });
});
