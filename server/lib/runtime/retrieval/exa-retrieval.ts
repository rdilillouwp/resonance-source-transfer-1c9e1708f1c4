// Task #1712 — Real-time Exa web retrieval for Phase 1 grounding.
//
// Calls Exa's search API using EXA_API_KEY (BYOK). If the key is absent,
// returns empty results immediately — no error, no latency. Hard timeout of
// 5 seconds. Total returned content is capped at 4,000 characters so it
// cannot push Phase 1's context over the synthesis token budget guard.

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
  const apiKey = process.env.EXA_API_KEY;
  if (!apiKey) {
    // Exa web retrieval requires EXA_API_KEY. Academic retrieval still runs.
    // Set EXA_API_KEY to enable web source grounding for empirical/mixed prompts.
    console.info("[EXA-RETRIEVAL] EXA_API_KEY not configured — web grounding degraded to academic-only. Academic sources will still be retrieved.");
    return { sources: [], formattedBlock: "", charCount: 0, skipped: true, skipReason: "EXA_API_KEY not configured — academic sources still active" };
  }

  const query = userInput.slice(0, 500);

  try {
    const response = await fetchWithTimeout(
      EXA_SEARCH_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`,
        },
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
      console.warn(`[EXA-RETRIEVAL] Exa API returned ${response.status} — skipping web grounding`);
      return { sources: [], formattedBlock: "", charCount: 0, skipped: true, skipReason: `Exa API error: ${response.status}` };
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
    console.warn(`[EXA-RETRIEVAL] ${isTimeout ? "Timeout" : "Error"} — skipping web grounding: ${reason}`);
    return { sources: [], formattedBlock: "", charCount: 0, skipped: true, skipReason: isTimeout ? "timeout" : reason };
  }
}
