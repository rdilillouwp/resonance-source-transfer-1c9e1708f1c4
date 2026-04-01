import type { Session, PhaseExecution, AuditLog, ExecutiveSummary } from "@shared/schema";
import type { OutputBundle } from "@shared/canonical-types";
import { PATENT_NOTICE_FULL } from "@shared/constants";

type ReportData = {
  session: Session;
  protocolName: string;
  protocolVersion: string;
  auditLogs: AuditLog[];
  phaseExecutions: PhaseExecution[];
  outputBundle: OutputBundle | null;
  symbolExtractions: { lens: string; symbols: string[]; rawSection?: string | null }[];
  executiveSummary: ExecutiveSummary | null;
  userInput: string | null;
  runtimeDurationMs: number | null;
};

type AuditLogDetails = {
  phaseId?: string;
  promptTokens?: number;
  completionTokens?: number;
  model?: string;
  retries?: number;
  reason?: string;
  hardlockReason?: string;
};

export type StructuredPhase = {
  phaseId: string;
  name: string;
  order: number;
  status: string;
  retries: number;
  externalConstraintRetries: number;
  sanitizedPrompt: string | null;
  output: string | null;
  validationPassed: boolean;
  promptTokens: number;
  completionTokens: number;
};

export type StructuredAuditEntry = {
  timestamp: string;
  action: string;
  phaseId: string;
  tokens: number;
};

export type StructuredReportJson = {
  patentNotice: string;
  header: {
    sessionId: number;
    date: string;
    protocolName: string;
    protocolVersion: string;
    provider: string;
    executionMode: string;
    status: string;
    runtimeDuration: string;
    totalTokens: number;
    routeProfile: string;
    phaseCount: number;
  };
  executiveSummary: {
    riskLevel: string;
    summaryText: string;
    keyFindings: string[];
    emergentFlags: string[];
    recommendations: string[];
  } | null;
  userInput: string | null;
  phases: StructuredPhase[];
  symbolExtractions: { lens: string; symbols: string[] }[];
  outputBundle: OutputBundle | null;
  scoring: {
    engagement: number | null;
    conversion: number | null;
    resonance: number | null;
    objectiveScores: Record<string, unknown> | null;
  };
  auditTrail: StructuredAuditEntry[];
  behavioralSignals: Record<string, unknown>[] | null;
};

function parseDetails(raw: unknown): AuditLogDetails {
  if (!raw || typeof raw !== "object") return {};
  const d = raw as Record<string, unknown>;
  return {
    phaseId: typeof d.phaseId === "string" ? d.phaseId : undefined,
    promptTokens: typeof d.promptTokens === "number" ? d.promptTokens : undefined,
    completionTokens: typeof d.completionTokens === "number" ? d.completionTokens : undefined,
    model: typeof d.model === "string" ? d.model : undefined,
    retries: typeof d.retries === "number" ? d.retries : undefined,
    reason: typeof d.reason === "string" ? d.reason : undefined,
    hardlockReason: typeof d.hardlockReason === "string" ? d.hardlockReason : undefined,
  };
}

const USER_CONTENT_DELIMITERS = [
  /^(?:content|user input|input|analyse the following|analyze the following|text to analyse|text to analyze)\s*:/im,
  /^---{3,}\s*$/m,
  /^={3,}\s*$/m,
];

const SYSTEM_LINE_PATTERNS = [
  /you are a structured content analysis engine/i,
  /you are analysing content through/i,
  /you are analyzing content through/i,
  /^system\s*:/i,
  /^\[system\]/i,
  /^<<sys>>/i,
  /^\[internal\]/i,
  /section 0/i,
  /validator logic/i,
  /hardlock/i,
  /\brepass\b/i,
  /you must not reveal/i,
  /do not disclose/i,
  /internal protocol/i,
  /phase execution.*constraint/i,
  /output headings?\s*:/i,
  /every analytical section must produce/i,
  /ground all observations in/i,
];

function sanitizePrompt(rawPrompt: string | null): string | null {
  if (!rawPrompt) return null;

  for (const delimiter of USER_CONTENT_DELIMITERS) {
    const match = rawPrompt.match(delimiter);
    if (match && match.index !== undefined) {
      const afterDelimiter = rawPrompt.slice(match.index);
      const newlineIdx = afterDelimiter.indexOf("\n");
      if (newlineIdx >= 0) {
        const userContent = afterDelimiter.slice(newlineIdx + 1).trim();
        if (userContent.length > 20) return userContent;
      }
    }
  }

  const lines = rawPrompt.split("\n");
  const cleaned: string[] = [];
  for (const line of lines) {
    if (!SYSTEM_LINE_PATTERNS.some(p => p.test(line))) {
      cleaned.push(line);
    }
  }
  const result = cleaned.join("\n").trim();
  return result.length > 20 ? result : "[Prompt redacted - internal content only]";
}

const PHASE_NAMES_ANALYSIS: Record<string, string> = {
  phase_1: "Raw Input Cataloguing",
  phase_2: "Signal Decomposition",
  phase_3: "Sentiment Vector Mapping",
  phase_4: "Compliance Risk Tiering",
  phase_5: "Recursive Validation Layer",
  phase_6: "Priority Hierarchy Construction",
  phase_7: "Output Construction",
  phase_8: "Platform Risk Mitigation",
  phase_9: "Tag Reporting",
  phase_10: "Affiliate Prompts",
  phase_11: "Bundle Construction",
  phase_12: "Marketing Voice",
  phase_13: "Placeholder Handling",
  phase_14: "SEO Construction",
  phase_15: "Suppression Risk",
  phase_16: "Use-Case Variants",
  phase_17: "Constraint Boundary Protection",
  phase_18: "Cross-Platform Mapping",
  phase_19: "Integrity Pre-Compilation",
  phase_20: "Final Integrity Audit",
  phase_21: "Decision Binding",
  phase_22: "Reasoning Boundary Localization",
  phase_23: "Persistent Signal Extraction",
  phase_24: "Final Output Delivery",
};

const PHASE_NAMES_DECISION: Record<string, string> = {
  phase_1: "Constraint Identification",
  phase_2: "Tradeoff Mapping",
  phase_3: "Risk Assessment",
  phase_4: "Legal Risk Tiering",
  phase_5: "Decision Validation",
  phase_6: "Alignment Enforcement",
  phase_9: "Consequence Forecasting",
  phase_9b: "Evidence Credibility",
  phase_17: "Decision Framing",
  phase_18: "Cross-Factor Mapping",
  phase_19: "Integrity Verification",
  phase_20: "Final Integrity Audit",
  phase_23: "Decision Synthesis",
  phase_24: "Decision Delivery",
};

