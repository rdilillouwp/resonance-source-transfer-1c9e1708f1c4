import { storage } from "../../storage";
import type { ResearchCitation, InsertResearchCitation } from "@shared/schema";

interface ResearchPaper {
  title: string;
  authors: string[];
  year: number | null;
  doi: string | null;
  source: string;
  abstract: string | null;
  relevanceScore: number;
}

const apiCache = new Map<string, { data: ResearchPaper[]; timestamp: number }>();
const CACHE_TTL_MS = 30 * 60 * 1000;
const API_CACHE_MAX_SIZE = 500;

function apiCachePut(key: string, value: { data: ResearchPaper[]; timestamp: number }): void {
  // Evict expired entries first
  const now = Date.now();
  for (const [k, v] of apiCache) {
    if (now - v.timestamp >= CACHE_TTL_MS) apiCache.delete(k);
  }
  // If still at capacity, evict oldest
  if (apiCache.size >= API_CACHE_MAX_SIZE) {
    const oldest = apiCache.keys().next().value;
    if (oldest !== undefined) apiCache.delete(oldest);
  }
  apiCache.set(key, value);
}
const rateLimitState: Record<string, { windowStart: number; count: number }> = {};

function checkRateLimit(api: string, maxPerMinute: number): boolean {
  const now = Date.now();
  const state = rateLimitState[api];
  if (!state || now - state.windowStart > 60000) {
    rateLimitState[api] = { windowStart: now, count: 1 };
    return true;
  }
  if (state.count >= maxPerMinute) return false;
  state.count++;
  return true;
}

function getCacheKey(api: string, query: string): string {
  return `${api}:${query.toLowerCase().trim()}`;
}

function scoreRelevance(title: string, abstract: string | null, queryTerms: string[]): number {
  const text = `${title} ${abstract || ""}`.toLowerCase();
  let score = 0;
  for (const term of queryTerms) {
    if (text.includes(term.toLowerCase())) score += 15;
  }
  if (abstract && abstract.length > 100) score += 10;
  return Math.min(100, score);
}

async function fetchWithTimeout(url: string, timeoutMs: number = 4000): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function querySemanticScholar(terms: string[], overrideQuery?: string): Promise<ResearchPaper[]> {
  if (!checkRateLimit("semantic_scholar", 10)) return [];
  const query = overrideQuery ?? terms.slice(0, 3).join(" ");
  const cacheKey = getCacheKey("semantic_scholar", query);
  const cached = apiCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.data;

  try {
    const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=5&fields=title,authors,year,externalIds,abstract`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return [];
    const json = await res.json();
    const papers: ResearchPaper[] = (json.data || []).map((p: any) => ({
      title: p.title || "",
      authors: (p.authors || []).map((a: any) => a.name || "").slice(0, 5),
      year: p.year || null,
      doi: p.externalIds?.DOI || null,
      source: "Semantic Scholar",
      abstract: p.abstract ? p.abstract.slice(0, 500) : null,
      relevanceScore: scoreRelevance(p.title || "", p.abstract, terms),
    }));
    apiCachePut(cacheKey, { data: papers, timestamp: Date.now() });
    return papers;
  } catch (e) {
    console.warn("[research-data] Semantic Scholar fetch failed:", e);
    return [];
  }
}

async function queryOpenAlex(terms: string[], overrideQuery?: string): Promise<ResearchPaper[]> {
  if (!checkRateLimit("openalex", 10)) return [];
  const query = overrideQuery ?? terms.slice(0, 3).join(" ");
  const cacheKey = getCacheKey("openalex", query);
  const cached = apiCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.data;

  try {
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per_page=5&select=title,authorships,publication_year,doi,abstract_inverted_index`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return [];
    const json = await res.json();
    const papers: ResearchPaper[] = (json.results || []).map((w: any) => {
      let abstract: string | null = null;
      if (w.abstract_inverted_index) {
        const entries: [string, number[]][] = Object.entries(w.abstract_inverted_index);
        const words: [number, string][] = [];
        for (const [word, positions] of entries) {
          for (const pos of (positions as number[])) {
            words.push([pos, word]);
          }
        }
        words.sort((a, b) => a[0] - b[0]);
        abstract = words.map(w => w[1]).join(" ").slice(0, 500);
      }
      return {
        title: w.title || "",
        authors: (w.authorships || []).map((a: any) => a.author?.display_name || "").filter(Boolean).slice(0, 5),
        year: w.publication_year || null,
        doi: w.doi ? w.doi.replace("https://doi.org/", "") : null,
        source: "OpenAlex",
        abstract,
        relevanceScore: scoreRelevance(w.title || "", abstract, terms),
      };
    });
    apiCachePut(cacheKey, { data: papers, timestamp: Date.now() });
    return papers;
  } catch (e) {
    console.warn("[research-data] Wikipedia fetch failed:", e);
    return [];
  }
}

