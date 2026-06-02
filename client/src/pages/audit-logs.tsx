import type { AuditLogDetails } from "@shared/schema";
import { DiffPanel } from "@/components/diff-panel";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { SessionTimestamps, PhaseTimestamps } from "@/components/session-timestamps";
import { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { useLogs } from "@/hooks/use-logs";
import { useSessions, usePhaseExecutions } from "@/hooks/use-sessions";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Loader2, Search, Shield, ChevronDown, ChevronRight, Lock,
  Check, RefreshCw, X, Activity, ArrowLeft, AlertTriangle,
  Cpu, Zap, Terminal, FileText, Layers, Package, Hash, Scale,
  Type, Eye, Bot, DollarSign, Droplets, ShieldCheck, UserCheck,
  Download, Clock, Globe, BookOpen
} from "lucide-react";
import { format } from "date-fns";
import { Link, useSearch, useLocation } from "wouter";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";

// ─── Constants ───────────────────────────────────────────────────────────────

const PHASE_NAMES: Record<string, string> = {
  phase_1: "Raw Input Cataloguing",
  phase_2: "Signal Decomposition",
  phase_3: "Sentiment Vector Mapping",
  phase_4: "Compliance Risk Tiering",
  phase_5: "Recursive Validation Layer",
  phase_6: "Priority Hierarchy Construction",
  phase_7: "Output Construction",
  phase_8: "Platform Risk Mitigation",
  phase_9: "Tag Reporting",
  phase_9b: "Evidence Credibility",
  phase_10: "Affiliate Prompts",
  phase_11: "Bundle Construction",
  phase_12: "Marketing Voice",
  phase_13: "Placeholder Handling",
  phase_14: "SEO Construction",
  phase_15: "Suppression Risk",
  phase_15b: "Behavioral Signal Synthesis",
  phase_16: "Use-Case Variants",
  phase_17: "Constraint Boundary Protection",
  phase_18: "Cross-Platform Mapping",
  phase_19: "Integrity Pre-Compilation",
  phase_20: "Final Integrity Audit",
  phase_21: "Decision Binding",
  phase_22: "Reasoning Boundary Localization",
  phase_23: "Persistent Signal Extraction",
  phase_24: "Final Output Delivery",
  psych_1: "Deep: Raw Input Cataloguing",
  psych_2: "Deep: Signal Decomposition",
  psych_3: "Deep: Sentiment Vector Mapping",
  psych_4: "Deep: Causal Chain Reconstruction",
  psych_5: "Deep: Priority Hierarchy Construction",
  psych_6: "Deep: Pattern Alignment Mapping",
  psych_7: "Deep: Actionability Assessment",
  psych_8: "Deep: Causal Sequence Analysis",
  psych_9: "Deep: Compatibility Mapping",
  psych_10: "Deep: Integration & Synthesis",
};

// ─── Session classification ──────────────────────────────────────────────────

function classifySession(s: { routeProfile?: string | null; clientIp?: string | null }) {
  if (s.routeProfile === "test_mode") return "admin_test";
  if (
    s.clientIp === "127.0.0.1" ||
    s.clientIp?.startsWith("10.") ||
    s.clientIp?.startsWith("192.168.")
  ) return "internal";
  return "user";
}

// ─── Phase grid ──────────────────────────────────────────────────────────────

function phaseGridColor(status: string | undefined, sessionDone: boolean, inRoute: boolean) {
  if (!inRoute) return "bg-transparent border-white/5 opacity-20";
  if (sessionDone && (status === "retrying" || status === "executing"))
    return "bg-red-500/70 border-red-500/50";
  switch (status) {
    case "passed":     return "bg-green-500/70 border-green-500/50";
    case "hardlocked":
    case "failed":     return "bg-red-500/70 border-red-500/50";
    case "executing":
    case "retrying":   return "bg-yellow-500/70 border-yellow-500/50";
    default:           return "bg-white/5 border-white/10";
  }
}

function formatPhaseLabel(phaseId: string): string {
  if (phaseId.startsWith("psych_")) {
    return `P${phaseId.replace("psych_", "").padStart(2, "0")}`;
  }
  const suffix = phaseId.replace("phase_", "");
  return `PH-${suffix.padStart(2, "0")}`;
}

const ALL_PHASE_ORDER = [
  "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6","phase_7",
  "phase_8","phase_9","phase_9b","phase_10","phase_11","phase_12","phase_13","phase_14",
  "phase_15","phase_15b","phase_16","phase_17","phase_18","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
  "psych_1","psych_2","psych_3","psych_4","psych_5",
  "psych_6","psych_7","psych_8","psych_9","psych_10",
];

function phaseOrderIndex(phaseId: string): number {
  const idx = ALL_PHASE_ORDER.indexOf(phaseId);
  return idx >= 0 ? idx : 999;
}

function getPhaseDisplayName(phaseId: string, phaseRoute?: string[] | null): string {
  const isLegacySession = phaseRoute && !phaseRoute.includes("phase_24");
  if (isLegacySession && phaseId === "phase_21") {
    return "Final Output Delivery";
  }
  return PHASE_NAMES[phaseId] ?? phaseId;
}

