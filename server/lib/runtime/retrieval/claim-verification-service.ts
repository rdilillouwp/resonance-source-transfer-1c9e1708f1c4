// Claim Verification Service
//
// This is the missing bridge between the Exa/web retrieval infrastructure and
// the evidence grounding gate. The original design intent was that NO claim —
// user-stated, LLM-generated, or system-generated — should be treated as
// verified without being checked against real external sources. This service
// implements that intent.
//
// Flow per claim:
//   1. Filter: factual/causal claims with critical/important relevance that
//      match verifiable patterns (legal, medical, authority, statistics) and
//      do NOT match subjective skip patterns (feelings, personal preferences).
//   2. Search: Exa (if key available) or DuckDuckGo fallback.
//   3. Assess: small LLM call → SUPPORTED / CONTRADICTED / INSUFFICIENT_EVIDENCE
//   4. Update claim entry:
//        SUPPORTED       → grounding_class=verified, verification_status=verified
//        CONTRADICTED    → verification_status=failed (blocks certification gate)
//        INSUFFICIENT    → grounding_class=unknown, verification_status=unverified
//
// Non-blocking: hard 12s total budget, 3s per search call, 5s per LLM call.
// Any per-claim failure leaves the claim unchanged and continues.

import type { ClaimRegistry, ClaimRegistryEntry } from "../evidence-grounding";
import { callModel } from "../providers/index";
import { OPENAI_MINI_MODEL } from "../providers/model-defaults";

const VERIFIABLE_PATTERNS: RegExp[] = [
  /\b(legally?|under\s+the\s+law|illegal|law\s+says?|statute|court\s+rules?|legally\s+binding|legally\s+required|not\s+legally)\b/i,
  /\b(medically?|clinical(ly)?|doctors?\s+(say|recommend|advise)|diagnosis|treatment\s+requires?|medical\s+consensus)\b/i,
  /\b(research\s+shows?|studies?\s+(show|prove|indicate|found|suggest)|scientifically|evidence\s+(shows?|indicates?))\b/i,
  /\b(experts?\s+(say|agree|recommend|confirm)|professionals?\s+(say|recommend)|authorities?\s+say|according\s+to\s+(the\s+)?(law|research|experts?|doctors?))\b/i,
  /\b(\d+\s*%|\bpercent\b|statistics?\s+show|data\s+(shows?|indicates?)|numbers?\s+show)\b/i,
  /\b(it\s+is\s+a\s+fact|fact\s+is|proven\s+that|has\s+been\s+proven|scientifically\s+proven)\b/i,
  /\b(the\s+rule\s+is|policy\s+(requires?|states?|says?)|regulations?\s+(require|state|say))\b/i,
];

const SUBJECTIVE_SKIP_PATTERNS: RegExp[] = [
  /\b(I\s+feel|I\s+felt|I\s+think|I\s+believe|in\s+my\s+opinion|personally|my\s+(feeling|belief|sense|view))\b/i,
  /\b(my\s+(goal|priority|value|preference|choice|decision|situation|experience|relationship))\b/i,
  /\b(I\s+want|I\s+prefer|I\s+need|I\s+love|I\s+hate)\b/i,
  /\b(she\s+(feels?|thinks?|wants?|believes?)|he\s+(feels?|thinks?|wants?|believes?))\b/i,
  /\b(we\s+(feel|think|believe|want)|our\s+(feeling|belief|preference))\b/i,
];