async function queryPubMed(terms: string[], overrideQuery?: string): Promise<ResearchPaper[]> {
  if (!checkRateLimit("pubmed", 3)) return [];
  const baseQuery = overrideQuery ?? terms.slice(0, 3).join("+");
  const cacheKey = getCacheKey("pubmed", baseQuery);
  const cached = apiCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.data;

  try {
    const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(baseQuery)}&retmax=5&retmode=json`;
    const searchRes = await fetchWithTimeout(searchUrl);
    if (!searchRes.ok) return [];
    const searchJson = await searchRes.json();
    const ids = searchJson.esearchresult?.idlist || [];
    if (ids.length === 0) return [];

    const summaryUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${ids.join(",")}&retmode=json`;
    const summaryRes = await fetchWithTimeout(summaryUrl);
    if (!summaryRes.ok) return [];
    const summaryJson = await summaryRes.json();

    const papers: ResearchPaper[] = ids.map((id: string) => {
      const doc = summaryJson.result?.[id];
      if (!doc) return null;
      return {
        title: doc.title || "",
        authors: (doc.authors || []).map((a: any) => a.name || "").slice(0, 5),
        year: doc.pubdate ? parseInt(doc.pubdate.split(" ")[0]) || null : null,
        doi: (doc.elocationid || "").replace("doi: ", "") || null,
        source: "PubMed",
        abstract: null,
        relevanceScore: scoreRelevance(doc.title || "", null, terms),
      };
    }).filter(Boolean) as ResearchPaper[];

    apiCachePut(cacheKey, { data: papers, timestamp: Date.now() });
    return papers;
  } catch (e) {
    console.warn("[research-data] CrossRef fetch failed:", e);
    return [];
  }
}

