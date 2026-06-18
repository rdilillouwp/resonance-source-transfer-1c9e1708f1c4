import { useState, useMemo, useEffect, type ComponentPropsWithoutRef, useRef } from "react";
import { WITHHELD_DEFINITION } from "@/lib/copy-constants";
import ReactMarkdown from "react-markdown";
import { useParams } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { startBehavioralTracking, stopBehavioralTracking, trackSaveBookmark, trackShare } from "@/lib/behavioral-tracker";
import {
  Shield, CheckCircle2, Lock, Copy, Download, ChevronDown, ChevronRight,
  AlertCircle, Hash, Clock, Loader2, ExternalLink, MessageSquare, Brain,
  Zap, ArrowLeftRight, FileCheck, Award, Info, ThumbsUp, Microscope, Gauge,
  Eye, EyeOff, ShieldCheck, Target, AlertTriangle, XCircle, FileText, Share2,
  Globe, RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { PhaseTimelineStrip, CertificationSeal, AtAGlanceBar, ConfidenceSeal, UncertaintySection, ScopeConstraintsBanner, ContradictionFlagsPanel } from "@/components/shared/session-result-components";
import { NarrationSidebar } from "@/components/shared/narration-sidebar";
import type { NarrationEntry } from "@shared/canonical-types";
import {
  getCanonicalPublicationState,
  getCanonicalFinalAnswerSource,
} from "@shared/v2-output-authority";
import { isCannedNoUsableAnswerEnvelope } from "@shared/source-precedence";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { buildProtocolOutputSections, buildExportTraceLines, triggerTextDownload, toAsciiSafe } from "@/lib/export-utils";
import { DiffPanel } from "@/components/diff-panel";
import { BaselineUnvalidatedWarning, shouldShowBaselineWarning } from "@/components/baseline-warning";
import { AdminReportPanel } from "@/components/admin-report-panel";
import { normalizeHeadingLabel, resolveCanonicalKey, CANONICAL_ORDER } from "@/lib/normalize-sections";
import { computePathBooleans, deriveRunStateLabel } from "@/lib/buildFullRunReport";
import type { TerminalAssessment } from "@shared/delivery-tier";
import { PublicResponseCard } from "@/components/PublicResponseCard";
import { usePublicResponse } from "@/lib/use-public-response";
import { withholdReasonLine } from "@shared/publication-contract";
import { getCoreFieldLabels } from "@shared/route-shell-labels";
import { PublicationStateBanner } from "@/components/shared/publication-state-banner";
import { ToneAdapter } from "@/components/shared/tone-adapter";
import { isCannedNoUsableAnswerEnvelope } from "@shared/source-precedence";

interface PhaseTimelineEntry {
  phaseNumber: number | string;
  state: "complete" | "retry" | "hardlock" | "skipped" | "pending" | "processing";
  retries: number;
  externalConstraintRetries?: number;
}

interface SessionProof {
  runId: string;
  protocolVersion: string;
  inputHash?: string;
  executionHash?: string;
  validationResult: string;
  hashChain?: {
    proofVersion?: number;
    chain?: string[];
    rootHash?: string;
  };
}

interface SelfCorrectionReport {
  autoCorrected: boolean;
  recoveryReason?: string | null;
  correctionApplied?: string | null;
  inferredTaskType?: { categoryId: string; typeId: string } | null;
  recoverabilityScore?: number | null;
  missingElements?: string[];
  scaffoldGenerated?: boolean;
  scaffoldContent?: string | null;
  originalInputPreserved?: string | null;
  correctionChangedOutcome: boolean;
  executionPath?: string | null;
}

interface ContradictionFlag {
  id: string;
  tension: string;
  assumptionMade: string;
  alternativeInterpretation: string;
  sourcePhases: string[];
}

interface TrustSignals {
  confidenceLevel?: string;
  confidenceJustification?: string | null;
  uncertaintyAnalysis?: {
    assumptions?: string[];
    unknowns?: string[];
    failurePoints?: string[];
  };
  qualityGatePassed?: boolean;
  simulatedMemoryNote?: string | null;
  valuePerRunScore?: number;
  contradictionFlags?: ContradictionFlag[];
}

interface DecisionStateAudit {
  authorityState?: unknown;
  pressureState?: unknown;
  overrideAuditTrail?: unknown[];
}

interface PublicSessionViewData {
  sessionId: number;
  status: "completed" | "hardlocked";
  provider?: string;
  createdAt: string;
  routeProfile: string;
  // Task #1775: authoritative route-family ID for route-specific Core Read label parsing.
  lockedRouteFamily?: string | null;
  standardOutput: string | null;
  // Task #1100: classifies what is actually stored in standardOutput so the UI
  // can suppress the unvalidated warning on honestly-labeled non-raw surfaces
  // (unavailable / recovered_partial / summary / fallback) and apply it to
  // raw + formatted baseline content.
  baselineSourceType?: string | null;
  userInput: string | null;
  protocolOutput: string | null;
  integrityScore: number | null;
  proof: SessionProof | null;
  phaseTimeline: PhaseTimelineEntry[];
  totalRetries: number;
  externalConstraintRetries?: number;
  contentRetries?: number;
  completedCount: number;
  routePhaseCount: number;
  hardlockReason: string | null;
  autoCorrected?: boolean;
  autoCorrectionNote?: string | null;
  selfCorrectionReport?: SelfCorrectionReport | null;
  displayMode?: string;
  renderedCompressionLevel?: string;
  trustSignals?: TrustSignals;
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  deliveryState?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  failureReason?: string | null;
  // Task #753: trust-degradation surfacing on the seal. The /view payload
  // serializes these alongside the existing fields; declare them in the
  // typed shape so callers can read them without unsafe casts.
  trustClass?: "certified" | "degraded" | null;
  fallenBackLayers?: string[] | null;
  degradationSummary?: string[] | null;
  finalPublicAnswerSource?: "canonical_synthesized_output" | "validated_public_decision_output" | "withhold_message" | "verified_phase_output" | null;
  // Task #602: five separated report state fields
  reportState?: {
    runStatus: "completed" | "running" | "failed" | "hardlocked" | "pending";
    structuralIntegrity: "pass" | "degraded" | "fail";
    answerQuality: "pass" | "provisional" | "fail";
    certificationStatus: "certified" | "uncertified";
    releaseStatus: "released" | "advisory_only" | "withheld";
  } | null;
  reportSummary?: string | null;
  // Task #911: canonical three-tier delivery assessment from server.
  terminalAssessment?: TerminalAssessment | null;
  // Task #992: canonical Public Outcome attached by /view payload. When
  // present this is the authoritative source for banner + refusal copy.
  publicOutcome?: {
    kind: "delivered_certified" | "delivered_grounded_certified" | "delivered_advisory" | "withheld_refused";
    title: string;
    summary: string;
    advisoryCauses: string[];
    provenanceNote?: string;
    refusalReasonCode?: string | null;
    refusalSummary?: string;
  } | null;
  // Task #746: plain-language certification depth
  certificationDepth?: "full" | "preliminary" | "none" | null;
  certificationStatusLabel?: string | null;
  certificationStatusDetail?: string | null;
  certificationPendingChecks?: string[] | null;
  isAdmin?: boolean;
  serverStartedAt?: number | null;
  serverCompletedAt?: number | null;
  runDurationMs?: number | null;
  // Task #972: optional plain-English explanation surfaced when an admin has
  // explicitly marked the latest stored explanation visibility="public".
  publicExplanation?: { body: string; generatedAt: string | null } | null;
  // Task #766: shareable verify URL fields
  verificationId?: string | null;
  isPublic?: boolean;
  publicShowPrompt?: boolean;
  adminRawOutput?: string | null;
  decisionStateAudit?: DecisionStateAudit | null;
  certificationTier?: string | null;
  decisionConvergence?: {
    status: "ok" | "failed";
    reason?: string;
    synthesizedOutputHash: string;
    primaryDecision: string;
    preNormalizationWinner: string;
    postNormalizationWinner: string;
    rejectedAlternative: string | null;
    rejectionReason: string | null;
    hardBlockedDecisions: string[];
    divergenceFlag: boolean;
    divergenceReasons: string[];
    justification: string;
    dominantConstraint: string;
    sequentialMode: boolean;
    classifyDecisionTypeMatch: boolean;
    rawScoreBeforeSequentialBonus: number | null;
    allScores: Array<{
      decisionClass: string;
      reversibility: number;
      rawScore: number;
      normalizedScore: number;
      hardBlocked: boolean;
    }>;
    executedAtMs: number;
  } | null;
  byokBaseline?: {
    status: "ok" | "failed";
    provider: "anthropic" | "gemini";
    rawText: string | null;
    error: string | null;
    createdAt: string;
  } | null;
  // Task #685: Clarification notice
  clarificationRecord?: {
    question: string | null;
    answer: string | null;
    answeredAt?: number | null;
  } | null;
  // Task #672: Hard withhold enforcement
  terminalClass?: string | null;
  isHardWithheld?: boolean | null;
  withholdReasonCode?: string | null;
  withholdReasonDetail?: string | null;
  // Task #946: canonical persisted withhold reason for the in-page panel copy.
  withholdReason?: string | null;
  // Task #1380: FOQG withhold reason exposed so the client can detect
  // ethics/tradeoff sessions that failed QG_MISSING_DECISION_BOUNDARY,
  // even when withholdReasonDetail has been overwritten by the resolver path.
  finalOutputQualityGateWithholdReason?: string | null;
  // Task #1082: surface canonical publication-state + reason on the result
  // page banner. Already returned by the /view payload (routes.ts) but not
  // previously typed on the client. Read-only here.
  publicationState?: "certified" | "advisory" | "withheld" | "failed" | string | null;
  publicationReasonCode?: string | null;
  phaseCompletionRatio?: number | null;
  passedPhaseCount?: number | null;
  totalRoutePhases?: number | null;
  // Task #755: narration sidebar
  narration?: NarrationEntry[] | null;
  // Task #1311: source document attached to this session.
  sourceDocumentMeta?: {
    id: number;
    filename: string;
    charCount: number;
    mimeType: string;
    uploadedAt: string | Date;
  } | null;
}

interface ParsedBlock {
  type: "heading" | "bullet" | "numbered" | "paragraph" | "blank";
  content: string;
  level?: number;
}

function parseOutputText(text: string): ParsedBlock[] {
  const lines = text.split("\n");
  const blocks: ParsedBlock[] = [];
  let paragraphBuffer: string[] = [];

  const flushParagraph = () => {
    if (paragraphBuffer.length > 0) {
      blocks.push({ type: "paragraph", content: paragraphBuffer.join("\n") });
      paragraphBuffer = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === "") {
      flushParagraph();
      continue;
    }

    const stripped = trimmed.replace(/^[#*\-—─═]+\s*/, "").replace(/\s*[#*\-—─═]+$/, "");
    const isAllCaps = /^[A-Z][A-Z\s,.:&\-—/()]{3,}$/.test(stripped) && stripped.length >= 4;
    if (isAllCaps) {
      flushParagraph();
      const level = trimmed.startsWith("##") ? 2 : trimmed.startsWith("#") ? 1 : 1;
      blocks.push({ type: "heading", content: stripped, level });
      continue;
    }

    if (/^\s*[-•–]\s+/.test(line)) {
      flushParagraph();
      blocks.push({ type: "bullet", content: trimmed.replace(/^[-•–]\s+/, "") });
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushParagraph();
      const match = trimmed.match(/^(\d+)[.)]\s+(.*)/);
      if (match) {
        blocks.push({ type: "numbered", content: match[2], level: parseInt(match[1]) });
      }
      continue;
    }

    paragraphBuffer.push(trimmed);
  }

  flushParagraph();
  return blocks;
}

function FormattedOutput({ text, testId, textColor = "text-white/75" }: { text: string; testId: string; textColor?: string }) {
  const blocks = useMemo(() => parseOutputText(text), [text]);

  const groupedSections = useMemo(() => {
    type Section = { heading: ParsedBlock | null; items: { block: ParsedBlock; idx: number }[] };
    const sections: Section[] = [];
    let current: Section = { heading: null, items: [] };
    blocks.forEach((block, i) => {
      if (block.type === "heading") {
        if (current.heading !== null || current.items.length > 0) {
          sections.push(current);
        }
        current = { heading: block, items: [] };
      } else {
        current.items.push({ block, idx: i });
      }
    });
    if (current.heading !== null || current.items.length > 0) {
      sections.push(current);
    }
    const coalesced: Section[] = [];
    const keyIndex = new Map<string, number>();
    for (const section of sections) {
      if (section.heading) {
        const canonicalKey = resolveCanonicalKey(section.heading.content);
        if (keyIndex.has(canonicalKey)) {
          coalesced[keyIndex.get(canonicalKey)!].items.push(...section.items);
        } else {
          keyIndex.set(canonicalKey, coalesced.length);
          coalesced.push(section);
        }
      } else {
        coalesced.push(section);
      }
    }
    coalesced.sort((a, b) => {
      const aOrder = a.heading ? CANONICAL_ORDER[resolveCanonicalKey(a.heading.content)] : -1;
      const bOrder = b.heading ? CANONICAL_ORDER[resolveCanonicalKey(b.heading.content)] : -1;
      return aOrder - bOrder;
    });
    return coalesced;
  }, [blocks]);

  const renderBlock = (block: ParsedBlock, i: number) => {
    switch (block.type) {
      case "bullet":
        return (
          <div key={i} className="flex gap-2 pl-2">
            <span className="shrink-0 mt-1.5 w-1.5 h-1.5 rounded-full" style={{ background: "rgba(0,229,255,0.4)" }} />
            <p className={`text-sm leading-relaxed ${textColor}`}>{block.content}</p>
          </div>
        );
      case "numbered":
        return (
          <div key={i} className="flex gap-2.5 pl-2">
            <span className="shrink-0 text-sm font-bold" style={{ color: "rgba(0,229,255,0.5)", minWidth: "1.25rem" }}>
              {block.level}.
            </span>
            <p className={`text-sm leading-relaxed ${textColor}`}>{block.content}</p>
          </div>
        );
      case "paragraph":
        return (
          <p key={i} className={`text-sm leading-relaxed ${textColor}`}>
            {block.content}
          </p>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-1" data-testid={testId}>
      {groupedSections.map((section, sIdx) => (
        <div
          key={sIdx}
          className={section.heading ? "pl-3 py-3 mt-4 first:mt-0" : "py-1"}
          style={section.heading ? {
            borderLeft: "2px solid rgba(0,229,255,0.18)",
          } : undefined}
          data-testid={section.heading ? `output-section-${sIdx}` : undefined}
        >
          {section.heading && (
            <div className="pb-2.5 mb-3" style={{ borderBottom: "1px solid rgba(0,229,255,0.10)" }}>
              <h3
                className="font-orbitron text-sm tracking-[0.2em] font-bold uppercase"
                style={{ color: "rgba(0,229,255,0.85)" }}
                data-testid={`heading-section-${sIdx}`}
              >
                {normalizeHeadingLabel(section.heading.content)}
              </h3>
            </div>
          )}
          <div className="space-y-2.5">
            {section.items.map(({ block, idx }) => renderBlock(block, idx))}
          </div>
        </div>
      ))}
    </div>
  );
}


function parseDepthPreview(text: string | null): { cleanOutput: string; depthBullets: string[] } {
  if (!text) return { cleanOutput: "", depthBullets: [] };
  const startMarker = "<!-- DEPTH_PREVIEW -->";
  const endMarker = "<!-- /DEPTH_PREVIEW -->";
  const startIdx = text.indexOf(startMarker);
  const endIdx = text.indexOf(endMarker);
  if (startIdx === -1 || endIdx === -1) return { cleanOutput: text, depthBullets: [] };
  const previewBlock = text.slice(startIdx + startMarker.length, endIdx).trim();
  const bullets = previewBlock
    .split("\n")
    .map(l => l.replace(/^-\s*/, "").trim())
    .filter(l => l.length > 0);
  const cleanOutput = (text.slice(0, startIdx) + text.slice(endIdx + endMarker.length)).trim();
  return { cleanOutput, depthBullets: bullets };
}

// ─── CANONICAL SHELL PARSING ─────────────────────────────────────────────────

interface CanonicalCoreRead {
  field1: string | null;
  field2: string | null;
  field3: string | null;
  field4: string | null;
}

interface CanonicalShell {
  hasCoreRead: boolean;
  fieldLabels: [string, string, string, string];
  executiveBrief: string | null;
  coreRead: CanonicalCoreRead;
  fullAnalysis: string | null;
  confidence: string | null;
  deepView: string | null;
  rawOutput: string;
}

function parseCanonicalShell(text: string | null, routeFamily?: string | null): CanonicalShell | null {
  if (!text) return null;

  const executiveBriefMatch = text.match(/<!--\s*BLOCK_EXECUTIVE_BRIEF\s*-->([\s\S]*?)<!--\s*\/BLOCK_EXECUTIVE_BRIEF\s*-->/);
  const coreReadMatch = text.match(/<!--\s*BLOCK_CORE_READ\s*-->([\s\S]*?)<!--\s*\/BLOCK_CORE_READ\s*-->/);
  const fullAnalysisMatch = text.match(/<!--\s*BLOCK_FULL_ANALYSIS\s*-->([\s\S]*?)<!--\s*\/BLOCK_FULL_ANALYSIS\s*-->/);
  const confidenceMatch = text.match(/<!--\s*BLOCK_CONFIDENCE\s*-->([\s\S]*?)<!--\s*\/BLOCK_CONFIDENCE\s*-->/);
  const deepViewMatch = text.match(/<!--\s*BLOCK_DEEP_VIEW\s*-->([\s\S]*?)<!--\s*\/BLOCK_DEEP_VIEW\s*-->/);

  if (!coreReadMatch || !fullAnalysisMatch || !confidenceMatch || !deepViewMatch) return null;

  const coreRaw = coreReadMatch[1].trim();
  const routeLabels = getCoreFieldLabels(routeFamily);
  const extractionLabels = [routeLabels.field1, routeLabels.field2, routeLabels.field3, routeLabels.field4];

  function extractField(label: string, rawText: string): string | null {
    const lines = rawText.split("\n");
    let found = false;
    const collected: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim().toUpperCase();
      if (trimmed === label.toUpperCase() || trimmed === label.toUpperCase() + ":") {
        found = true;
        continue;
      }
      if (found) {
        if (extractionLabels.some(fl => trimmed === fl.toUpperCase() || trimmed === fl.toUpperCase() + ":")) break;
        collected.push(lines[i]);
      }
    }
    if (!found || collected.length === 0) return null;
    const cleaned = collected.join("\n").trim();
    return cleaned.length > 0 ? cleaned : null;
  }

  const field1 = extractField(routeLabels.field1, coreRaw);
  const field2 = extractField(routeLabels.field2, coreRaw);
  const field3 = extractField(routeLabels.field3, coreRaw);
  const field4 = extractField(routeLabels.field4, coreRaw);

  if (!field1 || !field2 || !field3 || !field4) return null;

  const fullAnalysisContent = fullAnalysisMatch[1].trim();
  const confidenceContent = confidenceMatch[1].trim();

  if (!fullAnalysisContent || !confidenceContent) return null;

  return {
    hasCoreRead: true,
    fieldLabels: [routeLabels.field1, routeLabels.field2, routeLabels.field3, routeLabels.field4],
    executiveBrief: executiveBriefMatch ? executiveBriefMatch[1].trim() || null : null,
    coreRead: { field1, field2, field3, field4 },
    fullAnalysis: fullAnalysisContent,
    confidence: confidenceContent,
    deepView: deepViewMatch ? deepViewMatch[1].trim() || null : null,
    rawOutput: text,
  };
}

// ─── CANONICAL BLOCK RENDERERS ────────────────────────────────────────────────

function ExecutiveBriefBlock({ brief }: { brief: string }) {
  return (
    <div
      className="rounded-xl overflow-hidden mb-5"
      style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.30)" }}
      data-testid="block-executive-brief"
    >
      <div
        className="px-5 py-3 flex items-center gap-2"
        style={{ borderBottom: "1px solid rgba(0,229,255,0.15)", background: "rgba(0,229,255,0.07)" }}
      >
        <Award className="w-4 h-4" style={{ color: "#00e5ff" }} />
        <span className="font-orbitron text-sm tracking-[0.15em] font-bold" style={{ color: "rgba(0,229,255,0.95)" }}>
          Executive Brief
        </span>
        <span
          className="ml-auto text-[10px] px-2 py-0.5 rounded-full uppercase tracking-widest"
          style={{ background: "rgba(0,229,255,0.10)", color: "rgba(0,229,255,0.55)", border: "1px solid rgba(0,229,255,0.18)" }}
        >
          Read first
        </span>
      </div>
      <div className="px-5 py-4">
        <p className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.88)" }} data-testid="text-executive-brief">
          {brief}
        </p>
      </div>
    </div>
  );
}

function CoreReadBlock({ shell }: { shell: CanonicalShell }) {
  const { coreRead, fieldLabels } = shell;
  const accents = ["#00e5ff", "rgba(0,229,255,0.75)", "rgba(255,191,0,0.85)", "rgba(239,68,68,0.8)"];
  const testIds = ["core-field-1", "core-field-2", "core-field-3", "core-field-4"];
  const coreValues = [coreRead.field1, coreRead.field2, coreRead.field3, coreRead.field4];
  const fields: { label: string; value: string | null; testId: string; accent: string }[] = fieldLabels.map(
    (lbl, i) => ({
      label: lbl.split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" "),
      value: coreValues[i],
      testId: testIds[i],
      accent: accents[i],
    }),
  );

  return (
    <div
      className="rounded-xl overflow-hidden mb-5"
      style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.22)" }}
      data-testid="block-core-read"
    >
      <div
        className="px-5 py-3 flex items-center gap-2"
        style={{ borderBottom: "1px solid rgba(0,229,255,0.12)", background: "rgba(0,229,255,0.05)" }}
      >
        <Brain className="w-4 h-4" style={{ color: "#00e5ff" }} />
        <div className="flex flex-col gap-0.5">
          <span className="font-orbitron text-sm tracking-[0.15em] font-bold" style={{ color: "rgba(0,229,255,0.95)" }}>
            Core Read
          </span>
          <span className="text-[10px]" style={{ color: "rgba(0,229,255,0.45)" }}>
            What the analysis found — structured for quick orientation
          </span>
        </div>
        <span
          className="ml-auto text-[10px] px-2 py-0.5 rounded-full uppercase tracking-widest shrink-0"
          style={{ background: "rgba(0,229,255,0.08)", color: "rgba(0,229,255,0.5)", border: "1px solid rgba(0,229,255,0.12)" }}
        >
          Core read
        </span>
      </div>
      <div className="divide-y" style={{ borderColor: "rgba(0,229,255,0.07)" }}>
        {fields.map(({ label, value, testId, accent }) => {
          if (!value) return null;
          const lines = value.split("\n").filter(l => l.trim().length > 0);
          const isList = lines.some(l => /^[-•*]\s/.test(l.trim()));
          return (
            <div key={label} className="px-5 py-4 flex flex-col sm:flex-row sm:gap-6" data-testid={testId}>
              <div
                className="text-[10px] uppercase tracking-widest mb-1.5 sm:mb-0 sm:w-52 shrink-0 pt-0.5 font-bold"
                style={{ color: accent }}
              >
                {label}
              </div>
              {isList ? (
                <ul className="space-y-1.5" style={{ color: "rgba(255,255,255,0.88)" }}>
                  {lines.map((line, i) => {
                    const isBullet = /^[-•*]\s/.test(line.trim());
                    const text = isBullet ? line.replace(/^[-•*]\s+/, "") : line;
                    return (
                      <li key={i} className="flex items-start gap-2 text-sm leading-relaxed">
                        {isBullet && <span className="shrink-0 mt-1.5 w-1 h-1 rounded-full" style={{ background: accent, minWidth: "4px" }} />}
                        <span>{text}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: "rgba(255,255,255,0.88)" }}>{value}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FullAnalysisBlock({ content }: { content: string }) {
  return (
    <div
      className="rounded-xl overflow-hidden mb-5"
      style={{ background: "rgba(26,18,0,0.15)", border: "1px solid rgba(0,229,255,0.10)" }}
      data-testid="block-full-analysis"
    >
      <div
        className="px-5 py-3 flex items-center gap-2"
        style={{ borderBottom: "1px solid rgba(0,229,255,0.08)", background: "rgba(0,229,255,0.02)" }}
      >
        <FileCheck className="w-4 h-4" style={{ color: "rgba(0,229,255,0.7)" }} />
        <div className="flex flex-col gap-0.5">
          <span className="font-orbitron text-xs tracking-[0.15em] font-medium uppercase" style={{ color: "rgba(0,229,255,0.7)" }}>
            Full Analysis
          </span>
          <span className="text-[10px]" style={{ color: "rgba(0,229,255,0.38)" }}>
            The reasoning and evidence behind the conclusion
          </span>
        </div>
      </div>
      <div className="px-5 py-4">
        <FormattedOutput text={content} testId="text-full-analysis-content" />
      </div>
    </div>
  );
}

type ConfidencePosture = "decisive" | "high-confidence" | "probabilistic" | "input-limited" | "directional";

function resolveConfidencePosture(
  confidenceLevel: string | undefined,
  isProvisional: boolean,
  qualityGatePassed: boolean | undefined,
): ConfidencePosture {
  if (isProvisional) return "directional";
  const lvl = (confidenceLevel || "").toLowerCase();
  if (lvl === "high") return qualityGatePassed ? "decisive" : "high-confidence";
  if (lvl === "medium") return "probabilistic";
  if (lvl === "low") return "input-limited";
  return "probabilistic";
}

const CONFIDENCE_POSTURE_STATEMENTS: Record<ConfidencePosture, string> = {
  decisive: "This is a decisive conclusion based on strong signal alignment.",
  "high-confidence": "This is a high-confidence conclusion based on strong signal alignment.",
  probabilistic: "This is a probabilistic conclusion; the strongest assumptions are noted below.",
  "input-limited": "This result is limited by incomplete or weak input signal.",
  directional: "This conclusion is directionally strong, but some uncertainty remains.",
};

const CONFIDENCE_POSTURE_COLORS: Record<ConfidencePosture, string> = {
  decisive: "rgba(34,197,94,0.75)",
  "high-confidence": "rgba(0,229,255,0.70)",
  probabilistic: "rgba(255,191,0,0.75)",
  "input-limited": "rgba(239,68,68,0.70)",
  directional: "rgba(255,191,0,0.65)",
};

function ConfidenceFragilityBlock({
  content,
  confidenceLevel,
  isProvisional,
  qualityGatePassed,
}: {
  content: string;
  confidenceLevel?: string;
  isProvisional?: boolean;
  qualityGatePassed?: boolean;
}) {
  const posture = resolveConfidencePosture(confidenceLevel, isProvisional ?? false, qualityGatePassed);
  const postureStatement = CONFIDENCE_POSTURE_STATEMENTS[posture];
  const postureColor = CONFIDENCE_POSTURE_COLORS[posture];

  return (
    <div
      className="rounded-xl px-5 py-4 mb-5"
      style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)" }}
      data-testid="block-confidence-fragility"
    >
      <div className="flex items-center gap-2 mb-3">
        <Info className="w-4 h-4" style={{ color: "rgba(255,255,255,0.35)" }} />
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] uppercase tracking-[0.15em] font-bold font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
            Confidence &amp; Fragility
          </span>
          <span className="text-[10px]" style={{ color: "rgba(255,255,255,0.25)" }}>
            How reliable this conclusion is and where it could break
          </span>
        </div>
      </div>
      <p
        className="text-xs font-semibold mb-2.5 leading-relaxed"
        style={{ color: postureColor }}
        data-testid="text-confidence-posture"
      >
        {postureStatement}
      </p>
      <p className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.65)" }} data-testid="text-confidence-fragility">
        {content}
      </p>
    </div>
  );
}

function DeepViewBlock({ content }: { content: string }) {
  const [open, setOpen] = useState(false);
  if (!content.trim()) return null;
  return (
    <div
      className="rounded-xl overflow-hidden mb-5"
      style={{ background: "rgba(26,18,0,0.15)", border: "1px solid rgba(0,229,255,0.08)" }}
      data-testid="block-deep-view"
    >
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2.5 px-5 py-3 text-left hover:opacity-80 transition-opacity"
        data-testid="button-toggle-deep-view"
        aria-expanded={open}
      >
        <Eye className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.5)" }} />
        <span className="font-orbitron text-xs tracking-[0.15em] font-medium flex-1 uppercase" style={{ color: "rgba(0,229,255,0.6)" }}>
          Deep View
        </span>
        <span className="text-[10px] font-mono mr-2" style={{ color: "rgba(255,255,255,0.25)" }}>
          Extended depth
        </span>
        {open
          ? <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(0,229,255,0.4)" }} />
          : <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(0,229,255,0.4)" }} />}
      </button>
      {open && (
        <div className="px-5 pb-5 pt-1 border-t" style={{ borderColor: "rgba(0,229,255,0.08)" }}>
          <FormattedOutput text={content} testId="text-deep-view-content" textColor="text-white/70" />
        </div>
      )}
    </div>
  );
}

function ProvisionalBanner() {
  return (
    <div
      className="rounded-lg px-4 py-3 mb-5 flex items-start gap-3"
      style={{
        background: "rgba(255,191,0,0.06)",
        border: "1px solid rgba(255,191,0,0.22)",
      }}
      data-testid="banner-provisional"
    >
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "rgba(255,191,0,0.75)" }} />
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "rgba(255,191,0,0.75)" }}>
          Use with caution
        </p>
        <p className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.55)" }}>
          This answer depends on assumptions that may not hold. Treat conclusions as directional, not definitive — review the Confidence block before acting on anything specific.
        </p>
      </div>
    </div>
  );
}

function sanitizeFailureReason(reason: string | null): string | null {
  if (!reason) return null;
  // Task #1380: ethics/tradeoff sessions that hit QG_MISSING_DECISION_BOUNDARY
  // should show a user-friendly message, not raw technical strings or the
  // misleading "prompt is internally contradictory" detail.
  if (/qg_missing_decision_boundary/i.test(reason) && /ethics|tradeoff|decision_ethics/i.test(reason)) {
    return "This question involves competing considerations where the analysis reached a preliminary response rather than a single definitive conclusion. Adding more context or narrowing the scope often helps.";
  }
  const INTERNAL_PATTERNS: [RegExp, string][] = [
    [/Canonical shell blocks missing[^.]*/i, "The analysis couldn't be structured for display. Running a new analysis usually resolves this."],
    [/Core Read fields missing[^.]*/i, "The analysis couldn't be structured for display. Running a new analysis usually resolves this."],
    [/BLOCK_EXECUTIVE_BRIEF/g, "structured analysis"],
    [/BLOCK_CORE_READ/g, "structured analysis"],
    [/BLOCK_FULL_ANALYSIS/g, "structured analysis"],
    [/BLOCK_CONFIDENCE/g, "structured analysis"],
    [/BLOCK_DEEP_VIEW/g, "structured analysis"],
    [/\bADES\b/g, "the analysis"],
    [/\bCDL\b/g, "the analysis"],
    [/\bsynthesis layer\b/gi, "analysis"],
    [/\bpipeline\b/gi, "analysis"],
    [/\bphase output\b/gi, "analysis output"],
    [/\bdecision engine\b/gi, "analysis"],
    [/\bquality gate\b/gi, "review"],
    [/\bthe system\b/gi, "this tool"],
    [/\bprotocol\b/gi, "analysis"],
    [/\benforcement\b/gi, "check"],
    [/\broute profile\b/gi, "question type"],
    [/\broute family\b/gi, "category"],
  ];
  let sanitized = reason;
  for (const [pattern, replacement] of INTERNAL_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }
  return sanitized;
}

function WithheldStatePanel({
  failureReason,
  withholdReason,
  publicOutcomeRefusalSummary,
}: {
  failureReason: string | null;
  withholdReason?: string | null;
  /** Task #992 — when the canonical Public Outcome resolved this run as
   *  withheld_refused, prefer its already-resolved refusal summary line so
   *  every surface (badge, in-page panel, exports) shows identical copy. */
  publicOutcomeRefusalSummary?: string | null;
}) {
  const displayReason = sanitizeFailureReason(failureReason);
  // Task #992 → Task #946 fallback chain: prefer the resolver's refusal
  // summary (already routed through withholdReasonLine), then fall back
  // to a local lookup, then to the legacy displayReason.
  const reasonLine = publicOutcomeRefusalSummary
    ?? (withholdReason ? withholdReasonLine(withholdReason) : null);
  return (
    <div
      className="rounded-xl px-6 py-8 text-center space-y-4"
      style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.18)" }}
      data-testid="panel-withheld"
    >
      <XCircle className="w-8 h-8 mx-auto" style={{ color: "rgba(239,68,68,0.6)" }} />
      <div className="space-y-2">
        <p className="text-sm font-semibold" style={{ color: "rgba(255,255,255,0.75)" }} title={WITHHELD_DEFINITION}>
          This question couldn't be answered reliably
        </p>
        {reasonLine ? (
          <p
            className="text-sm leading-relaxed max-w-sm mx-auto"
            style={{ color: "rgba(255,255,255,0.50)" }}
            data-testid="text-withhold-reason-line"
          >
            {reasonLine}
          </p>
        ) : displayReason ? (
          <p className="text-sm leading-relaxed max-w-sm mx-auto" style={{ color: "rgba(255,255,255,0.50)" }}>
            {displayReason}
          </p>
        ) : (
          <p className="text-sm leading-relaxed max-w-sm mx-auto" style={{ color: "rgba(255,255,255,0.50)" }}>
            The input didn't contain enough specific context to produce a verifiable answer. Adding more detail about your situation, constraints, or what a good answer looks like usually resolves this.
          </p>
        )}
      </div>
      <a
        href="/"
        className="inline-flex items-center gap-2 text-xs px-4 py-2 rounded-lg font-mono"
        style={{ background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.22)", color: "rgba(0,229,255,0.75)" }}
        data-testid="link-rerun-withheld"
      >
        Try again with more context
      </a>
    </div>
  );
}

// ─── HARD FAILURE PANEL (Task #672) ─────────────────────────────────────────
// Renders when a session is hard-withheld by FAILED_PHASE_GATE or
// FAILED_INTEGRITY_GATE. Shows concrete numbers so users understand exactly
// why the session was blocked — not a generic "couldn't answer" message.
function HardFailurePanel({
  terminalClass,
  withholdReasonDetail,
  passedPhaseCount,
  totalRoutePhases,
  integrityScore,
  finalOutputQualityGateWithholdReason,
}: {
  terminalClass: string;
  withholdReasonDetail: string | null;
  passedPhaseCount: number | null;
  totalRoutePhases: number | null;
  integrityScore: number | null;
  finalOutputQualityGateWithholdReason?: string | null;
}) {
  const isPhaseGate = terminalClass === "FAILED_PHASE_GATE";
  // Task #1380: detect ethics/tradeoff sessions where QG_MISSING_DECISION_BOUNDARY fired.
  // These are valid questions — the synthesis could not produce a single definitive answer,
  // not because the prompt is incoherent but because it involves genuine ethical tradeoffs.
  // Check both the withholdReasonDetail (for the raw QG string) and the FOQG reason field
  // (for the case where the resolver produced a different withholdReasonDetail).
  const foqgSignal = finalOutputQualityGateWithholdReason ?? "";
  const isEthicsDecisionBoundary =
    (/qg_missing_decision_boundary/i.test(withholdReasonDetail ?? "") && /ethics|tradeoff|decision_ethics/i.test(withholdReasonDetail ?? "")) ||
    (/qg_missing_decision_boundary/i.test(foqgSignal) && /ethics|tradeoff|decision_ethics/i.test(foqgSignal));
  const title = isEthicsDecisionBoundary
    ? "Analysis concluded with preliminary findings"
    : isPhaseGate
      ? "Session blocked — insufficient phase completion"
      : "Session blocked — integrity threshold not met";

  const displayDetail = isEthicsDecisionBoundary
    ? "This question involves nuanced tradeoffs. The analysis reached a preliminary response but could not settle on a single definitive conclusion. Adding more context or narrowing the scope of your question often helps."
    : withholdReasonDetail
      ? sanitizeFailureReason(withholdReasonDetail)
      : null;

  return (
    <div
      className="rounded-xl px-6 py-8 space-y-5"
      style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.22)" }}
      data-testid="panel-hard-withheld"
    >
      <div className="flex items-start gap-3">
        <XCircle className="w-5 h-5 mt-0.5 shrink-0" style={{ color: "rgba(239,68,68,0.75)" }} />
        <div className="space-y-1">
          <p className="text-sm font-semibold" style={{ color: "rgba(255,255,255,0.85)" }}>
            {title}
          </p>
          <p className="text-xs font-mono" style={{ color: "rgba(239,68,68,0.65)" }}>
            {terminalClass}
          </p>
        </div>
      </div>

      {isPhaseGate && passedPhaseCount !== null && totalRoutePhases !== null && (
        <div
          className="rounded-lg px-4 py-3 space-y-2"
          style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(239,68,68,0.12)" }}
          data-testid="hard-withhold-phase-stats"
        >
          <div className="flex items-center justify-between text-xs" style={{ color: "rgba(255,255,255,0.55)" }}>
            <span>Phases completed</span>
            <span className="font-mono" style={{ color: "rgba(255,255,255,0.80)" }}>
              {passedPhaseCount} / {totalRoutePhases}
            </span>
          </div>
          <div className="w-full rounded-full h-1.5" style={{ background: "rgba(255,255,255,0.08)" }}>
            <div
              className="h-1.5 rounded-full"
              style={{
                width: `${Math.round((passedPhaseCount / Math.max(totalRoutePhases, 1)) * 100)}%`,
                background: "rgba(239,68,68,0.55)",
              }}
            />
          </div>
          <p className="text-xs" style={{ color: "rgba(255,255,255,0.45)" }}>
            Minimum required: 70% ({Math.ceil(totalRoutePhases * 0.7)} of {totalRoutePhases} phases)
          </p>
        </div>
      )}

      {!isPhaseGate && (
        <div
          className="rounded-lg px-4 py-3 space-y-2"
          style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(239,68,68,0.12)" }}
          data-testid="hard-withhold-integrity-stats"
        >
          <div className="flex items-center justify-between text-xs" style={{ color: "rgba(255,255,255,0.55)" }}>
            <span>Integrity score</span>
            <span className="font-mono" style={{ color: "rgba(255,255,255,0.80)" }}>
              {integrityScore ?? "—"} / 100
            </span>
          </div>
          <div className="w-full rounded-full h-1.5" style={{ background: "rgba(255,255,255,0.08)" }}>
            <div
              className="h-1.5 rounded-full"
              style={{
                width: `${integrityScore ?? 0}%`,
                background: "rgba(239,68,68,0.55)",
              }}
            />
          </div>
          <p className="text-xs" style={{ color: "rgba(255,255,255,0.45)" }}>
            Minimum required: 50 / 100
          </p>
        </div>
      )}

      {displayDetail && (
        <p className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.45)" }}>
          {displayDetail}
        </p>
      )}

      <a
        href="/"
        className="inline-flex items-center gap-2 text-xs px-4 py-2 rounded-lg font-mono"
        style={{ background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.22)", color: "rgba(0,229,255,0.75)" }}
        data-testid="link-rerun-hard-withheld"
      >
        Start a new analysis
      </a>
    </div>
  );
}