function getPhaseDisplayName(phaseId: string, routeProfile?: string): string {
  if (routeProfile === "decision_override" || routeProfile === "decision") {
    return PHASE_NAMES_DECISION[phaseId] ?? PHASE_NAMES_ANALYSIS[phaseId] ?? phaseId;
  }
  return PHASE_NAMES_ANALYSIS[phaseId] ?? phaseId;
}

function formatDate(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

function formatDuration(ms: number | null): string {
  if (ms === null || ms === undefined) return "-";
  if (ms < 1000) return `${ms}ms`;
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  return `${mins}m ${remSecs}s`;
}

function parseBehavioralSignals(raw: unknown): Record<string, unknown>[] | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw as Record<string, unknown>[];
  if (typeof raw === "object") return [raw as Record<string, unknown>];
  return null;
}

export function buildStructuredReport(data: ReportData): StructuredReportJson {
  const {
    session, protocolName, protocolVersion, auditLogs, phaseExecutions,
    outputBundle, symbolExtractions, executiveSummary, userInput, runtimeDurationMs,
  } = data;

  const phaseRoute = session.phaseRoute ?? [];
  const routeSet = new Set(phaseRoute);
  const sessionRouteProfile = session.routeProfile ?? undefined;

  const sortedLogs = [...auditLogs].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  const phaseMap = new Map<string, StructuredPhase>();

  for (const pe of phaseExecutions) {
    if (routeSet.size > 0 && !routeSet.has(pe.phaseId)) continue;
    const phaseNum = parseInt(pe.phaseId.replace(/\D/g, ""), 10);
    phaseMap.set(pe.phaseId, {
      phaseId: pe.phaseId,
      name: getPhaseDisplayName(pe.phaseId, sessionRouteProfile),
      order: phaseNum,
      status: pe.status,
      retries: pe.retries,
      externalConstraintRetries: pe.externalConstraintRetries,
      sanitizedPrompt: null,
      output: null,
      validationPassed: pe.status === "passed",
      promptTokens: 0,
      completionTokens: 0,
    });
  }

  for (const log of sortedLogs) {
    const d = parseDetails(log.details);
    if (!d.phaseId || !phaseMap.has(d.phaseId)) continue;
    const entry = phaseMap.get(d.phaseId)!;

    if (log.action === "phase_passed" || log.action === "hardlock_triggered" || log.action === "phase_failed") {
      entry.sanitizedPrompt = sanitizePrompt(log.prompt);
      if (log.output) entry.output = log.output;
      if (d.promptTokens) entry.promptTokens = d.promptTokens;
      if (d.completionTokens) entry.completionTokens = d.completionTokens;
    }
  }

  const orderedPhases: StructuredPhase[] = phaseRoute.length > 0
    ? phaseRoute.map(pid => phaseMap.get(pid)).filter((p): p is StructuredPhase => !!p)
    : Array.from(phaseMap.values()).sort((a, b) => a.order - b.order);

  orderedPhases.forEach((p, idx) => { p.order = idx + 1; });

  const totalTokens = sortedLogs.reduce((sum, l) => {
    const d = parseDetails(l.details);
    return sum + (d.promptTokens ?? 0) + (d.completionTokens ?? 0);
  }, 0);

  const grouped = new Map<string, string[]>();
  for (const ext of symbolExtractions) {
    const existing = grouped.get(ext.lens) ?? [];
    existing.push(...ext.symbols);
    grouped.set(ext.lens, existing);
  }

  const auditTrail: StructuredAuditEntry[] = sortedLogs
    .filter(l => l.action !== "session_input")
    .map(log => {
      const d = parseDetails(log.details);
      return {
        timestamp: formatDate(log.createdAt),
        action: log.action.replace(/_/g, " "),
        phaseId: d.phaseId ?? "",
        tokens: (d.promptTokens ?? 0) + (d.completionTokens ?? 0),
      };
    });

  let execSummaryData: StructuredReportJson["executiveSummary"] = null;
  if (executiveSummary) {
    execSummaryData = {
      riskLevel: executiveSummary.riskLevel,
      summaryText: executiveSummary.summaryText,
      keyFindings: (executiveSummary.keyFindings as string[]) ?? [],
      emergentFlags: (executiveSummary.emergentFlags as string[]) ?? [],
      recommendations: (executiveSummary.recommendations as string[]) ?? [],
    };
  }

  return {
    patentNotice: PATENT_NOTICE_FULL,
    header: {
      sessionId: session.id,
      date: formatDate(session.createdAt),
      protocolName,
      protocolVersion,
      provider: session.provider,
      executionMode: session.executionMode,
      status: session.status,
      runtimeDuration: formatDuration(runtimeDurationMs),
      totalTokens,
      routeProfile: session.routeProfile ?? "full",
      phaseCount: orderedPhases.length,
    },
    executiveSummary: execSummaryData,
    userInput,
    phases: orderedPhases,
    symbolExtractions: Array.from(grouped.entries()).map(([lens, symbols]) => ({ lens, symbols })),
    outputBundle,
    scoring: {
      engagement: session.engagementScore ?? null,
      conversion: session.conversionScore ?? null,
      resonance: session.resonanceRating ?? null,
      objectiveScores: session.objectiveScores ?? null,
    },
    auditTrail,
    behavioralSignals: parseBehavioralSignals(session.behavioralSignals),
  };
}

export function generateFullReportText(data: ReportData): string {
  const report = buildStructuredReport(data);
  return renderText(report);
}

