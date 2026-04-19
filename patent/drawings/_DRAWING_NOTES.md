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
| FIG. 2 | Execution Governor Classification Flow | fig_02.svg | fig_02.pdf |
| FIG. 3 | IDM Gate Decision Tree | fig_03.svg | fig_03.pdf |
| FIG. 4 | Hash-Chain Step Integrity Structure | fig_04.svg | fig_04.pdf |
| FIG. 5 | ADES Containment Delivery Gate | fig_05.svg | fig_05.pdf |
| FIG. 6 | Decision Certificate Generation Pipeline | fig_06.svg | fig_06.pdf |
| FIG. 7 | Deterministic Cognition Pipeline | fig_07.svg | fig_07.pdf |
| FIG. 8 | Locked Phase Chain (Provisional Architecture) | fig_08.svg | fig_08.pdf |
| FIG. 9 | Identity / Legal Tier Classification | fig_09.svg | fig_09.pdf |
| FIG. 10 | Route Family Registry &amp; Multi-Provider Layer | fig_10.svg | fig_10.pdf |
