#!/usr/bin/env python3
"""
Build USPTO-DOCX-compliant specification from the same markdown sources
used by scripts/rebuild_spec_pdf.mjs.

Output: PATENT_FILE_TODAY/02_SPECIFICATION.docx
        PATENT_FILE_TODAY/05_CLAIMS.docx        (claims separated for convenience)
        PATENT_FILE_TODAY/06_ABSTRACT.docx      (abstract separated for convenience)

Note: USPTO Patent Center accepts a SINGLE consolidated .docx (Spec+Claims+Abstract).
The single consolidated file is 02_SPECIFICATION.docx. The split files are extras
in case the user prefers to upload them separately.
"""
import os
import re
import sys
from pathlib import Path
from docx import Document
from docx.shared import Pt, Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH

ROOT = Path(__file__).resolve().parent.parent
DRAFT = ROOT / "patent" / "application_draft"
OUT_DIR = ROOT / "PATENT_FILE_TODAY"
CLAIMS_FILE = ROOT / "patent" / "claims" / "11_claims_final_formatted.md"
ABSTRACT_FILE = DRAFT / "ABSTRACT.md"

TITLE = ("SYSTEM AND METHOD FOR MULTI-PHASE ARTIFICIAL INTELLIGENCE OUTPUT "
         "GOVERNANCE WITH CRYPTOGRAPHIC EXECUTION VERIFICATION AND "
         "CONFIDENCE-TIERED PUBLICATION CONTROL")

# USPTO §1.77 ordering
SPEC_FILES = [
    "PATENT_TITLE.md",
    "CROSS_REFERENCE.md",
    "FIELD_OF_INVENTION.md",
    "BACKGROUND.md",
    "SUMMARY.md",
    "BRIEF_DESCRIPTION_OF_DRAWINGS.md",
    "DETAILED_DESCRIPTION.md",
    "EXAMPLE_EMBODIMENTS.md",
]


def clean_markdown(md: str) -> str:
    """Strip attorney notes / draft blockquotes (mirrors rebuild_spec_pdf.mjs)."""
    lines = md.split("\n")
    out = []
    skip = False
    skip_level = 0
    i = 0
    while i < len(lines):
        ln = lines[i]
        if re.match(r"^\s*>\s*\*\*Technical draft materials", ln):
            i += 1
            continue
        if re.match(r"^\s*>\s*\*\*Draft claims for attorney review", ln):
            i += 1
            continue
        m = re.match(r"^(#{1,4})\s+Attorney Note", ln, re.IGNORECASE)
        if m:
            skip_level = len(m.group(1))
            i += 1
            while i < len(lines):
                nh = re.match(r"^(#{1,6})\s+", lines[i])
                if nh and len(nh.group(1)) <= skip_level:
                    break
                i += 1
            continue
        out.append(ln)
        i += 1
    text = "\n".join(out)
    text = re.sub(r"See `patent/claims/CLAIM_MAPPING_TABLE\.md`[^\n]*", "", text)
    return text


# Inline markdown handler: bold, italic, code
INLINE_RE = re.compile(
    r"(\*\*[^*\n]+\*\*)|(`[^`\n]+`)|((?<![A-Za-z0-9])\*[^*\n]+\*(?![A-Za-z0-9]))"
)


def add_inline(paragraph, text: str):
    """Add a paragraph's text with inline bold/italic/code formatting."""
    last = 0
    for m in INLINE_RE.finditer(text):
        if m.start() > last:
            paragraph.add_run(text[last:m.start()])
        token = m.group(0)
        if token.startswith("**"):
            r = paragraph.add_run(token[2:-2])
            r.bold = True
        elif token.startswith("`"):
            r = paragraph.add_run(token[1:-1])
            r.font.name = "Courier New"
            r.font.size = Pt(10)
        else:  # italic
            r = paragraph.add_run(token[1:-1])
            r.italic = True
        last = m.end()
    if last < len(text):
        paragraph.add_run(text[last:])


