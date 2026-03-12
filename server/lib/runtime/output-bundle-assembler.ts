import { storage } from "../../storage";
import type { OutputBundle, LiteralObservation, SymbolicInterpretation, CopyVariants, TitleSuggestions, TagBlocks, IdentityStatus, LegalTier, CanonicalValidationResult, CanonicalAuditLog, IsolationCheck, Asset } from "@shared/canonical-types";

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
    const log = passedLogs.find(l => l.details && (l.details as any).phaseId === phaseId);
    return log?.output ?? "";
  };

  const phaseRoute: string[] = (session as any).phaseRoute ?? [];
  const routeSet = new Set(phaseRoute);
  const inRoute = (id: string) => routeSet.size === 0 || routeSet.has(id);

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
    errors: allLogs.filter(l => l.action === "phase_failed").map(l => (l.details as any)?.reason ?? "phase failed"),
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

  const bundle: OutputBundle = {
    sessionId,
    generatedAt: new Date().toISOString(),
    asset,
    literalObservation: parseLiteralObservation(phase1),
    symbolicInterpretation: parseSymbolicInterpretation(phase2),
    copyVariants: parseCopyVariants(phase7),
    titleSuggestions: parseTitleSuggestions(phase7),
    tagBlocks: parseTagBlocks(phase8),
    identityStatus: parseIdentityStatus(phase6),
    legalTier: parseLegalTier(phase4),
    validationResult,
    auditLog,
    isolationCheck,
  };

  await storage.createOutputBundle({
    sessionId,
    bundle: bundle as any,
    protocolVersion: protocol?.version ?? null,
  });
}