function renderText(report: StructuredReportJson): string {
  const { header } = report;
  const lines: string[] = [];
  const divider = "═".repeat(72);
  const thinDivider = "─".repeat(72);

  lines.push(divider);
  lines.push("  RESONANCE - Full Session Report");
  lines.push(divider);
  lines.push("");
  lines.push("  ┌" + "─".repeat(68) + "┐");
  PATENT_NOTICE_FULL.match(/.{1,66}/g)!.forEach(l => lines.push(`  │ ${l.padEnd(67)}│`));
  lines.push("  └" + "─".repeat(68) + "┘");
  lines.push("");
  lines.push(`  Session ID:      #${header.sessionId}`);
  lines.push(`  Date:            ${header.date}`);
  lines.push(`  Protocol:        ${header.protocolName} v${header.protocolVersion}`);
  lines.push(`  Provider:        ${header.provider}`);
  lines.push(`  Execution Mode:  ${header.executionMode}`);
  lines.push(`  Status:          ${header.status.toUpperCase()}`);
  lines.push(`  Runtime:         ${header.runtimeDuration}`);
  lines.push(`  Total Tokens:    ${header.totalTokens.toLocaleString()}`);
  lines.push(`  Route Profile:   ${header.routeProfile}`);
  lines.push(`  Phases Executed: ${header.phaseCount}`);
  lines.push("");
  lines.push(`  Generated ${formatDate(new Date())}`);
  lines.push("");

  if (report.executiveSummary) {
    const es = report.executiveSummary;
    lines.push(divider);
    lines.push("  EXECUTIVE SUMMARY");
    lines.push(divider);
    lines.push("");
    lines.push(`  Risk Level: ${es.riskLevel.toUpperCase()}`);
    lines.push("");
    lines.push(wrapText(es.summaryText, 72, "  "));
    lines.push("");
    if (es.keyFindings.length > 0) {
      lines.push("  Key Findings:");
      es.keyFindings.forEach(f => lines.push(`    • ${f}`));
      lines.push("");
    }
    if (es.emergentFlags.length > 0) {
      lines.push("  Emergent Flags:");
      es.emergentFlags.forEach(f => lines.push(`    ▸ ${f}`));
      lines.push("");
    }
    if (es.recommendations.length > 0) {
      lines.push("  Recommendations:");
      es.recommendations.forEach(r => lines.push(`    • ${r}`));
      lines.push("");
    }
  }

  lines.push(divider);
  lines.push("  USER INPUT");
  lines.push(divider);
  lines.push("");
  if (report.userInput) {
    lines.push(report.userInput);
  } else {
    lines.push("  (No user input recorded)");
  }
  lines.push("");

  if (report.phases.length > 0) {
    lines.push(divider);
    lines.push("  PHASE-BY-PHASE THINKING STEPS");
    lines.push(divider);
    lines.push(`  ${report.phases.length} phases executed in order.`);
    lines.push("");

    for (const p of report.phases) {
      const statusLabel = p.status === "passed" ? "PASSED" : p.status === "hardlocked" ? "BLOCKED" : p.status === "failed" ? "FAILED" : p.status.toUpperCase();
      lines.push(thinDivider);
      lines.push(`  Phase ${p.order}: ${p.name} [${p.phaseId}]: ${statusLabel}`);
      const meta: string[] = [];
      if (p.retries > 0) meta.push(`${p.retries} retries`);
      if (p.externalConstraintRetries > 0) meta.push(`${p.externalConstraintRetries} ext retries`);
      if (p.promptTokens + p.completionTokens > 0) meta.push(`${(p.promptTokens + p.completionTokens).toLocaleString()} tokens`);
      meta.push(p.validationPassed ? "✓ Validated" : "✗ Not validated");
      lines.push(`  ${meta.join(" | ")}`);
      lines.push("");
      if (p.sanitizedPrompt) {
        lines.push("  ── Prompt Sent (system instructions redacted) ──");
        lines.push(p.sanitizedPrompt);
        lines.push("");
      }
      if (p.output) {
        lines.push("  ── LLM Output ──");
        lines.push(p.output);
        lines.push("");
      } else {
        lines.push("  (No output recorded)");
        lines.push("");
      }
    }
  }

  if (report.symbolExtractions.length > 0) {
    lines.push(divider);
    lines.push("  SYMBOL EXTRACTIONS");
    lines.push(divider);
    lines.push("");
    for (const { lens, symbols } of report.symbolExtractions) {
      lines.push(`  ${lens}:`);
      lines.push(`    ${symbols.join(", ")}`);
      lines.push("");
    }
  }

  const b = report.outputBundle;
  if (b) {
    lines.push(divider);
    lines.push("  OUTPUT BUNDLE");
    lines.push(divider);
    lines.push("");

    const textField = (label: string, value: string | number | boolean | null | undefined) => {
      const display = value === null || value === undefined || value === "" ? "-" : String(value);
      lines.push(`  ${label}: ${display}`);
    };

    const textTagList = (label: string, items: string[] | undefined) => {
      if (!items || items.length === 0) return;
      lines.push(`  ${label}: ${items.join(", ")}`);
    };

    lines.push("  ── Raw Input Cataloguing ──");
    textField("Surface Layer", b.literalObservation?.surfaceLayer);
    textField("Structural Layer", b.literalObservation?.structuralLayer);
    textField("Contextual Layer", b.literalObservation?.contextualLayer);
    textField("Compositional Analysis", b.literalObservation?.compositionalAnalysis);
    textField("Detail Inventory", b.literalObservation?.detailInventory);
    lines.push("");

    lines.push("  ── Symbolic Interpretation ──");
    textField("Irony & Contradiction", b.symbolicInterpretation?.ironyAndContradiction);
    textField("Nostalgia & Memory", b.symbolicInterpretation?.nostalgiaAndMemory);
    textField("Identity Subtext", b.symbolicInterpretation?.identitySubtext);
    textField("Protest & Defiance", b.symbolicInterpretation?.protestAndDefiance);
    textField("Metaphorical Content", b.symbolicInterpretation?.metaphoricalContent);
    textField("Emotional Projection", b.symbolicInterpretation?.emotionalProjection);
    textField("Symbolic Thesis", b.symbolicInterpretation?.symbolicThesis);
    lines.push("");

    lines.push("  ── Copy Variants ──");
    textField("Variant A", b.copyVariants?.variantA);
    textField("Variant B", b.copyVariants?.variantB);
    textField("Variant C", b.copyVariants?.variantC);
    lines.push("");

    lines.push("  ── Title Suggestions ──");
    const titles = b.titleSuggestions?.titles ?? [];
    if (titles.length > 0) {
      titles.forEach((t: string, i: number) => lines.push(`    ${i + 1}. ${t}`));
    } else {
      lines.push("  (None)");
    }
    lines.push("");

    lines.push("  ── Tag Blocks ──");
    textTagList("UWP Tags", b.tagBlocks?.uwpTags);
    textTagList("Stealth Tags", b.tagBlocks?.stealthTags);
    textTagList("Wix Tags", b.tagBlocks?.wixTags);
    textTagList("Instagram Hashtags", b.tagBlocks?.instagramHashtags);
    lines.push("");

    lines.push("  ── Identity Status ──");
    textField("Tier", b.identityStatus?.tier);
    textField("Confidence", b.identityStatus?.confidence);
    textField("Rationale", b.identityStatus?.rationale);
    lines.push("");

    lines.push("  ── Legal Tier ──");
    textField("Tier", b.legalTier?.tier);
    textField("Rationale", b.legalTier?.rationale);
    textTagList("Warnings", b.legalTier?.warnings);
    textTagList("Routing Flags", b.legalTier?.routingFlags);
    lines.push("");

    lines.push("  ── Isolation Check ──");
    textField("Contamination Detected", b.isolationCheck?.contaminationDetected);
    textField("Memory Reference Used", b.isolationCheck?.memoryReferenceUsed);
    textField("Execution Integrity", b.isolationCheck?.executionIntegrity);
    lines.push("");

    lines.push("  ── Validation Record ──");
    textField("Passed", b.validationResult?.passed);
    textField("Corrections Applied", b.validationResult?.correctionsApplied);
    const errors = b.validationResult?.errors ?? [];
    if (errors.length > 0) {
      lines.push(`  Errors: ${errors.join(", ")}`);
    }
    lines.push("");
  }

  const { scoring } = report;
  const hasScores = scoring.engagement != null || scoring.conversion != null || scoring.resonance != null;
  if (hasScores || scoring.objectiveScores) {
    lines.push(divider);
    lines.push("  SCORING SUMMARY");
    lines.push(divider);
    lines.push("");
    const fmt = (v: number | null) => v != null ? v.toFixed(2) : "-";
    lines.push(`  Engagement: ${fmt(scoring.engagement)}    Conversion: ${fmt(scoring.conversion)}    Resonance: ${fmt(scoring.resonance)}`);
    if (scoring.objectiveScores) {
      lines.push("");
      lines.push("  Objective Scores:");
      for (const [k, v] of Object.entries(scoring.objectiveScores)) {
        lines.push(`    ${k}: ${typeof v === "number" ? v.toFixed(2) : String(v)}`);
      }
    }
    lines.push("");
  }

  if (report.auditTrail.length > 0) {
    lines.push(divider);
    lines.push("  AUDIT TRAIL");
    lines.push(divider);
    lines.push(`  ${report.auditTrail.length} events recorded`);
    lines.push("");
    lines.push("  " + "Timestamp".padEnd(26) + "Action".padEnd(24) + "Phase".padEnd(14) + "Tokens");
    lines.push("  " + "─".repeat(26) + "─".repeat(24) + "─".repeat(14) + "─".repeat(8));
    for (const entry of report.auditTrail) {
      const tokens = entry.tokens > 0 ? entry.tokens.toLocaleString() : "-";
      lines.push("  " + entry.timestamp.padEnd(26) + entry.action.padEnd(24) + entry.phaseId.padEnd(14) + tokens);
    }
    lines.push("");
  }

  if (report.behavioralSignals && report.behavioralSignals.length > 0) {
    lines.push(divider);
    lines.push("  BEHAVIORAL SIGNALS");
    lines.push(divider);
    lines.push("");
    lines.push(JSON.stringify(report.behavioralSignals, null, 2));
    lines.push("");
  }

  lines.push(divider);
  lines.push("  END OF REPORT");
  lines.push(divider);

  return lines.join("\n");
}