def set_doc_defaults(doc: Document):
    """USPTO-friendly defaults: Times New Roman 12pt, 1in margins, line spacing 1.5."""
    style = doc.styles["Normal"]
    style.font.name = "Times New Roman"
    style.font.size = Pt(12)
    pf = style.paragraph_format
    pf.space_after = Pt(6)
    pf.line_spacing = 1.5
    for section in doc.sections:
        section.top_margin = Inches(1.0)
        section.bottom_margin = Inches(1.0)
        section.left_margin = Inches(1.25)
        section.right_margin = Inches(1.0)


def add_heading(doc, level, text):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(14 if level <= 2 else 10)
    pf.space_after = Pt(6)
    pf.keep_with_next = True
    if level == 1:
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(text)
    r.bold = True
    r.font.size = Pt({1: 14, 2: 13, 3: 12, 4: 12}.get(level, 12))
    if level >= 4:
        r.italic = True


def render_markdown_to_doc(doc: Document, md: str):
    """Render cleaned markdown into a docx Document object."""
    lines = md.split("\n")
    i = 0
    in_code = False
    code_buf = []
    para_buf = []
    list_type = None  # 'ul' | 'ol'
    table_rows = []

    def flush_para():
        nonlocal para_buf
        if para_buf:
            text = " ".join(para_buf).strip()
            if text:
                p = doc.add_paragraph()
                p.paragraph_format.first_line_indent = Inches(0.3)
                add_inline(p, text)
            para_buf = []

    def flush_list():
        nonlocal list_type
        list_type = None  # paragraphs already added directly

    def flush_code():
        nonlocal in_code, code_buf
        if code_buf:
            p = doc.add_paragraph()
            r = p.add_run("\n".join(code_buf))
            r.font.name = "Courier New"
            r.font.size = Pt(10)
            code_buf = []
        in_code = False

    def flush_table():
        nonlocal table_rows
        if not table_rows:
            return
        # Detect separator row
        has_sep = (len(table_rows) >= 2 and
                   all(re.match(r"^\s*:?-+:?\s*$", c) for c in table_rows[1]))
        header = table_rows[0]
        body = table_rows[2:] if has_sep else table_rows[1:]
        ncols = len(header)
        tbl = doc.add_table(rows=1 + len(body), cols=ncols)
        tbl.style = "Table Grid"
        for j, c in enumerate(header):
            cell = tbl.rows[0].cells[j]
            cell.text = ""
            run = cell.paragraphs[0].add_run(c.strip())
            run.bold = True
        for ri, row in enumerate(body):
            for j in range(ncols):
                cell = tbl.rows[1 + ri].cells[j]
                cell.text = (row[j].strip() if j < len(row) else "")
        table_rows = []

    while i < len(lines):
        ln = lines[i]

        # Code fences
        if re.match(r"^```", ln):
            flush_para(); flush_list(); flush_table()
            if in_code:
                flush_code()
            else:
                in_code = True
            i += 1
            continue
        if in_code:
            code_buf.append(ln)
            i += 1
            continue

        # Tables (pipe-delimited)
        if re.match(r"^\s*\|.*\|\s*$", ln):
            flush_para(); flush_list()
            row = ln.strip()
            if row.startswith("|"): row = row[1:]
            if row.endswith("|"): row = row[:-1]
            cols = []
            buf = ""
            tick = False
            for ch in row:
                if ch == "`":
                    tick = not tick; buf += ch; continue
                if ch == "|" and not tick:
                    cols.append(buf); buf = ""; continue
                buf += ch
            cols.append(buf)
            table_rows.append(cols)
            i += 1
            continue
        elif table_rows:
            flush_table()

        if not ln.strip():
            flush_para(); flush_list()
            i += 1
            continue

        h = re.match(r"^(#{1,6})\s+(.*)$", ln)
        if h:
            flush_para(); flush_list()
            add_heading(doc, len(h.group(1)), h.group(2).strip())
            i += 1
            continue

        m = re.match(r"^\s*[-*+]\s+(.*)$", ln)
        if m:
            flush_para()
            p = doc.add_paragraph(style="List Bullet")
            add_inline(p, m.group(1))
            list_type = "ul"
            i += 1
            continue

        m = re.match(r"^\s*\d+\.\s+(.*)$", ln)
        if m:
            flush_para()
            p = doc.add_paragraph(style="List Number")
            add_inline(p, m.group(1))
            list_type = "ol"
            i += 1
            continue

        if re.match(r"^[-_*]{3,}\s*$", ln):
            flush_para(); flush_list()
            i += 1
            continue

        if re.match(r"^\s*>\s?", ln):
            flush_para(); flush_list()
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Inches(0.5)
            add_inline(p, re.sub(r"^\s*>\s?", "", ln))
            i += 1
            continue

        para_buf.append(ln)
        i += 1

    flush_para(); flush_list(); flush_code(); flush_table()