async function queryCrossRef(terms: string[], overrideQuery?: string): Promise<ResearchPaper[]> {
  if (!checkRateLimit("crossref", 10)) return [];
  const query = overrideQuery ?? terms.slice(0, 3).join(" ");
  const cacheKey = getCacheKey("crossref", query);
  const cached = apiCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.data;

  try {
    const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=5&select=title,author,published-print,DOI,abstract`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return [];
    const json = await res.json();
    const papers: ResearchPaper[] = (json.message?.items || []).map((item: any) => ({
      title: Array.isArray(item.title) ? item.title[0] || "" : item.title || "",
      authors: (item.author || []).map((a: any) => `${a.given || ""} ${a.family || ""}`.trim()).slice(0, 5),
      year: item["published-print"]?.["date-parts"]?.[0]?.[0] || null,
      doi: item.DOI || null,
      source: "CrossRef",
      abstract: item.abstract ? item.abstract.replace(/<[^>]*>/g, "").slice(0, 500) : null,
      relevanceScore: scoreRelevance(Array.isArray(item.title) ? item.title[0] || "" : "", item.abstract, terms),
    }));
    apiCachePut(cacheKey, { data: papers, timestamp: Date.now() });
    return papers;
  } catch (e) {
    console.warn("[research-data] arXiv fetch failed:", e);
    return [];
  }
}

async function queryPLOS(terms: string[], overrideQuery?: string): Promise<ResearchPaper[]> {
  if (!checkRateLimit("plos", 5)) return [];
  const query = overrideQuery ?? terms.slice(0, 3).join(" ");
  const cacheKey = getCacheKey("plos", query);
  const cached = apiCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.data;

  try {
    const url = `https://api.plos.org/search?q=${encodeURIComponent(query)}&rows=5&wt=json&fl=title_display,author_display,publication_date,id,abstract`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return [];
    const json = await res.json();
    const docs = json.response?.docs || [];
    const papers: ResearchPaper[] = docs.map((doc: any) => ({
      title: doc.title_display || "",
      authors: (doc.author_display || []).slice(0, 5),
      year: doc.publication_date ? new Date(doc.publication_date).getFullYear() : null,
      doi: doc.id || null,
      source: "PLOS",
      abstract: Array.isArray(doc.abstract) ? (doc.abstract[0] || "").slice(0, 500) : (doc.abstract || "").slice(0, 500),
      relevanceScore: scoreRelevance(doc.title_display || "", doc.abstract, terms),
    }));
    apiCachePut(cacheKey, { data: papers, timestamp: Date.now() });
    return papers;
  } catch (e) {
    console.warn("[research-data] DOAJ fetch failed:", e);
    return [];
  }
}

export async function queryAcademicResearch(
  symbolicTerms: string[],
  sessionId: number
): Promise<ResearchCitation[]> {
  if (symbolicTerms.length === 0) return [];

  const uniqueTerms = Array.from(new Set(symbolicTerms.map(t => t.toLowerCase()))).slice(0, 10);

  const [semanticResults, openAlexResults, pubmedResults, crossrefResults, plosResults] = await Promise.allSettled([
    querySemanticScholar(uniqueTerms),
    queryOpenAlex(uniqueTerms),
    queryPubMed(uniqueTerms),
    queryCrossRef(uniqueTerms),
    queryPLOS(uniqueTerms),
  ]);

  const allPapers: ResearchPaper[] = [];
  for (const result of [semanticResults, openAlexResults, pubmedResults, crossrefResults, plosResults]) {
    if (result.status === "fulfilled") {
      allPapers.push(...result.value);
    }
  }

  const seen = new Set<string>();
  const deduped = allPapers.filter(p => {
    const key = p.title.toLowerCase().trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  deduped.sort((a, b) => b.relevanceScore - a.relevanceScore);
  // Lifecycle: retrieved → accepted (score >= 30) or rejected (score < 30) → injected (via markResearchCitationInjected)
  const RELEVANCE_THRESHOLD = 30;
  const MAX_ACCEPTED = 15;
  const MAX_REJECTED = 8;
  const candidatePapers = deduped.slice(0, MAX_ACCEPTED + MAX_REJECTED);

  const citations: ResearchCitation[] = [];
  let acceptedCount = 0;
  for (const paper of candidatePapers) {
    const isAccepted = paper.relevanceScore >= RELEVANCE_THRESHOLD && acceptedCount < MAX_ACCEPTED;
    try {
      const citation = await storage.createResearchCitation({
        sessionId,
        paperTitle: paper.title,
        authors: paper.authors,
        year: paper.year,
        doi: paper.doi,
        sourceApi: paper.source,
        abstractExcerpt: paper.abstract,
        relevanceScore: paper.relevanceScore,
        queryTerms: uniqueTerms,
        citationStatus: "retrieved",
      });
      const finalStatus = isAccepted ? "accepted" : "rejected";
      await storage.updateResearchCitationStatus(citation.id, finalStatus);
      if (isAccepted) {
        citations.push({ ...citation, citationStatus: finalStatus });
        acceptedCount++;
      }
    } catch (e) {
      console.warn("[research-data] Citation build skipped:", e);
    }
  }

  return citations;
}

// ── Task #1712 — General-purpose retrieval term extraction ────────────────────
// Extracts meaningful nouns and domain phrases directly from raw user input
// for use in academic retrieval grounding. Does NOT append behavioral
// psychology suffixes — those are only appropriate for music/psych analysis.
// This function is the correct extraction path for general Phase 1 grounding.
// Do NOT use for Phase 15b / symbolic music analysis — use extractSymbolicTermsFromSession.
const RETRIEVAL_STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "could",
  "should", "may", "might", "shall", "can", "that", "this", "these",
  "those", "and", "or", "but", "in", "on", "at", "to", "for", "of",
  "with", "by", "from", "up", "about", "into", "through", "during",
  "how", "what", "when", "where", "who", "why", "which", "not", "no",
  "nor", "so", "yet", "both", "either", "its", "it", "if", "than",
  "then", "as", "i", "me", "my", "you", "your", "we", "our", "they",
  "their", "he", "she", "his", "her", "more", "some", "any", "all",
  "each", "most", "other", "such", "just", "also", "very", "much",
  "like", "make", "made", "get", "got", "use", "used", "need",
]);

