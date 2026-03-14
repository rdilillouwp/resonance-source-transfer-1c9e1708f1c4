import { storage } from "../../storage";
import type { OutputBundle, LiteralObservation, SymbolicInterpretation, CopyVariants, TitleSuggestions, TagBlocks, IdentityStatus, LegalTier, PsychologicalProfile, PsychPhaseSection, CanonicalValidationResult, CanonicalAuditLog, IsolationCheck, Asset } from "@shared/canonical-types";
import type { AuditLog } from "@shared/schema";

function extractSection(text: string, heading: string): string {
  const regex = new RegExp(`${heading}[:\\s]*\\n([\\s\\S]*?)(?=\\n[A-Z][A-Z ]+[:\\n]|$)`, "i");
  const m = text.match(regex);
  return m ? m[1].trim() : "";
}

function extractLineValue(text: string, label: string): string {
  const regex = new RegExp(`${label}[:\\s]+(.+)`, "i");
  const m = text.match(regex);
  return m ? m[1].trim() : "";
}

function extractTier(text: string): number {
  const m = text.match(/tier[:\s]+(\d)/i);
  return m ? parseInt(m[1]) : 0;
}

function extractList(text: string, heading: string): string[] {
  const section = extractSection(text, heading);
  return section.split("\n").map(l => l.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
}

function parseLiteralObservation(output: string): LiteralObservation {
  return {
    surfaceLayer: extractSection(output, "SURFACE LAYER") || extractSection(output, "SURFACE"),
    structuralLayer: extractSection(output, "STRUCTURAL LAYER") || extractSection(output, "STRUCTURAL"),
    contextualLayer: extractSection(output, "CONTEXTUAL LAYER") || extractSection(output, "CONTEXTUAL"),
    compositionalAnalysis: extractSection(output, "COMPOSITIONAL ANALYSIS") || extractSection(output, "COMPOSITIONAL"),
    detailInventory: extractSection(output, "DETAIL INVENTORY") || extractSection(output, "DETAIL"),
  };
}

function parseSymbolicInterpretation(output: string): SymbolicInterpretation {
  return {
    ironyAndContradiction: extractSection(output, "IRONY") || extractSection(output, "CONTRADICTION"),
    nostalgiaAndMemory: extractSection(output, "NOSTALGIA") || extractSection(output, "MEMORY"),
    identitySubtext: extractSection(output, "IDENTITY"),
    protestAndDefiance: extractSection(output, "PROTEST") || extractSection(output, "DEFIANCE"),
    metaphoricalContent: extractSection(output, "METAPHOR"),
    emotionalProjection: extractSection(output, "EMOTIONAL"),
    symbolicThesis: extractSection(output, "SYMBOLIC THESIS") || extractSection(output, "THESIS"),
    uncertaintyFlags: [],
  };
}

function parseCopyVariants(output: string): CopyVariants {
  return {
    variantA: extractSection(output, "VARIANT A") || extractSection(output, "VERSION A") || extractSection(output, "COPY A"),
    variantB: extractSection(output, "VARIANT B") || extractSection(output, "VERSION B") || extractSection(output, "COPY B"),
    variantC: extractSection(output, "VARIANT C") || extractSection(output, "VERSION C") || extractSection(output, "COPY C"),
  };
}

function parseTitleSuggestions(output: string): TitleSuggestions {
  const section = extractSection(output, "TITLES") || extractSection(output, "TITLE SUGGESTIONS") || output;
  const titles = section.split("\n").map(l => l.replace(/^[-•*\d.]\s*/, "").trim()).filter(l => l.length > 3 && l.length < 120);
  return { titles: titles.slice(0, 10) };
}

function parseTagBlocks(output: string): TagBlocks {
  return {
    uwpTags: extractList(output, "UWP"),
    stealthTags: extractList(output, "STEALTH"),
    wixTags: extractList(output, "WIX"),
    instagramHashtags: extractList(output, "INSTAGRAM"),
  };
}

function parseIdentityStatus(output: string): IdentityStatus {
  return {
    tier: extractTier(output),
    confidence: extractLineValue(output, "CONFIDENCE"),
    rationale: extractSection(output, "RATIONALE") || output.slice(0, 400),
    overrideStatus: null,
  };
}

function parseLegalTier(output: string): LegalTier {
  const warningSection = extractSection(output, "WARNINGS") || extractSection(output, "WARNING");
  const routingSection = extractSection(output, "ROUTING") || extractSection(output, "FLAGS");
  return {
    tier: extractTier(output),
    rationale: extractSection(output, "RATIONALE") || output.slice(0, 400),
    warnings: warningSection.split("\n").map(l => l.replace(/^[-•*]\s*/, "").trim()).filter(Boolean),
    routingFlags: routingSection.split("\n").map(l => l.replace(/^[-•*]\s*/, "").trim()).filter(Boolean),
  };
}

function getPhaseIdFromDetails(details: unknown): string | undefined {
  if (details && typeof details === "object" && "phaseId" in details) {
    return (details as Record<string, unknown>).phaseId as string;
  }
  return undefined;
}

function parsePsychSection(rawOutput: string): PsychPhaseSection {
  if (!rawOutput || rawOutput.trim().length === 0) {
    return { raw: "", summary: "", keyFindings: [] };
  }

  const lines = rawOutput.split("\n").map(l => l.trim()).filter(l => l.length > 0);
  const summary = lines.slice(0, 3).join(" ").slice(0, 500);

  const keyFindings: string[] = [];
  const findingPatterns = [
    /^[-*•]\s+(.+)/,
    /^\d+[.)]\s+(.+)/,
    /^(?:KEY FINDING|FINDING|SIGNAL|OBSERVATION)[:\s]+(.+)/i,
  ];
  for (const line of lines) {
    for (const pat of findingPatterns) {
      const m = line.match(pat);
      if (m && m[1].length > 10) {
        keyFindings.push(m[1].slice(0, 300));
        break;
      }
    }
    if (keyFindings.length >= 10) break;
  }

  return { raw: rawOutput, summary, keyFindings };
}