// ─── CANONICAL SHELL VIEW (main shell renderer) ───────────────────────────────

function CanonicalShellView({
  shell,
  isProvisional,
  isWithheld,
  isHardWithheld,
  hardTerminalClass,
  withholdReasonDetail,
  withholdReason,
  passedPhaseCount,
  totalRoutePhases,
  integrityScore,
  failureReason,
  confidenceLevel,
  qualityGatePassed,
  publicOutcomeRefusalSummary,
  finalOutputQualityGateWithholdReason,
}: {
  shell: CanonicalShell | null;
  isProvisional: boolean;
  isWithheld: boolean;
  isHardWithheld?: boolean;
  hardTerminalClass?: string | null;
  withholdReasonDetail?: string | null;
  withholdReason?: string | null;
  passedPhaseCount?: number | null;
  totalRoutePhases?: number | null;
  integrityScore?: number | null;
  failureReason: string | null;
  confidenceLevel?: string;
  qualityGatePassed?: boolean;
  publicOutcomeRefusalSummary?: string | null;
  finalOutputQualityGateWithholdReason?: string | null;
}) {
  if (isHardWithheld) {
    const derivedTerminalClass = hardTerminalClass
      ?? ((typeof integrityScore === "number" && integrityScore < 50) ? "FAILED_INTEGRITY_GATE" : "FAILED_PHASE_GATE");
    return (
      <HardFailurePanel
        terminalClass={derivedTerminalClass}
        withholdReasonDetail={withholdReasonDetail ?? null}
        passedPhaseCount={passedPhaseCount ?? null}
        totalRoutePhases={totalRoutePhases ?? null}
        integrityScore={integrityScore ?? null}
        finalOutputQualityGateWithholdReason={finalOutputQualityGateWithholdReason ?? null}
      />
    );
  }
  // Task #681: Partial results — when integrity ≥ 70 and confidence is explicitly LOW (not just
  // any non-hard withhold), show the canonical shell output with an amber low-confidence warning.
  // This is intentionally narrow: only confidence-only failures (LOW + integrity pass) qualify.
  if (
    isWithheld &&
    !isHardWithheld &&
    confidenceLevel?.toUpperCase() === "LOW" &&
    typeof integrityScore === "number" &&
    integrityScore >= 70 &&
    shell
  ) {
    return (
      <div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 mb-5 flex items-start gap-3" data-testid="banner-low-confidence-partial">
          <svg className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
          <div>
            <div className="text-sm font-semibold text-amber-300 mb-1">Low Confidence — Partial Results</div>
            <div className="text-xs text-amber-200/70 leading-relaxed">
              Analysis checks passed ({integrityScore}%), but confidence is LOW. These results may be incomplete or uncertain. Review carefully before acting on them.
            </div>
          </div>
        </div>
        {isProvisional && <ProvisionalBanner />}
        {shell.executiveBrief && <ExecutiveBriefBlock brief={shell.executiveBrief} />}
        <CoreReadBlock shell={shell} />
        {shell.fullAnalysis && <FullAnalysisBlock content={shell.fullAnalysis} />}
        {shell.confidence && (
          <ConfidenceFragilityBlock
            content={shell.confidence}
            confidenceLevel={confidenceLevel}
            isProvisional={isProvisional}
            qualityGatePassed={qualityGatePassed}
          />
        )}
        {shell.deepView && <DeepViewBlock content={shell.deepView} />}
      </div>
    );
  }
  if (isWithheld) {
    return (
      <WithheldStatePanel
        failureReason={failureReason}
        withholdReason={withholdReason ?? null}
        publicOutcomeRefusalSummary={publicOutcomeRefusalSummary ?? null}
      />
    );
  }

  if (!shell) return null;

  return (
    <div data-testid="canonical-shell">
      {isProvisional && <ProvisionalBanner />}
      {shell.executiveBrief && <ExecutiveBriefBlock brief={shell.executiveBrief} />}
      <CoreReadBlock shell={shell} />
      {shell.fullAnalysis && <FullAnalysisBlock content={shell.fullAnalysis} />}
      {shell.confidence && (
        <ConfidenceFragilityBlock
          content={shell.confidence}
          confidenceLevel={confidenceLevel}
          isProvisional={isProvisional}
          qualityGatePassed={qualityGatePassed}
        />
      )}
      {shell.deepView && <DeepViewBlock content={shell.deepView} />}
    </div>
  );
}

