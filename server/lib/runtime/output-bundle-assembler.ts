import { storage } from "../../storage";
import type { OutputBundle, LiteralObservation, SymbolicInterpretation, CopyVariants, TitleSuggestions, TagBlocks, IdentityStatus, LegalTier, PsychologicalProfile, PsychPhaseSection, CanonicalValidationResult, CanonicalAuditLog, IsolationCheck, Asset } from "@shared/canonical-types";
import type { AuditLog } from "@shared/schema";
import { isTerminalOutcomeV2Enabled } from "./terminal-outcome/feature-flag";
import { publicationStateToValidationResult, isTerminalOutcomePublicationState } from "@shared/terminal-outcome";

function extractSection(text: string, heading: string): string {
  const regex = new RegExp(`${heading}[:\\s]*\\n([\\s\\S]*?)(?=\\n[A-Z][A-Z ]+[:\\n]|$)`, "i");
  const m = text.match(regex);
  return m ? m[1].trim() : "";
}

function extractFirst(text: string, ...headings: string[]): string {
  for (const h of headings) {
    const result = extractSection(text, h);
    if (result) return result;
  }
  return "";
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

function extractFirstList(text: string, ...headings: string[]): string[] {
  for (const h of headings) {
    const result = extractList(text, h);
    if (result.length > 0) return result;
  }
  return [];
}

function parseLiteralObservation(output: string): LiteralObservation {
  return {
    surfaceLayer: extractFirst(output, "SURFACE LAYER", "SURFACE", "OBSERVABLE CONTENT"),
    structuralLayer: extractFirst(output, "STRUCTURAL LAYER", "STRUCTURAL", "STRUCTURAL PATTERNS"),
    contextualLayer: extractFirst(output, "CONTEXTUAL LAYER", "CONTEXTUAL", "CONTEXTUAL FRAMEWORK", "CONTEXTUAL INDICATORS"),
    compositionalAnalysis: extractFirst(output, "COMPOSITIONAL ANALYSIS", "COMPOSITIONAL", "COMPOSITIONAL STRUCTURE"),
    detailInventory: extractFirst(output, "DETAIL INVENTORY", "DETAIL", "DETAILED ELEMENT"),
  };
}

function parseSymbolicInterpretation(output: string): SymbolicInterpretation {
  return {
    ironyAndContradiction: extractFirst(output,
      "IRONY AND CONTRADICTION", "IRONY", "CONTRADICTION",
      "COGNITIVE DISSONANCE", "CONTRADICTORY", "RHETORICAL CONTRADICTIONS",
      "CONTRADICTION MAPPING", "NARRATIVE CONTRADICTIONS", "STRATEGIC CONTRADICTIONS",
      "STATEMENT CONTRADICTIONS", "LOGICAL CONTRADICTIONS", "CLAIM CONTRADICTIONS",
      "CONTRADICTORY PATTERNS", "ARCHETYPAL CONTRADICTIONS", "INTERNAL CONTRADICTIONS"
    ),
    nostalgiaAndMemory: extractFirst(output,
      "NOSTALGIA AND MEMORY", "NOSTALGIA", "MEMORY",
      "ATTACHMENT AND LOSS", "ATTACHMENT HISTORY", "MEMORY AND NOSTALGIA",
      "HISTORICAL AND MEMORY", "CONSISTENCY WITH PRIOR", "NOSTALGIC AND MEMORY",
      "HISTORICAL LEVERAGE", "TEMPORAL CONSISTENCY", "PRECEDENT AND REFERENCE",
      "SOURCE HISTORY", "TEMPORAL AND MEMORY", "COLLECTIVE MEMORY"
    ),
    identitySubtext: extractFirst(output,
      "IDENTITY SUBTEXT", "IDENTITY ARCHITECTURE", "RELATIONAL IDENTITY PATTERNS",
      "SELF-CONCEPT SIGNALS", "IDENTITY POSITIONING", "CONCEALED IDENTITY",
      "IDENTITY CONSTRUCTION", "STRATEGIC IDENTITY", "CONCEALED IDENTITY INDICATORS",
      "AUTHOR POSITIONING", "SOURCE POSITIONING", "IDENTITY PATTERN",
      "DEEP IDENTITY"
    ),
    protestAndDefiance: extractFirst(output,
      "PROTEST AND DEFIANCE", "PROTEST", "DEFIANCE",
      "RESISTANCE AND AUTONOMY", "POWER RESISTANCE", "RESISTANCE AND GROWTH",
      "OPPOSITIONAL FRAMING", "RESISTANCE AND DEFLECTION", "COUNTER-NARRATIVE",
      "RESISTANCE AND ESCALATION", "RESISTANCE AND EVASION", "COUNTER-ARGUMENT",
      "COUNTER-CLAIM", "COUNTER-PATTERN", "COUNTER-CULTURAL"
    ),
    metaphoricalContent: extractFirst(output,
      "METAPHORICAL CONTENT", "METAPHOR", "SYMBOLIC COMMUNICATION",
      "RELATIONAL METAPHORS", "METAPHORICAL SELF-EXPRESSION", "FIGURATIVE LANGUAGE",
      "CODED LANGUAGE", "METAPHORICAL NARRATIVE", "STRATEGIC METAPHOR",
      "CODED AND INDIRECT", "FIGURATIVE REASONING", "ANALOGICAL AND FIGURATIVE",
      "SYMBOLIC PATTERN LANGUAGE", "MYTHOLOGICAL AND METAPHORICAL"
    ),
    emotionalProjection: extractFirst(output,
      "EMOTIONAL PROJECTION", "EMOTIONAL PROJECTION PATTERNS",
      "EMOTIONAL TRANSFER", "EMOTIONAL DISPLACEMENT", "EMOTIONAL PERSUASION",
      "EMOTIONAL LEAKAGE", "EMOTIONAL NARRATIVE PROJECTION", "EMOTIONAL POWER",
      "EMOTIONAL BIAS", "EMOTIONAL PATTERN PROJECTION", "ARCHETYPAL EMOTIONAL"
    ),
    symbolicThesis: extractFirst(output, "SYMBOLIC THESIS", "THESIS"),
    uncertaintyFlags: [],
  };
}

function parseCopyVariants(output: string): CopyVariants {
  return {
    variantA: extractFirst(output,
      "VARIANT A", "VERSION A", "COPY A", "COPY VARIANT A",
      "INTERPRETATION VARIANT A", "PATTERN READING A", "ANALYTICAL LENS A",
      "RHETORICAL ANALYSIS A", "CREDIBILITY ASSESSMENT A", "NARRATIVE READING A",
      "STRATEGIC ASSESSMENT A", "EVIDENCE ASSESSMENT A", "ARGUMENT ASSESSMENT A",
      "RELIABILITY ASSESSMENT A"
    ),
    variantB: extractFirst(output,
      "VARIANT B", "VERSION B", "COPY B", "COPY VARIANT B",
      "INTERPRETATION VARIANT B", "PATTERN READING B", "ANALYTICAL LENS B",
      "RHETORICAL ANALYSIS B", "CREDIBILITY ASSESSMENT B", "NARRATIVE READING B",
      "STRATEGIC ASSESSMENT B", "EVIDENCE ASSESSMENT B", "ARGUMENT ASSESSMENT B",
      "RELIABILITY ASSESSMENT B"
    ),
    variantC: extractFirst(output,
      "VARIANT C", "VERSION C", "COPY C", "COPY VARIANT C",
      "INTERPRETATION VARIANT C", "PATTERN READING C", "ANALYTICAL LENS C",
      "RHETORICAL ANALYSIS C", "CREDIBILITY ASSESSMENT C", "NARRATIVE READING C",
      "STRATEGIC ASSESSMENT C", "EVIDENCE ASSESSMENT C", "ARGUMENT ASSESSMENT C",
      "RELIABILITY ASSESSMENT C"
    ),
  };
}

function parseTitleSuggestions(output: string): TitleSuggestions {
  const section = extractFirst(output,
    "TITLE SUGGESTIONS", "TITLES",
    "THEMATIC TITLES", "PATTERN FRAMEWORK TITLES", "FRAMEWORK TITLES",
    "ANALYTICAL FRAMEWORK TITLES", "CASE FRAMEWORK TITLES", "STRATEGIC FRAMEWORK TITLES"
  ) || output;
  const titles = section.split("\n").map(l => l.replace(/^[-•*\d.]\s*/, "").trim()).filter(l => l.length > 3 && l.length < 120);
  return { titles: titles.slice(0, 10) };
}

function parseTagBlocks(output: string): TagBlocks {
  return {
    uwpTags: extractFirstList(output,
      "UWP TAGS", "UWP",
      "RHETORICAL CLASSIFICATION TAGS", "DECEPTION CLASSIFICATION TAGS",
      "NARRATIVE CLASSIFICATION TAGS", "STRATEGIC CLASSIFICATION TAGS",
      "EVIDENCE CLASSIFICATION TAGS", "ARGUMENT CLASSIFICATION TAGS",
      "RESEARCH CLASSIFICATION TAGS"
    ),
    stealthTags: extractFirstList(output,
      "STEALTH TAGS", "STEALTH",
      "IMPLICIT FRAMING TAGS", "CONCEALMENT PATTERN TAGS",
      "IMPLICIT LEVERAGE TAGS", "CONCEALED EVIDENCE TAGS",
      "IMPLICIT REASONING TAGS", "IMPLICIT METHODOLOGY TAGS"
    ),
    wixTags: extractFirstList(output,
      "WIX TAGS", "WIX",
      "DISCOURSE CATEGORY TAGS", "BEHAVIORAL INDICATOR TAGS",
      "NARRATIVE CATEGORY TAGS", "POWER DYNAMIC TAGS",
      "CASE CATEGORY TAGS", "LOGIC CATEGORY TAGS",
      "RESEARCH CATEGORY TAGS"
    ),
    instagramHashtags: extractFirstList(output,
      "INSTAGRAM TAGS", "INSTAGRAM",
      "COMMUNICATION PATTERN TAGS", "DECEPTION SIGNAL TAGS",
      "NARRATIVE PATTERN TAGS", "STRATEGIC PATTERN TAGS",
      "INVESTIGATION PATTERN TAGS", "REASONING PATTERN TAGS",
      "RESEARCH PATTERN TAGS"
    ),
  };
}

function parseIdentityStatus(output: string): IdentityStatus {
  return {
    tier: extractTier(output),
    confidence: extractLineValue(output, "CONFIDENCE"),
    rationale: extractFirst(output,
      "RATIONALE",
      "IDENTITY FORMATION", "ATTACHMENT IDENTITY",
      "IDENTITY EVOLUTION", "CREATIVE IDENTITY",
      "IDENTITY CONCEALMENT", "COMMUNICATOR IDENTITY",
      "NARRATOR IDENTITY", "POWER IDENTITY",
      "IDENTITY VERIFICATION", "REASONING IDENTITY",
      "AUTHORITY SIGNALS", "SYMBOLIC IDENTITY",
      "ARCHETYPAL IDENTITY"
    ) || output.slice(0, 400),
    overrideStatus: null,
  };
}

function parseLegalTier(output: string): LegalTier {
  const warningSection = extractFirst(output,
    "WARNINGS", "WARNING",
    "RISK INDICATORS", "PSYCHOLOGICAL RISK",
    "RELATIONAL RISK", "SELF-AWARENESS RISK",
    "CREATIVE RISK", "DECEPTION RISK",
    "FRAMING RISK", "TACTICAL RISK",
    "EVIDENCE RISK", "LOGICAL RISK",
    "RELIABILITY RISK", "PATTERN DISRUPTION",
    "FRAMEWORK DISRUPTION"
  );
  const routingSection = extractFirst(output,
    "ROUTING", "FLAGS",
    "DEFENSE MECHANISM ARCHITECTURE", "RELATIONAL DEFENSE",
    "PSYCHOLOGICAL DEFENSE PATTERNS", "CREATIVE TRANSFORMATION",
    "DEFENSE AND JUSTIFICATION", "REFRAMING DEFENSES",
    "DEFENSIVE POSITIONING", "ALIBI AND DEFENSE",
    "LOGICAL DEFENSE", "SOURCE DEFENSE",
    "SYMBOLIC TRANSFORMATION", "COGNITIVE TRANSFORMATION"
  );
  return {
    tier: extractTier(output),
    rationale: extractFirst(output,
      "RATIONALE",
      "BOUNDARY AND NORM", "BOUNDARY VIOLATION",
      "GROWTH BARRIER", "RECEPTION RISK PROFILE",
      "CREDIBILITY ASSESSMENT", "FRAMING RISK ASSESSMENT",
      "NARRATIVE RISK ASSESSMENT", "STRATEGIC RISK ASSESSMENT",
      "CREDIBILITY AND CLAIM", "ARGUMENT VULNERABILITY",
      "CLAIM INTEGRITY", "SYMBOLIC BOUNDARY",
      "COGNITIVE BOUNDARY"
    ) || output.slice(0, 400),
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
    // BUG-42: Empty string causes downstream parsers to produce empty objects
    // for non-psych sessions, silently embedding no-data placeholders instead
    // of clearly indicating inapplicability. Use an explicit marker string so
    // consumers can distinguish "not run" from "ran but produced no output".
    return log?.output ?? "[Not applicable for this analysis type]";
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

function safeParse<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (e) {
    console.warn("[output-bundle] safeParse failed, using fallback:", e);
    return fallback;
  }
}

const EMPTY_LITERAL: LiteralObservation = { surfaceLayer: "", structuralLayer: "", contextualLayer: "", compositionalAnalysis: "", detailInventory: "" };
const EMPTY_SYMBOLIC: SymbolicInterpretation = { ironyAndContradiction: "", nostalgiaAndMemory: "", identitySubtext: "", protestAndDefiance: "", metaphoricalContent: "", emotionalProjection: "", symbolicThesis: "", uncertaintyFlags: [] };
const EMPTY_COPY: CopyVariants = { variantA: "", variantB: "", variantC: "" };
const EMPTY_TITLES: TitleSuggestions = { titles: [] };
const EMPTY_TAGS: TagBlocks = { uwpTags: [], stealthTags: [], wixTags: [], instagramHashtags: [] };
const EMPTY_IDENTITY: IdentityStatus = { tier: 0, confidence: "", rationale: "", overrideStatus: null };
const EMPTY_LEGAL: LegalTier = { tier: 0, rationale: "", warnings: [], routingFlags: [] };

export async function assembleOutputBundle(sessionId: number): Promise<void> {
  await storage.deleteOutputBundleBySession(sessionId);

  const session = await storage.getSession(sessionId);
  if (!session) {
    console.error(`[output-bundle] assembleOutputBundle: session ${sessionId} not found — bundle assembly aborted`);
    // Use sessionId: null to avoid an FK violation (audit_logs.session_id is nullable);
    // include the missing id in details so the record remains traceable.
    storage.createAuditLog({
      sessionId: null,
      action: "output_bundle_assembly_failed",
      details: { reason: "session_not_found", missingSessionId: sessionId },
    }).catch((e: unknown) => console.warn(`[output-bundle] audit log failed for missing session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
    return;
  }

  // Stage-scoped liveness: "export" channel.
  // Heartbeat every 30s keeps lastPhaseCompletedAt alive and emits export_heartbeat
  // so the watchdog can evaluate export-stage liveness independently from other stages.
  storage.createAuditLog({
    sessionId,
    action: "export_started",
    details: { stage: "export", timestamp: Date.now() },
  }).catch((e: unknown) => console.warn(`[EXPORT] export_started audit failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
  const _exportHb = setInterval(() => {
    storage.touchLastPhaseCompleted(sessionId).catch((e: unknown) => console.warn(`[EXPORT-HB] touch failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
    storage.createAuditLog({
      sessionId,
      action: "export_heartbeat",
      details: { stage: "export", timestamp: Date.now() },
    }).catch((e: unknown) => console.warn(`[EXPORT-HB] audit log failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));
  }, 30_000);

  try {
  const protocol = await storage.getProtocol(session.protocolId);
  const allLogs = await storage.getAuditLogs(sessionId);

  const allPassed = allLogs.filter(l => l.action === "phase_passed");

  const passedLogs = allLogs
    .filter(l => l.action === "phase_passed" && l.output && l.output.trim().length > 0)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const getPhaseOutput = (phaseId: string): string => {
    const log = passedLogs.find(l => getPhaseIdFromDetails(l.details) === phaseId);
    const raw = log?.output ?? "";
    return raw.replace(/```json\n?|```/g, "").trim();
  };

  const phaseRoute: string[] = session.phaseRoute ?? [];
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

  // Task #1049 — under V2, derive `passed` from publicationState through the
  // canonical mapping (CERTIFIED → passed, ADVISORY/WITHHELD/FAILED → not
  // passed). Legacy heuristic (status === "completed") flips the wrong way
  // when status was downgraded to completed_with_errors but the bundle is
  // still being assembled — V2 envelope is the source of truth. Use the
  // typed guard `isTerminalOutcomePublicationState` to narrow the column
  // value before mapping; never use `as any` here.
  const v2PassedOverride = (() => {
    if (!isTerminalOutcomeV2Enabled()) return null;
    const pub = session.publicationState;
    if (!pub || !isTerminalOutcomePublicationState(pub)) return null;
    return publicationStateToValidationResult(pub) === "CERTIFIED";
  })();
  const validationResult: CanonicalValidationResult = {
    passed: v2PassedOverride !== null ? v2PassedOverride : session.status === "completed",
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
    psychologicalProfile = safeParse(() => assemblePsychologicalProfile(passedLogs), undefined);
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
    literalObservation: isPsychRoute ? EMPTY_LITERAL : safeParse(() => parseLiteralObservation(phase1), EMPTY_LITERAL),
    symbolicInterpretation: isPsychRoute ? EMPTY_SYMBOLIC : safeParse(() => parseSymbolicInterpretation(phase2), EMPTY_SYMBOLIC),
    copyVariants: isPsychRoute ? EMPTY_COPY : safeParse(() => parseCopyVariants(phase7), EMPTY_COPY),
    titleSuggestions: isPsychRoute ? EMPTY_TITLES : safeParse(() => parseTitleSuggestions(phase7), EMPTY_TITLES),
    tagBlocks: isPsychRoute ? EMPTY_TAGS : safeParse(() => parseTagBlocks(phase8), EMPTY_TAGS),
    identityStatus: isPsychRoute ? EMPTY_IDENTITY : safeParse(() => parseIdentityStatus(phase6), EMPTY_IDENTITY),
    legalTier: isPsychRoute ? EMPTY_LEGAL : safeParse(() => parseLegalTier(phase4), EMPTY_LEGAL),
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

  storage.createAuditLog({
    sessionId,
    action: "export_completed",
    details: { stage: "export", timestamp: Date.now() },
  }).catch((e: unknown) => console.warn(`[EXPORT] export_completed audit failed for session ${sessionId}:`, (e instanceof Error ? e.message : String(e))));

  } finally {
    clearInterval(_exportHb);
  }
}
