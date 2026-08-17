import { callModel } from "../runtime/providers";
import { db } from "../../db";
import { userProfiles } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import type { IpIntelligenceRecord, UserProfile } from "@shared/schema";
import type { BehavioralSummary } from "./behavioral-aggregator";

export interface RiskScoreResult {
  riskScore: number;
  riskBreakdown: {
    category: string;
    score: number;
    flags: string[];
  }[];
  psychProfile: {
    traits: string[];
    intentSignals: string[];
    redFlags: string[];
    summary: string;
    usagePattern: string;
  };
}

export async function generateRiskAnalysis(
  ipIntel: IpIntelligenceRecord | null,
  behavior: BehavioralSummary,
  formAnswers?: string
): Promise<RiskScoreResult> {
  const prompt = buildAnalysisPrompt(ipIntel, behavior, formAnswers);

  try {
    const result = await callModel({
      provider: "openai",
      role: "security_risk_analysis",
      messages: [
        {
          role: "system",
          content: `You are a security analysis AI. You analyze user intelligence data and produce structured risk assessments. Always respond with valid JSON only, no markdown wrapping.`,
        },
        {
          role: "user",
          content: prompt,
        },
      ],
      maxTokens: 2048,
    });

    const cleaned = result.output.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
    const raw: unknown = JSON.parse(cleaned);

    return parseRiskResult(raw);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[RISK-SCORER] AI analysis failed:", message);
    return fallbackRiskAnalysis(ipIntel, behavior);
  }
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function filterStrings(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  return arr.filter((item): item is string => typeof item === "string");
}

function parseRiskResult(raw: unknown): RiskScoreResult {
  if (!isRecord(raw)) {
    throw new Error("AI response is not an object");
  }

  const riskBreakdown: RiskScoreResult["riskBreakdown"] = [];
  if (Array.isArray(raw.riskBreakdown)) {
    for (const item of raw.riskBreakdown) {
      if (isRecord(item) && typeof item.category === "string") {
        riskBreakdown.push({
          category: item.category,
          score: Math.min(100, Math.max(0, Number(item.score) || 0)),
          flags: filterStrings(item.flags),
        });
      }
    }
  }

  const psychRaw = isRecord(raw.psychProfile) ? raw.psychProfile : {};

  return {
    riskScore: Math.min(100, Math.max(0, Number(raw.riskScore) || 50)),
    riskBreakdown,
    psychProfile: {
      traits: filterStrings(psychRaw.traits),
      intentSignals: filterStrings(psychRaw.intentSignals),
      redFlags: filterStrings(psychRaw.redFlags),
      summary: typeof psychRaw.summary === "string" ? psychRaw.summary : "Insufficient data for profiling.",
      usagePattern: typeof psychRaw.usagePattern === "string" ? psychRaw.usagePattern : "unknown",
    },
  };
}

function buildAnalysisPrompt(
  ipIntel: IpIntelligenceRecord | null,
  behavior: BehavioralSummary,
  formAnswers?: string
): string {
  const sections: string[] = [];

  sections.push("Analyze the following user intelligence data and produce a risk assessment.\n");

  if (ipIntel) {
    sections.push(`## IP Intelligence
- IP: ${ipIntel.ip}
- Location: ${ipIntel.city || "Unknown"}, ${ipIntel.region || "Unknown"}, ${ipIntel.country || "Unknown"} (${ipIntel.countryCode || "?"})
- ISP: ${ipIntel.isp || "Unknown"}
- Organization: ${ipIntel.org || "Unknown"}
- AS: ${ipIntel.asNumber || "Unknown"}
- VPN/Proxy: ${ipIntel.isVpn ? "YES" : "No"}
- Hosting/Datacenter: ${ipIntel.isHosting ? "YES" : "No"}
- Timezone: ${ipIntel.timezone || "Unknown"}`);
  } else {
    sections.push("## IP Intelligence\nNo IP data available.");
  }

  sections.push(`## Behavioral Data
- Total Sessions: ${behavior.totalSessions}
- Completed: ${behavior.completedSessions} (${behavior.completionRate}%)
- Failed: ${behavior.failedSessions}
- Hardlocked: ${behavior.hardlockedSessions} (${behavior.hardlockRate}%)
- In Progress: ${behavior.inProgressSessions}
- Avg Phase Depth: ${behavior.avgPhaseDepth}
- Max Phase Depth: ${behavior.maxPhaseDepth}
- Total Tokens Consumed: ${behavior.totalTokensConsumed}
- Content Types: ${JSON.stringify(behavior.contentTypes)}
- Route Profiles: ${JSON.stringify(behavior.routeProfiles)}
- First Seen: ${behavior.firstSeen || "Never"}
- Last Seen: ${behavior.lastSeen || "Never"}
- Related IPs: ${behavior.relatedIps.join(", ") || "None"}
- Related Invite Codes: ${behavior.relatedInviteCodes.join(", ") || "None"}`);

  if (formAnswers) {
    sections.push(`## Form Answers / Stated Purpose\n${formAnswers}`);
  }

  sections.push(`## Required Output Format (JSON)
{
  "riskScore": <number 0-100>,
  "riskBreakdown": [
    { "category": "<string>", "score": <number 0-100>, "flags": ["<string>"] }
  ],
  "psychProfile": {
    "traits": ["<string>"],
    "intentSignals": ["<string>"],
    "redFlags": ["<string>"],
    "summary": "<string>",
    "usagePattern": "<string: genuine_use | testing_boundaries | systematic_probing | casual_exploration | unknown>"
  }
}

Categories for riskBreakdown should include: "network_origin", "behavioral_patterns", "volume_velocity", "content_analysis", "identity_consistency".
Risk score: 0 = no risk, 100 = maximum risk.
Be specific and data-driven in your flags. Reference actual numbers from the data.`);

  return sections.join("\n\n");
}

function fallbackRiskAnalysis(
  ipIntel: IpIntelligenceRecord | null,
  behavior: BehavioralSummary
): RiskScoreResult {
  let score = 20;
  const flags: { category: string; score: number; flags: string[] }[] = [];

  const networkFlags: string[] = [];
  let networkScore = 0;
  if (ipIntel?.isVpn) { networkFlags.push("VPN/Proxy detected"); networkScore += 25; }
  if (ipIntel?.isHosting) { networkFlags.push("Datacenter/hosting IP"); networkScore += 20; }
  if (!ipIntel || ipIntel.lookupStatus !== "success") { networkFlags.push("IP lookup failed"); networkScore += 10; }
  flags.push({ category: "network_origin", score: networkScore, flags: networkFlags });
  score += networkScore * 0.3;

  const behaviorFlags: string[] = [];
  let behaviorScore = 0;
  if (behavior.hardlockRate > 50) { behaviorFlags.push(`High hardlock rate: ${behavior.hardlockRate}%`); behaviorScore += 40; }
  else if (behavior.hardlockRate > 20) { behaviorFlags.push(`Moderate hardlock rate: ${behavior.hardlockRate}%`); behaviorScore += 20; }
  if (behavior.completionRate < 30 && behavior.totalSessions > 3) { behaviorFlags.push(`Low completion rate: ${behavior.completionRate}%`); behaviorScore += 15; }
  flags.push({ category: "behavioral_patterns", score: behaviorScore, flags: behaviorFlags });
  score += behaviorScore * 0.3;

  const volumeFlags: string[] = [];
  let volumeScore = 0;
  if (behavior.totalSessions > 20) { volumeFlags.push(`High volume: ${behavior.totalSessions} sessions`); volumeScore += 25; }
  else if (behavior.totalSessions > 10) { volumeFlags.push(`Moderate volume: ${behavior.totalSessions} sessions`); volumeScore += 10; }
  flags.push({ category: "volume_velocity", score: volumeScore, flags: volumeFlags });
  score += volumeScore * 0.2;

  return {
    riskScore: Math.min(100, Math.max(0, Math.round(score))),
    riskBreakdown: flags,
    psychProfile: {
      traits: ["Automated fallback analysis: AI unavailable"],
      intentSignals: [],
      redFlags: [],
      summary: "Risk score generated from heuristics. AI analysis was unavailable.",
      usagePattern: "unknown",
    },
  };
}

export async function saveUserProfile(
  identifierType: string,
  identifierValue: string,
  analysis: RiskScoreResult,
  behavioral: BehavioralSummary
): Promise<UserProfile> {
  const [existing] = await db.select().from(userProfiles)
    .where(and(
      eq(userProfiles.identifierType, identifierType),
      eq(userProfiles.identifierValue, identifierValue),
    ));

  if (existing) {
    const [updated] = await db.update(userProfiles)
      .set({
        riskScore: analysis.riskScore,
        riskBreakdown: analysis.riskBreakdown,
        psychProfile: analysis.psychProfile,
        behavioralSummary: behavioral,
        lastAnalyzedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(userProfiles.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db.insert(userProfiles)
    .values({
      identifierType,
      identifierValue,
      riskScore: analysis.riskScore,
      riskBreakdown: analysis.riskBreakdown,
      psychProfile: analysis.psychProfile,
      behavioralSummary: behavioral,
      lastAnalyzedAt: new Date(),
    })
    .returning();
  return created;
}

export async function getUserProfile(
  identifierType: string,
  identifierValue: string
): Promise<UserProfile | null> {
  const [existing] = await db.select().from(userProfiles)
    .where(and(
      eq(userProfiles.identifierType, identifierType),
      eq(userProfiles.identifierValue, identifierValue),
    ));
  return existing || null;
}