function PhaseGrid({
  sessionId,
  sessionDone,
  phaseRoute,
}: {
  sessionId: number;
  sessionDone: boolean;
  phaseRoute?: string[] | null;
}) {
  const { data: executions, isLoading } = usePhaseExecutions(sessionId);
  const ALL_GRID_PHASE_IDS = [
    "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6","phase_7",
    "phase_8","phase_9","phase_9b","phase_10","phase_11","phase_12","phase_13","phase_14",
    "phase_15","phase_15b","phase_16","phase_17","phase_18","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
    "psych_1","psych_2","psych_3","psych_4","psych_5",
    "psych_6","psych_7","psych_8","psych_9","psych_10",
  ];
  const getExec = (phaseId: string) => executions?.find(pe => pe.phaseId === phaseId);

  const routeSet = phaseRoute ? new Set(phaseRoute) : null;
  const gridPhases = phaseRoute ?? ALL_GRID_PHASE_IDS;
  const routeCount = gridPhases.length;

  const completedInRoute = executions
    ? executions.filter(pe => pe.status === "passed" && (!routeSet || routeSet.has(pe.phaseId))).length
    : 0;
  const pct = routeCount > 0 ? Math.round((completedInRoute / routeCount) * 100) : 0;
  const pctColor = pct === 100 ? "bg-green-500" : pct >= 50 ? "bg-yellow-500" : "bg-red-500";

  const gridCols = Math.min(routeCount, 18);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-primary/60" />
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Phase Execution Map</span>
          {isLoading && <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-muted-foreground/50">
            {completedInRoute}/{routeCount} phases
          </span>
          <span className={`text-xs font-mono font-bold ${pct === 100 ? "text-green-400" : pct >= 50 ? "text-yellow-400" : "text-red-400"}`}>
            {pct}%
          </span>
        </div>
      </div>
      {/* Completion bar */}
      <div className="h-1 w-full bg-white/5 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${pctColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}>
        {gridPhases.map((phaseId, i) => {
          const inRoute = !routeSet || routeSet.has(phaseId);
          const exec = getExec(phaseId);
          const displayStatus = sessionDone && (exec?.status === "retrying" || exec?.status === "executing")
            ? "failed" : exec?.status;
          const phaseName = getPhaseDisplayName(phaseId, phaseRoute);
          const displayLabel = phaseId.startsWith("psych_") ? `P${phaseId.replace("psych_", "")}` : phaseId.replace("phase_", "");
          const tooltip = inRoute
            ? `${displayLabel}: ${phaseName}${exec ? ` - ${displayStatus}${exec.retries > 0 ? ` (${exec.retries}r)` : ""}` : " - pending"}`
            : `${displayLabel}: ${phaseName} - not used in this route`;
          const isPassedWithRetries = inRoute && displayStatus === "passed" && !!exec && exec.retries > 0;
          return (
            <div
              key={i}
              title={tooltip}
              className={`h-6 rounded-sm border transition-colors cursor-default relative ${isPassedWithRetries ? "border-green-500/50" : phaseGridColor(displayStatus, sessionDone, inRoute)}`}
              style={isPassedWithRetries ? { background: "linear-gradient(135deg, hsl(142 71% 45% / 0.7) 50%, hsl(48 96% 53% / 0.7) 50%)" } : undefined}
            >
              {isPassedWithRetries && (
                <span className="absolute inset-0 flex items-center justify-center text-xs font-mono font-bold text-white drop-shadow-sm">
                  {exec.retries}
                </span>
              )}
              {!inRoute && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-full h-px bg-white/15 rotate-0" />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 text-xs font-mono text-muted-foreground/50">
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-green-500/70 inline-block" />passed</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm inline-block" style={{ background: "linear-gradient(135deg, hsl(142 71% 45% / 0.7) 50%, hsl(48 96% 53% / 0.7) 50%)" }} />passed w/ retries</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-red-500/70 inline-block" />failed / blocked</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-yellow-500/70 inline-block" />retrying (live)</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-white/5 border border-white/10 inline-block" />pending</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm border border-white/5 opacity-30 inline-block" />not in route</span>
      </div>
    </div>
  );
}

// ─── Types ───────────────────────────────────────────────────────────────────

type AuditLog = {
  id: number;
  sessionId: number;
  action: string;
  prompt?: string | null;
  output?: string | null;
  details?: AuditLogDetails | null;
  createdAt: string;
};

type PhaseGroup = {
  phaseId: string;
  phaseNum: number;
  phaseName: string;
  retries: { attempt: number; corrections: string[] }[];
  backoffDelays: { attempt: number; delayMs: number; path: string }[];
  outcome: "passed" | "hardlocked" | "accepted" | "pending" | "failed";
  hardlockReason?: string;
  validatorRules?: { ruleId: string; ruleName: string; passed: boolean; message?: string; evidence?: string }[];
  promptTokens?: number;
  completionTokens?: number;
  retryCount: number;
  rawLogs: AuditLog[];
  modelCalls: { modelName?: string; prompt?: string; response?: string; action: string; timestamp: string; attempt?: number }[];
};

function buildPhaseGroups(logs: AuditLog[], phaseRoute?: string[] | null): PhaseGroup[] {
  const phaseMap = new Map<string, PhaseGroup>();

  for (const log of logs) {
    const d = log.details;
    const phaseId = d?.phaseId as string | undefined;
    if (!phaseId) continue;
    const phaseNum = phaseOrderIndex(phaseId) + 1;

    if (!phaseMap.has(phaseId)) {
      phaseMap.set(phaseId, {
        phaseId,
        phaseNum,
        phaseName: getPhaseDisplayName(phaseId, phaseRoute),
        retries: [],
        backoffDelays: [],
        outcome: "pending",
        retryCount: 0,
        rawLogs: [],
        modelCalls: [],
      });
    }
    const group = phaseMap.get(phaseId)!;
    group.rawLogs.push(log);

    if (log.action === "phase_retry_backoff_delay") {
      group.backoffDelays.push({
        attempt: (d?.attempt as number | undefined) ?? 0,
        delayMs: (d?.delayMs as number | undefined) ?? 0,
        path: (d?.path as string | undefined) ?? "unknown",
      });
    }

    if (log.action === "retry_triggered") {
      group.retries.push({
        attempt: d?.attemptNumber ?? group.retries.length + 1,
        corrections: Array.isArray(d?.corrections) ? d.corrections : [],
      });
      group.retryCount = group.retries.length;
    }

    if (log.action === "phase_passed" || log.action === "hardlock_triggered" || log.action === "phase_failed") {
      if (log.prompt || log.output) {
        group.modelCalls.push({
          modelName: d?.model as string | undefined,
          prompt: log.prompt ?? undefined,
          response: log.output ?? undefined,
          action: log.action,
          timestamp: log.createdAt,
          attempt: d?.retries ?? group.retries.length,
        });
      }
    }

    if (log.action === "phase_passed") {
      const hardlockReason = d?.hardlockReason as string | undefined;
      group.outcome = hardlockReason?.includes("exhausted") ? "accepted" : "passed";
      group.validatorRules = d?.validatorResults?.rules as PhaseGroup["validatorRules"];
      group.promptTokens = d?.promptTokens;
      group.completionTokens = d?.completionTokens;
      group.retryCount = d?.retries ?? group.retries.length;
    }

    if (log.action === "hardlock_triggered") {
      group.outcome = "hardlocked";
      group.hardlockReason = d?.hardlockReason || d?.reason || undefined;
      group.validatorRules = d?.validatorResults?.rules as PhaseGroup["validatorRules"];
      group.promptTokens = d?.promptTokens;
      group.completionTokens = d?.completionTokens;
    }

    if (log.action === "phase_failed") {
      group.outcome = "failed";
      group.validatorRules = d?.validatorResults?.rules as PhaseGroup["validatorRules"];
      group.promptTokens = d?.promptTokens;
      group.completionTokens = d?.completionTokens;
    }
  }

  const groups = Array.from(phaseMap.values()).sort((a, b) => a.phaseNum - b.phaseNum);
  for (const g of groups) {
    g.modelCalls.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  }
  return groups;
}

// ─── Expandable Text Block ───────────────────────────────────────────────────

function ExpandableTextBlock({ label, text, color = "muted", testId }: { label: string; text: string; color?: "muted" | "green" | "blue" | "purple"; testId?: string }) {
  const [expanded, setExpanded] = useState(false);
  const colorMap = {
    muted: { bg: "bg-black/20", border: "border-white/5", text: "text-foreground/60", label: "text-muted-foreground/50" },
    green: { bg: "bg-green-950/10", border: "border-green-900/15", text: "text-green-300/70", label: "text-green-400/60" },
    blue: { bg: "bg-blue-950/10", border: "border-blue-900/15", text: "text-blue-300/70", label: "text-blue-400/60" },
    purple: { bg: "bg-purple-950/10", border: "border-purple-900/15", text: "text-purple-300/70", label: "text-purple-400/60" },
  }[color];
  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <CollapsibleTrigger className="flex items-center gap-2 w-full text-left group" data-testid={testId}>
        {expanded ? <ChevronDown className="w-2.5 h-2.5 text-muted-foreground/40" /> : <ChevronRight className="w-2.5 h-2.5 text-muted-foreground/40" />}
        <span className={`text-xs font-mono uppercase tracking-widest ${colorMap.label}`}>{label}</span>
        <span className="text-xs font-mono text-muted-foreground/25">{text.length.toLocaleString()} chars</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <pre className={`mt-1.5 text-xs font-mono whitespace-pre-wrap rounded p-3 border max-h-64 overflow-auto leading-relaxed ${colorMap.bg} ${colorMap.border} ${colorMap.text}`} data-testid={testId ? `${testId}-content` : undefined}>
          {text}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── Phase Accordion Item ────────────────────────────────────────────────────

function PhaseItem({ group }: { group: PhaseGroup }) {
  const [open, setOpen] = useState(false);
  const isProblematic = group.outcome !== "passed" || group.retryCount > 0;

  const outcomeColor = {
    passed: open ? "bg-green-950/30 border-green-800/30" : "border-green-900/20",
    accepted: open ? "bg-yellow-950/20 border-yellow-800/30" : "border-yellow-900/20",
    hardlocked: open ? "bg-red-950/30 border-red-800/40" : "border-red-900/30",
    failed: open ? "bg-red-950/20 border-red-800/30" : "border-red-900/20",
    pending: "border-white/5",
  }[group.outcome];

  const outcomeIcon = {
    passed: <Check className="w-3.5 h-3.5 text-green-500 shrink-0" />,
    accepted: <AlertTriangle className="w-3.5 h-3.5 text-yellow-500 shrink-0" />,
    hardlocked: <Lock className="w-3.5 h-3.5 text-red-400 shrink-0" />,
    failed: <X className="w-3.5 h-3.5 text-red-400/70 shrink-0" />,
    pending: <div className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0" />,
  }[group.outcome];

  const outcomeBadge = {
    passed: <span className="text-xs font-mono text-green-400/80 uppercase tracking-widest">passed</span>,
    accepted: <span className="text-xs font-mono text-yellow-400/80 uppercase tracking-widest">accepted*</span>,
    hardlocked: <span className="text-xs font-mono text-red-400 uppercase tracking-widest">blocked</span>,
    failed: <span className="text-xs font-mono text-red-400/60 uppercase tracking-widest">failed</span>,
    pending: <span className="text-xs font-mono text-muted-foreground/40 uppercase tracking-widest">pending</span>,
  }[group.outcome];

  const failedRules = group.validatorRules?.filter(r => !r.passed) ?? [];

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        data-testid={`phase-item-${group.phaseId}`}
        className={`w-full text-left px-4 py-2.5 border-b transition-colors hover:bg-black/20 ${outcomeColor} ${isProblematic || group.outcome === "failed" ? "border-l-2" : ""} ${
          group.outcome === "hardlocked" ? "border-l-red-600/60" :
          group.outcome === "failed" ? "border-l-red-600/40" :
          group.outcome === "accepted" ? "border-l-yellow-600/60" :
          group.retryCount > 0 ? "border-l-blue-600/30" : ""
        }`}
      >
        <div className="flex items-center gap-3">
          {open ? <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" /> : <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />}
          <span className="text-xs font-mono text-muted-foreground/50 w-12 shrink-0">
            PH-{String(group.phaseNum).padStart(2, "0")}
          </span>
          {outcomeIcon}
          <span className="text-xs font-medium text-foreground/80 flex-1 truncate">{group.phaseName}</span>
          <div className="flex items-center gap-3 shrink-0">
            {group.backoffDelays.length > 0 && (
              <span className="flex items-center gap-1 text-xs font-mono text-orange-400/60" title={`${group.backoffDelays.length} backoff event${group.backoffDelays.length > 1 ? "s" : ""}`}>
                <Clock className="w-2.5 h-2.5" />{group.backoffDelays.length}b
              </span>
            )}
            {group.retryCount > 0 && (
              <span className="flex items-center gap-1 text-xs font-mono text-yellow-400/70">
                <RefreshCw className="w-2.5 h-2.5" />{group.retryCount}r
              </span>
            )}
            {group.rawLogs.length > 0 && (
              <PhaseTimestamps logs={group.rawLogs} />
            )}
            {(group.promptTokens || group.completionTokens) && (
              <span className="text-xs font-mono text-muted-foreground/40">
                {((group.promptTokens ?? 0) + (group.completionTokens ?? 0)).toLocaleString()}t
              </span>
            )}
            {outcomeBadge}
          </div>
        </div>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="bg-black/30 border-b border-border/20 px-8 py-3 space-y-3">
          {group.modelCalls.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-mono text-muted-foreground/40 uppercase tracking-widest">
                Model Calls ({group.modelCalls.length})
              </p>
              {group.modelCalls.map((call, idx) => {
                const actionLabel = call.action === "phase_passed" ? "passed" : call.action === "hardlock_triggered" ? "blocked" : call.action === "phase_failed" ? "failed" : call.action === "knowledge_gap_detected" ? "info gap" : call.action === "security_violation" ? "security issue" : call.action.replace(/_/g, " ");
                const actionColor = call.action === "phase_passed" ? "text-green-400/60" : "text-red-400/60";
                return (
                  <div key={idx} className="bg-black/20 border border-white/5 rounded p-2.5 space-y-2" data-testid={`model-call-${group.phaseId}-${idx}`}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Bot className="w-3 h-3 text-purple-400/60" />
                      <span className="text-xs font-mono text-purple-400/60">{call.modelName || "unknown model"}</span>
                      <span className={`text-xs font-mono uppercase ${actionColor}`}>{actionLabel}</span>
                      {group.modelCalls.length > 1 && (
                        <span className="text-xs font-mono text-muted-foreground/25">call {idx + 1}/{group.modelCalls.length}</span>
                      )}
                    </div>
                    {call.prompt && (
                      <ExpandableTextBlock label="Prompt Sent" text={call.prompt} color="blue" testId={`toggle-prompt-${group.phaseId}-${idx}`} />
                    )}
                    {call.response && (
                      <ExpandableTextBlock label="Model Response" text={call.response} color="green" testId={`toggle-response-${group.phaseId}-${idx}`} />
                    )}
                  </div>
                );
              })}
            </div>
          ) : group.outcome !== "pending" ? (
            <p className="text-xs font-mono text-muted-foreground/30 italic">No prompt/response data recorded for this phase.</p>
          ) : null}
          {group.hardlockReason && (
            <div className="p-2.5 bg-red-950/20 border border-red-800/30 rounded">
              <p className="text-xs font-mono text-red-400/70 uppercase mb-1">Block Reason</p>
              <p className="text-xs text-red-300/80">{group.hardlockReason}</p>
            </div>
          )}
          {group.outcome === "accepted" && (
            <div className="p-2.5 bg-yellow-950/20 border border-yellow-800/30 rounded">
              <p className="text-xs font-mono text-yellow-400/70 uppercase mb-1">Retry Limit Exhausted: Best Available Accepted</p>
              <p className="text-xs text-yellow-300/70">This phase never passed full validation. Output was accepted after exhausting retry attempts.</p>
            </div>
          )}
          {group.retries.length > 0 && (
            <div>
              <p className="text-xs font-mono text-muted-foreground/50 uppercase mb-2">Retry History</p>
              <div className="space-y-1.5">
                {group.retries.map((r) => {
                  const backoff = group.backoffDelays.find(b => b.attempt === r.attempt - 1);
                  return (
                    <div key={r.attempt} className="bg-black/20 border border-yellow-900/20 rounded px-3 py-2">
                      {backoff && (
                        <div className="flex items-center gap-1.5 mb-1.5 pb-1.5 border-b border-orange-900/20">
                          <Clock className="w-2.5 h-2.5 text-orange-400/60 shrink-0" />
                          <span className="text-xs font-mono text-orange-400/70">
                            Backoff: {backoff.delayMs}ms
                          </span>
                          <span className="text-xs font-mono text-muted-foreground/30">
                            ({backoff.path.replace(/_/g, " ")})
                          </span>
                        </div>
                      )}
                      <span className="text-xs font-mono text-yellow-400/60 uppercase">Attempt {r.attempt}</span>
                      {r.corrections.map((c, i) => (
                        <p key={i} className="text-xs text-foreground/60 mt-0.5">{c}</p>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {group.backoffDelays.length > 0 && (
            <div>
              <p className="text-xs font-mono text-muted-foreground/50 uppercase mb-2">Infrastructure Retry Backoffs</p>
              <div className="space-y-1" data-testid={`backoff-delays-${group.phaseId}`}>
                {group.backoffDelays.map((b, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs font-mono bg-orange-950/10 border border-orange-900/20 rounded px-3 py-1.5" data-testid={`backoff-delay-${group.phaseId}-${i}`}>
                    <Clock className="w-3 h-3 text-orange-400/60 shrink-0" />
                    <span className="text-orange-400/80">Attempt {b.attempt + 1}</span>
                    <span className="text-muted-foreground/40">→</span>
                    <span className="text-orange-300/70 font-semibold">
                      {b.delayMs}ms delay applied
                    </span>
                    <span className="text-muted-foreground/30 text-[10px] ml-1">
                      {b.path.replace(/_/g, " ")}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {failedRules.length > 0 && (
            <div>
              <p className="text-xs font-mono text-muted-foreground/50 uppercase mb-2">Validator Failures</p>
              <div className="space-y-1">
                {failedRules.map((rule) => (
                  <div key={rule.ruleId} className="flex items-start gap-2 text-xs bg-red-950/10 border border-red-900/20 rounded px-2 py-1.5">
                    <X className="w-3 h-3 text-red-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-mono text-red-400/80">{rule.ruleId}: </span>
                      <span className="text-foreground/60">{rule.message}</span>
                      {rule.evidence && <span className="text-muted-foreground/40 ml-1">({rule.evidence})</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {(group.promptTokens || group.completionTokens) && (
            <div className="flex items-center gap-4 text-xs font-mono text-muted-foreground/40">
              <span>Prompt: {(group.promptTokens ?? 0).toLocaleString()} tokens</span>
              <span>Completion: {(group.completionTokens ?? 0).toLocaleString()} tokens</span>
              <span>Total: {((group.promptTokens ?? 0) + (group.completionTokens ?? 0)).toLocaleString()} tokens</span>
            </div>
          )}
          {group.outcome === "pending" && (
            <p className="text-xs text-muted-foreground/40 italic">No outcome recorded. Phase may not have executed.</p>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── Session row (all-sessions view) ─────────────────────────────────────────

type SessionUsageData = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  estimatedWaterMl: number;
};

type SessionRowData = {
  id: number;
  status: string;
  routeProfile?: string | null;
  clientIp?: string | null;
  createdAt: string;
  updatedAt: string;
};

type AuditSortKey = "id" | "status" | "createdAt";
type AuditSessionRow = { id: number; status: string; createdAt: Date | string; routeProfile?: string | null; clientIp?: string | null };

const auditSessionComparators: Record<AuditSortKey, (a: AuditSessionRow, b: AuditSessionRow) => number> = {
  id: (a, b) => a.id - b.id,
  status: (a, b) => a.status.localeCompare(b.status),
  createdAt: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
};

function statusColor(status: string) {
  if (status === "completed") return "text-green-400";
  if (status === "hardlocked") return "text-red-400";
  if (status === "failed") return "text-red-400/60";
  if (status === "in_progress") return "text-blue-400";
  return "text-muted-foreground";
}

function formatCost(usd: number): string {
  if (usd < 0.0001) return "<$0.0001";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

function formatWater(ml: number): string {
  if (ml < 0.01) return "<0.01 mL";
  if (ml < 1) return `${ml.toFixed(2)} mL`;
  return `${Math.round(ml)} mL`;
}

function SessionRow({
  session,
  logCounts,
  usage,
  onSelect,
  onFilterIp,
}: {
  session: SessionRowData;
  logCounts: { retries: number; hardlocks: number; passed: number };
  usage?: SessionUsageData;
  onSelect: () => void;
  onFilterIp?: (ip: string) => void;
}) {
  const cls = classifySession(session);
  return (
    <button
      data-testid={`session-row-${session.id}`}
      onClick={onSelect}
      className="w-full text-left flex items-center gap-4 px-4 py-3 border-b border-border/20 hover:bg-black/20 transition-colors group"
    >
      <span className="text-xs font-mono font-bold text-foreground/70 w-20 shrink-0">
        Run #{session.id}
      </span>
      <span className={`text-xs font-mono uppercase w-20 shrink-0 ${statusColor(session.status)}`}>
        {session.status === "hardlocked" ? "blocked" : session.status === "in_progress" ? "running" : session.status === "knowledge_gap" ? "incomplete" : session.status.replace(/_/g, " ")}
      </span>
      <span className="text-xs font-mono text-muted-foreground/40 w-24 shrink-0">
        {session.routeProfile ?? "-"}
      </span>
      {session.clientIp ? (
        <span
          className="text-xs font-mono text-muted-foreground/40 w-28 shrink-0 hover:text-blue-400/70 cursor-pointer transition-colors"
          data-testid={`link-filter-ip-${session.id}`}
          onClick={(e) => { e.stopPropagation(); onFilterIp?.(session.clientIp!); }}
        >
          {session.clientIp}
        </span>
      ) : (
        <span className="text-xs font-mono text-muted-foreground/40 w-28 shrink-0">-</span>
      )}
      <span className={`text-xs font-mono px-1.5 py-0.5 rounded shrink-0 ${
        cls === "user" ? "bg-blue-950/30 text-blue-400/70" :
        cls === "admin_test" ? "bg-orange-950/30 text-orange-400/70" :
        "bg-zinc-900 text-zinc-500"
      }`}>
        {cls === "user" ? "LIVE" : cls === "admin_test" ? "ADMIN TEST" : "INTERNAL"}
      </span>
      <div className="flex-1" />
      {usage && usage.totalTokens > 0 && (
        <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground/40 shrink-0" data-testid={`usage-summary-${session.id}`}>
          <span className="text-emerald-400/50" data-testid={`cost-${session.id}`}>{formatCost(usage.estimatedCostUsd)}</span>
          <span className="text-cyan-400/40" data-testid={`water-${session.id}`}>{formatWater(usage.estimatedWaterMl)}</span>
        </div>
      )}
      <div className="flex items-center gap-3 text-xs font-mono shrink-0">
        {logCounts.hardlocks > 0 && (
          <span className="text-red-400">{logCounts.hardlocks} blocked</span>
        )}
        {logCounts.retries > 0 && (
          <span className="text-yellow-400/70">{logCounts.retries} retr{logCounts.retries > 1 ? "ies" : "y"}</span>
        )}
        <span className="text-green-400/60">{logCounts.passed} passed</span>
      </div>
      <span className="shrink-0 text-right">
        <SessionTimestamps
          startTime={session.createdAt}
          endTime={session.updatedAt}
          isRunning={session.status === "in_progress"}
          compact
        />
      </span>
      <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/30 group-hover:text-muted-foreground shrink-0 transition-colors" />
    </button>
  );
}

// ─── Raw log trace (collapsed) ────────────────────────────────────────────────

function RawTrace({ logs }: { logs: AuditLog[] }) {
  const [open, setOpen] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  const toggleRow = (id: number) => {
    setExpandedRows(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const summary = (log: AuditLog) => {
    const d = log.details;
    const phase = d?.phaseId ? `${formatPhaseLabel(d.phaseId)} ` : "";
    if (log.action === "retry_triggered") {
      const c = Array.isArray(d?.corrections) && d.corrections[0] ? d.corrections[0] : "";
      return `${phase}Attempt #${d?.attemptNumber ?? "?"}: ${c.slice(0, 90)}${c.length > 90 ? "…" : ""}`;
    }
    if (log.action === "phase_passed") {
      const t = (d?.promptTokens ?? 0) + (d?.completionTokens ?? 0);
      const r = d?.retries ?? 0;
      return `${phase}Passed${r > 0 ? ` in ${r} retr${r > 1 ? "ies" : "y"}` : ""} · ${t.toLocaleString()} tokens`;
    }
    if (log.action === "hardlock_triggered") {
      const reason = d?.hardlockReason || d?.reason || "";
      return `${phase}BLOCKED: ${reason.slice(0, 90)}${reason.length > 90 ? "…" : ""}`;
    }
    if (log.action === "phase_retry_backoff_delay") {
      const delayMs = d?.delayMs as number | undefined;
      const attempt = d?.attempt as number | undefined;
      const path = d?.path as string | undefined;
      const delayLabel = delayMs != null ? `${delayMs}ms` : "?";
      return `${phase}Backoff ${delayLabel} applied before attempt ${(attempt ?? 0) + 1}${path ? ` (${path.replace(/_/g, " ")})` : ""}`;
    }
    if (log.action === "phase_started") return `${phase}Phase started`;
    if (log.action === "security_violation") return `Security issue: ${(d?.reason || "").slice(0, 80)}`;
    if (log.action === "knowledge_gap_detected") return `${phase}Information gap: subject not found in model knowledge`;
    return log.action.replace(/_/g, " ");
  };

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="w-full flex items-center gap-3 px-4 py-3 bg-black/20 border-t border-border/30 hover:bg-black/30 transition-colors" data-testid="raw-trace-toggle">
        <Terminal className="w-3.5 h-3.5 text-muted-foreground/50" />
        <span className="text-xs font-mono text-muted-foreground/50 uppercase tracking-widest">Raw Execution Trace</span>
        <span className="text-xs font-mono text-muted-foreground/30">({logs.length} entries)</span>
        <div className="flex-1" />
        {open ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/40" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40" />}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="divide-y divide-border/20">
          {logs.map(log => {
            const isExpanded = expandedRows.has(log.id);
            const d = log.details;
            const isHardlock = log.action === "hardlock_triggered";
            const isRetry = log.action === "retry_triggered";
            const isPassed = log.action === "phase_passed";
            return (
              <Collapsible key={log.id} open={isExpanded} onOpenChange={() => toggleRow(log.id)}>
                <CollapsibleTrigger className="w-full text-left flex items-center gap-3 px-4 py-2 hover:bg-black/20 transition-colors">
                  <span className={`text-xs font-mono uppercase w-28 shrink-0 ${
                    isHardlock ? "text-red-400" :
                    isRetry ? "text-yellow-400/70" :
                    isPassed ? "text-green-400/70" : "text-muted-foreground/40"
                  }`}>{log.action.replace("_", " ")}</span>
                  <span className="text-xs font-mono text-foreground/50 flex-1 truncate">{summary(log)}</span>
                  <span className="text-xs font-mono text-muted-foreground/30 shrink-0">
                    {format(new Date(log.createdAt), "HH:mm:ss")}
                  </span>
                  {isExpanded ? <ChevronDown className="w-3 h-3 text-muted-foreground/30" /> : <ChevronRight className="w-3 h-3 text-muted-foreground/30" />}
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="bg-black/30 px-6 py-3 space-y-2 border-t border-border/10">
                    {(isRetry || isHardlock || log.action === "security_violation") && (
                      <div className="text-xs font-mono text-foreground/70 whitespace-pre-wrap">
                        {isRetry && (() => {
                          const c = Array.isArray(d?.corrections) && d.corrections[0] ? d.corrections[0] : "";
                          const phase = d?.phaseId ? `${formatPhaseLabel(d.phaseId)} ` : "";
                          return `${phase}Attempt #${d?.attemptNumber ?? "?"}: ${c}`;
                        })()}
                        {isHardlock && (() => {
                          const reason = d?.hardlockReason || d?.reason || "";
                          const phase = d?.phaseId ? `${formatPhaseLabel(d.phaseId)} ` : "";
                          return `${phase}BLOCKED: ${reason}`;
                        })()}
                        {log.action === "security_violation" && `Security issue: ${d?.reason || ""}`}
                      </div>
                    )}
                    {log.output && (
                      <pre className={`text-xs font-mono p-2 rounded border whitespace-pre-wrap max-h-96 overflow-auto ${
                        isHardlock ? "text-red-300/60 bg-red-950/10 border-red-900/20" : "text-green-300/50 bg-green-950/10 border-green-900/10"
                      }`}>{log.output}</pre>
                    )}
                    {d && (
                      <div className="text-xs font-mono text-muted-foreground/40 grid grid-cols-3 gap-1">
                        {d.model && <span>Model: {d.model}</span>}
                        {d.promptTokens && <span>Prompt: {d.promptTokens}t</span>}
                        {d.completionTokens && <span>Completion: {d.completionTokens}t</span>}
                        {d.promptHash && <span>Hash: {d.promptHash}</span>}
                        {d.retries !== undefined && <span>Retries: {d.retries}</span>}
                        {d.breachType && <span className="text-red-400/70">Breach: {d.breachType}</span>}
                      </div>
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── Inline Output Bundle (for audit log detail view) ────────────────────────

function BundleField({ label, value }: { label: string; value: string | number | boolean | null | undefined }) {
  const display = value === null || value === undefined || value === "" ? "-" : String(value);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs font-mono text-muted-foreground/30 uppercase tracking-widest">{label}</span>
      <p className={`text-xs font-mono leading-relaxed ${display === "-" ? "text-muted-foreground/15 italic" : "text-foreground/50"}`}>{display}</p>
    </div>
  );
}

function BundleTagList({ label, items }: { label: string; items?: string[] }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-mono text-muted-foreground/30 uppercase tracking-widest">{label}</span>
      {!items?.length ? (
        <span className="text-xs font-mono text-muted-foreground/15 italic">-</span>
      ) : (
        <div className="flex flex-wrap gap-1">
          {items.map((item, i) => (
            <span key={i} className="text-xs font-mono px-1.5 py-0.5 rounded bg-purple-950/15 border border-purple-800/15 text-purple-300/60">
              {item}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function BundleSection({ title, icon: Icon, children, testId }: { title: string; icon: React.ElementType; children: React.ReactNode; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex items-center gap-2 w-full text-left py-1.5 hover:bg-black/10 rounded px-2 transition-colors" data-testid={testId}>
        {open ? <ChevronDown className="w-2.5 h-2.5 text-muted-foreground/30" /> : <ChevronRight className="w-2.5 h-2.5 text-muted-foreground/30" />}
        <Icon className="w-3 h-3 text-purple-400/40" />
        <span className="text-xs font-mono text-muted-foreground/50 uppercase tracking-widest">{title}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="pl-7 pr-2 pb-2 space-y-1.5">
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function OutputBundleInline({ bundle }: { bundle: Record<string, any> }) {
  const litObs = bundle.literalObservation;
  const symInt = bundle.symbolicInterpretation;
  const copy = bundle.copyVariants;
  const tags = bundle.tagBlocks;

  return (
    <div className="space-y-1 bg-black/10 rounded border border-purple-900/15 p-2" data-testid="inline-output-bundle">
      <BundleSection title="Raw Input Cataloguing" icon={FileText} testId="toggle-bundle-literal">
        <BundleField label="Surface Layer" value={litObs?.surfaceLayer} />
        <BundleField label="Structural Layer" value={litObs?.structuralLayer} />
        <BundleField label="Contextual Layer" value={litObs?.contextualLayer} />
        <BundleField label="Compositional Analysis" value={litObs?.compositionalAnalysis} />
        <BundleField label="Detail Inventory" value={litObs?.detailInventory} />
      </BundleSection>

      <BundleSection title="Symbolic Interpretation" icon={Layers} testId="toggle-bundle-symbolic">
        <BundleField label="Irony & Contradiction" value={symInt?.ironyAndContradiction} />
        <BundleField label="Nostalgia & Memory" value={symInt?.nostalgiaAndMemory} />
        <BundleField label="Identity Subtext" value={symInt?.identitySubtext} />
        <BundleField label="Protest & Defiance" value={symInt?.protestAndDefiance} />
        <BundleField label="Metaphorical Content" value={symInt?.metaphoricalContent} />
        <BundleField label="Emotional Projection" value={symInt?.emotionalProjection} />
        <BundleField label="Symbolic Thesis" value={symInt?.symbolicThesis} />
      </BundleSection>

      <BundleSection title="Copy Variants" icon={Type} testId="toggle-bundle-copy">
        <BundleField label="Variant A" value={copy?.variantA} />
        <BundleField label="Variant B" value={copy?.variantB} />
        <BundleField label="Variant C" value={copy?.variantC} />
      </BundleSection>

      <BundleSection title="Title Suggestions" icon={Type} testId="toggle-bundle-titles">
        <BundleTagList label="Titles" items={bundle.titleSuggestions?.titles} />
      </BundleSection>

      <BundleSection title="Tag Blocks" icon={Hash} testId="toggle-bundle-tags">
        <BundleTagList label="UWP Tags" items={tags?.uwpTags} />
        <BundleTagList label="Stealth Tags" items={tags?.stealthTags} />
        <BundleTagList label="Wix Tags" items={tags?.wixTags} />
        <BundleTagList label="Instagram Hashtags" items={tags?.instagramHashtags} />
      </BundleSection>

      <BundleSection title="Identity Status" icon={Shield} testId="toggle-bundle-identity">
        <BundleField label="Tier" value={bundle.identityStatus?.tier} />
        <BundleField label="Confidence" value={bundle.identityStatus?.confidence} />
        <BundleField label="Rationale" value={bundle.identityStatus?.rationale} />
      </BundleSection>

      <BundleSection title="Legal Tier" icon={Scale} testId="toggle-bundle-legal">
        <BundleField label="Tier" value={bundle.legalTier?.tier} />
        <BundleField label="Rationale" value={bundle.legalTier?.rationale} />
        <BundleTagList label="Warnings" items={bundle.legalTier?.warnings} />
        <BundleTagList label="Routing Flags" items={bundle.legalTier?.routingFlags} />
      </BundleSection>

      <BundleSection title="Isolation Check" icon={Lock} testId="toggle-bundle-isolation">
        <BundleField label="Contamination Detected" value={bundle.isolationCheck?.contaminationDetected != null ? String(bundle.isolationCheck.contaminationDetected) : undefined} />
        <BundleField label="Memory Reference Used" value={bundle.isolationCheck?.memoryReferenceUsed != null ? String(bundle.isolationCheck.memoryReferenceUsed) : undefined} />
        <BundleField label="Execution Integrity" value={bundle.isolationCheck?.executionIntegrity != null ? String(bundle.isolationCheck.executionIntegrity) : undefined} />
      </BundleSection>
    </div>
  );
}

// ─── Symbol Lens Card (grouped by lens) ──────────────────────────────────────

function SymbolLensCard({ lens, symbols, rawSections }: { lens: string; symbols: string[]; rawSections: string[] }) {
  const [rawOpen, setRawOpen] = useState(false);
  return (
    <div className="bg-black/20 border border-amber-900/15 rounded p-3" data-testid={`card-symbol-lens-${lens}`}>
      <div className="flex items-center gap-2 mb-2">
        <Layers className="w-3 h-3 text-amber-400/50" />
        <span className="text-xs font-mono text-amber-400/60 uppercase tracking-widest">{lens}</span>
        <span className="text-xs font-mono text-muted-foreground/25">{symbols.length} symbol{symbols.length !== 1 ? "s" : ""}</span>
      </div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {symbols.map((sym, i) => (
          <span key={i} className="text-xs font-mono px-1.5 py-0.5 rounded bg-amber-950/20 border border-amber-800/20 text-amber-300/70" data-testid={`badge-symbol-${lens}-${i}`}>
            {sym}
          </span>
        ))}
      </div>
      {rawSections.length > 0 && (
        <Collapsible open={rawOpen} onOpenChange={setRawOpen}>
          <CollapsibleTrigger className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground/30 hover:text-muted-foreground/50 transition-colors" data-testid={`toggle-raw-section-${lens}`}>
            {rawOpen ? <ChevronDown className="w-2.5 h-2.5" /> : <ChevronRight className="w-2.5 h-2.5" />}
            raw section{rawSections.length > 1 ? "s" : ""}
          </CollapsibleTrigger>
          <CollapsibleContent>
            {rawSections.map((raw, i) => (
              <pre key={i} className="mt-1 text-xs font-mono text-foreground/40 whitespace-pre-wrap bg-black/20 rounded p-2 border border-white/5 max-h-32 overflow-auto">
                {raw}
              </pre>
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

// ─── Session Output Section (collapsible with state-aware chevron) ────────────

function SessionOutputSection({ testId, icon: Icon, iconColor, label, description, badge, children }: {
  testId: string;
  icon: React.ElementType;
  iconColor: string;
  label: string;
  description?: string;
  badge: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="w-full flex items-center gap-3 px-4 py-3 bg-black/15 border-b border-border/20 hover:bg-black/25 transition-colors" data-testid={testId}>
        <Icon className={`w-3.5 h-3.5 ${iconColor}`} />
        <div className="flex flex-col items-start gap-0.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-muted-foreground/50 uppercase tracking-widest">{label}</span>
            {badge}
          </div>
          {description && (
            <span className="text-[10px] text-muted-foreground/35 text-left">{description}</span>
          )}
        </div>
        <div className="flex-1" />
        {open ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/30" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/30" />}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="px-4 py-3 bg-black/10 border-b border-border/20">
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "in_progress", label: "Active" },
  { value: "hardlocked", label: "Blocked" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
] as const;

export default function AuditLogs({ embedded }: { embedded?: boolean } = {}) {
  const searchStr = useSearch();
  const [, navigate] = useLocation();
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [exportLoading, setExportLoading] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(searchStr);
    const s = params.get("status") ?? "";
    setStatusFilter(s);
    setSearch(params.get("ip") ?? "");
    const sessionParam = params.get("session");
    if (sessionParam) {
      const parsed = parseInt(sessionParam, 10);
      if (!isNaN(parsed)) {
        setSelectedSessionId(parsed);
      } else {
        setSelectedSessionId(null);
      }
    } else {
      setSelectedSessionId(null);
    }
  }, [searchStr]);

  const { data: sessions, isLoading: isLoadingSessions } = useSessions();
  const { data: sessionLogs, isLoading: isLoadingLogs } = useLogs(selectedSessionId ?? undefined);

  const { data: sessionUsageMap } = useQuery<Record<number, SessionUsageData>>({
    queryKey: ["/api/admin/sessions/usage"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/sessions/usage");
      if (!res.ok) return {};
      return res.json();
    },
    refetchInterval: 30000,
  });

  const { data: pricingRates } = useQuery<{ inputPer1m: number; outputPer1m: number; waterLitersPer1m: number }>({
    queryKey: ["/api/admin/settings/pricing"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/settings/pricing");
      if (!res.ok) return { inputPer1m: 2.50, outputPer1m: 10.00, waterLitersPer1m: 0.5 };
      return res.json();
    },
    staleTime: 60000,
  });

  const { data: sessionContent } = useQuery<{
    userInput: string | null;
    finalOutput: string | null;
    sanitizedOutput: string | null;
    standardOutput: string | null;
    outputBundle: Record<string, any> | null;
    symbolExtractions: { id: number; sessionId: number; lens: string; symbols: string[]; rawSection?: string | null }[] | null;
  }>({
    queryKey: ["/api/admin/sessions", selectedSessionId, "content"],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/sessions/${selectedSessionId}/content`);
      if (!res.ok) return { userInput: null, finalOutput: null, sanitizedOutput: null, standardOutput: null, outputBundle: null, symbolExtractions: null };
      return res.json();
    },
    enabled: selectedSessionId !== null,
  });

  const { data: groundingSources } = useQuery<{
    sessionId: number;
    retrievalEvents: Array<{ id: number; createdAt: string | null; details: unknown }>;
    citations: Array<{
      id: number;
      paperTitle: string;
      authors: unknown;
      year: number | null;
      doi: string | null;
      sourceApi: string | null;
      abstractExcerpt: string | null;
      relevanceScore: number;
      queryTerms: unknown;
      createdAt: string | null;
    }>;
  }>({
    queryKey: ["/api/admin/sessions", selectedSessionId, "grounding-sources"],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/sessions/${selectedSessionId}/grounding-sources`);
      if (!res.ok) return { sessionId: selectedSessionId!, retrievalEvents: [], citations: [] };
      return res.json();
    },
    enabled: selectedSessionId !== null,
  });

  const sessionLogCounts = useMemo(() => {
    const map = new Map<number, { retries: number; hardlocks: number; passed: number }>();
    if (!sessions) return map;
    sessions.forEach(s => {
      const passed = s.currentPhaseIndex ?? 0;
      const hardlocks = s.status === "hardlocked" ? 1 : 0;
      map.set(s.id, { retries: 0, hardlocks, passed });
    });
    return map;
  }, [sessions]);

  // ── Filtered sessions list ──
  const filteredSessions = useMemo(() => {
    if (!sessions) return [];
    return sessions.filter(s => {
      if (statusFilter && s.status !== statusFilter) return false;
      const q = search.toLowerCase();
      if (!q) return true;
      return (
        String(s.id).includes(q) ||
        s.status.includes(q) ||
        (s.clientIp ?? "").includes(q) ||
        (s.routeProfile ?? "").includes(q)
      );
    });
  }, [sessions, search, statusFilter]);

  const { sortedData: sortedFilteredSessions, sortConfig: auditSort, toggleSort: toggleAuditSort } = useSortableTable<AuditSessionRow, AuditSortKey>(
    filteredSessions as AuditSessionRow[],
    "createdAt",
    "desc",
    auditSessionComparators
  );

  // ── Phase incident groups (session view) ──
  const phaseGroups = useMemo(() => {
    if (!sessionLogs) return [];
    const sessionPhaseRoute = sessions?.find(s => s.id === selectedSessionId)?.phaseRoute;
    return buildPhaseGroups(sessionLogs as unknown as AuditLog[], sessionPhaseRoute);
  }, [sessionLogs, selectedSessionId, sessions]);

  const selectedSession = sessions?.find(s => s.id === selectedSessionId);
  const sessionDone = selectedSession ? selectedSession.status !== "in_progress" : false;

  const sessionCostSummary = useMemo(() => {
    if (!sessionLogs || !pricingRates) return null;
    const tokenActions = new Set(["phase_passed", "phase_failed", "hardlock_triggered", "knowledge_gap_detected"]);
    let totalPrompt = 0;
    let totalCompletion = 0;
    for (const log of sessionLogs as unknown as AuditLog[]) {
      if (!tokenActions.has(log.action)) continue;
      const d = log.details;
      const pt = Number(d?.promptTokens);
      const ct = Number(d?.completionTokens);
      if (Number.isFinite(pt)) totalPrompt += pt;
      if (Number.isFinite(ct)) totalCompletion += ct;
    }
    const totalTokens = totalPrompt + totalCompletion;
    if (totalTokens === 0) return null;
    const estimatedCostUsd = (totalPrompt / 1_000_000) * pricingRates.inputPer1m + (totalCompletion / 1_000_000) * pricingRates.outputPer1m;
    const estimatedWaterMl = ((totalTokens / 1_000_000) * pricingRates.waterLitersPer1m) * 1000;
    return {
      promptTokens: totalPrompt,
      completionTokens: totalCompletion,
      totalTokens,
      estimatedCostUsd: Math.round(estimatedCostUsd * 10000) / 10000,
      estimatedWaterMl: Math.round(estimatedWaterMl * 100) / 100,
    };
  }, [sessionLogs, pricingRates]);

  return (
    <div className="space-y-5 animate-in fade-in duration-500">
      {/* ── Header ── */}
      {!embedded && <WolfPageHeader title="Activity Log" subtitle="Full history of every run. Pick one to see what happened step by step." icon={Shield} />}
      <SectionHelper text="Browse all runs, then click one to see its full step-by-step breakdown" />

      {/* ── Main panel ── */}
      <Card className="glass-panel border-t-4 border-t-accent overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 py-3 border-b border-border/40 bg-black/20 flex items-center gap-3 flex-wrap">
          {selectedSessionId !== null && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedSessionId(null)}
              className="h-7 px-2 text-xs font-mono text-muted-foreground hover:text-foreground"
              data-testid="button-back-sessions"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" />All Sessions
            </Button>
          )}
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              data-testid="input-search-logs"
              placeholder={selectedSessionId ? "Search phases…" : "Search sessions…"}
              className="pl-9 h-8 text-xs bg-black/50 border-border/50 focus-visible:ring-accent"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          {selectedSessionId === null && (
            <div className="flex items-center gap-1" data-testid="filter-status-tabs">
              {STATUS_FILTERS.map(f => (
                <button
                  key={f.value}
                  data-testid={`filter-status-${f.value || "all"}`}
                  onClick={() => setStatusFilter(f.value)}
                  className={`h-7 px-2.5 text-xs font-mono rounded transition-colors ${
                    statusFilter === f.value
                      ? f.value === "hardlocked"
                        ? "bg-red-950/60 text-red-400 border border-red-500/40"
                        : f.value === "completed"
                        ? "bg-green-950/60 text-green-400 border border-green-500/40"
                        : f.value === "in_progress"
                        ? "bg-blue-950/60 text-blue-400 border border-blue-500/40"
                        : f.value === "failed"
                        ? "bg-orange-950/60 text-orange-400 border border-orange-500/40"
                        : "bg-accent/20 text-accent border border-accent/30"
                      : "text-muted-foreground/50 hover:text-muted-foreground border border-transparent hover:border-border/30"
                  }`}
                >
                  {f.label}
                  {f.value !== "" && sessions && (
                    <span className="ml-1 opacity-50">
                      {sessions.filter(s => s.status === f.value).length}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {selectedSessionId !== null && selectedSession && (
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-xs font-mono font-bold text-foreground/80">
                Run #{selectedSessionId}
              </span>
              <span className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                selectedSession.status === "completed" ? "bg-green-950/40 text-green-400" :
                selectedSession.status === "hardlocked" ? "bg-red-950/40 text-red-400" :
                selectedSession.status === "failed" ? "bg-red-950/20 text-red-400/60" :
                "bg-blue-950/40 text-blue-400"
              }`}>{selectedSession.status === "hardlocked" ? "BLOCKED" : selectedSession.status === "in_progress" ? "RUNNING" : selectedSession.status.replace("_", " ").toUpperCase()}</span>
              <span className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                classifySession(selectedSession) === "user"
                  ? "bg-blue-950/30 text-blue-400/70"
                  : classifySession(selectedSession) === "admin_test"
                  ? "bg-orange-950/30 text-orange-400/70"
                  : "bg-zinc-900 text-zinc-500"
              }`}>
                {classifySession(selectedSession) === "user" ? "LIVE" :
                 classifySession(selectedSession) === "admin_test" ? "ADMIN TEST" : "INTERNAL"}
              </span>
              <SessionTimestamps
                startTime={selectedSession.createdAt}
                endTime={selectedSession.updatedAt}
                isRunning={selectedSession.status === "in_progress"}
              />
              <Link href={`/sessions/${selectedSessionId}`} className="text-xs font-mono text-primary/60 hover:text-primary">
                Open runner →
              </Link>
              {selectedSession.status === "completed" && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={exportLoading}
                  data-testid="button-export-full-report"
                  className="h-7 px-2.5 text-xs font-mono text-emerald-400/70 hover:text-emerald-400 hover:bg-emerald-950/30"
                  onClick={async (e) => {
                    e.stopPropagation();
                    setExportLoading(true);
                    try {
                      const res = await adminFetch(`/api/admin/sessions/${selectedSessionId}/full-export`);
                      if (!res.ok) throw new Error("Export failed");
                      const blob = await res.blob();
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `session-${selectedSessionId}-full-report.txt`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                    } catch (err: unknown) {
                      const msg = err instanceof Error ? err.message : "Export failed";
                      alert(`Export error: ${msg}`);
                    } finally {
                      setExportLoading(false);
                    }
                  }}
                >
                  {exportLoading ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Download className="w-3 h-3 mr-1" />}
                  Export Full Report
                </Button>
              )}
            </div>
          )}
        </div>

        {selectedSessionId !== null && (() => {
          const usage = sessionUsageMap?.[selectedSessionId] ?? sessionCostSummary ?? null;
          if (!usage || usage.totalTokens === 0) return null;
          return (
            <div className="px-4 py-2.5 border-b border-border/20 bg-black/10 flex items-center gap-4 text-xs font-mono flex-wrap" data-testid="session-detail-usage">
              <span className="text-muted-foreground/40 uppercase tracking-wider">Cost Summary</span>
              <span className="text-muted-foreground/50">{usage.totalTokens.toLocaleString()} tokens</span>
              <span className="text-muted-foreground/30">({usage.promptTokens.toLocaleString()} in / {usage.completionTokens.toLocaleString()} out)</span>
              <span className="text-emerald-400/60" data-testid="session-detail-cost">
                <DollarSign className="w-3 h-3 inline -mt-px mr-0.5" />
                {formatCost(usage.estimatedCostUsd)}
              </span>
              <span className="text-cyan-400/50" data-testid="session-detail-water">
                <Droplets className="w-3 h-3 inline -mt-px mr-0.5" />
                {formatWater(usage.estimatedWaterMl)}
              </span>
              {selectedSession?.status === "in_progress" && (
                <span className="text-yellow-400/40 italic">partial, session still running</span>
              )}
            </div>
          );
        })()}

        {/* ── ALL SESSIONS VIEW ── */}
        {selectedSessionId === null && (
          <div className="overflow-x-auto">
            <div className="min-w-[700px]">
            {/* Column headers */}
            <div className="flex items-center gap-4 px-4 py-2 bg-black/30 border-b border-border/20">
              <span className="text-xs font-mono text-muted-foreground/30 uppercase w-20 shrink-0 cursor-pointer select-none hover:text-muted-foreground/60 transition-colors" onClick={() => toggleAuditSort("id")} data-testid="sort-audit-id">
                Run{sortIndicator("id", auditSort)}
              </span>
              <span className="text-xs font-mono text-muted-foreground/30 uppercase w-20 shrink-0 cursor-pointer select-none hover:text-muted-foreground/60 transition-colors" onClick={() => toggleAuditSort("status")} data-testid="sort-audit-status">
                Status{sortIndicator("status", auditSort)}
              </span>
              <span className="text-xs font-mono text-muted-foreground/30 uppercase w-24 shrink-0">Profile</span>
              <span className="text-xs font-mono text-muted-foreground/30 uppercase w-28 shrink-0">Client IP</span>
              <span className="text-xs font-mono text-muted-foreground/30 uppercase w-20 shrink-0">Type</span>
              <div className="flex-1" />
              <span className="text-xs font-mono text-muted-foreground/30 uppercase">Cost / Water</span>
              <span className="text-xs font-mono text-muted-foreground/30 uppercase">Activity</span>
              <span className="text-xs font-mono text-muted-foreground/30 uppercase w-28 text-right shrink-0 cursor-pointer select-none hover:text-muted-foreground/60 transition-colors" onClick={() => toggleAuditSort("createdAt")} data-testid="sort-audit-createdAt">
                Date{sortIndicator("createdAt", auditSort)}
              </span>
              <span className="w-3.5 shrink-0" />
            </div>
            {isLoadingSessions ? (
              <div className="flex justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-accent" /></div>
            ) : !sortedFilteredSessions.length ? (
              <div className="flex flex-col items-center justify-center p-16 text-center">
                <Shield className="w-12 h-12 text-muted-foreground/20 mb-4" />
                <p className="text-sm text-muted-foreground">No sessions found.</p>
              </div>
            ) : (
              <div>
                {sortedFilteredSessions.map(s => (
                  <SessionRow
                    key={s.id}
                    session={s as unknown as SessionRowData}
                    logCounts={sessionLogCounts.get(s.id) ?? { retries: 0, hardlocks: 0, passed: 0 }}
                    usage={sessionUsageMap?.[s.id]}
                    onSelect={() => setSelectedSessionId(s.id)}
                    onFilterIp={(ip) => navigate(`/audit-logs?ip=${encodeURIComponent(ip)}`)}
                  />
                ))}
              </div>
            )}
            </div>
          </div>
        )}

        {/* ── SESSION INCIDENT VIEW ── */}
        {selectedSessionId !== null && (
          <>
            {/* Input / Output panels */}
            {selectedSession && (
              <div className="border-b border-border/20">
                {/* User Input */}
                <div className="p-4 space-y-2 bg-black/10 border-b border-border/20">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground/40">User Input</span>
                    {sessionContent?.userInput && (
                      <span className="text-xs font-mono text-muted-foreground/25">
                        {sessionContent.userInput.length.toLocaleString()} chars
                      </span>
                    )}
                  </div>
                  {sessionContent?.userInput ? (
                    <pre className="text-xs font-mono text-foreground/70 whitespace-pre-wrap bg-black/20 rounded p-3 border border-border/20 max-h-48 overflow-auto leading-relaxed">
                      {sessionContent.userInput}
                    </pre>
                  ) : (
                    <p className="text-xs text-muted-foreground/30 italic">Not recorded for this session</p>
                  )}
                </div>

                {/* Dual Output: Public Output + Full Output */}
                <div className="grid grid-cols-1 sm:grid-cols-2 sm:divide-x divide-border/20">
                  {/* Public Output (sanitized) */}
                  <div className="p-4 space-y-2 bg-emerald-950/10 border-b sm:border-b-0 border-border/20" data-testid="section-user-output">
                    <div className="flex items-center gap-2 mb-1">
                      <UserCheck className="w-3.5 h-3.5 text-emerald-400/60" />
                      <span className="text-xs font-mono uppercase tracking-widest text-emerald-400/60">Public Output <span className="normal-case tracking-normal text-emerald-400/40">(sanitized)</span></span>
                      {sessionContent?.sanitizedOutput && (
                        <span className="text-xs font-mono text-muted-foreground/25">
                          {sessionContent.sanitizedOutput.length.toLocaleString()} chars
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-muted-foreground/35 mb-2">Sanitized content delivered to the end user after all safety filters</p>
                    {sessionContent?.sanitizedOutput ? (
                      <pre className="text-xs font-mono text-foreground/70 whitespace-pre-wrap bg-black/20 rounded p-3 border border-emerald-500/20 max-h-48 overflow-auto leading-relaxed">
                        {sessionContent.sanitizedOutput}
                      </pre>
                    ) : (
                      <p className="text-xs text-muted-foreground/30 italic" data-testid="text-user-output-fallback">
                        {selectedSession?.status === "hardlocked"
                          ? "Not available. Session was blocked before reaching output delivery."
                          : selectedSession?.status === "in_progress"
                          ? "Not available yet. Session is still running."
                          : "Not available. No sanitized output was produced for this session."}
                      </p>
                    )}
                  </div>

                  {/* Full Output (raw final phase) */}
                  <div className="p-4 space-y-2 bg-amber-950/10" data-testid="section-admin-output">
                    <div className="flex items-center gap-2 mb-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-amber-400/60" />
                      <span className="text-xs font-mono uppercase tracking-widest text-amber-400/60">Full Output <span className="normal-case tracking-normal text-amber-400/40">(internal detail)</span></span>
                      {sessionContent?.finalOutput && (
                        <span className="text-xs font-mono text-muted-foreground/25">
                          {sessionContent.finalOutput.length.toLocaleString()} chars
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-muted-foreground/35 mb-2">Raw final-phase response before sanitization. For admin review only.</p>
                    {sessionContent?.finalOutput ? (
                      <pre className="text-xs font-mono text-foreground/70 whitespace-pre-wrap bg-black/20 rounded p-3 border border-amber-500/20 max-h-48 overflow-auto leading-relaxed">
                        {sessionContent.finalOutput}
                      </pre>
                    ) : (
                      <p className="text-xs text-muted-foreground/30 italic" data-testid="text-admin-output-fallback">
                        {selectedSession?.status === "hardlocked"
                          ? "Not available. Session was blocked before producing final output."
                          : selectedSession?.status === "in_progress"
                          ? "Not available yet. Session is still running."
                          : selectedSession?.status === "failed"
                          ? "Not available. Session failed before completing output generation."
                          : "Not available. No final output was recorded for this session."}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Standard Output */}
            <SessionOutputSection
              testId="toggle-standard-output"
              icon={Terminal}
              iconColor="text-cyan-400/50"
              label="Baseline AI Response"
              description="Direct model response without protocol processing. Compare against Full Output to see protocol value."
              badge={sessionContent?.standardOutput
                ? <span className="text-xs font-mono text-muted-foreground/25">{sessionContent.standardOutput.length.toLocaleString()} chars</span>
                : <span className="text-xs font-mono text-muted-foreground/20">not available</span>
              }
            >
              {sessionContent?.standardOutput ? (
                <pre className="text-xs font-mono text-cyan-300/60 whitespace-pre-wrap bg-black/20 rounded p-3 border border-cyan-900/15 max-h-64 overflow-auto leading-relaxed" data-testid="text-standard-output">
                  {sessionContent.standardOutput}
                </pre>
              ) : (
                <p className="text-xs text-muted-foreground/30 italic" data-testid="text-standard-output-fallback">
                  {selectedSession?.status === "hardlocked"
                    ? "Not available. Session was blocked before standard output was captured."
                    : selectedSession?.status === "in_progress"
                    ? "Not available yet. Session is still running."
                    : "No standard output was recorded for this session"}
                </p>
              )}
            </SessionOutputSection>

            {sessionContent?.standardOutput && sessionContent?.finalOutput && selectedSessionId !== null && (
              <DiffPanel
                baseline={sessionContent.standardOutput}
                protocol={sessionContent.finalOutput}
                sessionId={selectedSessionId}
                isAdmin={true}
              />
            )}

            {/* Output Bundle */}
            <SessionOutputSection
              testId="toggle-output-bundle"
              icon={Package}
              iconColor="text-purple-400/50"
              label="Output Bundle"
              description="Structured metadata and extracted fields from the session run"
              badge={sessionContent?.outputBundle
                ? <span className="text-xs font-mono text-green-400/40">available</span>
                : <span className="text-xs font-mono text-muted-foreground/20">not available</span>
              }
            >
              {sessionContent?.outputBundle ? (
                <OutputBundleInline bundle={sessionContent.outputBundle} />
              ) : (
                <p className="text-xs text-muted-foreground/30 italic" data-testid="text-output-bundle-fallback">
                  {selectedSession?.status === "hardlocked"
                    ? "Not available. Session was blocked before an output bundle could be generated."
                    : selectedSession?.status === "in_progress"
                    ? "Not available yet. Session is still running."
                    : "No output bundle was produced for this session"}
                </p>
              )}
            </SessionOutputSection>

            {/* Symbol Extractions */}
            <SessionOutputSection
              testId="toggle-symbol-extractions"
              icon={Eye}
              iconColor="text-amber-400/50"
              label="Symbol Extractions"
              description="Symbols and entities identified by analysis lenses during processing"
              badge={sessionContent?.symbolExtractions
                ? <span className="text-xs font-mono text-amber-400/40">{sessionContent.symbolExtractions.length} lens{sessionContent.symbolExtractions.length !== 1 ? "es" : ""}</span>
                : <span className="text-xs font-mono text-muted-foreground/20">not available</span>
              }
            >
              {sessionContent?.symbolExtractions && sessionContent.symbolExtractions.length > 0 ? (
                <div className="space-y-3">
                  {(() => {
                    const grouped = new Map<string, { symbols: string[]; rawSections: string[] }>();
                    for (const ext of sessionContent.symbolExtractions) {
                      const existing = grouped.get(ext.lens);
                      if (existing) {
                        existing.symbols.push(...ext.symbols);
                        if (ext.rawSection) existing.rawSections.push(ext.rawSection);
                      } else {
                        grouped.set(ext.lens, {
                          symbols: [...ext.symbols],
                          rawSections: ext.rawSection ? [ext.rawSection] : [],
                        });
                      }
                    }
                    return Array.from(grouped.entries()).map(([lens, data]) => (
                      <SymbolLensCard key={lens} lens={lens} symbols={data.symbols} rawSections={data.rawSections} />
                    ));
                  })()}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground/30 italic">No symbol extractions recorded for this session.</p>
              )}
            </SessionOutputSection>

            {/* Grounding Sources */}
            {(() => {
              const hasGrounding =
                (groundingSources?.retrievalEvents?.length ?? 0) > 0 ||
                (groundingSources?.citations?.length ?? 0) > 0;
              const eventDetails = groundingSources?.retrievalEvents?.[0]?.details as Record<string, unknown> | undefined;
              const webCount = (eventDetails?.exaSourceCount as number | undefined) ?? 0;
              const academicCount = groundingSources?.citations?.length ?? 0;
              const badge = hasGrounding
                ? <span className="text-xs font-mono text-teal-400/60">{webCount} web · {academicCount} academic</span>
                : <span className="text-xs font-mono text-muted-foreground/20">not triggered</span>;
              return (
                <SessionOutputSection
                  testId="toggle-grounding-sources"
                  icon={Globe}
                  iconColor="text-teal-400/50"
                  label="Grounding Sources"
                  description="Real-time web and academic sources retrieved and injected into Phase 1 for empirical/mixed prompts"
                  badge={badge}
                >
                  {hasGrounding ? (
                    <div className="space-y-4">
                      {/* Retrieval event metadata */}
                      {eventDetails && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-3 text-xs font-mono text-muted-foreground/50 bg-black/20 rounded p-3 border border-teal-900/20">
                            <span>promptClass: <span className="text-teal-400/70">{String(eventDetails.promptClass ?? "—")}</span></span>
                            <span>durationMs: <span className="text-teal-400/70">{String(eventDetails.retrievalDurationMs ?? "—")}</span></span>
                            <span>injectedChars: <span className="text-teal-400/70">{String(eventDetails.totalInjectedChars ?? "—")}</span></span>
                            {!!eventDetails.exaSkipped && (
                              <span className="text-amber-400/50">Exa: {String(eventDetails.exaSkipReason ?? "skipped")}</span>
                            )}
                            {!!eventDetails.academicTimedOut && (
                              <span className="text-red-400/50">Academic: timed out</span>
                            )}
                          </div>
                          {!!eventDetails.academicApiStatuses && typeof eventDetails.academicApiStatuses === 'object' && (
                            <div className="flex flex-wrap gap-2 text-xs font-mono">
                              {Object.entries(eventDetails.academicApiStatuses as Record<string, string>).map(([api, status]) => (
                                <span key={api} className={status === "ok" ? "text-emerald-400/60" : "text-red-400/40"}>
                                  {api}: {status}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Web sources (Exa) */}
                      {webCount > 0 && eventDetails && (
                        <div>
                          <div className="flex items-center gap-1.5 mb-2">
                            <Globe className="w-3 h-3 text-teal-400/60" />
                            <span className="text-xs font-mono uppercase tracking-widest text-teal-400/50">Web Sources ({webCount})</span>
                          </div>
                          {Array.isArray(eventDetails.exaWebSources) && (eventDetails.exaWebSources as Array<{ url: string; title: string; retrievedAt: string }>).length > 0 ? (
                            <div className="space-y-2">
                              {(eventDetails.exaWebSources as Array<{ url: string; title: string; retrievedAt: string }>).map((src, idx) => (
                                <div key={idx} className="bg-black/20 rounded p-2.5 border border-teal-900/20 text-xs" data-testid={`grounding-web-source-${idx}`}>
                                  <div className="font-mono text-foreground/70 mb-0.5">{src.title || src.url}</div>
                                  <a href={src.url} target="_blank" rel="noopener noreferrer" className="text-teal-400/60 hover:text-teal-300/80 underline underline-offset-2 break-all">{src.url}</a>
                                  {src.retrievedAt && <div className="text-muted-foreground/30 mt-0.5">Retrieved: {new Date(src.retrievedAt).toLocaleString()}</div>}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground/40 italic">Web source details recorded in the retrieval_grounding audit event.</p>
                          )}
                        </div>
                      )}

                      {/* Academic citations */}
                      {(groundingSources?.citations?.length ?? 0) > 0 && (
                        <div>
                          <div className="flex items-center gap-1.5 mb-2">
                            <BookOpen className="w-3 h-3 text-indigo-400/60" />
                            <span className="text-xs font-mono uppercase tracking-widest text-indigo-400/50">Academic Sources ({groundingSources!.citations.length})</span>
                          </div>
                          <div className="space-y-2">
                            {groundingSources!.citations.map(cit => {
                              const authorsArr = Array.isArray(cit.authors) ? (cit.authors as string[]) : [];
                              const authorStr = authorsArr.slice(0, 3).join(", ") + (authorsArr.length > 3 ? " et al." : "");
                              return (
                                <div key={cit.id} className="bg-black/20 rounded p-2.5 border border-indigo-900/20 text-xs" data-testid={`grounding-citation-${cit.id}`}>
                                  <div className="font-mono text-foreground/70 mb-1">{cit.paperTitle}</div>
                                  {authorStr && <div className="text-muted-foreground/40">{authorStr}{cit.year ? ` (${cit.year})` : ""}</div>}
                                  {cit.doi && (
                                    <div className="text-indigo-400/50 mt-0.5">
                                      DOI: <a href={`https://doi.org/${cit.doi}`} target="_blank" rel="noopener noreferrer" className="hover:text-indigo-300/70 underline underline-offset-2">{cit.doi}</a>
                                    </div>
                                  )}
                                  {cit.sourceApi && <div className="text-muted-foreground/30 mt-0.5">via {cit.sourceApi}</div>}
                                  {cit.abstractExcerpt && (
                                    <div className="text-muted-foreground/40 mt-1 leading-relaxed">{String(cit.abstractExcerpt).slice(0, 300)}{String(cit.abstractExcerpt).length > 300 ? "…" : ""}</div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground/30 italic">
                      {selectedSession?.status === "in_progress"
                        ? "Session still running — grounding sources may not yet be persisted."
                        : "No grounding sources were retrieved for this session. Grounding only fires on empirical/mixed prompts when REALTIME_RETRIEVAL_V1 is enabled."}
                    </p>
                  )}
                </SessionOutputSection>
              );
            })()}

            {/* Phase grid */}
            <div className="px-4 py-4 border-b border-border/20 bg-black/10">
              <PhaseGrid
                sessionId={selectedSessionId}
                sessionDone={sessionDone}
                phaseRoute={selectedSession?.phaseRoute ?? null}
              />
            </div>

            {/* Phase accordion */}
            {isLoadingLogs ? (
              <div className="flex justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-accent" /></div>
            ) : phaseGroups.length === 0 ? (
              <div className="flex flex-col items-center p-12 text-center">
                <Cpu className="w-10 h-10 text-muted-foreground/20 mb-3" />
                <p className="text-sm text-muted-foreground">No phase log data found for this session.</p>
              </div>
            ) : (
              <>
                {/* Section header */}
                <div className="flex items-center gap-2 px-4 py-2.5 bg-black/20 border-b border-border/20">
                  <Zap className="w-3.5 h-3.5 text-accent/60" />
                  <span className="text-xs font-mono text-muted-foreground/50 uppercase tracking-widest">Step-by-Step Breakdown</span>
                  <span className="text-xs font-mono text-muted-foreground/30">
                    ({phaseGroups.length} phases · {phaseGroups.reduce((a, g) => a + g.retryCount, 0)} retries · {phaseGroups.filter(g => g.outcome === "hardlocked").length} blocked)
                  </span>
                </div>
                {/* Filter within session */}
                {phaseGroups
                  .filter(g => {
                    if (!search) return true;
                    return (
                      g.phaseName.toLowerCase().includes(search.toLowerCase()) ||
                      g.phaseId.includes(search.toLowerCase()) ||
                      g.retries.some(r => r.corrections.some(c => c.toLowerCase().includes(search.toLowerCase()))) ||
                      (g.hardlockReason ?? "").toLowerCase().includes(search.toLowerCase())
                    );
                  })
                  .map(group => <PhaseItem key={group.phaseId} group={group} />)
                }
                {/* Raw trace at bottom, collapsed */}
                {sessionLogs && <RawTrace logs={sessionLogs as unknown as AuditLog[]} />}
              </>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