function isVerifiableClaim(claim: ClaimRegistryEntry): boolean {
  if (claim.claim_type !== "factual" && claim.claim_type !== "causal") return false;
  if (claim.decision_relevance !== "critical" && claim.decision_relevance !== "important") return false;
  if (claim.grounding_class !== "user_stated" && claim.grounding_class !== "inferred") return false;
  if (claim.verification_status === "verified") return false;
  if (SUBJECTIVE_SKIP_PATTERNS.some(p => p.test(claim.claim_text))) return false;
  return VERIFIABLE_PATTERNS.some(p => p.test(claim.claim_text));
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function searchForClaim(claimText: string): Promise<string> {
  const exaKey = process.env.AI_INTEGRATIONS_EXA_API_KEY ?? process.env.EXA_API_KEY ?? null;
  const query = claimText.slice(0, 300);

  if (exaKey) {
    try {
      const resp = await fetchWithTimeout(
        "https://api.exa.ai/search",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${exaKey}`,
          },
          body: JSON.stringify({
            query,
            numResults: 4,
            highlights: { numSentences: 2, highlightsPerUrl: 1 },
          }),
        },
        3000,
      );
      if (resp.ok) {
        const data = await resp.json() as {
          results?: Array<{ title?: string; url?: string; highlights?: string[]; text?: string }>;
        };
        const lines = (data.results ?? [])
          .filter(r => r.url)
          .map(r => `• ${r.title ?? r.url}\n  ${(r.highlights?.[0] ?? r.text?.slice(0, 200) ?? "").trim()}`)
          .filter(l => l.trim().length > 5)
          .join("\n");
        if (lines) return lines;
      }
    } catch {
      // fall through to DuckDuckGo
    }
  }

  try {
    const resp = await fetchWithTimeout(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
      { method: "GET" },
      3000,
    );
    if (resp.ok) {
      const data = await resp.json() as {
        Abstract?: string;
        RelatedTopics?: Array<{ Text?: string }>;
      };
      const parts: string[] = [];
      if (data.Abstract) parts.push(data.Abstract.slice(0, 400));
      for (const t of (data.RelatedTopics ?? []).slice(0, 3)) {
        if (t.Text) parts.push(t.Text.slice(0, 200));
      }
      if (parts.length > 0) return parts.join("\n");
    }
  } catch {
    // no results available
  }

  return "";
}

type VerificationVerdict = "SUPPORTED" | "CONTRADICTED" | "INSUFFICIENT_EVIDENCE";

async function assessClaimAgainstSources(
  claimText: string,
  sources: string,
): Promise<VerificationVerdict> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const result = await callModel({
        provider: "openai",
        model: OPENAI_MINI_MODEL,
        maxTokens: 8,
        noCoalesce: true,
        subcallType: "claim_verification",
        signal: controller.signal,
        messages: [
          {
            role: "system",
            content:
              "You are a claim verifier. Given search results and a claim, respond with exactly one of these three words: SUPPORTED, CONTRADICTED, or INSUFFICIENT_EVIDENCE. No explanation. No other text.",
          },
          {
            role: "user",
            content: `CLAIM: ${claimText}\n\nSEARCH RESULTS:\n${sources.slice(0, 1500)}`,
          },
        ],
      });
      const raw = (result.output ?? "").trim().toUpperCase();
      if (raw.includes("CONTRADICTED")) return "CONTRADICTED";
      if (raw.includes("SUPPORTED")) return "SUPPORTED";
      return "INSUFFICIENT_EVIDENCE";
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return "INSUFFICIENT_EVIDENCE";
  }
}

export interface ClaimVerificationSummary {
  claimsChecked: number;
  supported: number;
  contradicted: number;
  insufficient: number;
  skipped: number;
  durationMs: number;
}

export async function verifyClaimsAgainstSources(
  registry: ClaimRegistry,
  sessionId: number,
): Promise<{ registry: ClaimRegistry; summary: ClaimVerificationSummary }> {
  const TOTAL_BUDGET_MS = 12000;
  const t0 = Date.now();

  const verifiableClaims = registry.claims.filter(isVerifiableClaim);
  const skipped = registry.claims.length - verifiableClaims.length;

  let supported = 0;
  let contradicted = 0;
  let insufficient = 0;

  const updatedClaims: ClaimRegistryEntry[] = registry.claims.map(c => ({ ...c }));

  for (const claim of verifiableClaims) {
    const elapsed = Date.now() - t0;
    if (elapsed >= TOTAL_BUDGET_MS) {
      console.log(
        `[CLAIM-VERIFY] Session ${sessionId}: budget exhausted after ${elapsed}ms — ` +
        `${verifiableClaims.length - supported - contradicted - insufficient} claim(s) unchecked`,
      );
      break;
    }

    try {
      const sources = await searchForClaim(claim.claim_text);
      const idx = updatedClaims.findIndex(c => c.claim_id === claim.claim_id);
      if (idx === -1) continue;

      if (!sources) {
        updatedClaims[idx] = {
          ...updatedClaims[idx],
          verification_status: "unverified",
          grounding_class: updatedClaims[idx].grounding_class === "user_stated" ? "unknown" : updatedClaims[idx].grounding_class,
          grounding_type: updatedClaims[idx].grounding_class === "user_stated" ? "SPECULATIVE" : updatedClaims[idx].grounding_type,
        };
        insufficient++;
        continue;
      }

      const verdict = await assessClaimAgainstSources(claim.claim_text, sources);

      if (verdict === "SUPPORTED") {
        updatedClaims[idx] = {
          ...updatedClaims[idx],
          verification_status: "verified",
          grounding_class: "verified",
          grounding_type: "VERIFIED_FACT",
        };
        supported++;
      } else if (verdict === "CONTRADICTED") {
        updatedClaims[idx] = {
          ...updatedClaims[idx],
          verification_status: "failed",
        };
        contradicted++;
      } else {
        updatedClaims[idx] = {
          ...updatedClaims[idx],
          verification_status: "unverified",
          grounding_class: updatedClaims[idx].grounding_class === "user_stated" ? "unknown" : updatedClaims[idx].grounding_class,
          grounding_type: updatedClaims[idx].grounding_class === "user_stated" ? "SPECULATIVE" : updatedClaims[idx].grounding_type,
        };
        insufficient++;
      }
    } catch (err) {
      console.warn(
        `[CLAIM-VERIFY] Session ${sessionId}: claim ${claim.claim_id} error (non-blocking):`,
        err instanceof Error ? err.message : String(err),
      );
      insufficient++;
    }
  }

  const durationMs = Date.now() - t0;
  console.log(
    `[CLAIM-VERIFY] Session ${sessionId}: ` +
    `checked=${verifiableClaims.length} supported=${supported} contradicted=${contradicted} ` +
    `insufficient=${insufficient} skipped=${skipped} duration=${durationMs}ms`,
  );

  return {
    registry: { ...registry, claims: updatedClaims },
    summary: { claimsChecked: verifiableClaims.length, supported, contradicted, insufficient, skipped, durationMs },
  };
}