export function extractRetrievalTerms(userInput: string): string[] {
  const words = userInput
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter(w => w.length >= 4 && !RETRIEVAL_STOPWORDS.has(w));

  const uniqueWords = Array.from(new Set(words));

  // Also extract meaningful 2-word phrases (bigrams) for better precision
  const inputLower = userInput.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const wordList = inputLower.split(/\s+/).filter(w => w.length >= 3 && !RETRIEVAL_STOPWORDS.has(w));
  const bigrams: string[] = [];
  for (let i = 0; i < wordList.length - 1; i++) {
    if (!RETRIEVAL_STOPWORDS.has(wordList[i]) && !RETRIEVAL_STOPWORDS.has(wordList[i + 1])) {
      bigrams.push(`${wordList[i]} ${wordList[i + 1]}`);
    }
  }

  // Combine: unique single words first (up to 6), then fill with bigrams
  const terms = [...uniqueWords.slice(0, 6), ...bigrams.slice(0, 2)];
  return Array.from(new Set(terms)).slice(0, 8);
}

export interface AcademicRetrievalResult {
  citations: ResearchCitation[];
  apiStatuses: {
    semanticScholar: "ok" | "failed";
    openAlex: "ok" | "failed";
    pubMed: "ok" | "failed";
    crossRef: "ok" | "failed";
    plos: "ok" | "failed";
  };
  queryTerms: string[];
}

