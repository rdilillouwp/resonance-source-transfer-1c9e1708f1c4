# Patent Drawings — Index

Six (6) sheets of formal drawings for the publication-state-column / TerminalOutcome-resolver patent application. US Letter portrait, 37 CFR 1.84 compliant. SVG sources in this directory; rendered PDFs produced by `node patent_publication_state/figures/_render.mjs`.

| Sheet | FIG | Title | ASCII source | SVG source | Rendered PDF |
|---|---|---|---|---|---|
| 1 of 6 | FIG. 1 | System Architecture | `FIG-1-system-architecture.md` | `fig_01.svg` | `fig_01.pdf` |
| 2 of 6 | FIG. 2 | TerminalOutcome Resolver — Precedence Ladder | `FIG-2-resolver-precedence-ladder.md` | `fig_02.svg` | `fig_02.pdf` |
| 3 of 6 | FIG. 3 | Multi-Surface Projection Consistency | `FIG-3-multi-surface-projection.md` | `fig_03.svg` | `fig_03.pdf` |
| 4 of 6 | FIG. 4 | Output Sanitization Pipeline | `FIG-4-output-sanitization.md` | `fig_04.svg` | `fig_04.pdf` |
| 5 of 6 | FIG. 5 | Artifact Export Protection | `FIG-5-export-protection.md` | `fig_05.svg` | `fig_05.pdf` |
| 6 of 6 | FIG. 6 | Background Recovery Sweeps | `FIG-6-recovery-sweeps.md` | `fig_06.svg` | `fig_06.pdf` |

**Combined drawings PDF for filing:** `DRAWINGS.pdf` (all six sheets, in order, one figure per page).

Reference characters used in every sheet are catalogued in `REFERENCE-CHARACTER-GLOSSARY.md`. Each numeral introduced in the figures appears at least once in `patent_publication_state/PATENT_DRAFT.md` and vice versa.

## USPTO 37 CFR § 1.84 compliance

- **Sheet size:** 8.5 × 11 in (US Letter), portrait orientation.
- **Margins:** 1 in on all four sides.
- **Lines:** Solid black on white background only — no shading, no greyscale, no color.
- **Text:** Sans-serif (Helvetica throughout); ≥ 9 pt for labels; 18 pt for the "FIG. N" caption.
- **Reference characters:** Numerals only; every numeral introduced in the specification appears in the corresponding figure.
- **Sheet numbering:** "Sheet N of 6" in the upper-right inside the printable margin.
- **Figure caption:** "FIG. N" centered below the diagram.

## How to re-render

```bash
node patent_publication_state/figures/_render.mjs
```

Requires `playwright` (already installed) and the system chromium binary. Produces `fig_01.pdf` through `fig_06.pdf` and the combined `DRAWINGS.pdf` in this directory. To regenerate after editing any SVG, just rerun the script.

## Brief Description of the Drawings (cross-reference)

The "Brief Description of the Drawings" section of `patent_publication_state/PATENT_DRAFT.md` describes these six figures in paragraphs **[0017]** (FIG. 1), **[0018]** (FIG. 2), **[0019]** (FIG. 3), **[0020]** (FIG. 4), **[0021]** (FIG. 5), and **[0021b]** (FIG. 6).
