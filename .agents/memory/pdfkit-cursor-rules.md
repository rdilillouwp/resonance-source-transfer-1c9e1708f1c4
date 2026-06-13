---
name: PDFKit cursor drift rules
description: Hard rules for avoiding text overlap in PDFKit — learned from session PDF renderer work
---

## The problem
PDFKit maintains an internal cursor (pdf.x, pdf.y). Every `.text()` call — even with explicit x/y arguments — advances that cursor. Mixing absolute-positioned text calls with cursor-relative calls causes overlaps that are invisible in code but visible in the output.

## Rules (apply to every PDFKit text call)

### 1. Never chain absolute and cursor-relative text in the same logical block
BAD:
```js
pdf.text("Label", x, y, { lineBreak: false });  // sets cursor to x,y then advances
pdf.text("Next thing", { lineBreak: false });    // renders at wherever cursor landed — unpredictable
```
GOOD: give every text call explicit x AND y, or use only cursor-relative (moveDown + text at pdf.y) — never mix.

### 2. Never use `continued: true` with subsequent absolute-positioned text
`continued: true` keeps the cursor on the same line. If the NEXT call jumps to an absolute y that's above the cursor, PDFKit renders there but the internal state is confused for subsequent calls.
Always terminate continued chains before switching to absolute positioning.

### 3. After any group of absolute-positioned multi-column text, always set pdf.y explicitly
```js
// Render 3 columns at absolute x/y positions
pdf.text(col1, x1, y, ...);
pdf.text(col2, x2, y, ...);
pdf.text(col3, x3, y, ...);
// Cursor is now wherever the last text left it — set it explicitly
pdf.y = y + blockHeight;
```

### 4. Never estimate background rectangle height from character count
Character-count estimation diverges from PDFKit's actual line wrapping. Text overflows the rect and the next element starts at the estimated position, overlapping actual text.

**Fix**: use `pdf.heightOfString(text, { width, lineGap })` BEFORE drawing the background rect. Set font/size first — heightOfString respects current font state.
```js
const h = pdf.fontSize(11).font("Helvetica").heightOfString(body, { width: W - 28, lineGap: 3 });
pdf.rect(x, y, W, h + padding).fill(bg);
pdf.text(body, x + 14, y + paddingTop, { width: W - 28, lineGap: 3 });
pdf.y = y + h + padding;
```

### 5. After a group of absolute-positioned text, set pdf.y = bottom of block, then use moveDown
Don't rely on the cursor having advanced to the right place. After any absolute-positioned block (header band, score bar, comparison table row), always set `pdf.y` explicitly to the known bottom of that block before continuing.

## Where this matters most
- Multi-column scorecards (3 columns at same y — only the last column's cursor position survives)
- Comparison table rows (each row has 3 text calls; use heightOfString for rowH, then set pdf.y = y + rowH)
- Callout blocks (label band + body background — body height must be measured, not estimated)
- Section headers that have title + subtitle + badge (all three must use explicit x/y)
- Any "winner banner" with multiple lines of different sizes

**Why:** PDFKit is a streaming document generator. There is no "go back and fix" — once text is written at a position it is permanent. The only way to guarantee correct layout is to measure before you draw and set the cursor explicitly after every block.
