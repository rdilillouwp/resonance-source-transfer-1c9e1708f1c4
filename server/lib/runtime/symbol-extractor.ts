import { storage } from "../../storage";

export const LENS_HEADINGS: Record<string, string[]> = {
  irony:      ["IRONY AND CONTRADICTION", "IRONY", "CONTRADICTION"],
  nostalgia:  ["NOSTALGIA AND MEMORY", "NOSTALGIA", "MEMORY"],
  identity:   ["IDENTITY SUBTEXT", "IDENTITY"],
  protest:    ["PROTEST AND DEFIANCE", "PROTEST", "DEFIANCE"],
  metaphor:   ["METAPHORICAL CONTENT", "METAPHOR", "METAPHORICAL"],
  projection: ["EMOTIONAL PROJECTION", "PROJECTION"],
};

const KNOWN_SYMBOLS = [
  "halo","crown","fire","veil","smoke","mirror","hands","bowed head","blood moon",
  "wolf","chain","rose","serpent","eye","dove","raven","crow","skull","feather",
  "tears","wound","scar","candle","grave","altar","throne","mask","cage","key",
  "gate","sun","moon","star","water","flood","storm","shadow","light","cross",
  "anchor","scales","sword","shield","ring","web","spiral","triangle","circle",
  "red","black","white","gold","silver","void","silence","echo","ghost","spirit",
  "grief","longing","rage","shame","pride","devotion","betrayal","exile",
];

function extractSection(output: string, headings: string[]): string | null {
  const upper = output.toUpperCase();
  let startIdx = -1;
  let matchedHeading = "";

  for (const heading of headings) {
    const idx = upper.indexOf(heading);
    if (idx !== -1 && (startIdx === -1 || idx < startIdx)) {
      startIdx = idx;
      matchedHeading = heading;
    }
  }

  if (startIdx === -1) return null;

  const afterHeading = startIdx + matchedHeading.length;

  // Find the next heading or end of text
  const allHeadings = Object.values(LENS_HEADINGS).flat();
  let endIdx = output.length;
  const upperAfter = upper.slice(afterHeading);
  for (const h of allHeadings) {
    if (h === matchedHeading) continue;
    const nextIdx = upperAfter.indexOf(h);
    if (nextIdx !== -1 && nextIdx + afterHeading < endIdx) {
      endIdx = nextIdx + afterHeading;
    }
  }

  return output.slice(afterHeading, endIdx).trim().slice(0, 3000);
}

export function extractSymbolsFromSection(section: string): string[] {
  const found = new Set<string>();

  // 1. Match known symbols
  const lower = section.toLowerCase();
  for (const sym of KNOWN_SYMBOLS) {
    if (lower.includes(sym)) found.add(sym);
  }

  // 2. Extract capitalized noun phrases (2–4 words, not all-caps headings)
  const phrasePattern = /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3})\b/g;
  let match;
  while ((match = phrasePattern.exec(section)) !== null) {
    const phrase = match[1].trim();
    // Skip common words and short fillers
    if (phrase.length < 4) continue;
    const lower = phrase.toLowerCase();
    if (["this", "that", "with", "from", "into", "over", "under", "they", "their",
         "there", "here", "when", "where", "which", "what", "also", "both",
         "each", "such", "more", "most", "very", "some", "been", "have",
         "will", "were", "than", "then", "through", "between"].includes(lower)) continue;
    found.add(phrase.toLowerCase());
  }

  // 3. Extract quoted phrases
  const quotedPattern = /"([^"]{3,40})"/g;
  while ((match = quotedPattern.exec(section)) !== null) {
    found.add(match[1].toLowerCase().trim());
  }

  return Array.from(found).slice(0, 50);
}

export async function extractSymbolsFromPhase2Output(
  output: string,
  sessionId: number
): Promise<void> {
  try {
    for (const [lens, headings] of Object.entries(LENS_HEADINGS)) {
      const section = extractSection(output, headings);
      if (!section) continue;

      const symbols = extractSymbolsFromSection(section);
      if (symbols.length === 0) continue;

      await storage.createSymbolExtraction({
        sessionId,
        lens,
        symbols,
        rawSection: section.slice(0, 2000),
      });
    }
  } catch (err) {
    // Fire-and-forget — never block the main execution flow
    console.error("[SymbolExtractor] Error extracting symbols:", err);
  }
}