// ─── BRIEF PARSING UTILITIES ─────────────────────────────────────────────────

const USER_DISPLAY_STRIP_BLOCKS = [/^GPT FAILURE[:\s]/i, /^WHAT NORMAL AI WOULD DO/i];
const USER_DISPLAY_INLINE_STRIP = [
  /\bfallback triggered\b/i,
  /\bserializer\b/i,
  /\benforcement coverage\b/i,
  /\bphase skipped\b/i,
  /\bcanonicalization\b/i,
];

function stripInternalLabels(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let inSkipBlock = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (USER_DISPLAY_STRIP_BLOCKS.some((p) => p.test(trimmed))) { inSkipBlock = true; continue; }
    if (inSkipBlock && /^-{3,}\s*$/.test(trimmed)) { inSkipBlock = false; continue; }
    if (inSkipBlock) continue;
    if (USER_DISPLAY_INLINE_STRIP.some((p) => p.test(trimmed))) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

interface ParsedBriefData {
  decision: string | null;
  primaryRisk: string | null;
  mainParagraph: string | null;
  trustLine: string | null;
  sections: Array<{ rawTitle: string; userTitle: string; content: string }>;
  cleanText: string;
}

const SECTION_TITLE_MAP: Array<[RegExp, string]> = [
  [/REVERSAL\s*CONDITION/i, "What Would Change This"],
  [/COMMITMENT\s*PLAN/i, "What To Do Next"],
  [/MONITORING\s*DASHBOARD/i, "How To Track Progress"],
  [/DECISION\s*STABILITY\s*REPORT/i, "Full Analysis"],
  [/DECISION\s*SNAPSHOT/i, "Decision Snapshot"],
  [/ASSUMPTION\s*MAPPING/i, "Assumption Analysis"],
  [/DEPENDENCY\s*CHAIN/i, "Decision Logic"],
  [/PRESSURE\s*TEST/i, "Pressure Test"],
];

function mapSectionTitle(raw: string): string {
  for (const [pattern, mapped] of SECTION_TITLE_MAP) {
    if (pattern.test(raw)) return mapped;
  }
  const secMatch = raw.match(/^SECTION\s+\d+[\s—\-]+(.+)/i);
  if (secMatch) return secMatch[1].trim();
  return raw;
}

// Maps known public heading text → ParsedBriefData fields
const PUBLIC_HEADING_MAP: Record<string, "decision" | "reason" | "risk" | "reversal" | "action" | "trust" | "signal" | "strip"> = {
  "status strip": "strip",
  "decision": "decision",
  "why this is the right call": "reason",
  "main risk": "risk",
  "what would change the answer": "reversal",
  "what to do next": "action",
  "trust line": "trust",
  "decision signal": "signal",
};

function parsePublicFormatBrief(text: string): ParsedBriefData {
  // Split on blank lines; but keep contiguous bullet lines together
  const rawBlocks = text.split(/\n{2,}/);
  let decision: string | null = null;
  let primaryRisk: string | null = null;
  let mainParagraph: string | null = null;
  let trustLine: string | null = null;
  const sections: ParsedBriefData["sections"] = [];

  // Merge bullet continuation — if a block has no heading but previous block was "reversal", append
  const mergedBlocks: string[] = [];
  for (const block of rawBlocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const firstLine = trimmed.split("\n")[0].trim();
    const isBulletOnly = /^•/.test(firstLine);
    if (isBulletOnly && mergedBlocks.length > 0) {
      mergedBlocks[mergedBlocks.length - 1] += "\n" + trimmed;
    } else {
      mergedBlocks.push(trimmed);
    }
  }

  for (const block of mergedBlocks) {
    const lines = block.split("\n");
    const heading = lines[0]?.trim() ?? "";
    const content = lines.slice(1).join("\n").trim();
    if (!content) continue;
    const role = PUBLIC_HEADING_MAP[heading.toLowerCase()];
    if (role === "decision") decision = content;
    else if (role === "reason") mainParagraph = content;
    else if (role === "risk") {
      primaryRisk = content.split(/\. /).slice(0, 1).join(". ").trim();
      if (primaryRisk && !primaryRisk.endsWith(".")) primaryRisk += ".";
    }
    else if (role === "reversal") sections.push({ rawTitle: heading, userTitle: "What Would Change This", content });
    else if (role === "action") sections.push({ rawTitle: heading, userTitle: "What To Do Next", content });
    else if (role === "trust") trustLine = content;
    // skip "signal" and "strip" — signal is internal scoring; strip is rendered by StatusRibbon
  }

  return { decision, primaryRisk, mainParagraph, trustLine, sections, cleanText: text };
}

function parseLockedFormatBrief(rawText: string): ParsedBriefData {
  // This parser handles old-format locked briefs (DECISION: ...) — trustLine not available
  let decision: string | null = null;
  const decisionMatch = rawText.match(/^DECISION:\s*(.+)/m);
  if (decisionMatch) decision = decisionMatch[1].trim();

  let primaryRisk: string | null = null;
  const riskMatch = rawText.match(/^PRIMARY RISK:\s*(.+)/m);
  if (riskMatch) {
    let risk = riskMatch[1].trim();
    const dashIdx = risk.indexOf(" — ");
    if (dashIdx > 0) risk = risk.slice(0, dashIdx).trim();
    primaryRisk = risk;
  }

  let body = rawText;
  const headerEndIdx = rawText.indexOf("\n---");
  if (headerEndIdx >= 0) body = rawText.slice(headerEndIdx + 4).trim();

  const cleanBody = stripInternalLabels(body);

  const sectionDivider = /^═{4,}\s*$/m;
  const parts = cleanBody.split(sectionDivider);
  const mainParagraph = parts[0]?.trim() || null;

  const sections: ParsedBriefData["sections"] = [];
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i]?.trim();
    if (!part) continue;
    const lines = part.split("\n");
    const titleIdx = lines.findIndex((l) => l.trim());
    if (titleIdx < 0) continue;
    const titleLine = lines[titleIdx].trim();
    const content = lines.slice(titleIdx + 1).join("\n").trim();
    if (titleLine && content) {
      sections.push({ rawTitle: titleLine, userTitle: mapSectionTitle(titleLine), content });
    }
  }

  return { decision, primaryRisk, mainParagraph, trustLine: null, sections, cleanText: cleanBody };
}

function parseProtocolBrief(rawText: string | null): ParsedBriefData {
  const empty: ParsedBriefData = { decision: null, primaryRisk: null, mainParagraph: null, trustLine: null, sections: [], cleanText: "" };
  if (!rawText) return empty;

  // Detect format: locked format starts with "DECISION:" label
  const isLockedFormat = /^DECISION:\s+\S/m.test(rawText);
  if (isLockedFormat) return parseLockedFormatBrief(rawText);

  // Detect public format: starts with "Status strip" (new) or "Decision" heading (title-case, no colon)
  const isPublicFormat = /^Status strip\s*\n/m.test(rawText) || /^Decision\s*\n/m.test(rawText);
  if (isPublicFormat) return parsePublicFormatBrief(rawText);

  // Fallback: treat the whole text as main paragraph
  return { decision: null, primaryRisk: null, mainParagraph: rawText.slice(0, 400).trim(), trustLine: null, sections: [], cleanText: rawText };
}

function extractBriefSentences(text: string | null, max = 2): string | null {
  if (!text) return null;
  const sentences = text.match(/[^.!?]+[.!?]+/g);
  if (!sentences || sentences.length === 0) return text.slice(0, 240).trim();
  return sentences.slice(0, max).join(" ").trim();
}

// ─── DECISION HEADLINE ────────────────────────────────────────────────────────

function DecisionHeadline({
  decision,
  status,
  confidence,
}: {
  decision: string;
  status: string;
  confidence?: string;
}) {
  const confRaw = (confidence || "").toLowerCase();
  const isHigh = confRaw.includes("high");
  const isLow = confRaw.includes("low");
  const borderColor = status === "hardlocked"
    ? "rgba(255,191,0,0.25)"
    : isHigh
    ? "rgba(0,229,255,0.25)"
    : isLow
    ? "rgba(239,68,68,0.2)"
    : "rgba(0,229,255,0.15)";
  const accentColor = status === "hardlocked"
    ? "rgba(255,191,0,0.8)"
    : isHigh
    ? "#00e5ff"
    : isLow
    ? "rgba(239,68,68,0.8)"
    : "rgba(0,229,255,0.7)";

  return (
    <div
      className="rounded-xl px-5 py-4 mb-5"
      style={{
        background: "rgba(0,229,255,0.03)",
        border: `1px solid ${borderColor}`,
      }}
      data-testid="decision-headline"
    >
      <div className="text-[10px] uppercase tracking-[0.2em] font-mono mb-1.5" style={{ color: "rgba(255,255,255,0.3)" }}>
        Decision
      </div>
      <p
        className="text-base font-semibold leading-snug"
        style={{ color: accentColor }}
        data-testid="text-decision-headline"
      >
        {decision}
      </p>
    </div>
  );
}

// ─── ACTION BLOCK ─────────────────────────────────────────────────────────────

function ActionBlock({
  brief,
  status,
}: {
  brief: ParsedBriefData;
  status: string;
}) {
  const commitmentSection = brief.sections.find((s) => /commitment|do next|to do/i.test(s.rawTitle));
  const actionContent = extractBriefSentences(commitmentSection?.content ?? null, 1);

  const fallbackByStatus = status === "hardlocked"
    ? "Wait for analysis to complete before taking action."
    : "Review the full analysis below before acting on this decision.";

  const actionText = actionContent || fallbackByStatus;

  return (
    <div
      className="rounded-xl px-5 py-4 mb-5"
      style={{
        background: "rgba(34,197,94,0.03)",
        border: "1px solid rgba(34,197,94,0.18)",
      }}
      data-testid="action-block"
    >
      <div className="text-[10px] uppercase tracking-[0.2em] font-mono mb-1.5" style={{ color: "rgba(34,197,94,0.5)" }}>
        Next Step
      </div>
      <p
        className="text-sm font-medium leading-snug"
        style={{ color: "rgba(255,255,255,0.82)" }}
        data-testid="text-action-next-step"
      >
        {actionText}
      </p>
    </div>
  );
}

// ─── STATUS RIBBON ────────────────────────────────────────────────────────────

function StatusRibbon({ status, confidence }: { status: "completed" | "hardlocked"; confidence?: string }) {
  const confRaw = (confidence || "").toLowerCase();
  const isHigh = confRaw.includes("high");
  const isLow = confRaw.includes("low");

  const decisionLabel = status === "hardlocked" ? "Provisional" : isHigh ? "Clear" : isLow ? "Unclear" : "Mixed";
  const actionLabel = status === "hardlocked" ? "Delay" : isHigh ? "Ready" : "Caution";

  const cyan = { bg: "rgba(0,229,255,0.08)", text: "#00e5ff", border: "rgba(0,229,255,0.22)" };
  const green = { bg: "rgba(34,197,94,0.08)", text: "rgba(34,197,94,0.9)", border: "rgba(34,197,94,0.22)" };
  const amber = { bg: "rgba(255,191,0,0.08)", text: "rgba(255,191,0,0.85)", border: "rgba(255,191,0,0.22)" };
  const red = { bg: "rgba(239,68,68,0.08)", text: "rgba(239,68,68,0.8)", border: "rgba(239,68,68,0.22)" };

  const decisionColor = status === "hardlocked" ? amber : isHigh ? cyan : isLow ? red : cyan;
  const actionColor = status === "hardlocked" ? red : isHigh ? green : amber;

  const pills = [
    { label: "Decision", value: decisionLabel, color: decisionColor },
    { label: "Action", value: actionLabel, color: actionColor },
  ];

  return (
    <div className="flex flex-wrap gap-2 mb-5" data-testid="status-ribbon">
      {pills.map(({ label, value, color }) => (
        <div
          key={label}
          className="flex items-center gap-2 px-3 py-1.5 rounded-full"
          style={{ background: color.bg, border: `1px solid ${color.border}` }}
          data-testid={`ribbon-${label.toLowerCase()}`}
        >
          <span className="text-[10px] uppercase tracking-widest font-medium" style={{ color: "rgba(255,255,255,0.35)" }}>{label}</span>
          <span className="text-xs font-bold" style={{ color: color.text }}>{value}</span>
        </div>
      ))}
    </div>
  );
}

// ─── ENHANCED CONFIDENCE JUSTIFICATION ────────────────────────────────────────

function buildEnhancedConfidenceJustification(
  level: string,
  baseJustification: string | null,
  totalRetries: number,
): string {
  const isHigh = level === "High";
  const isLow = level === "Low";

  const certaintyDriver = isHigh
    ? "This conclusion was consistent across scenarios."
    : isLow
    ? "There was meaningful conflict between options and no single answer dominated clearly."
    : "There was some conflict between options, but one direction came out ahead.";

  const uncertaintyDriver = isHigh
    ? "The analysis converged without major contradictions."
    : isLow
    ? "Key assumptions carry significant weight — different inputs could shift the outcome."
    : "Some assumptions remain sensitive to context — review before acting.";

  const retryNote = totalRetries > 0
    ? " Required deeper analysis before converging."
    : "";

  if (baseJustification && baseJustification.trim().length > 10) {
    return `${baseJustification}${retryNote} ${certaintyDriver} ${uncertaintyDriver}`.trim();
  }

  return `${certaintyDriver}${retryNote} ${uncertaintyDriver}`.trim();
}

// ─── WHY THIS MAKES SENSE ─────────────────────────────────────────────────────

function WhyThisMakesSense({
  mainParagraph,
  decision,
}: {
  mainParagraph: string | null;
  decision: string | null;
}) {
  const text = mainParagraph || decision;
  if (!text) return null;

  const sentences = text
    .split(/[.!?]+\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 10);

  const preview = sentences.slice(0, 3).join(" ");
  if (!preview) return null;

  return (
    <div
      className="rounded-lg px-4 py-3"
      style={{
        background: "rgba(0,229,255,0.02)",
        border: "1px solid rgba(0,229,255,0.1)",
      }}
      data-testid="why-this-makes-sense"
    >
      <div className="flex items-center gap-2 mb-2">
        <span
          className="text-xs font-bold uppercase tracking-[0.15em] font-mono"
          style={{ color: "rgba(0,229,255,0.5)" }}
        >
          Why This Makes Sense
        </span>
      </div>
      <p className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="text-why-reasoning">
        {preview}
      </p>
    </div>
  );
}

// ─── DECISION BRIEF ───────────────────────────────────────────────────────────

function parseBulletContent(content: string): string[] | null {
  const lines = content.split("\n").map(l => l.trim()).filter(Boolean);
  const bulletLines = lines.filter(l => /^•/.test(l));
  if (bulletLines.length >= 2) {
    return bulletLines.map(l => l.replace(/^•\s*/, "").trim());
  }
  return null;
}

