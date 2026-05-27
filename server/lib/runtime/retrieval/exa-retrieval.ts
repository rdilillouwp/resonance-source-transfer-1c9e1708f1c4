// Task #1712 — Real-time web retrieval for Phase 1 grounding.
//
// Uses Exa /search with highlights:true when EXA_API_KEY or
// AI_INTEGRATIONS_EXA_API_KEY is configured. When no key is present,
// web retrieval is silently skipped (returns skipped:true). Academic
// retrieval (Semantic Scholar, OpenAlex, PubMed, CrossRef, PLOS) always
// runs independently of Exa key status.
//
// Never throws. Hard timeout: 5 seconds. Content capped at 4,000 characters.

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

const TIMEOUT_MS = 5000;
const MAX_CHARS = 4000;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ── DuckDuckGo (no key required) ─────────────────────────────────────────────

interface DdgRelatedTopic {
  Text?: string;
  FirstURL?: string;
  Name?: string;
}

async function runDuckDuckGoRetrieval(userInput: string): Promise<ExaRetrievalResult> {
  const query = encodeURIComponent(userInput.slice(0, 300));
  const url = `https://api.duckduckgo.com/?q=${query}&format=json&no_html=1&skip_disambig=1`;

  const response = await fetchWithTimeout(url, { method: "GET" }, TIMEOUT_MS);

  if (!response.ok) {
    return { sources: [], formattedBlock: "", charCount: 0, skipped: true, skipReason: `DuckDuckGo error: ${response.status}` };
  }

  const data = await response.json() as {
    Abstract?: string;
    AbstractURL?: string;
    AbstractSource?: string;
    RelatedTopics?: DdgRelatedTopic[];
  };

  const retrievedAt = new Date().toISOString();
  const sources: ExaWebSource[] = [];

  if (data.Abstract && data.AbstractURL) {
    sources.push({
      url: data.AbstractURL,
      title: data.AbstractSource || data.AbstractURL,
      excerpt: data.Abstract.slice(0, 400),
      retrievedAt,
    });
  }

  for (const topic of (data.RelatedTopics ?? [])) {
    if (!topic.FirstURL || !topic.Text) continue;
    if (topic.FirstURL.includes("duckduckgo.com")) continue;
    sources.push({
      url: topic.FirstURL,
      title: topic.Name || topic.FirstURL,
      excerpt: topic.Text.slice(0, 250),
      retrievedAt,
    });
    if (sources.length >= 6) break;
  }

  return buildResult(sources, retrievedAt);
}

// ── Exa (requires key — used when available) ──────────────────────────────────

interface ExaSearchResult {
  url: string;
  title: string;
  highlights?: string[];
  text?: string;
}

async function runExaSearch(userInput: string, apiKey: string): Promise<ExaRetrievalResult> {
  const response = await fetchWithTimeout(
    "https://api.exa.ai/search",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query: userInput.slice(0, 500),
        numResults: 6,
        highlights: { numSentences: 2, highlightsPerUrl: 1 },
      }),
    },
    TIMEOUT_MS,
  );

  if (!response.ok) {
    return { sources: [], formattedBlock: "", charCount: 0, skipped: true, skipReason: `Exa API error: ${response.status}` };
  }

  const data = await response.json() as { results?: ExaSearchResult[] };
  const retrievedAt = new Date().toISOString();
  const sources: ExaWebSource[] = (data.results ?? [])
    .filter(r => r.url)
    .map(r => ({
      url: r.url,
      title: r.title || r.url,
      excerpt: (r.highlights?.[0] ?? r.text?.slice(0, 300) ?? "").trim(),
      retrievedAt,
    }))
    .filter(r => r.excerpt.length > 0);

  return buildResult(sources, retrievedAt);
}

// ── Shared result builder ─────────────────────────────────────────────────────

function buildResult(sources: ExaWebSource[], retrievedAt: string): ExaRetrievalResult {
  if (sources.length === 0) {
    return { sources: [], formattedBlock: "", charCount: 0, skipped: false };
  }

  const lines: string[] = [];
  let charCount = 0;

  for (const src of sources) {
    const entry = `• ${src.title}\n  ${src.url}\n  ${src.excerpt}\n`;
    if (charCount + entry.length > MAX_CHARS) break;
    lines.push(entry);
    charCount += entry.length;
  }

  const formattedBlock = lines.length > 0
    ? `[WEB SOURCES — retrieved ${retrievedAt}]\n${lines.join("\n")}`
    : "";

  return { sources, formattedBlock, charCount: formattedBlock.length, skipped: false };
}

// ── Public entry point ────────────────────────────────────────────────────────

export async function runExaRetrieval(userInput: string): Promise<ExaRetrievalResult> {
  const exaKey = process.env.AI_INTEGRATIONS_EXA_API_KEY ?? process.env.EXA_API_KEY ?? null;

  if (!exaKey) {
    console.info("[WEB-RETRIEVAL] No Exa API key configured — skipping web grounding.");
    return { sources: [], formattedBlock: "", charCount: 0, skipped: true, skipReason: "exa_key_absent" };
  }

  try {
    console.info("[WEB-RETRIEVAL] Using Exa.");
    return await runExaSearch(userInput, exaKey);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const isTimeout = reason.includes("abort") || reason.includes("timeout");
    console.info(`[WEB-RETRIEVAL] ${isTimeout ? "Timeout" : "Error"} — skipping web grounding: ${reason}`);
    return { sources: [], formattedBlock: "", charCount: 0, skipped: true, skipReason: isTimeout ? "timeout" : reason };
  }
}
