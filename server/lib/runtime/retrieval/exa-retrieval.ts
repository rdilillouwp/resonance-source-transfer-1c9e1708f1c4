// Task #1712 — Real-time Exa web retrieval for Phase 1 grounding.
//
// Calls Exa's /search endpoint. Authentication priority:
//   1. Managed integration key (AI_INTEGRATIONS_EXA_API_KEY) — Replit-managed, no user setup.
//   2. BYOK fallback (EXA_API_KEY) — user-provided key in environment.
//   3. Unauthenticated attempt — Exa will return 401 and we skip gracefully.
//
// The function never throws and never gates on key presence. If Exa is
// unreachable, times out, or returns an error, it returns { skipped: true }
// so Phase 1 runs with academic-only grounding. Hard timeout: 5 seconds.
// Total returned content capped at 4,000 characters.

interface ExaSearchResult {
  url: string;
  title: string;
  highlights?: string[];
  text?: string;
}

export interface ExaWebSource {
  url: string;
  title: string;
  excerpt: string;
  retrievedAt: string;
}

export interface ExaRetrievalResult {
  sources: ExaWebSource[];
  formattedBlock: string;
  charCount: number;
  skipped: boolean;
  skipReason?: string;
}

const EXA_SEARCH_URL = "https://api.exa.ai/search";
const EXA_TIMEOUT_MS = 5000;
const EXA_MAX_CHARS = 4000;

function resolveExaKey(): string | null {
  // Prefer Replit-managed integration key; fall back to BYOK.
  return (
    process.env.AI_INTEGRATIONS_EXA_API_KEY ??
    process.env.EXA_API_KEY ??
    null
  );
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function runExaRetrieval(userInput: string): Promise<ExaRetrievalResult> {
  const apiKey = resolveExaKey();
  const query = userInput.slice(0, 500);

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  } else {
    // Attempt unauthenticated — Exa will reject with 401 which we handle below.
    // This preserves the no-key-required intent: the call is always attempted.
    console.info("[EXA-RETRIEVAL] No API key found — attempting unauthenticated request (will degrade gracefully if rejected).");
  }

  try {
    const response = await fetchWithTimeout(
      EXA_SEARCH_URL,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          query,
          numResults: 6,
          highlights: {
            numSentences: 2,
            highlightsPerUrl: 1,
          },
        }),
      },
      EXA_TIMEOUT_MS,
    );

    if (!response.ok) {
      const reason = response.status === 401
        ? "unauthenticated (no managed key available)"
        : `Exa API error: ${response.status}`;
      console.info(`[EXA-RETRIEVAL] ${reason} — web grounding degraded to academic-only.`);
      return { sources: [], formattedBlock: "", charCount: 0, skipped: true, skipReason: reason };
    }

    const data = await response.json() as { results?: ExaSearchResult[] };
    const rawResults: ExaSearchResult[] = data.results ?? [];

    const retrievedAt = new Date().toISOString();
    const sources: ExaWebSource[] = rawResults
      .filter(r => r.url)
      .map(r => ({
        url: r.url,
        title: r.title || r.url,
        excerpt: (r.highlights?.[0] ?? r.text?.slice(0, 300) ?? "").trim(),
        retrievedAt,
      }))
      .filter(r => r.excerpt.length > 0);

    if (sources.length === 0) {
      return { sources: [], formattedBlock: "", charCount: 0, skipped: false };
    }

    const lines: string[] = [];
    let charCount = 0;

    for (const src of sources) {
      const entry = `• ${src.title}\n  ${src.url}\n  ${src.excerpt}\n`;
      if (charCount + entry.length > EXA_MAX_CHARS) break;
      lines.push(entry);
      charCount += entry.length;
    }

    const formattedBlock = lines.length > 0
      ? `[WEB SOURCES — retrieved ${retrievedAt}]\n${lines.join("\n")}`
      : "";

    return { sources, formattedBlock, charCount: formattedBlock.length, skipped: false };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const isTimeout = reason.includes("abort") || reason.includes("timeout");
    console.info(`[EXA-RETRIEVAL] ${isTimeout ? "Timeout" : "Error"} — skipping web grounding: ${reason}`);
    return { sources: [], formattedBlock: "", charCount: 0, skipped: true, skipReason: isTimeout ? "timeout" : reason };
  }
}