function wrapText(text: string, width: number, indent: string): string {
  const words = text.split(/\s+/);
  const result: string[] = [];
  let line = indent;
  for (const word of words) {
    if (line.length + word.length + 1 > width && line.length > indent.length) {
      result.push(line);
      line = indent + word;
    } else {
      line += (line.length > indent.length ? " " : "") + word;
    }
  }
  if (line.length > indent.length) result.push(line);
  return result.join("\n");
}

function esc(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function generateFullReportHtml(data: ReportData): string {
  const report = buildStructuredReport(data);
  return renderHtml(report);
}

function renderHtml(report: StructuredReportJson): string {
  const { header } = report;
  const sections: string[] = [];

  sections.push(`
    <div class="patent-notice" style="margin:0 auto 24px;max-width:720px;padding:14px 20px;border:1px solid rgba(0,229,255,0.25);border-radius:6px;background:rgba(0,229,255,0.04);font-family:monospace;font-size:11px;line-height:1.6;color:rgba(0,229,255,0.7);text-align:center;">
      ${esc(PATENT_NOTICE_FULL)}
    </div>
  `);

  sections.push(`
    <div class="cover-page">
      <div class="cover-logo">RESONANCE</div>
      <h1 class="cover-title">Full Session Report</h1>
      <div class="cover-meta">
        <div class="meta-row"><span class="meta-label">Session ID</span><span class="meta-value">#${header.sessionId}</span></div>
        <div class="meta-row"><span class="meta-label">Date</span><span class="meta-value">${esc(header.date)}</span></div>
        <div class="meta-row"><span class="meta-label">Protocol</span><span class="meta-value">${esc(header.protocolName)} v${esc(header.protocolVersion)}</span></div>
        <div class="meta-row"><span class="meta-label">Provider</span><span class="meta-value">${esc(header.provider)}</span></div>
        <div class="meta-row"><span class="meta-label">Execution Mode</span><span class="meta-value">${esc(header.executionMode)}</span></div>
        <div class="meta-row"><span class="meta-label">Status</span><span class="meta-value status-${header.status}">${header.status.toUpperCase()}</span></div>
        <div class="meta-row"><span class="meta-label">Runtime</span><span class="meta-value">${esc(header.runtimeDuration)}</span></div>
        <div class="meta-row"><span class="meta-label">Total Tokens</span><span class="meta-value">${header.totalTokens.toLocaleString()}</span></div>
        <div class="meta-row"><span class="meta-label">Route Profile</span><span class="meta-value">${esc(header.routeProfile)}</span></div>
        <div class="meta-row"><span class="meta-label">Phases Executed</span><span class="meta-value">${header.phaseCount}</span></div>
      </div>
      <div class="cover-generated">Generated ${formatDate(new Date())}</div>
    </div>
  `);

  const tocItems: { id: string; label: string }[] = [];
  if (report.executiveSummary) tocItems.push({ id: "sec-executive-summary", label: "Executive Summary" });
  tocItems.push({ id: "sec-user-input", label: "User Input" });
  if (report.phases.length > 0) tocItems.push({ id: "sec-phases", label: "Phase-by-Phase Thinking Steps" });
  if (report.symbolExtractions.length > 0) tocItems.push({ id: "sec-symbols", label: "Symbol Extractions" });
  if (report.outputBundle) tocItems.push({ id: "sec-bundle", label: "Output Bundle" });
  const hasScoresForToc = report.scoring.engagement != null || report.scoring.conversion != null || report.scoring.resonance != null || report.scoring.objectiveScores;
  if (hasScoresForToc) tocItems.push({ id: "sec-scoring", label: "Scoring Summary" });
  if (report.auditTrail.length > 0) tocItems.push({ id: "sec-audit", label: "Audit Trail" });
  if (report.behavioralSignals && report.behavioralSignals.length > 0) tocItems.push({ id: "sec-behavioral", label: "Behavioral Signals" });

  sections.push(`
    <div class="toc">
      <h2 class="toc-title">Table of Contents</h2>
      <ul class="toc-list">
        ${tocItems.map(item => `<li><a href="#${item.id}"><span class="toc-bullet"></span>${esc(item.label)}</a></li>`).join("")}
      </ul>
    </div>
  `);

  sections.push(`
    <nav class="mini-nav">
      <span class="mini-nav-logo">RESONANCE</span>
      ${report.executiveSummary ? '<a href="#sec-executive-summary">Summary</a>' : ''}
      <a href="#sec-user-input">Input</a>
      ${report.phases.length > 0 ? '<a href="#sec-phases">Phases</a>' : ''}
      ${report.symbolExtractions.length > 0 ? '<a href="#sec-symbols">Symbols</a>' : ''}
      ${report.outputBundle ? '<a href="#sec-bundle">Bundle</a>' : ''}
      ${hasScoresForToc ? '<a href="#sec-scoring">Scoring</a>' : ''}
      ${report.auditTrail.length > 0 ? '<a href="#sec-audit">Audit</a>' : ''}
      ${(report.behavioralSignals && report.behavioralSignals.length > 0) ? '<a href="#sec-behavioral">Signals</a>' : ''}
    </nav>
  `);

  if (report.executiveSummary) {
    const es = report.executiveSummary;
    sections.push(`
      <div class="section page-break-before" id="sec-executive-summary">
        <h2 class="section-title">Executive Summary</h2>
        <div class="summary-risk">Risk Level: <span class="risk-${es.riskLevel}">${esc(es.riskLevel.toUpperCase())}</span></div>
        <div class="summary-text">${esc(es.summaryText)}</div>
        ${es.keyFindings.length > 0 ? `
          <h3 class="subsection-title">Key Findings</h3>
          <ul class="finding-list">${es.keyFindings.map(f => `<li>${esc(f)}</li>`).join("")}</ul>
        ` : ""}
        ${es.emergentFlags.length > 0 ? `
          <h3 class="subsection-title">Emergent Flags</h3>
          <ul class="flag-list">${es.emergentFlags.map(f => `<li>${esc(f)}</li>`).join("")}</ul>
        ` : ""}
        ${es.recommendations.length > 0 ? `
          <h3 class="subsection-title">Recommendations</h3>
          <ul class="finding-list">${es.recommendations.map(r => `<li>${esc(r)}</li>`).join("")}</ul>
        ` : ""}
      </div>
    `);
  }

  sections.push(`
    <div class="section page-break-before" id="sec-user-input">
      <h2 class="section-title">User Input</h2>
      ${report.userInput
        ? `<pre class="content-block">${esc(report.userInput)}</pre>`
        : `<p class="muted">No user input recorded.</p>`
      }
    </div>
  `);

  if (report.phases.length > 0) {
    const phaseHtml = report.phases.map((p) => {
      const statusClass = p.status === "passed" ? "phase-passed" : p.status === "hardlocked" ? "phase-blocked" : p.status === "failed" ? "phase-failed" : "phase-pending";
      const statusLabel = p.status === "passed" ? "PASSED" : p.status === "hardlocked" ? "BLOCKED" : p.status === "failed" ? "FAILED" : p.status.toUpperCase();
      return `
        <div class="phase-card ${statusClass}">
          <div class="phase-header">
            <span class="phase-number">${p.order}</span>
            <span class="phase-name">${esc(p.name)}</span>
            <span class="phase-id">${esc(p.phaseId)}</span>
            <span class="phase-status">${statusLabel}</span>
          </div>
          <div class="phase-meta">
            ${p.retries > 0 ? `<span class="tag tag-retry">${p.retries} retries</span>` : ""}
            ${p.externalConstraintRetries > 0 ? `<span class="tag tag-ext">${p.externalConstraintRetries} ext retries</span>` : ""}
            ${p.promptTokens + p.completionTokens > 0 ? `<span class="tag tag-tokens">${(p.promptTokens + p.completionTokens).toLocaleString()} tokens</span>` : ""}
            <span class="tag tag-validation">${p.validationPassed ? "✓ Validated" : "✗ Not validated"}</span>
          </div>
          ${p.sanitizedPrompt ? `
            <details class="phase-details">
              <summary>Prompt Sent (${p.sanitizedPrompt.length.toLocaleString()} chars, system instructions redacted)</summary>
              <pre class="phase-output">${esc(p.sanitizedPrompt)}</pre>
            </details>
          ` : ""}
          ${p.output ? `
            <details class="phase-details">
              <summary>LLM Output (${p.output.length.toLocaleString()} chars)</summary>
              <pre class="phase-output">${esc(p.output)}</pre>
            </details>
          ` : `<p class="muted">No output recorded.</p>`}
        </div>
      `;
    }).join("");

    const passedCount = report.phases.filter(p => p.status === "passed").length;
    const failedCount = report.phases.filter(p => p.status === "failed" || p.status === "hardlocked").length;

    sections.push(`
      <div class="section page-break-before" id="sec-phases">
        <h2 class="section-title">Phase-by-Phase Thinking Steps</h2>
        <p class="section-desc">${report.phases.length} phases executed in order. Each shows the sanitized prompt sent (with system instructions redacted), the raw LLM output returned, retry count, and validation status.</p>
        <details class="group-toggle">
          <summary>
            <span class="summary-bar-text">${report.phases.length} phases executed</span>
            <span class="summary-bar-stats">
              <span class="stat-badge" style="background:#052e16;color:#4ade80;">${passedCount} passed</span>
              ${failedCount > 0 ? `<span class="stat-badge" style="background:#450a0a;color:#f87171;">${failedCount} failed</span>` : ""}
            </span>
          </summary>
          <div class="group-toggle-content">
            ${phaseHtml}
          </div>
        </details>
      </div>
    `);
  }

  if (report.symbolExtractions.length > 0) {
    const lensHtml = report.symbolExtractions.map(({ lens, symbols }) => `
      <div class="lens-card">
        <h3 class="lens-name">${esc(lens)}</h3>
        <div class="symbol-list">${symbols.map(s => `<span class="symbol-tag">${esc(s)}</span>`).join("")}</div>
      </div>
    `).join("");
    sections.push(`
      <div class="section page-break-before" id="sec-symbols">
        <h2 class="section-title">Symbol Extractions</h2>
        ${lensHtml}
      </div>
    `);
  }

  const b = report.outputBundle;
  if (b) {
    sections.push(`
      <div class="section page-break-before" id="sec-bundle">
        <h2 class="section-title">Output Bundle</h2>

        <div class="bundle-group">
          <h3 class="subsection-title">Raw Input Cataloguing</h3>
          <div class="bundle-fields">
            ${bundleField("Surface Layer", b.literalObservation?.surfaceLayer)}
            ${bundleField("Structural Layer", b.literalObservation?.structuralLayer)}
            ${bundleField("Contextual Layer", b.literalObservation?.contextualLayer)}
            ${bundleField("Compositional Analysis", b.literalObservation?.compositionalAnalysis)}
            ${bundleField("Detail Inventory", b.literalObservation?.detailInventory)}
          </div>
        </div>

        <div class="bundle-group">
          <h3 class="subsection-title">Symbolic Interpretation</h3>
          <div class="bundle-fields">
            ${bundleField("Irony & Contradiction", b.symbolicInterpretation?.ironyAndContradiction)}
            ${bundleField("Nostalgia & Memory", b.symbolicInterpretation?.nostalgiaAndMemory)}
            ${bundleField("Identity Subtext", b.symbolicInterpretation?.identitySubtext)}
            ${bundleField("Protest & Defiance", b.symbolicInterpretation?.protestAndDefiance)}
            ${bundleField("Metaphorical Content", b.symbolicInterpretation?.metaphoricalContent)}
            ${bundleField("Emotional Projection", b.symbolicInterpretation?.emotionalProjection)}
            ${bundleField("Symbolic Thesis", b.symbolicInterpretation?.symbolicThesis)}
          </div>
        </div>

        <div class="bundle-group">
          <h3 class="subsection-title">Copy Variants</h3>
          <div class="bundle-fields">
            ${bundleField("Variant A", b.copyVariants?.variantA)}
            ${bundleField("Variant B", b.copyVariants?.variantB)}
            ${bundleField("Variant C", b.copyVariants?.variantC)}
          </div>
        </div>

        <div class="bundle-group">
          <h3 class="subsection-title">Title Suggestions</h3>
          ${(b.titleSuggestions?.titles ?? []).length > 0
            ? `<ul class="finding-list">${b.titleSuggestions.titles.map((t: string) => `<li>${esc(t)}</li>`).join("")}</ul>`
            : `<p class="muted">None</p>`
          }
        </div>

        <div class="bundle-group">
          <h3 class="subsection-title">Tag Blocks</h3>
          ${tagList("UWP Tags", b.tagBlocks?.uwpTags)}
          ${tagList("Stealth Tags", b.tagBlocks?.stealthTags)}
          ${tagList("Wix Tags", b.tagBlocks?.wixTags)}
          ${tagList("Instagram Hashtags", b.tagBlocks?.instagramHashtags)}
        </div>

        <div class="bundle-group">
          <h3 class="subsection-title">Identity Status</h3>
          <div class="bundle-fields">
            ${bundleField("Tier", b.identityStatus?.tier)}
            ${bundleField("Confidence", b.identityStatus?.confidence)}
            ${bundleField("Rationale", b.identityStatus?.rationale)}
          </div>
        </div>

        <div class="bundle-group">
          <h3 class="subsection-title">Legal Tier</h3>
          <div class="bundle-fields">
            ${bundleField("Tier", b.legalTier?.tier)}
            ${bundleField("Rationale", b.legalTier?.rationale)}
          </div>
          ${tagList("Warnings", b.legalTier?.warnings)}
          ${tagList("Routing Flags", b.legalTier?.routingFlags)}
        </div>

        <div class="bundle-group">
          <h3 class="subsection-title">Isolation Check</h3>
          <div class="bundle-fields">
            ${bundleField("Contamination Detected", b.isolationCheck?.contaminationDetected)}
            ${bundleField("Memory Reference Used", b.isolationCheck?.memoryReferenceUsed)}
            ${bundleField("Execution Integrity", b.isolationCheck?.executionIntegrity)}
          </div>
        </div>

        <div class="bundle-group">
          <h3 class="subsection-title">Validation Record</h3>
          <div class="bundle-fields">
            ${bundleField("Passed", b.validationResult?.passed)}
            ${bundleField("Corrections Applied", b.validationResult?.correctionsApplied)}
          </div>
          ${(b.validationResult?.errors ?? []).length > 0
            ? `<div class="tag-row"><span class="tag-label">Errors:</span>${b.validationResult.errors.map((e: string) => `<span class="symbol-tag tag-error">${esc(e)}</span>`).join("")}</div>`
            : ""
          }
        </div>
      </div>
    `);
  }

  const { scoring } = report;
  const hasScores = scoring.engagement != null || scoring.conversion != null || scoring.resonance != null;
  if (hasScores || scoring.objectiveScores) {
    sections.push(`
      <div class="section page-break-before" id="sec-scoring">
        <h2 class="section-title">Scoring Summary</h2>
        <div class="score-grid">
          ${scoreCard("Engagement", scoring.engagement)}
          ${scoreCard("Conversion", scoring.conversion)}
          ${scoreCard("Resonance", scoring.resonance)}
        </div>
        ${scoring.objectiveScores ? `
          <h3 class="subsection-title">Objective Scores</h3>
          <div class="score-grid">
            ${Object.entries(scoring.objectiveScores).map(([k, v]) => scoreCard(k, typeof v === "number" ? v : null)).join("")}
          </div>
        ` : ""}
      </div>
    `);
  }

  if (report.auditTrail.length > 0) {
    sections.push(`
      <div class="section page-break-before" id="sec-audit">
        <h2 class="section-title">Audit Trail</h2>
        <details class="group-toggle">
          <summary>
            <span class="summary-bar-text">${report.auditTrail.length} events recorded</span>
          </summary>
          <div class="group-toggle-content">
            <table class="audit-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Action</th>
                  <th>Phase</th>
                  <th>Tokens</th>
                </tr>
              </thead>
              <tbody>
                ${report.auditTrail.map(entry => {
                  const rowClass = entry.action.includes("hardlock") || entry.action.includes("failed") ? "row-error" : entry.action.includes("passed") ? "row-success" : entry.action.includes("retry") ? "row-warn" : "";
                  return `<tr class="${rowClass}">
                    <td class="mono">${esc(entry.timestamp)}</td>
                    <td>${esc(entry.action)}</td>
                    <td class="mono">${esc(entry.phaseId)}</td>
                    <td class="mono">${entry.tokens > 0 ? entry.tokens.toLocaleString() : "-"}</td>
                  </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    `);
  }

  if (report.behavioralSignals && report.behavioralSignals.length > 0) {
    sections.push(`
      <div class="section page-break-before" id="sec-behavioral">
        <h2 class="section-title">Behavioral Signals</h2>
        <details class="group-toggle">
          <summary>
            <span class="summary-bar-text">${report.behavioralSignals.length} signal(s) recorded</span>
          </summary>
          <div class="group-toggle-content">
            <pre class="content-block">${esc(JSON.stringify(report.behavioralSignals, null, 2))}</pre>
          </div>
        </details>
      </div>
    `);
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Session #${header.sessionId} - Full Report</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background: #0a0a0f; color: #e0e0e8; line-height: 1.6; }
    .cover-page { padding: 60px 48px; border-bottom: 2px solid #1a1a2e; text-align: center; page-break-after: always; }
    .cover-logo { font-size: 14px; letter-spacing: 8px; text-transform: uppercase; color: #6366f1; margin-bottom: 24px; font-weight: 700; }
    .cover-title { font-size: 32px; font-weight: 300; margin-bottom: 40px; color: #f0f0f8; }
    .cover-meta { display: inline-block; text-align: left; }
    .meta-row { display: flex; gap: 24px; padding: 6px 0; border-bottom: 1px solid #1a1a2e; }
    .meta-label { width: 160px; color: #888; font-size: 13px; text-transform: uppercase; letter-spacing: 1px; }
    .meta-value { font-family: 'SF Mono', 'Cascadia Code', monospace; font-size: 14px; color: #d0d0d8; }
    .cover-generated { margin-top: 40px; font-size: 11px; color: #555; }
    .status-completed { color: #4ade80; }
    .status-hardlocked { color: #f87171; }
    .status-failed { color: #f87171; }
    .status-in_progress { color: #60a5fa; }
    .toc { padding: 40px 48px; border-bottom: 1px solid #1a1a2e; }
    .toc-title { font-size: 18px; font-weight: 600; color: #f0f0f8; margin-bottom: 16px; border-left: 3px solid #6366f1; padding-left: 16px; }
    .toc-list { list-style: none; padding: 0; }
    .toc-list li { margin-bottom: 6px; }
    .toc-list a { color: #818cf8; text-decoration: none; font-size: 14px; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 6px; transition: background 0.15s; }
    .toc-list a:hover { background: rgba(99,102,241,0.08); color: #a5b4fc; }
    .toc-list .toc-bullet { width: 6px; height: 6px; border-radius: 50%; background: #6366f1; flex-shrink: 0; }
    .mini-nav { position: sticky; top: 0; z-index: 100; background: rgba(10,10,15,0.95); backdrop-filter: blur(8px); border-bottom: 1px solid #1a1a2e; padding: 0 24px; display: flex; align-items: center; gap: 4px; height: 40px; overflow-x: auto; white-space: nowrap; }
    .mini-nav a { color: #888; text-decoration: none; font-size: 11px; padding: 6px 10px; border-radius: 4px; transition: color 0.15s, background 0.15s; text-transform: uppercase; letter-spacing: 0.5px; flex-shrink: 0; }
    .mini-nav a:hover { color: #c0c0f0; background: rgba(99,102,241,0.1); }
    .mini-nav-logo { color: #6366f1; font-size: 11px; letter-spacing: 4px; font-weight: 700; margin-right: 12px; flex-shrink: 0; }
    .section { padding: 40px 48px; border-bottom: 1px solid #1a1a2e; scroll-margin-top: 48px; }
    .section-title { font-size: 22px; font-weight: 600; margin-bottom: 16px; color: #f0f0f8; border-left: 3px solid #6366f1; padding-left: 16px; }
    .section-desc { font-size: 13px; color: #888; margin-bottom: 20px; }
    .subsection-title { font-size: 15px; font-weight: 600; margin: 20px 0 8px; color: #c0c0d0; text-transform: uppercase; letter-spacing: 1px; }
    .content-block { background: #111118; border: 1px solid #222; border-radius: 6px; padding: 16px; font-family: 'SF Mono', 'Cascadia Code', monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; line-height: 1.7; color: #b0b0c0; overflow-x: auto; }
    .muted { color: #555; font-style: italic; font-size: 13px; }
    .phase-card { border: 1px solid #222; border-radius: 8px; margin-bottom: 16px; overflow: hidden; }
    .phase-passed { border-left: 3px solid #4ade80; }
    .phase-blocked { border-left: 3px solid #f87171; }
    .phase-failed { border-left: 3px solid #fb923c; }
    .phase-pending { border-left: 3px solid #555; }
    .phase-header { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: #111118; }
    .phase-number { width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; background: #1a1a2e; border-radius: 50%; font-size: 12px; font-weight: 700; color: #6366f1; font-family: monospace; }
    .phase-name { flex: 1; font-weight: 600; font-size: 14px; color: #d0d0d8; }
    .phase-id { font-family: monospace; font-size: 11px; color: #666; }
    .phase-status { font-family: monospace; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 4px; }
    .phase-passed .phase-status { background: #052e16; color: #4ade80; }
    .phase-blocked .phase-status { background: #450a0a; color: #f87171; }
    .phase-failed .phase-status { background: #431407; color: #fb923c; }
    .phase-pending .phase-status { background: #1a1a2e; color: #888; }
    .phase-meta { display: flex; gap: 8px; padding: 8px 16px; flex-wrap: wrap; }
    .tag { font-size: 11px; font-family: monospace; padding: 2px 8px; border-radius: 4px; background: #1a1a2e; color: #888; }
    .tag-retry { background: #422006; color: #fbbf24; }
    .tag-ext { background: #1e1b4b; color: #818cf8; }
    .tag-tokens { background: #0c2d48; color: #60a5fa; }
    .tag-validation { background: #052e16; color: #4ade80; }
    .tag-error { background: #450a0a; color: #f87171; }
    .phase-details { margin: 0; }
    .phase-details summary { padding: 8px 16px; cursor: pointer; font-size: 12px; color: #888; border-top: 1px solid #1a1a2e; user-select: none; }
    .phase-details summary:hover { color: #b0b0c0; background: #0d0d14; }
    .phase-output { padding: 16px; font-family: 'SF Mono', 'Cascadia Code', monospace; font-size: 11px; white-space: pre-wrap; word-break: break-word; line-height: 1.7; color: #a0a0b0; background: #08080e; border-top: 1px solid #1a1a2e; max-height: none; }
    .group-toggle { margin: 0; border: 1px solid #222; border-radius: 8px; overflow: hidden; }
    .group-toggle > summary { display: flex; align-items: center; gap: 12px; padding: 14px 20px; cursor: pointer; font-size: 14px; font-weight: 600; color: #d0d0d8; background: #111118; user-select: none; list-style: none; }
    .group-toggle > summary::-webkit-details-marker { display: none; }
    .group-toggle > summary::before { content: "▶"; font-size: 10px; color: #6366f1; transition: transform 0.15s; }
    .group-toggle[open] > summary::before { transform: rotate(90deg); }
    .group-toggle > summary .summary-bar-text { flex: 1; }
    .group-toggle > summary .summary-bar-stats { display: flex; gap: 8px; }
    .group-toggle > summary .stat-badge { font-size: 11px; font-family: monospace; padding: 2px 8px; border-radius: 4px; }
    .group-toggle > .group-toggle-content { padding: 16px 20px; }
    .lens-card { background: #111118; border: 1px solid #222; border-radius: 6px; padding: 16px; margin-bottom: 12px; }
    .lens-name { font-size: 14px; font-weight: 600; color: #fbbf24; text-transform: capitalize; margin-bottom: 8px; }
    .symbol-list { display: flex; flex-wrap: wrap; gap: 6px; }
    .symbol-tag { font-size: 11px; font-family: monospace; padding: 3px 10px; border-radius: 4px; background: #1c1917; border: 1px solid #44403c; color: #d6d3d1; }
    .bundle-group { margin-bottom: 24px; }
    .bundle-fields { display: grid; gap: 8px; }
    .bundle-field { }
    .bundle-label { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #666; margin-bottom: 2px; }
    .bundle-value { font-size: 13px; color: #b0b0c0; line-height: 1.6; }
    .tag-row { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .tag-label { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #666; margin-right: 4px; }
    .score-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .score-card { background: #111118; border: 1px solid #222; border-radius: 6px; padding: 16px; text-align: center; }
    .score-label { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #666; margin-bottom: 4px; }
    .score-value { font-size: 24px; font-weight: 700; font-family: monospace; color: #6366f1; }
    .audit-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .audit-table th { text-align: left; padding: 8px 12px; background: #111118; color: #888; text-transform: uppercase; font-size: 10px; letter-spacing: 1px; border-bottom: 2px solid #222; }
    .audit-table td { padding: 6px 12px; border-bottom: 1px solid #1a1a2e; color: #a0a0b0; }
    .audit-table .mono { font-family: monospace; font-size: 11px; }
    .row-success td { color: #4ade80; }
    .row-error td { color: #f87171; }
    .row-warn td { color: #fbbf24; }
    .summary-risk { font-size: 14px; margin-bottom: 12px; color: #888; }
    .risk-low { color: #4ade80; font-weight: 700; }
    .risk-medium { color: #fbbf24; font-weight: 700; }
    .risk-high { color: #f87171; font-weight: 700; }
    .risk-critical { color: #ef4444; font-weight: 700; text-decoration: underline; }
    .summary-text { font-size: 14px; line-height: 1.7; color: #c0c0d0; margin-bottom: 16px; }
    .finding-list, .flag-list { padding-left: 20px; margin-bottom: 12px; }
    .finding-list li { font-size: 13px; color: #b0b0c0; margin-bottom: 4px; }
    .flag-list li { font-size: 13px; color: #fbbf24; margin-bottom: 4px; }
    .page-break-before { page-break-before: always; }
    @media print {
      .mini-nav { display: none !important; }
      body { background: white; color: #111; }
      .cover-page { border-bottom-color: #ddd; }
      .cover-logo { color: #4338ca; }
      .cover-title { color: #111; }
      .meta-row { border-bottom-color: #eee; }
      .meta-label { color: #666; }
      .meta-value { color: #111; }
      .section { border-bottom-color: #eee; }
      .section-title { color: #111; border-left-color: #4338ca; }
      .content-block { background: #f8f8f8; border-color: #ddd; color: #333; }
      .phase-card { border-color: #ddd; }
      .phase-header { background: #f5f5f5; }
      .phase-name { color: #111; }
      .phase-number { background: #e8e8f0; }
      .phase-output { background: #f8f8f8; color: #333; border-top-color: #ddd; }
      .lens-card { background: #f8f8f8; border-color: #ddd; }
      .symbol-tag { background: #f0ebe5; border-color: #d6cfc8; color: #44403c; }
      .bundle-value { color: #333; }
      .score-card { background: #f8f8f8; border-color: #ddd; }
      .audit-table th { background: #f0f0f0; color: #666; border-bottom-color: #ddd; }
      .audit-table td { color: #333; border-bottom-color: #eee; }
      .row-success td { color: #15803d; }
      .row-error td { color: #dc2626; }
      .row-warn td { color: #ca8a04; }
      .status-completed { color: #15803d; }
      .status-hardlocked, .status-failed { color: #dc2626; }
      .summary-text { color: #333; }
      .finding-list li { color: #333; }
      .muted { color: #999; }
      .group-toggle { border-color: #ddd; }
      .group-toggle > summary { background: #f5f5f5; color: #111; }
      .toc-list a { color: #4338ca; }
    }
  </style>
</head>
<body>
  ${sections.join("\n")}
</body>
</html>`;
}

function bundleField(label: string, value: string | number | boolean | null | undefined): string {
  const display = value === null || value === undefined || value === "" ? "-" : String(value);
  return `
    <div class="bundle-field">
      <div class="bundle-label">${esc(label)}</div>
      <div class="bundle-value">${display === "-" ? `<span class="muted">-</span>` : esc(display)}</div>
    </div>
  `;
}

function tagList(label: string, items: string[] | undefined): string {
  if (!items || items.length === 0) return "";
  return `
    <div class="tag-row">
      <span class="tag-label">${esc(label)}:</span>
      ${items.map(item => `<span class="symbol-tag">${esc(item)}</span>`).join("")}
    </div>
  `;
}

function scoreCard(label: string, value: number | null | undefined): string {
  const display = value != null ? (typeof value === "number" ? value.toFixed(2) : String(value)) : "-";
  return `
    <div class="score-card">
      <div class="score-label">${esc(label)}</div>
      <div class="score-value">${display}</div>
    </div>
  `;
}