export async function queryAcademicResearchFromUserInput(
  userInput: string,
  sessionId: number,
  missingDomains?: string[],
): Promise<AcademicRetrievalResult> {
  const terms = extractRetrievalTerms(userInput);
  const hasMissingDomains = !!(missingDomains && missingDomains.length > 0);
  if (terms.length === 0 && !hasMissingDomains) {
    return {
      citations: [],
      apiStatuses: { semanticScholar: "failed", openAlex: "failed", pubMed: "failed", crossRef: "failed", plos: "failed" },
      queryTerms: [],
    };
  }

  // When missingDomains are provided, derive query from those; otherwise use extracted terms.
  // If terms is empty but missingDomains is present, use missingDomains as the scoring terms too.
  const uniqueTerms = terms.length > 0 ? terms : missingDomains!.slice(0, 8);
  const rawQuery = hasMissingDomains
    ? missingDomains!.slice(0, 4).join(" ")
    : terms.slice(0, 4).join(" ");

  const [semanticResults, openAlexResults, pubmedResults, crossrefResults, plosResults] = await Promise.allSettled([
    querySemanticScholar(uniqueTerms, rawQuery),
    queryOpenAlex(uniqueTerms, rawQuery),
    queryPubMed(uniqueTerms, rawQuery),
    queryCrossRef(uniqueTerms, rawQuery),
    queryPLOS(uniqueTerms, rawQuery),
  ]);

  const apiStatuses: AcademicRetrievalResult["apiStatuses"] = {
    semanticScholar: semanticResults.status === "fulfilled" ? "ok" : "failed",
    openAlex: openAlexResults.status === "fulfilled" ? "ok" : "failed",
    pubMed: pubmedResults.status === "fulfilled" ? "ok" : "failed",
    crossRef: crossrefResults.status === "fulfilled" ? "ok" : "failed",
    plos: plosResults.status === "fulfilled" ? "ok" : "failed",
  };

  const allPapers: ResearchPaper[] = [];
  for (const result of [semanticResults, openAlexResults, pubmedResults, crossrefResults, plosResults]) {
    if (result.status === "fulfilled") {
      allPapers.push(...result.value);
    }
  }

  const seen = new Set<string>();
  const deduped = allPapers.filter(p => {
    const key = p.title.toLowerCase().trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  deduped.sort((a, b) => b.relevanceScore - a.relevanceScore);
  // Lifecycle: retrieved → accepted (score >= 30) or rejected (score < 30) → injected (via markResearchCitationInjected)
  const RELEVANCE_THRESHOLD = 30;
  const MAX_ACCEPTED = 8;
  const MAX_REJECTED = 8;
  const candidatePapers = deduped.slice(0, MAX_ACCEPTED + MAX_REJECTED);

  const citations: ResearchCitation[] = [];
  let acceptedCount = 0;
  for (const paper of candidatePapers) {
    const isAccepted = paper.relevanceScore >= RELEVANCE_THRESHOLD && acceptedCount < MAX_ACCEPTED;
    try {
      const citation = await storage.createResearchCitation({
        sessionId,
        paperTitle: paper.title,
        authors: paper.authors,
        year: paper.year,
        doi: paper.doi,
        sourceApi: paper.source,
        abstractExcerpt: paper.abstract,
        relevanceScore: paper.relevanceScore,
        queryTerms: uniqueTerms,
        citationStatus: "retrieved",
      });
      const finalStatus = isAccepted ? "accepted" : "rejected";
      await storage.updateResearchCitationStatus(citation.id, finalStatus);
      if (isAccepted) {
        citations.push({ ...citation, citationStatus: finalStatus });
        acceptedCount++;
      }
    } catch (e) {
      console.warn("[research-data] General citation build skipped:", e);
    }
  }

  return { citations, apiStatuses, queryTerms: uniqueTerms };
}
// ─────────────────────────────────────────────────────────────────────────────

export function extractSymbolicTermsFromSession(
  symbolStack: string[],
  toneCodes: string[],
  archetypes: string[]
): string[] {
  const terms: string[] = [];

  const emotionPairings = ["emotion", "cognition", "attention", "memory", "arousal", "motivation"];
  const psychPairings = ["psychology", "behavioral response", "cognitive processing", "emotional valence"];

  for (let i = 0; i < Math.min(5, symbolStack.length); i++) {
    const lower = symbolStack[i].toLowerCase();
    const pairingIndex = simpleHash(lower) % emotionPairings.length;
    const pairing = emotionPairings[pairingIndex];
    terms.push(`${lower} ${pairing}`);
    terms.push(`${lower} cognitive response`);
  }

  for (const tone of toneCodes.slice(0, 3)) {
    const lower = tone.toLowerCase();
    terms.push(`${lower} attention behavior`);
    terms.push(`${lower} emotional processing`);
  }

  for (const archetype of archetypes.slice(0, 3)) {
    const lower = archetype.toLowerCase();
    terms.push(`${lower} psychology identity`);
    terms.push(`${lower} archetype cognition`);
  }

  if (symbolStack.length > 0 && toneCodes.length > 0) {
    terms.push(`${symbolStack[0].toLowerCase()} ${toneCodes[0].toLowerCase()} perception`);
  }
  if (symbolStack.length > 1) {
    terms.push(`${symbolStack[0].toLowerCase()} ${symbolStack[1].toLowerCase()} emotional association`);
  }

  return Array.from(new Set(terms)).slice(0, 15);
}

function simpleHash(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}
