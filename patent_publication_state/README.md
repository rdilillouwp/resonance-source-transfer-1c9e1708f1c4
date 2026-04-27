# Patent project — canonical tracked location (task #1136)

This directory is the **canonical, version-controlled location** for
the ADES output-containment patent project:

- `PATENT_DRAFT.md` — the working USPTO non-provisional draft.
- `INVENTION_DISCLOSURE.md` — the source disclosure feeding the draft.
- `INVENTION_SCOPE_ANALYSIS.md` — the controlling scope analysis.
- `SECTION_112_REVIEW_MEMO.md` — the latest §112 antecedent-basis /
  definiteness review memo. Future review passes should overwrite this
  file in place.
- `figures/` — publication-ready FIG. 1–FIG. 6 drawings (SVG + PDF +
  ASCII source + reference-character glossary + render script + the
  combined `DRAWINGS.pdf` filing PDF).

> The other patent project at the repo root, `patent/`, is the
> unrelated RESONANCE/CIP filing — do not mix the two.

## Why this is not under `.local/patent/`

Replit's system-wide `/etc/.gitignore` excludes `.local/`. Every prior
§112 review pass on this patent project (tasks #1099, #1110, #1120,
#1132) was authored under `.local/patent/`, force-added with `-f` in
sub-repl branches, and silently dropped on the way to `main`. As proof:
commits `733e6ade` and `c5f7bed6` ("Re-run §112 review on patched
patent draft") landed on `main` carrying *only* benchmark JSON
changes — the `PATENT_DRAFT.md` edits and `SECTION_112_REVIEW_MEMO.md`
their messages describe never reached the tree. Task #1133 had to
fully reconstruct the §112 review memo for exactly this reason; that
reconstruction was *also* lost the same way.

Task #1136 first tried to override the system gitignore for
`.local/patent/` with an explicit `!.local/patent/` rule in the
project `.gitignore` (commit `7b4ad717`). That override does work at
the `git status` / `git ls-files` level, but the platform's automatic
per-task commit is unable to enroll a previously ignored directory's
contents into a fresh commit, so the override on its own would have
produced the same loss pattern. The `.gitignore` rule has since been
removed and replaced with a comment pointing here; moving the
canonical files to a path that has *always* been tracked (this
directory) sidesteps the problem entirely.

## Rules for future tasks

1. **Edit the patent files here, not in `.local/patent/`.** Edits
   under `.local/patent/` will not propagate to `main`.
2. When you finish a §112 review pass, write the memo to
   `patent_publication_state/SECTION_112_REVIEW_MEMO.md` (overwriting
   the prior version). The platform commit at the end of the task will
   pick it up automatically — no `git add -f` needed.
3. The figures under `figures/` are committed as binary blobs (PDF) and
   text (SVG/MD). They can be regenerated from the SVG sources by
   running `figures/_render.mjs` (Playwright + system chromium).
4. Do not delete this directory or rename it without first updating
   every task description, attorney-facing document, and the build
   script `scripts/build_local_patent_pdf.mjs` that references it.

## Enforcement

`tests/unit/patent-canonical-location.test.ts` is part of the default
`npm test` suite and fails the build if:

- any required filing artifact (`PATENT_DRAFT.md`,
  `INVENTION_DISCLOSURE.md`, `INVENTION_SCOPE_ANALYSIS.md`,
  `SECTION_112_REVIEW_MEMO.md`, `README.md`) is missing from this
  directory, or
- any required FIG. 1–FIG. 6 figure is missing from `figures/`, or
- editable patent content reappears under `.local/patent/`.

If any of those checks fail, fix the location problem instead of
removing the test.

## `.local/patent/` is intentionally empty

Task #1136 deleted the stale `.local/patent/` directory and the
`tests/unit/patent-canonical-location.test.ts` guardrail will fail
the build if it ever reappears with editable content. Do not
re-introduce that path even "temporarily" — every prior attempt to
work there ended with the work being silently dropped before it
reached `main`.