def cover_page(doc: Document):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("UNITED STATES PATENT APPLICATION")
    r.bold = True; r.font.size = Pt(12)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("NON-PROVISIONAL UTILITY APPLICATION")
    r.bold = True; r.font.size = Pt(12)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run("35 U.S.C. § 111(a)")

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(36)
    r = p.add_run(TITLE)
    r.bold = True; r.font.size = Pt(14)

    for line in [
        ("Inventor: ", "Russell DiLillo", True),
        ("Citizenship: ", "United States", False),
        ("Entity Status: ", "Micro Entity", False),
    ]:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(0)
        r1 = p.add_run(line[0]); r1.bold = True
        p.add_run(line[1])

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(24)
    r = p.add_run("Claims Benefit of U.S. Provisional Application No. 63/804,085")
    r.bold = True

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run("Filed: May 12, 2025")
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run("Pursuant to 35 U.S.C. § 119(e)")

    doc.add_page_break()


def build_consolidated():
    doc = Document()
    set_doc_defaults(doc)
    cover_page(doc)

    for fname in SPEC_FILES:
        fpath = DRAFT / fname
        if not fpath.exists():
            print(f"  ! MISSING: {fname}", file=sys.stderr)
            continue
        md = clean_markdown(fpath.read_text(encoding="utf-8"))
        render_markdown_to_doc(doc, md)
        doc.add_page_break()
        print(f"  + included: {fname}")

    if CLAIMS_FILE.exists():
        md = clean_markdown(CLAIMS_FILE.read_text(encoding="utf-8"))
        render_markdown_to_doc(doc, md)
        doc.add_page_break()
        print(f"  + included: claims")

    if ABSTRACT_FILE.exists():
        md = clean_markdown(ABSTRACT_FILE.read_text(encoding="utf-8"))
        render_markdown_to_doc(doc, md)
        print(f"  + included: abstract")

    out = OUT_DIR / "02_SPECIFICATION.docx"
    doc.save(str(out))
    print(f"\nWritten: {out}  ({out.stat().st_size:,} bytes)")


def build_split(name: str, md_path: Path, header_title: str | None = None):
    doc = Document()
    set_doc_defaults(doc)
    if header_title:
        add_heading(doc, 1, header_title)
    md = clean_markdown(md_path.read_text(encoding="utf-8"))
    render_markdown_to_doc(doc, md)
    out = OUT_DIR / name
    doc.save(str(out))
    print(f"Written: {out}  ({out.stat().st_size:,} bytes)")


def main():
    OUT_DIR.mkdir(exist_ok=True)
    print("Building consolidated 02_SPECIFICATION.docx (Spec+Claims+Abstract)...")
    build_consolidated()
    print("\nBuilding standalone CLAIMS.docx...")
    if CLAIMS_FILE.exists():
        build_split("05_CLAIMS.docx", CLAIMS_FILE)
    print("Building standalone ABSTRACT.docx...")
    if ABSTRACT_FILE.exists():
        build_split("06_ABSTRACT.docx", ABSTRACT_FILE, header_title="ABSTRACT")
    print("\nDone.")


if __name__ == "__main__":
    main()