function DecisionBrief({ brief, confidence }: { brief: ParsedBriefData; confidence?: string }) {
  if (!brief.decision && !brief.mainParagraph) return null;

  const reversalSection = brief.sections.find((s) => /reversal|would change/i.test(s.rawTitle));
  const commitmentSection = brief.sections.find((s) => /commitment|do next|to do/i.test(s.rawTitle));

  const reversalContent = reversalSection?.content ?? null;
  const reversalBullets = reversalContent ? parseBulletContent(reversalContent) : null;
  const reversalText = reversalBullets ? null : extractBriefSentences(reversalContent, 2);

  const fields: Array<{ label: string; value: string | null; bullets?: string[] | null; testId: string }> = [
    { label: "Decision", value: brief.decision, testId: "brief-decision" },
    { label: "Confidence", value: confidence || null, testId: "brief-confidence" },
    { label: "Main reason", value: extractBriefSentences(brief.mainParagraph, 2), testId: "brief-reason" },
    { label: "Main risk", value: brief.primaryRisk, testId: "brief-risk" },
    { label: "What would change the answer", value: reversalText, bullets: reversalBullets, testId: "brief-reversal" },
    { label: "What to do next", value: extractBriefSentences(commitmentSection?.content ?? null, 1), testId: "brief-next" },
    { label: "Trust line", value: brief.trustLine, testId: "brief-trust" },
  ];

  return (
    <div
      className="rounded-xl overflow-hidden mb-6"
      style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.22)" }}
      data-testid="section-decision-brief"
    >
      <div
        className="px-5 py-3 flex items-center gap-2"
        style={{ borderBottom: "1px solid rgba(0,229,255,0.12)", background: "rgba(0,229,255,0.05)" }}
      >
        <CheckCircle2 className="w-4 h-4" style={{ color: "#00e5ff" }} />
        <span className="font-orbitron text-sm tracking-[0.15em] font-bold" style={{ color: "rgba(0,229,255,0.95)" }}>Decision Brief</span>
        <span
          className="ml-auto text-[10px] px-2 py-0.5 rounded-full uppercase tracking-widest"
          style={{ background: "rgba(0,229,255,0.08)", color: "rgba(0,229,255,0.5)", border: "1px solid rgba(0,229,255,0.12)" }}
        >
          Summary
        </span>
      </div>
      <div className="divide-y" style={{ borderColor: "rgba(0,229,255,0.07)" }}>
        {fields.map(({ label, value, bullets, testId }) => {
          const hasBullets = bullets && bullets.length > 0;
          const hasValue = value && value.trim().length > 0;
          if (!hasBullets && !hasValue) return null;
          return (
            <div key={label} className="px-5 py-3.5 flex flex-col sm:flex-row sm:gap-6" data-testid={testId}>
              <div
                className="text-[10px] uppercase tracking-widest mb-1 sm:mb-0 sm:w-44 shrink-0 pt-0.5 font-medium"
                style={{ color: "rgba(0,229,255,0.45)" }}
              >
                {label}
              </div>
              <div className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.88)" }}>
                {hasBullets ? (
                  <ul className="space-y-1.5">
                    {bullets!.map((b, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="shrink-0 mt-1.5 w-1.5 h-1.5 rounded-full" style={{ background: "rgba(0,229,255,0.5)" }} />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span>{value}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── COLLAPSIBLE SECTION ──────────────────────────────────────────────────────

function CollapsibleSection({
  title,
  icon,
  children,
  defaultOpen = false,
  testId,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
  testId?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div
      className="rounded-xl overflow-hidden mb-4"
      style={{ background: "rgba(26,18,0,0.15)", border: "1px solid rgba(0,229,255,0.1)" }}
      data-testid={testId}
    >
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2.5 px-4 py-3 text-left hover:opacity-80 transition-opacity"
        data-testid={testId ? `button-toggle-${testId}` : undefined}
        aria-expanded={open}
      >
        {icon && <span className="shrink-0 flex items-center">{icon}</span>}
        <span className="font-orbitron text-xs tracking-[0.15em] font-medium flex-1 uppercase" style={{ color: "rgba(0,229,255,0.7)" }}>
          {title}
        </span>
        {open
          ? <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(0,229,255,0.4)" }} />
          : <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(0,229,255,0.4)" }} />}
      </button>
      {open && (
        <div className="px-5 pb-5 pt-1 border-t" style={{ borderColor: "rgba(0,229,255,0.08)" }}>
          {children}
        </div>
      )}
    </div>
  );
}

function DepthPreviewPanel({ bullets, userInput, sessionId }: { bullets: string[]; userInput: string | null; sessionId: number }) {
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();

  const handleRunFullAnalysis = async () => {
    if (!userInput || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/public/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          input: userInput,
          provider: "openai",
          contentType: "auto",
          executionMode: "analyze",
          priorSessionId: sessionId,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Failed to start analysis" }));
        toast({ title: "Error", description: err.message || "Could not start full analysis", variant: "destructive" });
        return;
      }
      const data = await res.json();
      if (data.sessionId) {
        window.location.href = `/?sessionId=${data.sessionId}`;
      } else {
        toast({ title: "Error", description: "Analysis started but no session ID returned", variant: "destructive" });
      }
    } catch {
      toast({ title: "Error", description: "Failed to start full analysis", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="rounded-xl overflow-hidden mb-6"
      style={{
        background: "rgba(0,229,255,0.02)",
        border: "1px solid rgba(0,229,255,0.18)",
      }}
      data-testid="section-depth-preview"
    >
      <div className="px-4 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.04)" }}>
        <Microscope className="w-4 h-4" style={{ color: "rgba(0,229,255,0.80)" }} />
        <span className="font-orbitron text-xs tracking-[0.15em] uppercase font-bold" style={{ color: "rgba(0,229,255,0.85)" }}>
          What Full Analysis Would Uncover
        </span>
        <span className="text-[10px] ml-auto px-2 py-0.5 rounded-full" style={{
          background: "rgba(250,204,21,0.08)",
          color: "rgba(250,204,21,0.65)",
          border: "1px solid rgba(250,204,21,0.15)",
        }}>
          <Gauge className="w-3 h-3 inline mr-1" style={{ verticalAlign: "middle" }} />
          EXPRESS mode
        </span>
      </div>
      <div className="p-4 space-y-3">
        <p className="text-[12px] font-mono" style={{ color: "rgba(0,229,255,0.55)" }}>
          The EXPRESS analysis covered the essentials. A full ANALYZE run would additionally surface:
        </p>
        <div className="space-y-2">
          {bullets.map((bullet, idx) => (
            <div key={idx} className="flex gap-2.5 pl-2" data-testid={`depth-bullet-${idx}`}>
              <span className="shrink-0 mt-1.5 w-1.5 h-1.5 rounded-full" style={{ background: "rgba(0,229,255,0.5)" }} />
              <p className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.70)" }}>{bullet}</p>
            </div>
          ))}
        </div>
        {userInput && (
          <div className="pt-3 flex items-center gap-3" style={{ borderTop: "1px solid rgba(0,229,255,0.08)" }}>
            <Button
              onClick={handleRunFullAnalysis}
              disabled={submitting}
              size="sm"
              className="gap-1.5 font-orbitron tracking-wider text-xs"
              style={{
                background: "rgba(0,229,255,0.15)",
                color: "rgba(0,229,255,0.95)",
                border: "1px solid rgba(0,229,255,0.40)",
              }}
              data-testid="button-run-full-analysis"
            >
              {submitting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Microscope className="w-3 h-3" />}
              Run Full Analysis
            </Button>
            <span className="text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>
              Re-submits the same input with full verification
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function PlainAIOutput({ text, testId }: { text: string; testId: string }) {
  const mdComponents = useMemo(() => ({
    h1: (props: ComponentPropsWithoutRef<"h1">) => <h1 className="text-base font-bold text-white/50 mt-4 mb-2" {...props} />,
    h2: (props: ComponentPropsWithoutRef<"h2">) => <h2 className="text-[15px] font-bold text-white/50 mt-4 mb-2" {...props} />,
    h3: (props: ComponentPropsWithoutRef<"h3">) => <h3 className="text-sm font-bold text-white/50 mt-3 mb-1.5" {...props} />,
    h4: (props: ComponentPropsWithoutRef<"h4">) => <h4 className="text-sm font-semibold text-white/45 mt-3 mb-1" {...props} />,
    p: (props: ComponentPropsWithoutRef<"p">) => <p className="text-sm text-white/40 leading-relaxed mb-2" {...props} />,
    strong: (props: ComponentPropsWithoutRef<"strong">) => <strong className="font-semibold text-white/50" {...props} />,
    em: (props: ComponentPropsWithoutRef<"em">) => <em className="italic text-white/40" {...props} />,
    ul: (props: ComponentPropsWithoutRef<"ul">) => <ul className="list-disc pl-5 mb-2 space-y-1" {...props} />,
    ol: (props: ComponentPropsWithoutRef<"ol">) => <ol className="list-decimal pl-5 mb-2 space-y-1" {...props} />,
    li: (props: ComponentPropsWithoutRef<"li">) => <li className="text-sm text-white/40 leading-relaxed" {...props} />,
    blockquote: (props: ComponentPropsWithoutRef<"blockquote">) => <blockquote className="border-l-2 border-white/15 pl-3 my-2 italic text-white/35" {...props} />,
    hr: () => <hr className="border-white/10 my-4" />,
    code: ({ children, className: codeClassName, ...rest }: ComponentPropsWithoutRef<"code">) => {
      const isBlock = typeof children === "string" && children.includes("\n");
      if (isBlock) return <pre className="bg-white/5 rounded p-3 my-2 overflow-x-auto"><code className="text-xs text-white/45 font-mono" {...rest}>{children}</code></pre>;
      return <code className="bg-white/5 rounded px-1 py-0.5 text-xs text-white/45 font-mono" {...rest}>{children}</code>;
    },
    a: (props: ComponentPropsWithoutRef<"a">) => <a className="text-blue-400/60 underline" {...props} />,
  }), []);

  return (
    <div data-testid={testId}>
      <ReactMarkdown components={mdComponents}>{text}</ReactMarkdown>
    </div>
  );
}

function CompactHeader({
  data,
  isV2Session = false,
  suppressLegacyTerminalReads = false,
}: {
  data: PublicSessionViewData;
  isV2Session?: boolean;
  suppressLegacyTerminalReads?: boolean;
}) {
  // V2 sessions render the verdict UI exclusively through the page-root
  // PublicResponse surface; the legacy CertificationSeal must not appear.
  // While the envelope query is still in flight, also render null to avoid
  // a brief V1 seal flash for what may turn out to be a V2 session.
  if (isV2Session || suppressLegacyTerminalReads) return null;
  // Task #674: compute canonical three-state run result label from phase trace + report fields.
  const { answerPathComplete, certificationPathComplete } = computePathBooleans(data.phaseTimeline ?? []);
  // Task #911 — terminalAssessment (when present) is the canonical authority
  // for the displayed tier; passed to both the derivation helper and the seal.
  const canonicalAssessment = data.terminalAssessment ?? null;
  const legacyReportState = data.reportState ?? null;
  const runStateLabel = deriveRunStateLabel({
    integrityScore: data.integrityScore,
    qualityGatePassed: data.trustSignals?.qualityGatePassed ?? null,
    outputStatus: data.outputStatus ?? null,
    answerPathComplete,
    certificationPathComplete,
    engineRunState: data.status as "completed" | "hardlocked",
    reportState: legacyReportState,
    terminalAssessment: canonicalAssessment,
  });
  const sealData = {
    ...data,
    trustSignals: data.trustSignals ? {
      confidenceLevel: data.trustSignals.confidenceLevel,
      qualityGatePassed: data.trustSignals.qualityGatePassed,
      valuePerRunScore: data.trustSignals.valuePerRunScore,
      contradictionFlags: data.trustSignals.contradictionFlags,
    } : undefined,
    outputStatus: data.outputStatus,
    failureReason: data.failureReason,
    reportState: legacyReportState,
    reportSummary: data.reportSummary,
    runState: runStateLabel,
    terminalAssessment: canonicalAssessment,
    // Task #753: trust degradation surfaced in the seal. Now read directly
    // off the typed payload — the three fields are declared on
    // PublicSessionViewData above so no cast is needed.
    trustClass: data.trustClass,
    fallenBackLayers: data.fallenBackLayers,
    degradationSummary: data.degradationSummary,
  };
  return (
    <div className="mb-6">
      <CertificationSeal data={sealData} />
    </div>
  );
}

const CONFIDENCE_GLANCE_COLORS: Record<string, string> = {
  High: "#22c55e",
  Medium: "#f59e0b",
  Low: "#ef4444",
};

function AtAGlanceSummary({ data }: { data: PublicSessionViewData }) {
  const confLevel = data.trustSignals?.confidenceLevel;
  const confColor = confLevel ? CONFIDENCE_GLANCE_COLORS[confLevel] : undefined;
  const items: { label: string; value: string; color?: string }[] = [
    { label: "Completion", value: typeof data.integrityScore === "number" ? `${data.integrityScore}%` : "—" },
    { label: "Steps", value: `${data.completedCount}/${data.routePhaseCount}` },
    { label: "Route", value: data.routeProfile },
    ...(data.provider ? [{ label: "Provider", value: data.provider }] : []),
    ...(confLevel ? [{ label: "Confidence", value: confLevel, color: confColor }] : []),
    ...(data.trustSignals?.valuePerRunScore !== undefined ? [{ label: "Value", value: `${data.trustSignals.valuePerRunScore}/100` }] : []),
  ];

  return (
    <div className="mb-6">
      <AtAGlanceBar items={items} />
    </div>
  );
}

function formatElapsed(ms: number): string {
  const clampedMs = Math.max(0, ms);
  const totalSeconds = Math.floor(clampedMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds} sec into the run`;
  if (seconds === 0) return `${minutes} min into the run`;
  return `${minutes} min ${seconds} sec into the run`;
}

function ClarificationNoticePanel({ record, sessionCreatedAt }: { record: { question: string | null; answer: string | null; answeredAt?: number | null }; sessionCreatedAt?: string | null }) {
  const [open, setOpen] = useState(false);
  const isSkipped = !record.answer || record.answer === "(timeout — auto-resumed)" || record.answer === "(skipped)";

  const elapsedLabel = record.answeredAt && sessionCreatedAt
    ? formatElapsed(record.answeredAt - new Date(sessionCreatedAt).getTime())
    : null;

  return (
    <div
      className="rounded-xl overflow-hidden mb-6"
      style={{ background: "rgba(255,191,0,0.03)", border: "1px solid rgba(255,191,0,0.18)" }}
      data-testid="section-clarification-notice"
    >
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2.5 px-4 py-3 text-left hover:opacity-80 transition-opacity"
        data-testid="button-toggle-clarification-notice"
        aria-expanded={open}
      >
        <MessageSquare className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,191,0,0.55)" }} />
        <span className="font-orbitron text-xs tracking-[0.15em] font-medium flex-1 uppercase" style={{ color: "rgba(255,191,0,0.70)" }}>
          Clarification was asked during this run
        </span>
        {elapsedLabel && (
          <span className="text-[10px] mr-1.5" style={{ color: "rgba(255,191,0,0.40)" }} data-testid="text-clarification-timestamp">
            {elapsedLabel}
          </span>
        )}
        {open
          ? <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,191,0,0.4)" }} />
          : <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,191,0,0.4)" }} />}
      </button>
      {open && (
        <div className="px-4 pb-4 pt-2 border-t space-y-3" style={{ borderColor: "rgba(255,191,0,0.10)" }}>
          {record.question && (
            <div>
              <div className="text-[10px] uppercase tracking-widest mb-1" style={{ color: "rgba(255,191,0,0.45)" }}>Question asked</div>
              <p className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.70)" }} data-testid="text-clarification-question">{record.question}</p>
            </div>
          )}
          <div>
            <div className="text-[10px] uppercase tracking-widest mb-1" style={{ color: "rgba(255,191,0,0.45)" }}>Your response</div>
            <p
              className="text-sm leading-relaxed italic"
              style={{ color: isSkipped ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.70)" }}
              data-testid="text-clarification-answer"
            >
              {isSkipped ? "(skipped)" : record.answer}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function SelfCorrectionReportPanel({ report }: { report: SelfCorrectionReport }) {
  const isAdminReport = 'inferredTaskType' in report && 'recoverabilityScore' in report;
  const displayReason = report.correctionApplied || report.recoveryReason || "Pending";

  return (
    <div
      className="rounded-lg px-5 py-4 mb-6"
      style={{
        background: "rgba(255,191,0,0.03)",
        border: "1px solid rgba(255,191,0,0.12)",
      }}
      data-testid="self-correction-report"
    >
      <div className="flex items-center gap-2 mb-3">
        <AlertCircle size={14} style={{ color: "rgba(255,191,0,0.7)" }} />
        <span className="font-orbitron text-xs tracking-[0.15em] uppercase font-bold" style={{ color: "rgba(255,191,0,0.8)" }}>
          {isAdminReport ? "Self-Correction Report" : "Input Correction Applied"}
        </span>
        {report.executionPath && (
          <span className="text-[10px] px-2 py-0.5 rounded-full font-mono" style={{
            background: "rgba(255,191,0,0.06)",
            color: "rgba(255,191,0,0.5)",
            border: "1px solid rgba(255,191,0,0.1)",
          }} data-testid="execution-path-badge">
            {report.executionPath}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm" data-testid="sc-report-details">
        <div>
          <span style={{ color: "rgba(255,255,255,0.35)" }}>{isAdminReport ? "Recovery Reason" : "Correction Applied"}</span>
          <div className="font-mono text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="sc-recovery-reason">
            {displayReason}
          </div>
        </div>
        {isAdminReport && (
          <>
            <div>
              <span style={{ color: "rgba(255,255,255,0.35)" }}>Inferred Task Type</span>
              <div className="font-mono text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="sc-inferred-task-type">
                {report.inferredTaskType ? `${report.inferredTaskType.categoryId} / ${report.inferredTaskType.typeId}` : "Pending"}
              </div>
            </div>
            <div>
              <span style={{ color: "rgba(255,255,255,0.35)" }}>Recoverability Score</span>
              <div className="font-mono text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="sc-recoverability-score">
                {report.recoverabilityScore !== null && report.recoverabilityScore !== undefined ? `${report.recoverabilityScore}/100` : "Pending"}
              </div>
            </div>
            <div>
              <span style={{ color: "rgba(255,255,255,0.35)" }}>Scaffold Injected</span>
              <div className="font-mono text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="sc-scaffold-generated">
                {report.scaffoldGenerated ? "Yes" : "No"}
              </div>
            </div>
          </>
        )}
        <div>
          <span style={{ color: "rgba(255,255,255,0.35)" }}>Correction Changed Outcome</span>
          <div className="font-mono text-xs mt-0.5" style={{ color: report.correctionChangedOutcome ? "rgba(255,191,0,0.9)" : "rgba(255,255,255,0.7)" }} data-testid="sc-changed-outcome">
            {report.correctionChangedOutcome ? "Yes: task type was reclassified from original selection" : "No: original task type preserved"}
          </div>
        </div>
        {isAdminReport && report.missingElements && report.missingElements.length > 0 && (
          <div>
            <span style={{ color: "rgba(255,255,255,0.35)" }}>Missing Elements</span>
            <div className="font-mono text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="sc-missing-elements">
              {report.missingElements.join(", ")}
            </div>
          </div>
        )}
      </div>

      {isAdminReport && report.scaffoldContent && (
        <div className="mt-3 pt-3" style={{ borderTop: "1px solid rgba(255,191,0,0.08)" }}>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>Injected Scaffold</span>
          <div className="font-mono text-xs mt-1 px-3 py-2 rounded" style={{
            background: "rgba(0,0,0,0.3)",
            color: "rgba(255,191,0,0.5)",
            maxHeight: "120px",
            overflow: "auto",
          }} data-testid="sc-scaffold-content">
            {report.scaffoldContent}
          </div>
        </div>
      )}

      {report.originalInputPreserved && (
        <div className="mt-3 pt-3" style={{ borderTop: "1px solid rgba(255,191,0,0.08)" }}>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>Original Input (Preserved)</span>
          <div className="font-mono text-xs mt-1 px-3 py-2 rounded" style={{
            background: "rgba(0,0,0,0.3)",
            color: "rgba(255,255,255,0.5)",
            maxHeight: "120px",
            overflow: "auto",
          }} data-testid="sc-original-input">
            {report.originalInputPreserved}
          </div>
        </div>
      )}
    </div>
  );
}

function generateRunReportDoc(data: PublicSessionViewData): string {
  const timestamp = new Date(data.createdAt).toISOString();

  // Task #672: Hard withhold enforcement — trust server-authoritative isHardWithheld.
  const exportIsHardWithheld = !!data.isHardWithheld;

  const execStatus = exportIsHardWithheld ? "HARD_WITHHELD"
    : data.status === "completed" && data.outputStatus === "delivered" ? "COMPLETE"
    : data.status === "completed" && data.outputStatus === "withheld" ? "WITHHELD"
    : data.status === "completed" && data.outputStatus === "partial" ? "PARTIAL"
    : data.status === "completed" ? "COMPLETE"
    : "BLOCKED";

  const lines: string[] = [
    "=================================================================",
    "RESONANCE - ANALYSIS REPORT",
    "=================================================================",
    "",
    "=== SESSION HEADER ===",
    "",
    `Session ID:        ${data.sessionId}`,
    `Timestamp:         ${timestamp}`,
    `Status:            ${execStatus}`,
    ...(data.proof?.runId ? [`Run ID:            ${data.proof.runId}`] : []),
    ...(data.proof?.protocolVersion ? [`Version:           ${data.proof.protocolVersion}`] : []),
    ...(data.provider ? [`Provider:          ${data.provider}`] : []),
    `Route Profile:     ${data.routeProfile}`,
    `Completion:        ${typeof data.integrityScore === "number" ? `${data.integrityScore}%` : "N/A"}`,
    `Steps:             ${data.completedCount} / ${data.routePhaseCount}`,
    `Quality Gate:      ${data.status === "completed" ? ((data.trustSignals?.qualityGatePassed ?? (typeof data.integrityScore === "number" && data.integrityScore >= 70)) ? "PASS" : "REVIEW") : "N/A"}`,
    ...(data.trustSignals?.confidenceLevel ? [`Confidence:        ${data.trustSignals.confidenceLevel}`] : []),
    ...(data.sourceDocumentMeta ? [`Source document:   ${data.sourceDocumentMeta.filename} (${data.sourceDocumentMeta.charCount.toLocaleString()} chars)`] : []),
    "",
  ];

  lines.push("=== USER INPUT ===");
  lines.push("");
  if (data.userInput && data.userInput.trim()) {
    lines.push(toAsciiSafe(data.userInput.trim()));
  } else {
    lines.push("[No input recorded]");
  }
  lines.push("");

  // Task #672: Hard withhold enforcement — do NOT render polished protocol output
  // for hard-withheld sessions. Replace the section with the failure details only.
  if (exportIsHardWithheld) {
    lines.push("=== HARD WITHHOLD ===");
    lines.push("");
    lines.push(`Gate:              ${data.terminalClass ?? "UNKNOWN"}`);
    if (data.withholdReasonDetail) {
      lines.push(`Reason:            ${data.withholdReasonDetail}`);
    }
    if (data.terminalClass === "FAILED_PHASE_GATE" && data.passedPhaseCount !== null && (data.totalRoutePhases ?? data.routePhaseCount)) {
      const totalPh = data.totalRoutePhases ?? data.routePhaseCount;
      lines.push(`Phases Completed:  ${data.passedPhaseCount} / ${totalPh}`);
      lines.push(`Required:          ${Math.ceil(totalPh * 0.7)} of ${totalPh} (70%)`);
    }
    if (data.terminalClass === "FAILED_INTEGRITY_GATE") {
      lines.push(`Integrity Score:   ${typeof data.integrityScore === "number" ? data.integrityScore : "N/A"} / 100 (minimum: 50)`);
    }
    lines.push("");
    lines.push("[OUTPUT WITHHELD - Session did not meet minimum quality thresholds]");
    lines.push("No protocol output is available for this session.");
    lines.push("");
  } else {
    lines.push("=== PROTOCOL OUTPUT ===");
    lines.push("");
    if (data.protocolOutput && !isCannedNoUsableAnswerEnvelope(data.protocolOutput)) {
      const cleanOutput = parseDepthPreview(data.protocolOutput).cleanOutput;
      const sections = buildProtocolOutputSections(cleanOutput);
      lines.push(...sections);
    } else if (data.hardlockReason) {
      lines.push("[OUTPUT HELD BACK - QUALITY REVIEW REQUIRED]");
      lines.push("The analysis engine could not fully verify this content.");
    } else {
      lines.push("[No output available]");
    }
    lines.push("");
  }

  lines.push("=== EXECUTION TRACE ===");
  lines.push("");
  lines.push(...buildExportTraceLines(data.phaseTimeline ?? [], data.status));
  lines.push("");

  lines.push("=================================================================");
  lines.push("Generated by RESONANCE");
  lines.push("Built for decisions where being wrong has a cost.");
  lines.push("=================================================================");

  return lines.join("\n");
}

function SessionRequestAccessDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    company: "",
    reason: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setFormError(null);
    if (!formData.fullName.trim() || !formData.email.trim() || formData.reason.trim().length < 10) {
      setFormError("Please fill in all required fields. Reason must be at least 10 characters.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/public/access-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(formData),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setFormError(data.error || "Failed to submit request.");
        return;
      }
      setSubmitted(true);
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle = {
    background: "rgba(6,8,12,0.8)",
    border: "1px solid rgba(0,229,255,0.25)",
    color: "#e5e9f0",
    fontSize: "16px",
    fontFamily: "monospace",
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setSubmitted(false); setFormError(null); } }}>
      <DialogContent className="max-w-[min(28rem,calc(100vw-1.5rem))]" style={{ background: "#0c1018", border: "1px solid rgba(0,229,255,0.25)", color: "#e5e9f0" }}>
        <DialogHeader>
          <DialogTitle className="text-base uppercase tracking-wider" style={{ color: "#00e5ff" }} data-testid="text-request-access-title">
            {submitted ? "Request Submitted" : "Request Access"}
          </DialogTitle>
          {!submitted && (
            <DialogDescription className="text-sm" style={{ color: "rgba(229,233,240,0.5)" }}>
              Request an invite code to use RESONANCE.
            </DialogDescription>
          )}
        </DialogHeader>

        {submitted ? (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "#00e5ff" }} />
            <p className="text-sm" style={{ color: "rgba(229,233,240,0.7)" }} data-testid="text-request-access-success">
              Your request has been submitted for review. You will receive an invite code once approved.
            </p>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-sm" style={{ borderColor: "rgba(0,229,255,0.3)", color: "#00e5ff" }} data-testid="button-close-request-success">
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-sm uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.6)" }}>Full Name *</label>
                <input value={formData.fullName} onChange={e => setFormData(d => ({ ...d, fullName: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-full-name" />
              </div>
              <div>
                <label className="text-sm uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.6)" }}>Email *</label>
                <input type="email" value={formData.email} onChange={e => setFormData(d => ({ ...d, email: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-email" />
              </div>
            </div>
            <div>
              <label className="text-sm uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.6)" }}>Company / Organization (optional)</label>
              <input value={formData.company} onChange={e => setFormData(d => ({ ...d, company: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-company" />
            </div>
            <div>
              <label className="text-sm uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.6)" }}>Why do you want access? * (min 10 chars)</label>
              <Textarea value={formData.reason} onChange={e => setFormData(d => ({ ...d, reason: e.target.value }))} rows={3} className="font-mono" style={{ ...inputStyle, resize: "none", fontSize: "16px" }} data-testid="textarea-request-reason" />
            </div>
            {formError && <p className="text-sm text-red-400" data-testid="text-request-form-error">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-sm" style={{ borderColor: "rgba(0,229,255,0.2)", color: "rgba(229,233,240,0.5)" }} data-testid="button-cancel-request-access">Cancel</Button>
              <Button size="sm" onClick={handleSubmit} disabled={submitting} className="text-sm" style={{ background: "rgba(0,229,255,0.2)", border: "1px solid rgba(0,229,255,0.4)", color: "#00e5ff" }} data-testid="button-submit-request-access">
                {submitting ? "Submitting..." : "Submit Request"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface MemoryEntryData {
  id: number;
  category: string;
  content: any;
  impactScore: number;
  active: boolean;
  createdAt: string;
}

function MemoryInsightsSection({ sessionId }: { sessionId: number }) {
  const { data } = useQuery<{ isMember: boolean; memoryEnabled: boolean; entries: MemoryEntryData[] }>({
    queryKey: ["/api/public/memory/session", sessionId],
    queryFn: async () => {
      const res = await fetch(`/api/public/memory/session/${sessionId}`, { credentials: "include" });
      if (!res.ok) return { isMember: false, memoryEnabled: false, entries: [] };
      return res.json();
    },
  });

  if (!data?.isMember || data.entries.length === 0) return null;

  const categoryLabels: Record<string, string> = {
    pattern_detected: "Pattern Detected",
    symbol_extraction: "Symbol Extraction",
    error_correction: "Error Correction",
    reasoning_preference: "Reasoning Signal",
    continuity_marker: "Continuity",
  };

  return (
    <div
      className="rounded-lg px-5 py-4 mb-6"
      style={{
        background: "rgba(147,51,234,0.03)",
        border: "1px solid rgba(147,51,234,0.15)",
      }}
      data-testid="memory-insights-section"
    >
      <div className="flex items-center gap-2 mb-3">
        <Brain size={14} style={{ color: "rgba(147,51,234,0.7)" }} />
        <span className="font-orbitron text-xs tracking-[0.15em] uppercase font-bold" style={{ color: "rgba(147,51,234,0.8)" }}>
          Memory-Assisted Insights
        </span>
        <span className="text-[10px] px-2 py-0.5 rounded-full" style={{
          background: "rgba(147,51,234,0.08)",
          color: "rgba(147,51,234,0.6)",
          border: "1px solid rgba(147,51,234,0.15)",
        }}>
          {data.entries.length} entries captured
        </span>
      </div>
      <div className="space-y-2" data-testid="memory-entries-list">
        {data.entries.slice(0, 8).map((entry) => (
          <div key={entry.id} className="flex items-start gap-3 text-sm rounded px-3 py-2" style={{
            background: "rgba(147,51,234,0.02)",
            border: "1px solid rgba(147,51,234,0.06)",
          }} data-testid={`memory-entry-${entry.id}`}>
            <span className="text-[10px] uppercase tracking-wider shrink-0 mt-0.5 px-1.5 py-0.5 rounded" style={{
              color: "rgba(147,51,234,0.6)",
              background: "rgba(147,51,234,0.06)",
            }}>
              {categoryLabels[entry.category] || entry.category}
            </span>
            <span className="flex-1 font-mono text-xs" style={{ color: "rgba(255,255,255,0.6)" }}>
              {typeof entry.content === "object"
                ? (entry.content.summary || entry.content.patternId || entry.content.lens || entry.content.phaseId || JSON.stringify(entry.content).slice(0, 80))
                : String(entry.content).slice(0, 80)}
            </span>
            <span className="text-[10px] shrink-0" style={{ color: "rgba(147,51,234,0.4)" }}>
              {(entry.impactScore * 100).toFixed(0)}%
            </span>
          </div>
        ))}
      </div>
      {data.entries.length > 8 && (
        <div className="text-[11px] text-center mt-2" style={{ color: "rgba(147,51,234,0.4)" }}>
          +{data.entries.length - 8} more entries stored in memory
        </div>
      )}
    </div>
  );
}

const OUTCOME_RATING_OPTIONS = [
  { value: "spot_on", label: "Spot On", emoji: "\u2705", color: "#22c55e" },
  { value: "partially_right", label: "Partially Right", emoji: "\u25d4", color: "#f59e0b" },
  { value: "missed_the_mark", label: "Missed the Mark", emoji: "\u274c", color: "#ef4444" },
  { value: "too_early", label: "Too Early to Tell", emoji: "\u23f3", color: "rgba(0,229,255,0.7)" },
] as const;

function OutcomeFeedbackPrompt({ sessionId }: { sessionId: number }) {
  const [showNote, setShowNote] = useState(false);
  const [note, setNote] = useState("");
  const [selectedRating, setSelectedRating] = useState<string | null>(null);
  const { toast } = useToast();

  const { data: feedbackStatus } = useQuery<{
    submitted: boolean;
    eligible?: boolean;
    delayDays?: number;
    sessionAgeDays?: number;
    feedback?: { rating: string; note: string | null; createdAt: string };
  }>({
    queryKey: ["/api/public/outcome-feedback", sessionId],
    queryFn: async () => {
      const res = await fetch(`/api/public/outcome-feedback/${sessionId}`, { credentials: "include" });
      if (!res.ok) return { submitted: false, eligible: false };
      return res.json();
    },
  });

  const submitMutation = useMutation({
    mutationFn: async ({ rating, note }: { rating: string; note?: string }) => {
      const res = await apiRequest("POST", "/api/public/outcome-feedback", {
        sessionId,
        rating,
        note: note || undefined,
      });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Feedback recorded", description: "Thank you for helping improve accuracy." });
      queryClient.invalidateQueries({ queryKey: ["/api/public/outcome-feedback", sessionId] });
      queryClient.invalidateQueries({ queryKey: ["/api/public/outcome-accuracy"] });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message || "Could not submit feedback.", variant: "destructive" });
    },
  });

  if (!feedbackStatus) return null;

  if (feedbackStatus.submitted && feedbackStatus.feedback) {
    const ratingOption = OUTCOME_RATING_OPTIONS.find(o => o.value === feedbackStatus.feedback!.rating);
    return (
      <div
        className="rounded-xl overflow-hidden mb-6"
        style={{ background: "rgba(34,197,94,0.03)", border: "1px solid rgba(34,197,94,0.12)" }}
        data-testid="outcome-feedback-submitted"
      >
        <div className="px-4 py-3 flex items-center gap-2">
          <ThumbsUp className="w-4 h-4" style={{ color: "rgba(34,197,94,0.7)" }} />
          <span className="text-xs font-mono uppercase tracking-widest font-semibold" style={{ color: "rgba(34,197,94,0.8)" }}>
            Outcome Reported
          </span>
          {ratingOption && (
            <span className="text-xs font-mono px-2 py-0.5 rounded-full" style={{
              background: `${ratingOption.color}15`,
              border: `1px solid ${ratingOption.color}30`,
              color: ratingOption.color,
            }} data-testid="text-outcome-rating">
              {ratingOption.emoji} {ratingOption.label}
            </span>
          )}
        </div>
        {feedbackStatus.feedback.note && (
          <div className="px-4 pb-3">
            <p className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }} data-testid="text-outcome-note">
              {feedbackStatus.feedback.note}
            </p>
          </div>
        )}
      </div>
    );
  }

  if (!feedbackStatus.eligible) return null;

  const handleSubmit = () => {
    if (!selectedRating) return;
    submitMutation.mutate({ rating: selectedRating, note: showNote ? note : undefined });
  };

  return (
    <div
      className="rounded-xl overflow-hidden mb-6"
      style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.12)" }}
      data-testid="outcome-feedback-prompt"
    >
      <div className="px-4 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.08)" }}>
        <ThumbsUp className="w-4 h-4" style={{ color: "rgba(0,229,255,0.6)" }} />
        <span className="text-xs font-mono uppercase tracking-widest font-semibold" style={{ color: "rgba(0,229,255,0.7)" }}>
          How did this turn out?
        </span>
      </div>
      <div className="p-4 space-y-3">
        <p className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
          Your feedback helps track real-world accuracy and improve future analyses.
        </p>
        <div className="flex flex-wrap gap-2" data-testid="outcome-rating-options">
          {OUTCOME_RATING_OPTIONS.map((option) => {
            const isSelected = selectedRating === option.value;
            return (
              <button
                key={option.value}
                onClick={() => setSelectedRating(option.value)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-mono transition-all"
                style={{
                  background: isSelected ? `${option.color}18` : "rgba(255,255,255,0.03)",
                  border: `1px solid ${isSelected ? `${option.color}50` : "rgba(255,255,255,0.08)"}`,
                  color: isSelected ? option.color : "rgba(255,255,255,0.5)",
                }}
                data-testid={`button-outcome-${option.value}`}
              >
                <span>{option.emoji}</span>
                {option.label}
              </button>
            );
          })}
        </div>

        {selectedRating && (
          <div className="space-y-2">
            {!showNote ? (
              <button
                onClick={() => setShowNote(true)}
                className="text-[11px] font-mono transition-colors"
                style={{ color: "rgba(0,229,255,0.5)" }}
                data-testid="button-add-outcome-note"
              >
                + Add a note (optional)
              </button>
            ) : (
              <Textarea
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="What happened? (optional)"
                rows={2}
                maxLength={1000}
                className="font-mono text-xs bg-transparent border-white/10 text-white/70 placeholder:text-white/20 resize-none"
                style={{ fontSize: "16px" }}
                data-testid="textarea-outcome-note"
              />
            )}
            <Button
              onClick={handleSubmit}
              disabled={submitMutation.isPending}
              size="sm"
              className="font-mono text-xs"
              style={{ background: "rgba(0,229,255,0.12)", border: "1px solid rgba(0,229,255,0.25)", color: "#00e5ff" }}
              data-testid="button-submit-outcome"
            >
              {submitMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <ThumbsUp className="w-3 h-3 mr-1" />}
              Submit Feedback
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function AdminPasswordGate({
  open,
  onOpenChange,
  onVerified,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVerified: () => void;
}) {
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async () => {
    setError(null);
    if (!password.trim()) {
      setError("Password is required.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/admin/report/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "Verification failed.");
        return;
      }
      if (data.verified) {
        setPassword("");
        setError(null);
        onVerified();
        onOpenChange(false);
      } else {
        setError("Verification failed. Please check your password.");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleSubmit();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setPassword(""); setError(null); } onOpenChange(o); }}>
      <DialogContent
        className="max-w-[min(26rem,calc(100vw-1.5rem))]"
        style={{ background: "#070c12", border: "1px solid rgba(0,229,255,0.28)", color: "#e5e9f0" }}
      >
        <DialogHeader>
          <DialogTitle
            className="flex items-center gap-2 text-sm uppercase tracking-wider"
            style={{ color: "#00e5ff" }}
            data-testid="text-admin-gate-title"
          >
            <ShieldCheck className="w-4 h-4" />
            Admin Report Access
          </DialogTitle>
          <DialogDescription className="text-sm" style={{ color: "rgba(229,233,240,0.45)" }}>
            Re-enter your account password to unlock the full system report for this session.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 pt-1">
          <div>
            <label className="text-[10px] uppercase tracking-widest block mb-1.5" style={{ color: "rgba(0,229,255,0.55)" }}>
              Account Password
            </label>
            <input
              ref={inputRef}
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={handleKeyDown}
              autoFocus
              className="w-full px-3 py-2 rounded font-mono text-sm"
              style={{
                background: "rgba(6,8,12,0.9)",
                border: `1px solid ${error ? "rgba(239,68,68,0.40)" : "rgba(0,229,255,0.22)"}`,
                color: "#e5e9f0",
                outline: "none",
              }}
              data-testid="input-admin-report-password"
              placeholder="Enter your password"
            />
          </div>
          {error && (
            <p className="text-xs font-mono" style={{ color: "rgba(239,68,68,0.80)" }} data-testid="text-admin-gate-error">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => { setPassword(""); setError(null); onOpenChange(false); }}
              className="text-sm"
              style={{ borderColor: "rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.45)" }}
              data-testid="button-admin-gate-cancel"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSubmit}
              disabled={loading}
              className="text-sm"
              style={{
                background: "rgba(0,229,255,0.15)",
                border: "1px solid rgba(0,229,255,0.35)",
                color: "#00e5ff",
              }}
              data-testid="button-admin-gate-submit"
            >
              {loading ? <Loader2 className="w-3 h-3 animate-spin mr-1.5" /> : <ShieldCheck className="w-3 h-3 mr-1.5" />}
              Unlock Report
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function SessionView() {
  const params = useParams<{ id: string }>();
  const sessionId = Number(params.id);
  const { toast } = useToast();
  const [requestAccessOpen, setRequestAccessOpen] = useState(false);
  const [hardlockNoticeOpen, setHardlockNoticeOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [proofSectionOpen, setProofSectionOpen] = useState<boolean | null>(null);
  const [selectedDisplayMode, setSelectedDisplayMode] = useState<string | null>(null);
  const [adminGateOpen, setAdminGateOpen] = useState(false);
  const [adminReportUnlocked, setAdminReportUnlocked] = useState(false);
  const [viewingAsUser, setViewingAsUser] = useState(false);

  useEffect(() => {
    if (sessionId > 0) {
      startBehavioralTracking(sessionId);
      return () => stopBehavioralTracking();
    }
  }, [sessionId]);

  useEffect(() => {
    setAdminReportUnlocked(false);
    setViewingAsUser(false);
    setAdminGateOpen(false);
  }, [sessionId]);

  const displayModeParam = selectedDisplayMode ? `?displayMode=${selectedDisplayMode}` : "";
  const displayModeParamConnector = displayModeParam ? "&" : "?";

  const [withheldEnvelope, setWithheldEnvelope] = useState<{
    badge: string;
    message: string;
    withholdReason: string | null;
    reasonLine: string;
  } | null>(null);

  const [retrying, setRetrying] = useState(false);
  const [retryDialogOpen, setRetryDialogOpen] = useState(false);
  const [retryInput, setRetryInput] = useState("");

  const { data, isLoading, error } = useQuery<PublicSessionViewData>({
    queryKey: ["/api/public/session", sessionId, "view", selectedDisplayMode, "public"],
    queryFn: async () => {
      const res = await fetch(`/api/public/session/${sessionId}/view${displayModeParam}${displayModeParamConnector}forcePublic=true`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Session not available" }));
        // Task #940: capture the structured withheld envelope so the
        // error surface can render the badge + matching "why we held
        // this back" line instead of the generic not-found copy. Any
        // non-withheld failure clears stale envelope state so retries
        // never paint the prior withheld panel by accident.
        if (res.status === 403 && err?.publicationState === "withheld") {
          setWithheldEnvelope({
            badge: err.badge ?? "Held back",
            message: err.message ?? "",
            withholdReason: err.withholdReason ?? null,
            reasonLine: err.reasonLine ?? "",
          });
        } else {
          setWithheldEnvelope(null);
        }
        throw new Error(err.message);
      }
      // Successful fetch — discard any prior withheld envelope so the
      // canonical view always reflects the latest server response.
      setWithheldEnvelope(null);
      return res.json();
    },
    enabled: !isNaN(sessionId),
  });

  const { data: adminData, isLoading: adminDataLoading } = useQuery<PublicSessionViewData>({
    queryKey: ["/api/public/session", sessionId, "view", selectedDisplayMode, "admin"],
    queryFn: async () => {
      const res = await fetch(`/api/public/session/${sessionId}/view${displayModeParam}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Session not available" }));
        throw new Error(err.message);
      }
      return res.json();
    },
    enabled: !isNaN(sessionId) && adminReportUnlocked,
  });

  // Task #775 — typed PublicResponse fetch (gated server-side by PUBLIC_RESPONSE_V2).
  const { data: publicResponseEnvelope, isLoading: isPublicResponseLoading } =
    usePublicResponse(isNaN(sessionId) ? null : sessionId);

  // V2 envelope present → this is a V2 session and legacy column-derived
  // reads must be skipped. Archived V1 sessions retain the legacy paths.
  const isV2Session = Boolean(publicResponseEnvelope?.publicResponse);
  // Suppress legacy terminal-truth reads while the envelope query is in
  // flight. Without this gate the page would briefly render legacy
  // reportState / certificationTier values for a V2 session before the
  // envelope resolved (the V2 truth would then "snap" in on resolution).
  // Treating the unresolved window as "do-not-read-legacy" is conservative:
  // V1 sessions render normally once the envelope query completes (404 → null).
  const suppressLegacyTerminalReads = isV2Session || isPublicResponseLoading;

  const { data: synthesisData } = useQuery<{ sections: Array<{ title: string; content: string }>; metadata: Record<string, any> }>({
    queryKey: ["/api/public/session", sessionId, "synthesized-report"],
    queryFn: async () => {
      const res = await fetch(`/api/public/session/${sessionId}/synthesized-report`);
      if (!res.ok) return { sections: [], metadata: {} };
      return res.json();
    },
    enabled: !isNaN(sessionId) && !!data,
  });

  const [verifyState, setVerifyState] = useState<"idle" | "loading" | "valid" | "invalid">("idle");
  const [downloadingCert, setDownloadingCert] = useState(false);
  const [verifyDetails, setVerifyDetails] = useState<string | null>(null);
  const [sharingRecord, setSharingRecord] = useState(false);
  const [shareRecordModal, setShareRecordModal] = useState(false);
  const [shareRecordUrl, setShareRecordUrl] = useState<string | null>(null);
  const [shareRecordId, setShareRecordId] = useState<string | null>(null);

  const handleVerifySession = async () => {
    if (!data?.proof) return;
    setVerifyState("loading");
    try {
      const proofRes = await fetch(`/api/public/session/${sessionId}/view`);
      if (!proofRes.ok) throw new Error("Failed to fetch proof");
      const viewData = await proofRes.json();
      const proof = viewData.proof;
      if (!proof?.hashChain) {
        setVerifyState("invalid");
        setVerifyDetails("No proof chain available for this session.");
        return;
      }
      const verifyRes = await fetch("/v1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chain: proof.hashChain.chain,
          rootHash: proof.hashChain.rootHash,
          steps: proof.hashChain.steps,
          proofVersion: proof.hashChain.proofVersion,
        }),
      });
      const result = await verifyRes.json();
      setVerifyState(result.valid ? "valid" : "invalid");
      setVerifyDetails(result.valid ? "Verified — this result has not been altered since it was generated." : (result.reason || "Verification failed"));
    } catch (err) {
      setVerifyState("invalid");
      setVerifyDetails("Verification request failed.");
    }
  };

  const handleCopyLink = () => {
    // Task #766: prefer the public /v/{verificationId} permalink when the
    // session is public so recipients can open it without logging in.
    const verificationId = data?.verificationId ?? undefined;
    const isPublicSession = data?.isPublic !== false;
    const shareUrl = (verificationId && isPublicSession)
      ? `${window.location.origin}/v/${verificationId}`
      : window.location.href;
    navigator.clipboard.writeText(shareUrl);
    trackShare(sessionId, "clipboard");
    toast({
      title: "Link copied",
      description: (verificationId && isPublicSession)
        ? "Public verify link copied — anyone can open it."
        : "Shareable link copied to clipboard",
    });
  };

  const handleExportReport = () => {
    if (!data) return;
    trackSaveBookmark(sessionId);
    const exportData = (adminReportUnlocked && adminData) ? adminData : data;
    const doc = generateRunReportDoc(exportData);
    triggerTextDownload(doc, `resonance-report-${exportData.proof?.runId || sessionId}.txt`);
  };

  const handleShareRecord = async () => {
    if (!data || sharingRecord) return;
    setSharingRecord(true);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/share-record`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({ message: "Failed to create shareable record" }));
        toast({ title: "Error", description: errData.message, variant: "destructive" });
        return;
      }
      const { recordId, verificationUrl } = await res.json();
      setShareRecordId(recordId);
      setShareRecordUrl(verificationUrl);
      setShareRecordModal(true);
    } catch {
      toast({ title: "Error", description: "Failed to create shareable record.", variant: "destructive" });
    } finally {
      setSharingRecord(false);
    }
  };

  const handleDownloadCertificate = async () => {
    if (!data || downloadingCert) return;
    setDownloadingCert(true);
    try {
      const res = await fetch(`/api/public/sessions/${sessionId}/certificate`, {
        credentials: "include",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({ message: "Failed to generate certificate" }));
        toast({ title: "Error", description: errData.message, variant: "destructive" });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `proof-certificate-${sessionId}.html`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({ title: "Certificate downloaded", description: "Open the HTML file in a browser to view or print as PDF." });
    } catch {
      toast({ title: "Error", description: "Failed to download certificate.", variant: "destructive" });
    } finally {
      setDownloadingCert(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#060d14" }}>
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 animate-spin" style={{ color: "#00e5ff" }} />
          <span className="text-sm" style={{ color: "rgba(0,229,255,0.5)" }}>Loading session...</span>
        </div>
      </div>
    );
  }

  if (error || !data) {
    // Task #940: when the server returns a structured withheld envelope,
    // render the locked badge + main line + matching "why we held this back"
    // reason line instead of the generic not-available copy.
    if (withheldEnvelope) {
      return (
        <div className="min-h-screen flex items-center justify-center" style={{ background: "#060d14" }}>
          <div
            className="flex flex-col items-center gap-4 text-center max-w-md rounded-xl px-6 py-8"
            style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.18)" }}
            data-testid="panel-withheld-envelope"
          >
            <XCircle className="w-10 h-10" style={{ color: "rgba(239,68,68,0.7)" }} />
            <span
              className="text-xs tracking-[0.2em] uppercase font-orbitron px-3 py-1 rounded-full"
              style={{ background: "rgba(239,68,68,0.10)", color: "rgba(239,68,68,0.85)", border: "1px solid rgba(239,68,68,0.25)" }}
              data-testid="badge-withheld"
            >
              {withheldEnvelope.badge}
            </span>
            <p className="text-sm leading-relaxed text-white/70" data-testid="text-withheld-message">
              {withheldEnvelope.message}
            </p>
            {withheldEnvelope.reasonLine && (
              <p className="text-sm leading-relaxed text-white/55" data-testid="text-withheld-reason-line">
                {withheldEnvelope.reasonLine}
              </p>
            )}
            <a href="/" className="text-sm px-4 py-2 rounded-lg" style={{ color: "#00e5ff", border: "1px solid rgba(0,229,255,0.3)" }} data-testid="link-return-home-withheld">
              Return Home
            </a>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#060d14" }}>
        <div className="flex flex-col items-center gap-4 text-center max-w-md">
          <AlertCircle className="w-10 h-10 text-destructive/60" />
          <h2 className="font-orbitron text-lg tracking-wider text-white/60">Session Not Available</h2>
          <p className="text-sm text-white/30">
            {(error as Error)?.message || "This session could not be found or is not yet complete."}
          </p>
          <p className="text-xs text-white/20 max-w-xs">
            If this is your session, return to the home page and enter your invite code to restore access.
          </p>
          <a href="/" className="text-sm px-4 py-2 rounded-lg" style={{ color: "#00e5ff", border: "1px solid rgba(0,229,255,0.3)" }}>
            Return Home
          </a>
        </div>
      </div>
    );
  }

  const effectiveData = (viewingAsUser && adminReportUnlocked)
    ? data
    : (adminReportUnlocked && adminData)
      ? adminData
      : data;

  const briefData = parseProtocolBrief(effectiveData?.protocolOutput ?? null);
  // Task #1775: prefer lockedRouteFamily (canonical route-family ID) over routeProfile
  // (display label like "full"/"express") so the parser selects correct Core Read labels.
  const canonicalShell = parseCanonicalShell(
    effectiveData?.protocolOutput ?? null,
    effectiveData?.lockedRouteFamily ?? effectiveData?.routeProfile ?? null,
  );

  // isHardWithheld is server-authoritative (computed in routes.ts); no client re-derivation needed.
  const isHardWithheld = !!effectiveData.isHardWithheld;

  // Task #992 + Task #1048 — when the canonical Public Outcome resolver or
  // the V2 view projector attached an outcome, IT is the sole authority for
  // isWithheld / isProvisional. The legacy multi-field heuristic below is
  // consulted ONLY when neither the resolver nor V2 ran (historical
  // sessions pre-#992). This is what closes the drift loop: badge, seal,
  // body panel, and shell gating all read from the same publicationState.
  //
  // V2 vocabulary (TERMINAL_OUTCOME_V2 ON):
  //   publicationState: "certified" | "advisory" | "withheld" | "failed"
  //   publicOutcome.kind: "delivered" | "withheld" | "failed"
  // Legacy vocabulary (TERMINAL_OUTCOME_V2 OFF):
  //   publicOutcome.kind: "delivered_certified" | "delivered_advisory"
  //                     | "withheld_refused" | "failed_envelope"
  const publicOutcomeKind = effectiveData.publicOutcome?.kind ?? null;
  // V2 publicationState is the canonical truth when present; the legacy
  // reportState/outputStatus heuristics below only fire for archived V1 sessions.
  // Task #1257 §7 — read both publicationState and source through the
  // canonical accessor (V2 envelope first, V1 mirror only on the
  // legacy_session_fallback branch).
  const v2PublicationState = (getCanonicalPublicationState(
    effectiveData as unknown as Record<string, unknown>,
  ) ?? undefined) as
    | "certified" | "grounded_certified" | "advisory" | "withheld" | "failed" | "unknown" | undefined;
  const canonicalSourceLabel = getCanonicalFinalAnswerSource(
    effectiveData as unknown as Record<string, unknown>,
  );
  const isWithheld = v2PublicationState && v2PublicationState !== "unknown"
    ? v2PublicationState === "withheld" || v2PublicationState === "failed"
    : publicOutcomeKind
      ? (publicOutcomeKind as string) === "withheld_refused" || (publicOutcomeKind as string) === "withheld" || (publicOutcomeKind as string) === "failed_envelope" || (publicOutcomeKind as string) === "failed"
      : isV2Session
        ? false
        : (isHardWithheld
          || effectiveData.outputStatus === "withheld"
          || effectiveData.outputStatus === "failed_structural"
          || effectiveData.reportState?.releaseStatus === "withheld"
          || canonicalSourceLabel === "withhold_message");
  const isProvisional = v2PublicationState && v2PublicationState !== "unknown"
    ? v2PublicationState === "advisory"
    : publicOutcomeKind
      ? publicOutcomeKind === "delivered_advisory"
      : isV2Session
        ? false
        : (!isHardWithheld && (
            effectiveData.reportState?.answerQuality === "provisional"
            || effectiveData.reportState?.releaseStatus === "advisory_only"
          ));

  const hasCanonicalMarker = Boolean(effectiveData?.protocolOutput?.includes("<!-- BLOCK_CORE_READ -->"));
  const isCanonicalParseFailure = hasCanonicalMarker && !canonicalShell && !isWithheld;
  const isLegacySession = !hasCanonicalMarker && !isWithheld;

  const hasDetails = Boolean(effectiveData.proof || (effectiveData.phaseTimeline?.length ?? 0) > 0);

  // Task #674: canonical three-state run result label for use across all result surfaces.
  const { answerPathComplete: svAnswerPath, certificationPathComplete: svCertPath } =
    computePathBooleans(effectiveData.phaseTimeline ?? []);
  // V2 envelope is the sole truth for run-state derivation; suppress
  // legacy reportState reads when V2 is active or while the envelope
  // query is in flight (avoids brief V1 render flash for V2 sessions).
  const pageRunStateLabel = deriveRunStateLabel({
    integrityScore: effectiveData.integrityScore,
    qualityGatePassed: effectiveData.trustSignals?.qualityGatePassed ?? null,
    outputStatus: effectiveData.outputStatus ?? null,
    answerPathComplete: svAnswerPath,
    certificationPathComplete: svCertPath,
    engineRunState: effectiveData.status as "completed" | "hardlocked",
    reportState: suppressLegacyTerminalReads ? null : (effectiveData.reportState ?? null),
    // Task #911 — canonical assessment is sole authority when present.
    terminalAssessment: effectiveData.terminalAssessment ?? null,
  });

  return (
    <div className="min-h-screen" style={{ background: "#060d14" }}>
      {data.isAdmin && viewingAsUser && adminReportUnlocked && (
        <div
          className="fixed bottom-14 md:bottom-0 left-0 right-0 z-50 flex items-center justify-between px-5 py-3"
          style={{
            background: "rgba(0,4,12,0.95)",
            borderTop: "1px solid rgba(0,229,255,0.25)",
            backdropFilter: "blur(8px)",
          }}
          data-testid="admin-viewing-as-user-banner"
        >
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.70)" }} />
            <span className="text-sm font-mono" style={{ color: "rgba(0,229,255,0.80)" }}>
              Viewing as User — this is exactly what end users see
            </span>
          </div>
          <button
            onClick={() => setViewingAsUser(false)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono transition-colors hover:opacity-80 shrink-0"
            style={{
              background: "rgba(0,229,255,0.10)",
              border: "1px solid rgba(0,229,255,0.25)",
              color: "rgba(0,229,255,0.85)",
            }}
            data-testid="button-back-to-admin-report"
          >
            <EyeOff className="w-3 h-3" />
            Back to Admin Report
          </button>
        </div>
      )}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
        <div className="absolute inset-0 neural-grid" />
        <div className="absolute top-[-5%] left-[15%] w-[600px] h-[500px] ambient-glow-gold" />
        <div className="absolute bottom-[10%] right-[10%] w-[500px] h-[400px] ambient-glow-amber" />
      </div>

      <div className="relative z-10 max-w-4xl mx-auto px-4 py-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <Shield className="w-5 h-5" style={{ color: "#00e5ff" }} />
            <span className="font-orbitron text-sm tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.6)" }}>
              RESONANCE
            </span>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <div className="flex items-center rounded-lg overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.2)" }} data-testid="selector-display-mode">
              {(["QUICK", "STANDARD", "DEEP"] as const).map((mode) => {
                const active = (selectedDisplayMode || data?.displayMode || "STANDARD") === mode;
                return (
                  <button
                    key={mode}
                    onClick={() => {
                      setSelectedDisplayMode(mode);
                      fetch("/api/public/display-mode-preference", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        credentials: "include",
                        body: JSON.stringify({ displayMode: mode }),
                      }).catch(() => {});
                    }}
                    className="px-2.5 py-1 text-xs font-medium transition-colors"
                    style={{
                      background: active ? "rgba(0,229,255,0.15)" : "transparent",
                      color: active ? "#00e5ff" : "rgba(0,229,255,0.4)",
                    }}
                    data-testid={`button-display-mode-${mode.toLowerCase()}`}
                  >
                    {mode === "QUICK" ? "Quick" : mode === "STANDARD" ? "Standard" : "Deep"}
                  </button>
                );
              })}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyLink}
              className="gap-1.5 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10 hover:text-[#00e5ff]"
              data-testid="button-copy-link"
            >
              <Copy className="w-3.5 h-3.5" /> Share
            </Button>
            {/* Task #766: per-session visibility toggle so the owner can flip the
                public link on or off without leaving the session view. */}
            {data?.verificationId && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const next = !(data?.isPublic !== false);
                  try {
                    await apiRequest("PATCH", `/api/public/sessions/${sessionId}/visibility`, { isPublic: next });
                    queryClient.invalidateQueries({ queryKey: ["/api/public/session", sessionId, "view"] });
                    queryClient.invalidateQueries({ queryKey: [`/api/public/session/${sessionId}/view`] });
                    toast({
                      title: next ? "Public link enabled" : "Public link disabled",
                      description: next
                        ? "Anyone with the link can now view this run."
                        : "Only you can view this run now.",
                    });
                  } catch (err) {
                    toast({ title: "Could not update visibility", description: String((err as Error)?.message || err), variant: "destructive" });
                  }
                }}
                className="gap-1.5 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10 hover:text-[#00e5ff]"
                data-testid="button-toggle-visibility"
              >
                {data?.isPublic !== false ? "Public" : "Private"}
              </Button>
            )}
            {/* Task #766: per-session prompt-visibility toggle. The session can
                still be public while the user opts to hide just the prompt. */}
            {data?.verificationId && data?.isPublic !== false && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const next = !(data?.publicShowPrompt !== false);
                  try {
                    await apiRequest("PATCH", `/api/public/sessions/${sessionId}/visibility`, { publicShowPrompt: next });
                    queryClient.invalidateQueries({ queryKey: ["/api/public/session", sessionId, "view"] });
                    queryClient.invalidateQueries({ queryKey: [`/api/public/session/${sessionId}/view`] });
                    toast({
                      title: next ? "Prompt visible publicly" : "Prompt hidden publicly",
                      description: next
                        ? "The question will appear on your public link."
                        : "The question will be hidden on your public link.",
                    });
                  } catch (err) {
                    toast({ title: "Could not update prompt visibility", description: String((err as Error)?.message || err), variant: "destructive" });
                  }
                }}
                className="gap-1.5 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10 hover:text-[#00e5ff]"
                data-testid="button-toggle-prompt-visibility"
              >
                {data?.publicShowPrompt !== false ? "Prompt: shown" : "Prompt: hidden"}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportReport}
              className="gap-1.5 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10 hover:text-[#00e5ff]"
              data-testid="button-export-report"
            >
              <Download className="w-3.5 h-3.5" /> Export
            </Button>
            {data?.status === "completed" && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadCertificate}
                disabled={downloadingCert}
                className="gap-1.5 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10 hover:text-[#00e5ff]"
                data-testid="button-download-certificate"
              >
                {downloadingCert ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Award className="w-3.5 h-3.5" />} <span className="hidden sm:inline">Download </span>Certificate
              </Button>
            )}
            {data?.status === "completed" && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleShareRecord}
                disabled={sharingRecord}
                className="gap-1.5 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10 hover:text-[#00e5ff]"
                data-testid="button-share-certified-record"
              >
                {sharingRecord ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Share2 className="w-3.5 h-3.5" />} Share Record
              </Button>
            )}
          </div>
        </div>

        {/* Share Certified Record Modal */}
        <Dialog open={shareRecordModal} onOpenChange={setShareRecordModal}>
          <DialogContent
            className="max-w-md"
            style={{ background: "#0a1520", border: "1px solid rgba(0,229,255,0.2)", color: "#cdd6f4" }}
            data-testid="modal-share-record"
          >
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-white">
                <Share2 className="w-4 h-4" style={{ color: "#00e5ff" }} />
                Shareable Certified Record
              </DialogTitle>
              <DialogDescription style={{ color: "rgba(205,214,244,0.55)" }}>
                Anyone with this link can view and verify the record's integrity — no account required.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-2 space-y-4">
              <div
                className="rounded-lg p-3 text-sm font-mono break-all"
                style={{ background: "#060d14", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.8)" }}
                data-testid="text-share-record-url"
              >
                {shareRecordUrl}
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (shareRecordUrl) {
                      navigator.clipboard.writeText(shareRecordUrl);
                      toast({ title: "Link copied", description: "Shareable record link copied to clipboard." });
                    }
                  }}
                  className="flex-1 gap-1.5 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10"
                  data-testid="button-copy-share-url"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Link
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    if (!shareRecordId) return;
                    const res = await fetch(`/api/shared-records/${shareRecordId}/export`);
                    if (!res.ok) { toast({ title: "Export failed", variant: "destructive" }); return; }
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url; a.download = `resonance-certified-record-${shareRecordId}.html`;
                    a.style.display = "none"; document.body.appendChild(a); a.click();
                    document.body.removeChild(a); URL.revokeObjectURL(url);
                    toast({ title: "Downloaded", description: "Open the HTML file in any browser to verify offline." });
                  }}
                  className="flex-1 gap-1.5 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10"
                  data-testid="button-download-record-from-modal"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </Button>
              </div>
              {shareRecordUrl && (
                <Button
                  variant="ghost"
                  size="sm"
                  asChild
                  className="w-full gap-1.5 text-xs"
                  style={{ color: "rgba(205,214,244,0.4)" }}
                  data-testid="link-open-record-page"
                >
                  <a href={shareRecordUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="w-3 h-3" /> Open record page
                  </a>
                </Button>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Retry dialog — withheld states. Pre-fills original prompt for editing.
            Submits via POST /api/public/run and navigates to the new session. */}
        <Dialog open={retryDialogOpen} onOpenChange={(open) => {
          setRetryDialogOpen(open);
          if (!open) setRetrying(false);
        }}>
          <DialogContent
            className="max-w-xl"
            style={{ background: "#0b1220", border: "1px solid rgba(0,229,255,0.20)" }}
            data-testid="dialog-retry-withheld"
          >
            <DialogHeader>
              <DialogTitle className="font-orbitron text-sm tracking-widest" style={{ color: "rgba(0,229,255,0.90)" }}>
                Run again
              </DialogTitle>
              <DialogDescription className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.55)" }}>
                Edit your question below — adding more context or rephrasing often produces a stronger result.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 pt-1">
              <textarea
                value={retryInput}
                onChange={(e) => setRetryInput(e.target.value)}
                rows={6}
                className="w-full rounded-lg px-3 py-2.5 text-sm font-mono leading-relaxed resize-none focus:outline-none"
                style={{
                  background: "rgba(0,0,0,0.30)",
                  border: "1px solid rgba(0,229,255,0.22)",
                  color: "rgba(255,255,255,0.85)",
                }}
                placeholder="Your question…"
                data-testid="textarea-retry-input"
              />
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setRetryDialogOpen(false)}
                  className="text-xs px-3 py-1.5 rounded-lg transition-opacity hover:opacity-70"
                  style={{ color: "rgba(255,255,255,0.45)", border: "1px solid rgba(255,255,255,0.12)" }}
                  data-testid="button-retry-cancel"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={retrying || !retryInput.trim()}
                  onClick={async () => {
                    const input = retryInput.trim();
                    if (!input || retrying) return;
                    setRetrying(true);
                    try {
                      const res = await fetch("/api/public/run", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        credentials: "include",
                        body: JSON.stringify({
                          input,
                          provider: effectiveData.provider ?? "openai",
                          contentType: "auto",
                          executionMode: "analyze",
                          priorSessionId: sessionId,
                        }),
                      });
                      if (!res.ok) {
                        const err = await res.json().catch(() => ({ message: "Could not start analysis" }));
                        toast({ title: "Run failed", description: err.message || "Could not start. Please try again.", variant: "destructive" });
                        return;
                      }
                      const body = await res.json();
                      if (body.sessionId) {
                        window.location.href = `/?sessionId=${body.sessionId}`;
                      } else {
                        toast({ title: "Run failed", description: "Analysis started but no session ID returned.", variant: "destructive" });
                      }
                    } catch {
                      toast({ title: "Run failed", description: "Could not start. Please try again.", variant: "destructive" });
                    } finally {
                      setRetrying(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg transition-opacity hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ background: "rgba(0,229,255,0.14)", border: "1px solid rgba(0,229,255,0.35)", color: "rgba(0,229,255,0.95)" }}
                  data-testid="button-retry-submit"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${retrying ? "animate-spin" : ""}`} />
                  {retrying ? "Starting…" : "Run analysis"}
                </button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        <CompactHeader
          data={effectiveData}
          isV2Session={isV2Session}
          suppressLegacyTerminalReads={suppressLegacyTerminalReads}
        />

        {/* Task #1082 / Task #1954 — PublicationStateBanner. Read-only renderer for
            the four publication states (certified / advisory / withheld / failed)
            plus an expandable "Why this is advisory" panel. Always shows a next-step
            and retry action for all terminal states (withheld + failed). */}
        <div className="mb-5" data-testid="section-publication-state">
          <PublicationStateBanner
            publicationState={v2PublicationState}
            publicationReasonCode={effectiveData.publicationReasonCode ?? null}
            integrityScore={effectiveData.integrityScore}
            confidenceScore={
              effectiveData.trustSignals?.confidenceLevel?.toUpperCase() === "HIGH" ? 85 :
              effectiveData.trustSignals?.confidenceLevel?.toUpperCase() === "MEDIUM" ? 55 :
              effectiveData.trustSignals?.confidenceLevel?.toUpperCase() === "LOW" ? 25 :
              null
            }
            retryLoading={retrying}
            onRetry={effectiveData.userInput ? async () => {
              const input = effectiveData.userInput!;
              if (v2PublicationState === "failed") {
                setRetrying(true);
                try {
                  const res = await fetch("/api/public/run", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "include",
                    body: JSON.stringify({
                      input,
                      provider: effectiveData.provider ?? "openai",
                      contentType: "auto",
                      executionMode: "analyze",
                      priorSessionId: sessionId,
                    }),
                  });
                  if (!res.ok) {
                    const err = await res.json().catch(() => ({ message: "Could not start re-run" }));
                    toast({ title: "Re-run failed", description: err.message || "Could not start re-run. Please try again.", variant: "destructive" });
                    return;
                  }
                  const body = await res.json();
                  if (body.sessionId) {
                    window.location.href = `/?sessionId=${body.sessionId}`;
                  } else {
                    toast({ title: "Re-run failed", description: "Analysis started but no session ID returned.", variant: "destructive" });
                  }
                } catch {
                  toast({ title: "Re-run failed", description: "Could not start re-run. Please try again.", variant: "destructive" });
                } finally {
                  setRetrying(false);
                }
              } else {
                setRetryInput(input);
                setRetryDialogOpen(true);
              }
            } : undefined}
          />
        </div>

        {effectiveData.sourceDocumentMeta && (
          <div className="mb-5 flex items-center gap-2" data-testid="section-source-document">
            <span
              className="inline-flex items-center gap-1.5 text-[12px] font-mono px-2 py-1 rounded"
              style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.20)", color: "rgba(0,229,255,0.80)" }}
              data-testid="badge-source-document"
            >
              <FileText className="w-3 h-3" />
              SOURCE DOCUMENT
            </span>
            <span className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.70)" }} data-testid="text-source-document-filename">
              {effectiveData.sourceDocumentMeta.filename}
            </span>
            <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.35)" }} data-testid="text-source-document-charcount">
              {effectiveData.sourceDocumentMeta.charCount.toLocaleString()} chars
            </span>
          </div>
        )}

        {/* Task #775 — PublicResponseCard. The query lands with `null` while
            the server-side PUBLIC_RESPONSE_V2 flag is OFF, in which case the
            legacy renderer below remains the source of truth. When enabled,
            the typed response renders ABOVE the legacy view so the seven
            named blocks are the user's first surface. */}
        {publicResponseEnvelope?.publicResponse && (
          <div className="mb-6" data-testid="section-public-response">
            <ToneAdapter
              routeProfile={effectiveData.routeProfile ?? null}
              testId="tone-adapter-public-response"
            >
              <PublicResponseCard
                response={publicResponseEnvelope.publicResponse}
                artifactDocument={publicResponseEnvelope.artifactDocument ?? null}
              />
            </ToneAdapter>
          </div>
        )}

        {/*
          Rendering priority (every new session MUST route to path 1 or 2):
          1. canonicalShell truthy  → CanonicalShellView (4-block — the only format for new outputs)
          2. isWithheld             → WithheldStatePanel (output intentionally suppressed)
          3. isCanonicalParseFailure → WithheldStatePanel (markers found but parser failed — no raw output leak)
          4. isLegacySession        → legacy UI (historical sessions that pre-date the canonical shell; read-only backward compat)
          All new answers include <!-- BLOCK_CORE_READ --> via the synthesis prompt, so path 4 can only
          be reached for sessions created before this feature was deployed.

          Task #1082: the entire body branch is wrapped in <ToneAdapter>
          so personal/relational/safety prompts get a softer chrome.
          The body markdown itself is never rewritten.
        */}
        <ToneAdapter
          routeProfile={effectiveData.routeProfile ?? null}
          testId="tone-adapter-body"
        >
        {canonicalShell ? (
          <CanonicalShellView
            shell={canonicalShell}
            isProvisional={isProvisional}
            isWithheld={isWithheld}
            isHardWithheld={isHardWithheld}
            hardTerminalClass={effectiveData.terminalClass ?? null}
            withholdReasonDetail={effectiveData.withholdReasonDetail ?? null}
            withholdReason={effectiveData.withholdReason ?? null}
            passedPhaseCount={effectiveData.passedPhaseCount ?? null}
            totalRoutePhases={effectiveData.totalRoutePhases ?? effectiveData.routePhaseCount ?? null}
            integrityScore={effectiveData.integrityScore}
            failureReason={effectiveData.failureReason ?? null}
            confidenceLevel={effectiveData.trustSignals?.confidenceLevel}
            qualityGatePassed={effectiveData.trustSignals?.qualityGatePassed}
            publicOutcomeRefusalSummary={effectiveData.publicOutcome?.refusalSummary ?? null}
            finalOutputQualityGateWithholdReason={effectiveData.finalOutputQualityGateWithholdReason ?? null}
          />
        ) : isHardWithheld ? (
          <HardFailurePanel
            terminalClass={
              effectiveData.terminalClass
              ?? ((typeof effectiveData.integrityScore === "number" && effectiveData.integrityScore < 50) ? "FAILED_INTEGRITY_GATE" : "FAILED_PHASE_GATE")
            }
            withholdReasonDetail={effectiveData.withholdReasonDetail ?? null}
            passedPhaseCount={effectiveData.passedPhaseCount ?? null}
            totalRoutePhases={effectiveData.totalRoutePhases ?? effectiveData.routePhaseCount ?? null}
            integrityScore={effectiveData.integrityScore}
            finalOutputQualityGateWithholdReason={effectiveData.finalOutputQualityGateWithholdReason ?? null}
          />
        ) : isWithheld && !isHardWithheld && effectiveData.trustSignals?.confidenceLevel?.toUpperCase() === "LOW" && typeof effectiveData.integrityScore === "number" && effectiveData.integrityScore >= 70 && effectiveData.standardOutput ? (
          // Task #681: Partial results for legacy sessions — confidence explicitly LOW + integrity ≥ 70.
          // Task #1193 — withheld / hardlocked fallback contract.
          // The previous implementation rendered `standardOutput` as the
          // sole primary body inside a prose container with no warning,
          // which silently promoted raw baseline as the recovery answer
          // when the gate withheld. Per the public-viewer baseline-
          // separation contract baseline must NEVER be the primary body
          // after a withhold; if it is shown at all it must be a clearly
          // marked raw comparison panel beneath the canonical withhold
          // state. Baseline-as-recovery, if ever desired, must be routed
          // through truthIntegrityGate upstream — not synthesized in the
          // viewer.
          <div>
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 mb-5 flex items-start gap-3" data-testid="banner-low-confidence-partial-legacy">
              <svg className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
              <div>
                <div className="text-sm font-semibold text-amber-300 mb-1">Low Confidence — Validated Output Withheld</div>
                <div className="text-xs text-amber-200/70 leading-relaxed">
                  Analysis checks passed ({effectiveData.integrityScore}%), but confidence is LOW so the validated answer was withheld. The raw baseline body is available below for comparison only — it has not been validated and must not be treated as the approved answer.
                </div>
              </div>
            </div>
            <details className="rounded-xl border border-amber-500/20 bg-amber-500/[0.03] overflow-hidden" data-testid="details-low-confidence-baseline-comparison">
              <summary className="cursor-pointer px-4 py-2.5 text-xs font-mono text-amber-300/80 hover:text-amber-300">
                Show raw baseline (unvalidated comparison)
              </summary>
              <div className="px-4 pb-4 pt-2 space-y-3">
                <BaselineUnvalidatedWarning sourceType={effectiveData.baselineSourceType} variant="compact" />
                <pre className="text-white/70 text-xs leading-relaxed whitespace-pre-wrap font-mono border border-white/8 rounded-lg p-4 bg-white/3" data-testid="text-low-confidence-baseline">
                  {effectiveData.standardOutput}
                </pre>
              </div>
            </details>
          </div>
        ) : isWithheld ? (
          <WithheldStatePanel
            failureReason={effectiveData.failureReason ?? null}
            withholdReason={effectiveData.withholdReason ?? null}
            publicOutcomeRefusalSummary={effectiveData.publicOutcome?.refusalSummary ?? null}
          />
        ) : isCanonicalParseFailure ? (
          <WithheldStatePanel failureReason="This analysis completed but could not be structured for display. Running a new analysis usually resolves this." />
        ) : isLegacySession ? (
          <>
            {isProvisional && <ProvisionalBanner />}
            <DecisionHeadline
              decision={briefData.decision || (effectiveData.status === "hardlocked" ? "This couldn't be completed — a conflict was found in the input." : "Here's what holds up — and what doesn't.")}
              status={effectiveData.status}
              confidence={effectiveData.trustSignals?.confidenceLevel}
            />

            <ActionBlock brief={briefData} status={effectiveData.status} />

            {effectiveData.trustSignals?.confidenceLevel && (
              <div className="mb-4">
                <ConfidenceSeal
                  level={effectiveData.trustSignals.confidenceLevel}
                  justification={buildEnhancedConfidenceJustification(
                    effectiveData.trustSignals.confidenceLevel,
                    effectiveData.trustSignals.confidenceJustification ?? null,
                    effectiveData.totalRetries,
                  )}
                  qualityGatePassed={effectiveData.trustSignals.qualityGatePassed}
                />
              </div>
            )}

            {(briefData.mainParagraph || briefData.decision) && (
              <div className="mb-4">
                <WhyThisMakesSense
                  mainParagraph={briefData.mainParagraph}
                  decision={briefData.decision}
                />
              </div>
            )}

            <div className="mb-4">
              <UncertaintySection
                assumptions={effectiveData.trustSignals?.uncertaintyAnalysis?.assumptions}
                unknowns={effectiveData.trustSignals?.uncertaintyAnalysis?.unknowns}
                failurePoints={effectiveData.trustSignals?.uncertaintyAnalysis?.failurePoints}
                simulatedMemoryNote={effectiveData.trustSignals?.simulatedMemoryNote}
              />
            </div>

            <StatusRibbon status={effectiveData.status} confidence={effectiveData.trustSignals?.confidenceLevel} />

            <AtAGlanceSummary data={effectiveData} />

            <div className="mb-4">
              <ScopeConstraintsBanner
                routePhaseCount={effectiveData.routePhaseCount}
                completedCount={effectiveData.completedCount}
                valuePerRunScore={effectiveData.trustSignals?.valuePerRunScore}
                confidenceLevel={effectiveData.trustSignals?.confidenceLevel}
              />
            </div>

            {effectiveData.trustSignals?.contradictionFlags && effectiveData.trustSignals.contradictionFlags.length > 0 && (
              <div className="mb-4">
                <ContradictionFlagsPanel
                  flags={effectiveData.trustSignals.contradictionFlags}
                  onRerunWithAlternative={(flag) => {
                    const enriched = `${effectiveData.userInput || ""}\n\n---\nAlternative Interpretation Requested:\nInstead of assuming: ${flag.assumptionMade}\nPlease analyze using this alternative: ${flag.alternativeInterpretation}`;
                    window.location.href = `/?rerunInput=${encodeURIComponent(enriched)}`;
                  }}
                />
              </div>
            )}

            {effectiveData.selfCorrectionReport && (
              <SelfCorrectionReportPanel report={effectiveData.selfCorrectionReport} />
            )}

            <NarrationSidebar entries={effectiveData.narration} />


            {effectiveData.status === "completed" && effectiveData.protocolOutput && (
              <DecisionBrief brief={briefData} confidence={effectiveData.trustSignals?.confidenceLevel} />
            )}

            {effectiveData.certificationStatusLabel && effectiveData.certificationDepth && effectiveData.certificationDepth !== "none" && (
              <div
                className="rounded-xl mb-6 px-4 py-3"
                style={{
                  background: effectiveData.certificationDepth === "preliminary" ? "rgba(251,191,36,0.08)" : "rgba(0,229,255,0.06)",
                  border: effectiveData.certificationDepth === "preliminary" ? "1px solid rgba(251,191,36,0.35)" : "1px solid rgba(0,229,255,0.25)",
                }}
                data-testid="banner-certification-depth-session-view"
              >
                <div className="flex items-start gap-2.5">
                  {effectiveData.certificationDepth === "preliminary" ? (
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "rgb(251,191,36)" }} />
                  ) : (
                    <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "rgb(0,229,255)" }} />
                  )}
                  <div className="flex flex-col gap-1">
                    <div
                      className="font-orbitron text-sm tracking-wide"
                      style={{ color: effectiveData.certificationDepth === "preliminary" ? "rgb(251,191,36)" : "rgb(0,229,255)" }}
                      data-testid="text-certification-status-label"
                    >
                      {effectiveData.certificationStatusLabel}
                    </div>
                    {effectiveData.certificationStatusDetail && (
                      <div className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.78)" }} data-testid="text-certification-status-detail">
                        {effectiveData.certificationStatusDetail}
                      </div>
                    )}
                    {effectiveData.certificationPendingChecks && effectiveData.certificationPendingChecks.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-1" data-testid="list-certification-pending-checks">
                        {effectiveData.certificationPendingChecks.map((check) => (
                          <span
                            key={check}
                            className="px-2 py-0.5 rounded-full text-xs"
                            style={{
                              background: "rgba(251,191,36,0.12)",
                              border: "1px solid rgba(251,191,36,0.35)",
                              color: "rgb(251,191,36)",
                            }}
                            data-testid={`chip-pending-check-${check.toLowerCase().replace(/\s+/g, "-")}`}
                          >
                            Pending: {check}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {effectiveData.userInput && (
              <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(26,18,0,0.2)", border: "1px solid rgba(255,255,255,0.10)" }}>
                <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.02)" }}>
                  <MessageSquare className="w-3.5 h-3.5" style={{ color: "rgba(255,255,255,0.5)" }} />
                  <span className="font-orbitron text-sm tracking-wider" style={{ color: "rgba(255,255,255,0.5)" }}>Your Input</span>
                </div>
                <div className="p-4">
                  <FormattedOutput text={effectiveData.userInput} testId="text-user-input" textColor="text-white/60" />
                </div>
              </div>
            )}

            {effectiveData.protocolOutput && briefData.mainParagraph && (
              <CollapsibleSection
                title="Full Analysis"
                icon={<Brain className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.7)" }} />}
                testId="section-full-analysis"
              >
                <FormattedOutput text={briefData.mainParagraph} testId="text-full-analysis" />
              </CollapsibleSection>
            )}

            {briefData.sections.map((section, idx) => (
              <CollapsibleSection
                key={idx}
                title={section.userTitle}
                icon={<FileCheck className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.7)" }} />}
                testId={`section-protocol-${idx}`}
              >
                <FormattedOutput text={section.content} testId={`text-protocol-section-${idx}`} />
              </CollapsibleSection>
            ))}
          </>
        ) : null}
        </ToneAdapter>

        {/* User Input — shown for canonical shell path too */}
        {canonicalShell && !isWithheld && effectiveData.userInput && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(26,18,0,0.2)", border: "1px solid rgba(255,255,255,0.10)" }}>
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.02)" }}>
              <MessageSquare className="w-3.5 h-3.5" style={{ color: "rgba(255,255,255,0.5)" }} />
              <span className="font-orbitron text-sm tracking-wider" style={{ color: "rgba(255,255,255,0.5)" }}>Your Input</span>
            </div>
            <div className="p-4">
              <FormattedOutput text={effectiveData.userInput} testId="text-user-input" textColor="text-white/60" />
            </div>
          </div>
        )}

        {!isWithheld && !isCanonicalParseFailure && !canonicalShell && synthesisData && synthesisData.sections.length > 0 && (
          <CollapsibleSection
            title="Supporting Findings"
            icon={<Microscope className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.7)" }} />}
            testId="section-synthesized-report"
          >
            <div className="space-y-5 pt-1">
              {synthesisData.sections.map((section, idx) => (
                <div key={idx} data-testid={`synthesis-section-${idx}`}>
                  <h3 className="font-orbitron text-xs tracking-[0.2em] font-bold uppercase mb-2.5" style={{ color: "rgba(0,229,255,0.7)" }}>{section.title}</h3>
                  <div className="text-sm leading-relaxed text-white/75 whitespace-pre-wrap pl-3" style={{ borderLeft: "2px solid rgba(0,229,255,0.12)" }}>
                    {section.content}
                  </div>
                </div>
              ))}
            </div>
          </CollapsibleSection>
        )}

        {!isWithheld && !isCanonicalParseFailure && !canonicalShell && effectiveData.decisionConvergence && effectiveData.status === "completed" && (() => {
          const conv = effectiveData.decisionConvergence;
          const isAdmin = effectiveData.isAdmin && !viewingAsUser;
          const failed = conv.status === "failed";
          const diverged = !failed && conv.divergenceFlag;
          const accentColor = failed ? "rgba(239,68,68,0.85)" : diverged ? "rgba(250,204,21,0.85)" : "rgba(34,197,94,0.85)";
          const statusLabel = failed ? "ENGINE FAILED" : diverged ? "DIVERGENCE DETECTED" : "CONVERGED";
          const StatusIcon = failed ? XCircle : diverged ? AlertTriangle : CheckCircle2;
          return (
            <div
              className="rounded-xl overflow-hidden mb-6"
              style={{ background: "rgba(0,0,0,0.18)", border: `1px solid ${accentColor.replace("0.85)", "0.20)")}` }}
              data-testid="section-convergence-summary"
            >
              <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: "rgba(0,0,0,0.15)" }}>
                <Target className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.5)" }} />
                <span className="font-orbitron text-xs tracking-[0.15em]" style={{ color: "rgba(0,229,255,0.6)" }}>Decision Convergence</span>
              </div>
              <div className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-3 mb-2">
                  <div className="flex items-center gap-1.5">
                    <StatusIcon className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} />
                    <span className="text-xs font-mono font-bold" style={{ color: accentColor }} data-testid="text-convergence-status">{statusLabel}</span>
                  </div>
                  {!failed && (
                    <>
                      <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>winner:</span>
                      <span className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.80)" }} data-testid="text-convergence-winner">{conv.postNormalizationWinner}</span>
                      {diverged && conv.divergenceReasons && conv.divergenceReasons.length > 0 && isAdmin && (
                        <span className="text-[10px] font-mono" style={{ color: "rgba(250,204,21,0.65)" }} data-testid="text-convergence-divergence-reason">
                          {conv.divergenceReasons[0]}
                        </span>
                      )}
                      {diverged && !isAdmin && (
                        <span className="text-[10px] font-mono" style={{ color: "rgba(250,204,21,0.65)" }} data-testid="text-convergence-divergence-note">
                          decision variance detected
                        </span>
                      )}
                    </>
                  )}
                  {failed && isAdmin && conv.reason && (
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.40)" }}>{conv.reason}</span>
                  )}
                </div>
                {!failed && conv.justification && (
                  <div className="text-[11px] font-mono leading-relaxed" style={{ color: "rgba(255,255,255,0.55)" }} data-testid="text-convergence-justification">
                    {conv.justification}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {!isWithheld && !isCanonicalParseFailure && !canonicalShell && effectiveData.routeProfile && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }} data-testid="section-execution-profile">
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: "rgba(0,229,255,0.02)" }}>
              <Zap className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.5)" }} />
              <span className="font-orbitron text-xs tracking-[0.15em]" style={{ color: "rgba(0,229,255,0.6)" }}>Run Details</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-3">
              <div className="space-y-0.5">
                <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Route Profile</div>
                <div className="text-sm font-bold capitalize" style={{ color: "rgba(0,229,255,0.65)" }} data-testid="text-route-profile">{effectiveData.routeProfile}</div>
              </div>
              <div className="space-y-0.5">
                <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Steps Completed</div>
                <div className="text-sm font-bold" style={{ color: "rgba(0,229,255,0.65)" }} data-testid="text-phases-executed">{effectiveData.completedCount}/{effectiveData.routePhaseCount}</div>
              </div>
              <div className="space-y-0.5">
                <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Integrity Score</div>
                <div className="text-sm font-bold" style={{ color: "rgba(0,229,255,0.65)" }} data-testid="text-integrity-score">
                  {v2PublicationState === "advisory"
                    ? "Review Recommended"
                    : typeof effectiveData.integrityScore === "number"
                    ? `${effectiveData.integrityScore}%`
                    : "—"}
                </div>
              </div>
              {effectiveData.totalRetries > 0 && (
                <div className="space-y-0.5">
                  <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Self-Corrections</div>
                  <div className="text-sm font-bold" style={{ color: "rgba(255,191,0,0.7)" }} data-testid="text-retries">{effectiveData.totalRetries}</div>
                </div>
              )}
            </div>
          </div>
        )}

        {effectiveData.protocolOutput && !isCannedNoUsableAnswerEnvelope(effectiveData.protocolOutput) && effectiveData.standardOutput && (
          <CollapsibleSection
            title="Comparative Analysis"
            icon={<ArrowLeftRight className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.7)" }} />}
            testId="section-comparison"
          >
            <DiffPanel
              baseline={effectiveData.standardOutput}
              protocol={parseDepthPreview(effectiveData.protocolOutput).cleanOutput}
              sessionId={effectiveData.sessionId}
              isPublic={true}
              provider={effectiveData.provider}
              byokBaseline={effectiveData.byokBaseline ?? undefined}
              baselineSourceType={effectiveData.baselineSourceType ?? null}
            />
          </CollapsibleSection>
        )}

        {effectiveData.protocolOutput && (() => {
          const { depthBullets } = parseDepthPreview(effectiveData.protocolOutput!);
          return depthBullets.length > 0 ? (
            <DepthPreviewPanel bullets={depthBullets} userInput={effectiveData.userInput} sessionId={effectiveData.sessionId} />
          ) : null;
        })()}

        {/* Task #972: Plain-English explanation, only rendered when an admin
            explicitly published the latest stored explanation. */}
        {effectiveData.publicExplanation?.body && (
          <div
            className="rounded-xl overflow-hidden mb-6"
            style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.12)" }}
            data-testid="panel-public-explanation"
          >
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.10)" }}>
              <span className="text-xs font-mono uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.85)" }}>
                Plain-English Explanation
              </span>
              {effectiveData.publicExplanation.generatedAt && (
                <span className="text-[10px] font-mono ml-auto" style={{ color: "rgba(255,255,255,0.35)" }}>
                  Generated {new Date(effectiveData.publicExplanation.generatedAt).toLocaleString()}
                </span>
              )}
            </div>
            <div
              className="p-4 text-sm leading-relaxed whitespace-pre-wrap"
              data-testid="text-public-explanation"
              style={{ color: "rgba(255,255,255,0.78)" }}
            >
              {effectiveData.publicExplanation.body}
            </div>
          </div>
        )}

        {!isWithheld && !isCanonicalParseFailure && !canonicalShell && effectiveData.standardOutput && !(effectiveData.status === "hardlocked" && !effectiveData.protocolOutput) && (
          <div
            className="rounded-xl overflow-hidden mb-6"
            style={{ background: "rgba(255,255,255,0.015)", border: "1px solid rgba(255,255,255,0.06)" }}
            role="region"
            aria-label="Unvalidated model output — comparison only."
          >
            <div className="px-4 py-2.5 flex flex-col gap-0.5" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white/35">Standard AI Response</span>
                <span className="text-[11px] text-white/20 border border-white/8 px-1.5 py-0.5 rounded">Baseline</span>
              </div>
              <span className="text-[10px] font-mono text-white/20">Reference output from a standard AI. Shown for comparison against the full RESONANCE result.</span>
            </div>
            <div className="p-4 space-y-3">
              {shouldShowBaselineWarning(effectiveData.baselineSourceType) && (
                <BaselineUnvalidatedWarning sourceType={effectiveData.baselineSourceType} />
              )}
              <PlainAIOutput text={effectiveData.standardOutput} testId="text-baseline-output" />
            </div>
          </div>
        )}

        {/* Task #1193 — hardlocked-no-protocol fallback contract.
            The previous layout rendered an "AI Response — Unverified"
            card containing the raw `standardOutput` body BEFORE the
            "could not be verified" notice. Even with the warning gate
            present that ordering still made baseline the primary thing
            the viewer read on a public surface — exactly the failure
            mode this task fixes. The canonical rejection notice is now
            the primary surface; the raw baseline is folded behind a
            collapsible "comparison only" details element so it never
            reads as the approved answer. */}
        {effectiveData.status === "hardlocked" && !effectiveData.protocolOutput && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(239,68,68,0.03)", border: "1px solid rgba(239,68,68,0.10)" }}>
            <button
              onClick={() => setHardlockNoticeOpen(!hardlockNoticeOpen)}
              className="w-full flex items-center gap-2.5 px-4 py-3 text-left hover:opacity-80 transition-opacity"
              data-testid="button-hardlock-notice-toggle"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(239,68,68,0.45)" }} />
              <span className="text-sm font-semibold flex-1" style={{ color: "rgba(239,68,68,0.50)" }}>
                This content could not be verified
              </span>
              {hardlockNoticeOpen
                ? <ChevronDown className="w-3.5 h-3.5" style={{ color: "rgba(239,68,68,0.3)" }} />
                : <ChevronRight className="w-3.5 h-3.5" style={{ color: "rgba(239,68,68,0.3)" }} />}
            </button>
            {hardlockNoticeOpen && (
              <div className="px-4 pb-3 space-y-2 border-t" style={{ borderColor: "rgba(239,68,68,0.06)" }}>
                <p className="text-sm text-white/40 leading-relaxed pt-2">
                  The analysis engine could not fully verify this content. No validated answer is available.
                </p>
              </div>
            )}
            {effectiveData.standardOutput && (
              <details
                className="border-t"
                style={{ borderColor: "rgba(239,68,68,0.06)" }}
                data-testid="details-hardlocked-baseline-comparison"
              >
                <summary className="cursor-pointer px-4 py-2.5 text-xs font-mono text-white/35 hover:text-white/55">
                  Show raw baseline (unvalidated comparison)
                </summary>
                <div
                  className="px-4 pb-4 pt-2 space-y-3"
                  role="region"
                  aria-label="Unvalidated model output — comparison only."
                >
                  <BaselineUnvalidatedWarning
                    sourceType={effectiveData.baselineSourceType}
                    variant="compact"
                  />
                  <PlainAIOutput
                    text={effectiveData.standardOutput}
                    testId="text-standard-output-fallback"
                  />
                </div>
              </details>
            )}
          </div>
        )}

        {/* Task #685: Clarification notice — shown for all completed/hardlocked sessions */}
        {effectiveData.clarificationRecord && (
          <ClarificationNoticePanel record={effectiveData.clarificationRecord} sessionCreatedAt={effectiveData.createdAt} />
        )}

        {!isWithheld && !isCanonicalParseFailure && !canonicalShell && (() => {
          const isAdminView = data?.isAdmin === true && !viewingAsUser;
          const isProofOpen = proofSectionOpen ?? isAdminView;
          return (
            <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }} data-testid="section-proof-verify">
              <button
                onClick={() => setProofSectionOpen(v => !(v ?? isAdminView))}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:opacity-80 transition-opacity"
                style={{ borderBottom: isProofOpen ? "1px solid rgba(0,229,255,0.06)" : "none", background: "rgba(0,229,255,0.02)" }}
                data-testid="button-toggle-proof-section"
              >
                <div className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.5)" }} />
                  <span className="font-mono text-[11px]" style={{ color: "rgba(0,229,255,0.72)" }}>Verify this analysis</span>
                </div>
                {isProofOpen
                  ? <ChevronDown className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.3)" }} />
                  : <ChevronRight className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.3)" }} />}
              </button>
              {isProofOpen && (
                <div className="p-4" data-testid="proof-section-content">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>
                      Confirms internal data integrity by re-checking stored hashes. This is not a third-party validation.
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0 ml-3">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleVerifySession}
                        disabled={verifyState === "loading"}
                        className="gap-1.5 text-xs"
                        style={{
                          borderColor: verifyState === "valid" ? "rgba(34,197,94,0.4)" : verifyState === "invalid" ? "rgba(239,68,68,0.4)" : "rgba(0,229,255,0.3)",
                          color: verifyState === "valid" ? "rgba(34,197,94,0.9)" : verifyState === "invalid" ? "rgba(239,68,68,0.9)" : "rgba(0,229,255,0.7)",
                          background: verifyState === "valid" ? "rgba(34,197,94,0.08)" : verifyState === "invalid" ? "rgba(239,68,68,0.08)" : "transparent",
                        }}
                        data-testid="button-verify-session"
                      >
                        {verifyState === "loading" ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                        {verifyState === "idle" ? "Verify" : verifyState === "loading" ? "Verifying..." : verifyState === "valid" ? "Verified" : "Failed"}
                      </Button>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="w-3 h-3 cursor-help" style={{ color: "rgba(0,229,255,0.4)" }} data-testid="tooltip-verify-session-info" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-[220px] text-[11px]">
                          Confirms internal data integrity by re-checking stored hashes. This is not a third-party validation.
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                  {verifyDetails && (
                    <div className="mb-3 text-xs font-mono px-3 py-2 rounded" style={{
                      background: verifyState === "valid" ? "rgba(34,197,94,0.05)" : "rgba(239,68,68,0.05)",
                      border: `1px solid ${verifyState === "valid" ? "rgba(34,197,94,0.15)" : "rgba(239,68,68,0.15)"}`,
                      color: verifyState === "valid" ? "rgba(34,197,94,0.8)" : "rgba(239,68,68,0.8)",
                    }} data-testid="text-verify-result">
                      {verifyDetails}
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {[
                      { label: "RUN ID", value: effectiveData.proof?.runId },
                      { label: "EXECUTION", value: pageRunStateLabel },
                      { label: "TIMESTAMP", value: new Date(effectiveData.createdAt).toLocaleDateString() },
                      ...(effectiveData.proof?.inputHash ? [{ label: "INPUT HASH", value: effectiveData.proof.inputHash.slice(0, 16) + "..." }] : []),
                      ...(effectiveData.proof?.executionHash ? [{ label: "VERIFICATION ID", value: effectiveData.proof.executionHash.slice(0, 16) + "..." }] : []),
                      { label: "PROTOCOL VER", value: effectiveData.proof?.protocolVersion || "1.1" },
                      { label: "PROOF VER", value: effectiveData.proof?.hashChain?.proofVersion ? `v${effectiveData.proof.hashChain.proofVersion}` : "v1" },
                    ].map(({ label, value }) => (
                      <div key={label} className="space-y-0.5">
                        <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.3)" }}>{label}</div>
                        <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.6)" }} data-testid={`text-proof-${label.toLowerCase().replace(/\s/g, "-")}`}>
                          {value || "Pending"}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Web evidence panel — visible only for grounded_certified sessions */}
        {v2PublicationState === "grounded_certified" && (() => {
          const webEvidence = (effectiveData as unknown as Record<string, unknown>).webEvidence as Array<{ url: string; title: string; snippet: string; retrievedAt: string }> | null | undefined;
          if (!webEvidence || webEvidence.length === 0) return null;
          const groundedAt = (effectiveData as unknown as Record<string, unknown>).groundedAt as string | null | undefined;
          /** Allow only http/https URLs; anything else (javascript:, data:, etc.) is replaced with "#". */
          const sanitizeEvidenceUrl = (url: string): string => {
            try {
              const parsed = new URL(url);
              return parsed.protocol === "http:" || parsed.protocol === "https:" ? url : "#";
            } catch {
              return "#";
            }
          };
          const groundedAtLabel = groundedAt
            ? new Date(groundedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
            : null;
          return (
            <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(34,197,94,0.04)", border: "1px solid rgba(34,197,94,0.18)" }}>
              <button
                onClick={() => setEvidenceOpen(!evidenceOpen)}
                className="w-full flex items-center gap-2.5 px-4 py-3 text-left hover:opacity-80 transition-opacity"
                data-testid="button-evidence-toggle"
              >
                <Globe className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.7)" }} />
                <span className="text-sm font-semibold flex-1" style={{ color: "rgba(74,222,128,0.85)" }}>
                  Web Evidence Sources <span style={{ fontWeight: 400, opacity: 0.7 }}>({webEvidence.length})</span>
                  {groundedAtLabel && (
                    <span
                      className="ml-2 text-[11px] font-normal"
                      style={{ color: "rgba(74,222,128,0.55)" }}
                      data-testid="text-grounded-at"
                    >
                      · Grounded as of {groundedAtLabel}
                    </span>
                  )}
                </span>
                {evidenceOpen
                  ? <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.4)" }} />
                  : <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.4)" }} />}
              </button>
              {evidenceOpen && (
                <div className="border-t px-4 py-3 space-y-3" style={{ borderColor: "rgba(34,197,94,0.12)" }}>
                  {webEvidence.map((item, idx) => (
                    <div key={idx} className="p-3 rounded-lg" style={{ background: "rgba(34,197,94,0.06)", border: "1px solid rgba(34,197,94,0.12)" }}>
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <a
                          href={sanitizeEvidenceUrl(item.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold hover:underline truncate flex-1"
                          style={{ color: "rgba(74,222,128,0.9)" }}
                          data-testid={`link-evidence-source-${idx}`}
                        >
                          {item.title || item.url}
                        </a>
                        <ExternalLink className="w-3 h-3 shrink-0" style={{ color: "rgba(74,222,128,0.4)" }} />
                      </div>
                      {item.snippet && (
                        <p className="text-xs leading-relaxed line-clamp-3" style={{ color: "rgba(255,255,255,0.5)" }}>
                          {item.snippet}
                        </p>
                      )}
                      <div className="mt-1.5 text-[10px] font-mono" style={{ color: "rgba(74,222,128,0.4)" }}>
                        Retrieved {item.retrievedAt ? new Date(item.retrievedAt).toLocaleString() : "unknown"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {!isWithheld && !isCanonicalParseFailure && !canonicalShell && effectiveData.phaseTimeline && effectiveData.phaseTimeline.length > 0 && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}>
            <button
              onClick={() => setDetailsOpen(!detailsOpen)}
              className="w-full flex items-center gap-2.5 px-4 py-3 text-left hover:opacity-80 transition-opacity"
              data-testid="button-details-toggle"
            >
              <Clock className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.5)" }} />
              <span className="text-sm font-semibold flex-1" style={{ color: "rgba(0,229,255,0.6)" }}>Run Timeline</span>
              {detailsOpen
                ? <ChevronDown className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.3)" }} />
                : <ChevronRight className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.3)" }} />}
            </button>
            {detailsOpen && (
              <div className="border-t p-4" style={{ borderColor: "rgba(0,229,255,0.06)" }}>
                {data.isAdmin ? (
                  <PhaseTimelineStrip phaseTimeline={effectiveData.phaseTimeline} />
                ) : (
                  <p className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.40)" }} data-testid="text-timeline-summary">
                    {effectiveData.phaseTimeline.filter(p => p.state === "complete").length} verification steps completed
                    {effectiveData.runDurationMs != null
                      ? ` · ${Math.round(effectiveData.runDurationMs / 1000)}s`
                      : effectiveData.serverStartedAt != null && effectiveData.serverCompletedAt != null
                        ? ` · ${Math.round((effectiveData.serverCompletedAt - effectiveData.serverStartedAt) / 1000)}s`
                        : ""}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        <MemoryInsightsSection sessionId={effectiveData.sessionId} />

        <OutcomeFeedbackPrompt sessionId={effectiveData.sessionId} />

        <p className="text-[11px] text-center italic leading-relaxed px-4 pt-4" style={{ color: "rgba(255,255,255,0.35)" }} data-testid="text-ai-disclaimer">
          This system is built for high-confidence decisions. As with all AI systems, rare imperfections are possible, but checks are in place to surface them before you act.
        </p>

        {data.isAdmin && !viewingAsUser && (
          <div className="mt-6 pt-6" style={{ borderTop: "1px solid rgba(0,229,255,0.10)" }}>
            {!adminReportUnlocked ? (
              <div className="flex justify-center" data-testid="admin-report-gate-section">
                <button
                  onClick={() => setAdminGateOpen(true)}
                  className="flex items-center gap-2.5 px-5 py-3 rounded-xl font-mono text-sm font-bold transition-all hover:opacity-80"
                  style={{
                    background: "rgba(0,229,255,0.08)",
                    border: "1px solid rgba(0,229,255,0.28)",
                    color: "rgba(0,229,255,0.85)",
                  }}
                  data-testid="button-view-full-report"
                >
                  <ShieldCheck className="w-4 h-4" />
                  View Full Report
                </button>
              </div>
            ) : adminDataLoading ? (
              <div className="flex items-center justify-center py-6 gap-2" style={{ color: "rgba(0,229,255,0.5)" }}>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span className="text-xs font-mono">Loading admin report...</span>
              </div>
            ) : (
              <AdminReportPanel
                data={adminData ?? data}
                onViewAsUser={() => setViewingAsUser(true)}
                viewingAsUser={viewingAsUser}
              />
            )}
          </div>
        )}

        <div className="text-center pt-6 pb-4 space-y-3" style={{ borderTop: "1px solid rgba(0,229,255,0.06)" }}>
          <a href="/" className="inline-flex items-center gap-2 text-sm px-4 py-2 rounded-lg transition-colors"
            style={{ color: "rgba(0,229,255,0.5)", border: "1px solid rgba(0,229,255,0.15)" }}
            data-testid="link-return-home">
            <ExternalLink className="w-3 h-3" /> Try RESONANCE
          </a>
          <div>
            <button
              data-testid="button-request-access-session"
              onClick={() => setRequestAccessOpen(true)}
              className="text-sm transition-colors hover:underline"
              style={{ color: "rgba(0,229,255,0.45)" }}
            >
              Don't have a code? Request Access
            </button>
          </div>
        </div>
      </div>
      <SessionRequestAccessDialog open={requestAccessOpen} onOpenChange={setRequestAccessOpen} />
      <AdminPasswordGate
        open={adminGateOpen}
        onOpenChange={setAdminGateOpen}
        onVerified={() => setAdminReportUnlocked(true)}
      />
      <PatentNoticeFooter />
    </div>
  );
}
