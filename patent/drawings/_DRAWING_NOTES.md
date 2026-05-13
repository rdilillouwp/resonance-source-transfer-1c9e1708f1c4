> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# Drawing Sheet Notes — USPTO Rule 84 Compliance

All ten drawings (`fig_01.svg` through `fig_10.svg`) are designed to comply with **37 CFR 1.84** ("Standards for Drawings"):

- **Sheet size:** 8.5 × 11 in (US Letter), portrait orientation.
- **Lines:** Solid black on white background only — no shading, no greyscale, no color.
- **Text:** Sans-serif (Helvetica throughout); ≥ 1/8 in (≈ 9 pt) for labels; ≥ 1/4 in (≈ 18 pt) for "FIG. N" labels.
- **Reference characters:** Numerals only; numerals introduced in the specification appear in the corresponding figure.
- **Sheet numbering:** "Sheet N of 10" in the upper-right inside the printable margin.
- **Figure numbering:** "FIG. N" centered below the diagram.

## How to produce the filing PDFs

USPTO Patent Center accepts PDF uploads only. Three options:

### Option A — `rsvg-convert` (recommended on Linux / macOS)

```bash
# Linux:   sudo apt install librsvg2-bin
# macOS:   brew install librsvg
node patent/drawings/render-pdfs.mjs
```

This produces `fig_01.pdf` through `fig_10.pdf` in the same directory.

### Option B — Inkscape (cross-platform GUI / CLI)

```bash
# Install from https://inkscape.org/release/
node patent/drawings/render-pdfs.mjs    # auto-detects inkscape
```

### Option C — Browser "Print → Save as PDF" (no install required)

If you cannot install the tools above, run the render script anyway:

```bash
node patent/drawings/render-pdfs.mjs
```

When no converter is found it writes `patent/drawings/index.html`, a self-contained page that embeds all ten SVGs as US-Letter pages with page breaks between them. Open the file in any modern browser (Chrome, Firefox, Edge, Safari) and use **File → Print** with destination **Save as PDF**, paper size **Letter**, scale **100%**, margins **None**. Save the result as `patent/filing/DRAWINGS.pdf`. Patent Center accepts this single combined PDF as the drawings upload.

After producing PDFs by any method, **open each one and visually inspect** that the diagram is uncropped, the labels are legible, and the page is white background with solid black lines.

## Figure index

| Figure | Title | Source | Output PDF |
|---|---|---|---|
| FIG. 1 | System Architecture Overview | fig_01.svg | fig_01.pdf |
| FIG. 2 | Locked Phase Chain (Category A — Provisional Architecture) | fig_02.svg | fig_02.pdf |
| FIG. 3 | Validator / Retry / Hardlock State Machine | fig_03.svg | fig_03.pdf |
| FIG. 4 | Identity / Legal-Risk Tier Classification | fig_04.svg | fig_04.pdf |
| FIG. 5 | Execution Governor Classification Flow | fig_05.svg | fig_05.pdf |
| FIG. 6 | IDM Gate Decision Tree | fig_06.svg | fig_06.pdf |
| FIG. 7 | Hash-Chain Step Integrity Structure | fig_07.svg | fig_07.pdf |
| FIG. 8 | Delivery Gate of the Non-Bypassable Output Enforcement Layer | fig_08.svg | fig_08.pdf |
| FIG. 9 | Multi-Provider Adapter Layer &amp; Concurrency Throttling | fig_09.svg | fig_09.pdf |
| FIG. 10 | Audit-Log Entry Schema (per analytical phase) | fig_10.svg | fig_10.pdf |

This table is the single canonical figure-number → title → filename mapping. It must remain 1:1 with `patent/drawings/drawings-index.md`, with the "Brief Description of the Drawings" section in `patent/specification/specification.md`, and with the "BRIEF DESCRIPTION OF THE DRAWINGS" section in `patent/specification/specification.txt`. The Decision Certificate Generation pipeline (formerly an independent figure) is described in the Detailed Description text only and does not occupy a figure slot.