function assemblePsychologicalProfile(
  passedLogs: AuditLog[],
): PsychologicalProfile {
  const getOutput = (phaseId: string): string => {
    const log = passedLogs.find(l => getPhaseIdFromDetails(l.details) === phaseId);
    return log?.output ?? "";
  };
  return {
    literalObservation: parsePsychSection(getOutput("psych_1")),
    symbolicParsing: parsePsychSection(getOutput("psych_2")),
    emotionalToneMapping: parsePsychSection(getOutput("psych_3")),
    traumaSignalReconstruction: parsePsychSection(getOutput("psych_4")),
    identityTiering: parsePsychSection(getOutput("psych_5")),
    psychographicResonanceMap: parsePsychSection(getOutput("psych_6")),
    therapeuticReadiness: parsePsychSection(getOutput("psych_7")),
    traumaSequenceUnpacking: parsePsychSection(getOutput("psych_8")),
    relationshipCompatibilityMap: parsePsychSection(getOutput("psych_9")),
    healingGateway: parsePsychSection(getOutput("psych_10")),
  };
}

export async function assembleOutputBundle(sessionId: number): Promise<void> {
  const existing = await storage.getOutputBundleBySession(sessionId);
  if (existing) return;

  const session = await storage.getSession(sessionId);
  if (!session) return;

  const protocol = await storage.getProtocol(session.protocolId);
  const logs = await storage.getAuditLogs(sessionId);
  const allLogs = await storage.getAuditLogs(sessionId);

  const allPassed = allLogs.filter(l => l.action === "phase_passed");

  const passedLogs = allLogs
    .filter(l => l.action === "phase_passed" && l.output && l.output.trim().length > 0)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const getPhaseOutput = (phaseId: string): string => {
    const log = passedLogs.find(l => getPhaseIdFromDetails(l.details) === phaseId);
    return log?.output ?? "";
  };

  const phaseRoute: string[] = (session.phaseRoute as string[] | null) ?? [];
  const routeSet = new Set(phaseRoute);
  const inRoute = (id: string) => routeSet.size === 0 || routeSet.has(id);
  const isPsychRoute = phaseRoute.some(id => id.startsWith("psych_"));

  const phase1 = getPhaseOutput("phase_1");
  const phase2 = getPhaseOutput("phase_2");
  const phase4 = getPhaseOutput("phase_4");
  const phase6 = getPhaseOutput("phase_6");
  const phase7 = inRoute("phase_7") ? getPhaseOutput("phase_7") : "";
  const phase8 = inRoute("phase_8") ? getPhaseOutput("phase_8") : "";

  const inputLog = allLogs.find(l => l.action === "session_input" || l.action === "user_input");
  const sourceRef = inputLog?.prompt?.slice(0, 120) ?? "";

  const asset: Asset = {
    assetId: `session-${sessionId}`,
    createdAt: session.createdAt.toISOString(),
    protocolVersion: protocol?.version ?? "unknown",
    sourceType: "text",
    sourceReference: sourceRef,
  };

  const corrections = allLogs.filter(l => l.action === "correction_applied").length;
  const hardlocks = allLogs.filter(l => l.action === "hardlock_triggered").length;
  const userOverrides = allLogs.filter(l => l.action === "user_override").length;
  const logicTests = allLogs.filter(l => l.action === "validation_run").length;

  const validationResult: CanonicalValidationResult = {
    passed: session.status === "completed",
    errors: allLogs.filter(l => l.action === "phase_failed").map(l => {
      const details = l.details as Record<string, unknown> | null;
      return (details?.reason as string) ?? "phase failed";
    }),
    correctionsApplied: corrections,
    repassTriggered: corrections > 0,
  };

  const auditLog: CanonicalAuditLog = {
    timestamp: new Date().toISOString(),
    assetId: asset.assetId,
    passesCompleted: allPassed.length,
    corrections,
    hardlocks,
    userOverrides,
    logicTests,
    finalStatus: session.status,
  };

  const isolationCheck: IsolationCheck = {
    contaminationDetected: false,
    memoryReferenceUsed: false,
    executionIntegrity: session.status === "completed",
  };

  let psychologicalProfile: PsychologicalProfile | undefined;
  if (isPsychRoute) {
    psychologicalProfile = assemblePsychologicalProfile(passedLogs);
  }

  const routeProfile = session.routeProfile ?? "full";
  const analysisProfile = isPsychRoute ? "psych" as const
    : routeProfile === "creative" ? "creative" as const
    : routeProfile === "analysis" ? "analysis" as const
    : "commercial" as const;

  const bundle: OutputBundle = {
    sessionId,
    generatedAt: new Date().toISOString(),
    asset,
    analysisProfile,
    literalObservation: isPsychRoute ? { surfaceLayer: "", structuralLayer: "", contextualLayer: "", compositionalAnalysis: "", detailInventory: "" } : parseLiteralObservation(phase1),
    symbolicInterpretation: isPsychRoute ? { ironyAndContradiction: "", nostalgiaAndMemory: "", identitySubtext: "", protestAndDefiance: "", metaphoricalContent: "", emotionalProjection: "", symbolicThesis: "", uncertaintyFlags: [] } : parseSymbolicInterpretation(phase2),
    copyVariants: isPsychRoute ? { variantA: "", variantB: "", variantC: "" } : parseCopyVariants(phase7),
    titleSuggestions: isPsychRoute ? { titles: [] } : parseTitleSuggestions(phase7),
    tagBlocks: isPsychRoute ? { uwpTags: [], stealthTags: [], wixTags: [], instagramHashtags: [] } : parseTagBlocks(phase8),
    identityStatus: isPsychRoute ? { tier: 0, confidence: "", rationale: "", overrideStatus: null } : parseIdentityStatus(phase6),
    legalTier: isPsychRoute ? { tier: 0, rationale: "", warnings: [], routingFlags: [] } : parseLegalTier(phase4),
    psychologicalProfile,
    validationResult,
    auditLog,
    isolationCheck,
  };

  await storage.createOutputBundle({
    sessionId,
    bundle: bundle as unknown as Record<string, unknown>,
    protocolVersion: protocol?.version ?? null,
  });
}
