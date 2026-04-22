// Task #966 — Conservative timeframe parser.
//
// Honest by construction: returns `null` whenever the input cannot be
// resolved to a definite future date with high confidence. The evaluator
// later treats null `evaluation_due_at` rows as INCONCLUSIVE once they age
// past a configurable grace window. The parser MUST NOT guess: a vague
// "soon" or "shortly" must come back as null, not be silently mapped to
// an arbitrary number of days.

export interface ParsedTimeframe {
  /** Resolved evaluation due date (UTC). Null when unparseable. */
  evaluationDueAt: Date | null;
  /** Why parsing failed (null on success). */
  reason: string | null;
}

const UNIT_MS: Record<string, number> = {
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
  quarter: 91 * 24 * 60 * 60 * 1000,
  year: 365 * 24 * 60 * 60 * 1000,
};

function normalizeUnit(unit: string): keyof typeof UNIT_MS | null {
  const u = unit.toLowerCase().replace(/s$/, "");
  if (u === "day" || u === "week" || u === "month" || u === "quarter" || u === "year") return u;
  return null;
}

const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

function parseExplicitDate(input: string): Date | null {
  // Plain ISO yyyy-mm-dd or yyyy-mm-ddT...
  const iso = input.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00Z`);
    if (!isNaN(d.getTime())) return d;
  }
  // "Month D, YYYY" e.g. "March 15, 2026"
  const m = input.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:,\s*|\s+)(\d{4})\b/i);
  if (m) {
    const monthIdx = MONTH_NAMES.findIndex(n => n.startsWith(m[1].toLowerCase().slice(0, 3)));
    if (monthIdx >= 0) {
      const d = new Date(Date.UTC(parseInt(m[3], 10), monthIdx, parseInt(m[2], 10)));
      if (!isNaN(d.getTime())) return d;
    }
  }
  return null;
}

function parseQuarter(input: string, now: Date): Date | null {
  // "Q3" / "Q3 2026" / "by Q3"
  const m = input.match(/\bQ([1-4])(?:\s+(\d{4}))?\b/i);
  if (!m) return null;
  const quarter = parseInt(m[1], 10);
  const explicitYear = m[2] ? parseInt(m[2], 10) : null;
  // Quarter end (last day) — quarter 1 ends Mar 31, etc.
  const quarterEndMonth = quarter * 3 - 1; // 0-indexed
  const quarterEndDay = [31, 30, 30, 31][quarter - 1];
  let year = explicitYear ?? now.getUTCFullYear();
  if (!explicitYear) {
    // If the quarter end has already passed this year, roll to next year.
    const candidate = new Date(Date.UTC(year, quarterEndMonth, quarterEndDay));
    if (candidate.getTime() < now.getTime()) year += 1;
  }
  return new Date(Date.UTC(year, quarterEndMonth, quarterEndDay));
}

/**
 * Parse a structured timeframe phrase into a future evaluation date.
 * Returns `{ evaluationDueAt: null, reason }` whenever the input is
 * ambiguous, vague, or malformed — never guesses.
 */
export function parseTimeframe(
  input: string | null | undefined,
  now: Date = new Date(),
): ParsedTimeframe {
  if (!input || typeof input !== "string") {
    return { evaluationDueAt: null, reason: "empty timeframe" };
  }
  const text = input.trim().toLowerCase();
  if (text.length === 0) {
    return { evaluationDueAt: null, reason: "empty timeframe" };
  }

  // Explicit absolute date
  const explicit = parseExplicitDate(input);
  if (explicit) {
    if (explicit.getTime() <= now.getTime()) {
      return { evaluationDueAt: null, reason: "explicit date in the past" };
    }
    return { evaluationDueAt: explicit, reason: null };
  }

  // Quarter ("by Q3", "Q3 2026")
  const quarterEnd = parseQuarter(input, now);
  if (quarterEnd) {
    if (quarterEnd.getTime() <= now.getTime()) {
      return { evaluationDueAt: null, reason: "explicit quarter in the past" };
    }
    return { evaluationDueAt: quarterEnd, reason: null };
  }

  // Numeric relative — "within 30 days", "in 6 months", "30 days", "next 2 weeks"
  const rel = text.match(/(?:within|in|next|over the next|after|by)?\s*(\d{1,4})\s*(day|days|week|weeks|month|months|quarter|quarters|year|years)\b/);
  if (rel) {
    const qty = parseInt(rel[1], 10);
    const unit = normalizeUnit(rel[2]);
    if (!unit || qty <= 0 || qty > 1000) {
      return { evaluationDueAt: null, reason: "out-of-range numeric timeframe" };
    }
    const due = new Date(now.getTime() + qty * UNIT_MS[unit]);
    return { evaluationDueAt: due, reason: null };
  }

  // Single-unit phrases — "next month", "next quarter", "next year"
  const single = text.match(/^next\s+(week|month|quarter|year)\b/);
  if (single) {
    const unit = normalizeUnit(single[1]);
    if (unit) {
      return { evaluationDueAt: new Date(now.getTime() + UNIT_MS[unit]), reason: null };
    }
  }

  // Vague phrases — explicitly rejected.
  if (/\b(soon|shortly|in (?:the )?(?:near )?future|eventually|whenever|tbd|some\s*day|down the line|sooner or later)\b/.test(text)) {
    return { evaluationDueAt: null, reason: "vague timeframe phrase" };
  }

  return { evaluationDueAt: null, reason: "unrecognized timeframe phrase" };
}
