import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest, adminFetch } from "@/lib/queryClient";
import { useLogs } from "@/hooks/use-logs";
import { useSessions, usePhaseExecutions } from "@/hooks/use-sessions";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Loader2, Search, Shield, ChevronDown, ChevronRight, Lock,
  Check, RefreshCw, X, Activity, ArrowLeft, AlertTriangle,
  Cpu, Zap, Terminal, Plus, Trash2, CalendarDays
} from "lucide-react";
import { format } from "date-fns";
import { Link, useSearch } from "wouter";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";

type LogSession = {
  id: number;
  title: string;
  startDate: string;
  createdAt: string;
};

// ─── Constants ───────────────────────────────────────────────────────────────

const PHASE_NAMES: Record<string, string> = {
  phase_1: "Literal Observation",
  phase_2: "Symbolic Parsing",
  phase_3: "Emotional Tone Mapping",
  phase_4: "Legal Risk Tiering",
  phase_5: "Output Correction Layer",
  phase_6: "Identity Tiering",
  phase_7: "Output Construction",
  phase_8: "Platform Risk Mitigation",
  phase_9: "Tag Reporting",
  phase_10: "Affiliate Prompts",
  phase_11: "Bundle Construction",
  phase_12: "Marketing Voice",
  phase_13: "Placeholder Handling",
  phase_14: "SEO Construction",
  phase_15: "Suppression Risk",
  phase_16: "Symbolic Variants",
  phase_17: "Emotional Defense",
  phase_18: "Cross-Platform Mapping",
  phase_19: "Integrity Pre-Compilation",
  phase_20: "Final Integrity Audit",
  phase_21: "Final Output Delivery",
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

function isRealUser(s: { routeProfile?: string | null; clientIp?: string | null }) {
  return classifySession(s) === "user";
}

function getLogSessionLabel(createdAt: string, logSessions: LogSession[]): string | null {
  if (!logSessions.length) return null;
  const sessionTime = new Date(createdAt).getTime();
  // Walk from newest to oldest — return first session whose startDate ≤ createdAt
  const sorted = [...logSessions].sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
  for (const ls of sorted) {
    if (sessionTime >= new Date(ls.startDate).getTime()) return ls.title;
  }
  return null;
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
  const getExec = (n: number) => executions?.find(pe => pe.phaseId === `phase_${n}`);

  const routeSet = phaseRoute ? new Set(phaseRoute) : null;
  const routeCount = phaseRoute?.length ?? 21;

  const completedInRoute = executions
    ? executions.filter(pe => pe.status === "passed" && (!routeSet || routeSet.has(pe.phaseId))).length
    : 0;
  const pct = routeCount > 0 ? Math.round((completedInRoute / routeCount) * 100) : 0;
  const pctColor = pct === 100 ? "bg-green-500" : pct >= 50 ? "bg-yellow-500" : "bg-red-500";

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-primary/60" />
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Phase Execution Map</span>
          {isLoading && <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-mono text-muted-foreground/50">
            {completedInRoute}/{routeCount} phases
          </span>
          <span className={`text-[10px] font-mono font-bold ${pct === 100 ? "text-green-400" : pct >= 50 ? "text-yellow-400" : "text-red-400"}`}>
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
      <div className="grid gap-1" style={{ gridTemplateColumns: "repeat(21, minmax(0, 1fr))" }}>
        {Array.from({ length: 21 }, (_, i) => {
          const phaseId = `phase_${i + 1}`;
          const inRoute = !routeSet || routeSet.has(phaseId);
          const exec = getExec(i + 1);
          const displayStatus = sessionDone && (exec?.status === "retrying" || exec?.status === "executing")
            ? "failed" : exec?.status;
          const tooltip = inRoute
            ? `${i + 1}: ${PHASE_NAMES[phaseId]}${exec ? ` — ${displayStatus}${exec.retries > 0 ? ` (${exec.retries}r)` : ""}` : " — pending"}`
            : `${i + 1}: ${PHASE_NAMES[phaseId]} — not used in this route`;
          return (
            <div
              key={i}
              title={tooltip}
              className={`h-6 rounded-sm border transition-colors cursor-default relative ${phaseGridColor(exec?.status, sessionDone, inRoute)}`}
            >
              {!inRoute && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-full h-px bg-white/15 rotate-0" />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 text-[9px] font-mono text-muted-foreground/50">
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-green-500/70 inline-block" />passed</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-red-500/70 inline-block" />failed / hardlocked</span>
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
  details?: Record<string, any> | null;
  createdAt: string;
};

type PhaseGroup = {
  phaseId: string;
  phaseNum: number;
  phaseName: string;
  retries: { attempt: number; corrections: string[] }[];
  outcome: "passed" | "hardlocked" | "accepted" | "pending";
  hardlockReason?: string;
  validatorRules?: { ruleId: string; ruleName: string; passed: boolean; message?: string; evidence?: string }[];
  promptTokens?: number;
  completionTokens?: number;
  retryCount: number;
  rawLogs: AuditLog[];
};

function buildPhaseGroups(logs: AuditLog[]): PhaseGroup[] {
  const phaseMap = new Map<string, PhaseGroup>();

  for (const log of logs) {
    const d = log.details as any;
    const phaseId = d?.phaseId as string | undefined;
    if (!phaseId) continue;
    const phaseNum = parseInt(phaseId.replace("phase_", ""), 10);

    if (!phaseMap.has(phaseId)) {
      phaseMap.set(phaseId, {
        phaseId,
        phaseNum,
        phaseName: PHASE_NAMES[phaseId] || phaseId,
        retries: [],
        outcome: "pending",
        retryCount: 0,
        rawLogs: [],
      });
    }
    const group = phaseMap.get(phaseId)!;
    group.rawLogs.push(log);

    if (log.action === "retry_triggered") {
      group.retries.push({
        attempt: d.attemptNumber ?? group.retries.length + 1,
        corrections: Array.isArray(d.corrections) ? d.corrections : [],
      });
      group.retryCount = group.retries.length;
    }

    if (log.action === "phase_passed") {
      const hardlockReason = d?.hardlockReason as string | undefined;
      group.outcome = hardlockReason?.includes("exhausted") ? "accepted" : "passed";
      group.validatorRules = d?.validatorResults?.rules;
      group.promptTokens = d?.promptTokens;
      group.completionTokens = d?.completionTokens;
      group.retryCount = d?.retries ?? group.retries.length;
    }

    if (log.action === "hardlock_triggered") {
      group.outcome = "hardlocked";
      group.hardlockReason = d?.hardlockReason || d?.reason;
      group.validatorRules = d?.validatorResults?.rules;
      group.promptTokens = d?.promptTokens;
      group.completionTokens = d?.completionTokens;
    }
  }

  return Array.from(phaseMap.values()).sort((a, b) => a.phaseNum - b.phaseNum);
}

// ─── Phase Accordion Item ────────────────────────────────────────────────────

function PhaseItem({ group }: { group: PhaseGroup }) {
  const [open, setOpen] = useState(false);
  const isProblematic = group.outcome !== "passed" || group.retryCount > 0;

  const outcomeColor = {
    passed: open ? "bg-green-950/30 border-green-800/30" : "border-green-900/20",
    accepted: open ? "bg-yellow-950/20 border-yellow-800/30" : "border-yellow-900/20",
    hardlocked: open ? "bg-red-950/30 border-red-800/40" : "border-red-900/30",
    pending: "border-white/5",
  }[group.outcome];

  const outcomeIcon = {
    passed: <Check className="w-3.5 h-3.5 text-green-500 shrink-0" />,
    accepted: <AlertTriangle className="w-3.5 h-3.5 text-yellow-500 shrink-0" />,
    hardlocked: <Lock className="w-3.5 h-3.5 text-red-400 shrink-0" />,
    pending: <div className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0" />,
  }[group.outcome];

  const outcomeBadge = {
    passed: <span className="text-[9px] font-mono text-green-400/80 uppercase tracking-widest">passed</span>,
    accepted: <span className="text-[9px] font-mono text-yellow-400/80 uppercase tracking-widest">accepted*</span>,
    hardlocked: <span className="text-[9px] font-mono text-red-400 uppercase tracking-widest">hardlocked</span>,
    pending: <span className="text-[9px] font-mono text-muted-foreground/40 uppercase tracking-widest">pending</span>,
  }[group.outcome];

  const failedRules = group.validatorRules?.filter(r => !r.passed) ?? [];

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        data-testid={`phase-item-${group.phaseId}`}
        className={`w-full text-left px-4 py-2.5 border-b transition-colors hover:bg-black/20 ${outcomeColor} ${isProblematic ? "border-l-2" : ""} ${
          group.outcome === "hardlocked" ? "border-l-red-600/60" :
          group.outcome === "accepted" ? "border-l-yellow-600/60" :
          group.retryCount > 0 ? "border-l-blue-600/30" : ""
        }`}
      >
        <div className="flex items-center gap-3">
          {open ? <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" /> : <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />}
          <span className="text-[10px] font-mono text-muted-foreground/50 w-12 shrink-0">
            PH-{String(group.phaseNum).padStart(2, "0")}
          </span>
          {outcomeIcon}
          <span className="text-xs font-medium text-foreground/80 flex-1 truncate">{group.phaseName}</span>
          <div className="flex items-center gap-3 shrink-0">
            {group.retryCount > 0 && (
              <span className="flex items-center gap-1 text-[9px] font-mono text-yellow-400/70">
                <RefreshCw className="w-2.5 h-2.5" />{group.retryCount}r
              </span>
            )}
            {(group.promptTokens || group.completionTokens) && (
              <span className="text-[9px] font-mono text-muted-foreground/40">
                {((group.promptTokens ?? 0) + (group.completionTokens ?? 0)).toLocaleString()}t
              </span>
            )}
            {outcomeBadge}
          </div>
        </div>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="bg-black/30 border-b border-border/20 px-8 py-3 space-y-3">
          {group.hardlockReason && (
            <div className="p-2.5 bg-red-950/20 border border-red-800/30 rounded">
              <p className="text-[10px] font-mono text-red-400/70 uppercase mb-1">Hardlock Reason</p>
              <p className="text-xs text-red-300/80">{group.hardlockReason}</p>
            </div>
          )}
          {group.outcome === "accepted" && (
            <div className="p-2.5 bg-yellow-950/20 border border-yellow-800/30 rounded">
              <p className="text-[10px] font-mono text-yellow-400/70 uppercase mb-1">Retry Limit Exhausted — Best Available Accepted</p>
              <p className="text-xs text-yellow-300/70">This phase never passed full validation. Output was accepted after exhausting retry attempts.</p>
            </div>
          )}
          {group.retries.length > 0 && (
            <div>
              <p className="text-[10px] font-mono text-muted-foreground/50 uppercase mb-2">Retry History</p>
              <div className="space-y-1.5">
                {group.retries.map((r) => (
                  <div key={r.attempt} className="bg-black/20 border border-yellow-900/20 rounded px-3 py-2">
                    <span className="text-[9px] font-mono text-yellow-400/60 uppercase">Attempt {r.attempt}</span>
                    {r.corrections.map((c, i) => (
                      <p key={i} className="text-xs text-foreground/60 mt-0.5">{c}</p>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
          {failedRules.length > 0 && (
            <div>
              <p className="text-[10px] font-mono text-muted-foreground/50 uppercase mb-2">Validator Failures</p>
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
            <div className="flex items-center gap-4 text-[10px] font-mono text-muted-foreground/40">
              <span>Prompt: {(group.promptTokens ?? 0).toLocaleString()} tokens</span>
              <span>Completion: {(group.completionTokens ?? 0).toLocaleString()} tokens</span>
              <span>Total: {((group.promptTokens ?? 0) + (group.completionTokens ?? 0)).toLocaleString()} tokens</span>
            </div>
          )}
          {group.outcome === "pending" && (
            <p className="text-xs text-muted-foreground/40 italic">No outcome recorded — phase may not have executed.</p>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── Session row (all-sessions view) ─────────────────────────────────────────

type SessionRowData = {
  id: number;
  status: string;
  routeProfile?: string | null;
  clientIp?: string | null;
  createdAt: string;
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

function SessionRow({
  session,
  logCounts,
  logSessions,
  onSelect,
}: {
  session: SessionRowData;
  logCounts: { retries: number; hardlocks: number; passed: number };
  logSessions: LogSession[];
  onSelect: () => void;
}) {
  const cls = classifySession(session);
  const logSessionLabel = getLogSessionLabel(session.createdAt, logSessions);
  return (
    <button
      data-testid={`session-row-${session.id}`}
      onClick={onSelect}
      className="w-full text-left flex items-center gap-4 px-4 py-3 border-b border-border/20 hover:bg-black/20 transition-colors group"
    >
      <span className="text-xs font-mono font-bold text-foreground/70 w-20 shrink-0">
        SES-{String(session.id).padStart(4, "0")}
      </span>
      <span className={`text-[10px] font-mono uppercase w-20 shrink-0 ${statusColor(session.status)}`}>
        {session.status.replace("_", " ")}
      </span>
      <span className="text-[10px] font-mono text-muted-foreground/40 w-24 shrink-0">
        {session.routeProfile ?? "—"}
      </span>
      <span className="text-[10px] font-mono text-muted-foreground/40 w-28 shrink-0">
        {session.clientIp ?? "—"}
      </span>
      <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
        cls === "user" ? "bg-blue-950/30 text-blue-400/70" :
        cls === "admin_test" ? "bg-orange-950/30 text-orange-400/70" :
        "bg-zinc-900 text-zinc-500"
      }`}>
        {cls === "user" ? "LIVE" : cls === "admin_test" ? "ADMIN TEST" : "INTERNAL"}
      </span>
      {logSessionLabel ? (
        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded shrink-0 bg-cyan-950/30 text-cyan-400/70 max-w-[100px] truncate">
          {logSessionLabel}
        </span>
      ) : (
        <span className="w-[100px] shrink-0" />
      )}
      <div className="flex-1" />
      <div className="flex items-center gap-3 text-[10px] font-mono shrink-0">
        {logCounts.hardlocks > 0 && (
          <span className="text-red-400">{logCounts.hardlocks} hardlock{logCounts.hardlocks > 1 ? "s" : ""}</span>
        )}
        {logCounts.retries > 0 && (
          <span className="text-yellow-400/70">{logCounts.retries} retr{logCounts.retries > 1 ? "ies" : "y"}</span>
        )}
        <span className="text-green-400/60">{logCounts.passed} passed</span>
      </div>
      <span className="text-[10px] font-mono text-muted-foreground/30 shrink-0 w-28 text-right">
        {format(new Date(session.createdAt), "MMM d HH:mm")}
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
    const d = log.details as any;
    const phase = d?.phaseId ? `PH-${String(parseInt(d.phaseId.replace("phase_", ""))).padStart(2, "0")} ` : "";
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
      return `${phase}HARDLOCK: ${reason.slice(0, 90)}${reason.length > 90 ? "…" : ""}`;
    }
    if (log.action === "phase_started") return `${phase}Phase started`;
    if (log.action === "security_violation") return `Security violation: ${(d?.reason || "").slice(0, 80)}`;
    return log.action;
  };

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="w-full flex items-center gap-3 px-4 py-3 bg-black/20 border-t border-border/30 hover:bg-black/30 transition-colors" data-testid="raw-trace-toggle">
        <Terminal className="w-3.5 h-3.5 text-muted-foreground/50" />
        <span className="text-[10px] font-mono text-muted-foreground/50 uppercase tracking-widest">Raw Execution Trace</span>
        <span className="text-[10px] font-mono text-muted-foreground/30">({logs.length} entries)</span>
        <div className="flex-1" />
        {open ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/40" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40" />}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="divide-y divide-border/20">
          {logs.map(log => {
            const isExpanded = expandedRows.has(log.id);
            const d = log.details as any;
            const isHardlock = log.action === "hardlock_triggered";
            const isRetry = log.action === "retry_triggered";
            const isPassed = log.action === "phase_passed";
            return (
              <Collapsible key={log.id} open={isExpanded} onOpenChange={() => toggleRow(log.id)}>
                <CollapsibleTrigger className="w-full text-left flex items-center gap-3 px-4 py-2 hover:bg-black/20 transition-colors">
                  <span className={`text-[9px] font-mono uppercase w-28 shrink-0 ${
                    isHardlock ? "text-red-400" :
                    isRetry ? "text-yellow-400/70" :
                    isPassed ? "text-green-400/70" : "text-muted-foreground/40"
                  }`}>{log.action.replace("_", " ")}</span>
                  <span className="text-xs font-mono text-foreground/50 flex-1 truncate">{summary(log)}</span>
                  <span className="text-[9px] font-mono text-muted-foreground/30 shrink-0">
                    {format(new Date(log.createdAt), "HH:mm:ss")}
                  </span>
                  {isExpanded ? <ChevronDown className="w-3 h-3 text-muted-foreground/30" /> : <ChevronRight className="w-3 h-3 text-muted-foreground/30" />}
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="bg-black/30 px-6 py-3 space-y-2 border-t border-border/10">
                    {log.output && (
                      <pre className={`text-xs font-mono p-2 rounded border whitespace-pre-wrap max-h-40 overflow-auto ${
                        isHardlock ? "text-red-300/60 bg-red-950/10 border-red-900/20" : "text-green-300/50 bg-green-950/10 border-green-900/10"
                      }`}>{log.output.slice(0, 500)}{log.output.length > 500 ? "\n[…truncated]" : ""}</pre>
                    )}
                    {d && (
                      <div className="text-[10px] font-mono text-muted-foreground/40 grid grid-cols-3 gap-1">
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

// ─── Main page ────────────────────────────────────────────────────────────────

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "in_progress", label: "Active" },
  { value: "hardlocked", label: "Hardlocked" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
] as const;

export default function AuditLogs() {
  const searchStr = useSearch();
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDate, setNewDate] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(searchStr);
    const s = params.get("status") ?? "";
    setStatusFilter(s);
  }, [searchStr]);

  const { data: sessions, isLoading: isLoadingSessions } = useSessions();
  const { data: sessionLogs, isLoading: isLoadingLogs } = useLogs(selectedSessionId ?? undefined);

  const { data: sessionContent } = useQuery<{ userInput: string | null; finalOutput: string | null }>({
    queryKey: ["/api/admin/sessions", selectedSessionId, "content"],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/sessions/${selectedSessionId}/content`);
      if (!res.ok) return { userInput: null, finalOutput: null };
      return res.json();
    },
    enabled: selectedSessionId !== null,
  });

  const { data: logSessions = [], isLoading: isLoadingLogSessions } = useQuery<LogSession[]>({
    queryKey: ["/api/admin/log-sessions"],
  });

  const createLogSession = useMutation({
    mutationFn: () => apiRequest("POST", "/api/admin/log-sessions", {
      title: newTitle.trim(),
      startDate: newDate,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/log-sessions"] });
      setShowNewForm(false);
      setNewTitle("");
      setNewDate("");
    },
  });

  const deleteLogSession = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/admin/log-sessions/${id}`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/log-sessions"] }),
  });

  // ── Log sessions window stats ──
  const logSessionStats = useMemo(() => {
    if (!sessions || !logSessions.length) return new Map<number, { completed: number; failed: number; hardlocked: number; total: number }>();
    const sorted = [...logSessions].sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
    const map = new Map<number, { completed: number; failed: number; hardlocked: number; total: number }>();
    sorted.forEach((ls, i) => {
      const start = new Date(ls.startDate).getTime();
      const end = sorted[i + 1] ? new Date(sorted[i + 1].startDate).getTime() : Infinity;
      const inWindow = sessions.filter(s => {
        const t = new Date(s.createdAt).getTime();
        return t >= start && t < end && isRealUser(s);
      });
      map.set(ls.id, {
        total: inWindow.length,
        completed: inWindow.filter(s => s.status === "completed").length,
        failed: inWindow.filter(s => s.status === "failed").length,
        hardlocked: inWindow.filter(s => s.status === "hardlocked").length,
      });
    });
    return map;
  }, [sessions, logSessions]);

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
    return buildPhaseGroups(sessionLogs as unknown as AuditLog[]);
  }, [sessionLogs]);

  const selectedSession = sessions?.find(s => s.id === selectedSessionId);
  const sessionDone = selectedSession ? selectedSession.status !== "in_progress" : false;

  return (
    <div className="space-y-5 animate-in fade-in duration-500">
      {/* ── Header ── */}
      <WolfPageHeader title="Audit Logs" subtitle="Immutable execution record · Select a session to inspect phase-by-phase" icon={Shield} />

      {/* ── Log Sessions panel ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-primary/60" />
            <span className="text-sm font-semibold">Log Sessions</span>
            {isLoadingLogSessions && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-[11px] gap-1.5"
            onClick={() => setShowNewForm(v => !v)}
            data-testid="button-new-log-session"
          >
            <Plus className="w-3 h-3" />
            New Session
          </Button>
        </div>

        {showNewForm && (
          <Card className="glass-panel border-primary/20">
            <CardContent className="p-4">
              <div className="flex items-end gap-3">
                <div className="flex-1 space-y-1.5">
                  <label className="text-[10px] font-mono text-muted-foreground uppercase">Title</label>
                  <Input
                    data-testid="input-log-session-title"
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                    placeholder="e.g. Session 1, Beta Wave A"
                    className="h-8 text-sm bg-black/30"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-mono text-muted-foreground uppercase">Start Date</label>
                  <input
                    data-testid="input-log-session-date"
                    type="date"
                    value={newDate}
                    onChange={e => setNewDate(e.target.value)}
                    className="h-8 px-3 rounded-md border border-border bg-black/30 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                <Button
                  size="sm"
                  className="h-8"
                  disabled={!newTitle.trim() || !newDate || createLogSession.isPending}
                  onClick={() => createLogSession.mutate()}
                  data-testid="button-save-log-session"
                >
                  {createLogSession.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Save"}
                </Button>
                <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => setShowNewForm(false)}>
                  Cancel
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {logSessions.length === 0 && !isLoadingLogSessions ? (
          <div className="text-center py-6 text-[11px] font-mono text-muted-foreground/40">
            No sessions defined — create one to start tracking data by period
          </div>
        ) : (
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))" }}>
            {(() => {
              const sorted = [...logSessions].sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
              return sorted.map((ls, i) => {
                const start = new Date(ls.startDate);
                const nextStart = sorted[i + 1] ? new Date(sorted[i + 1].startDate) : null;
                const windowLabel = nextStart
                  ? `${format(start, "MMM d")} → ${format(nextStart, "MMM d")}`
                  : `${format(start, "MMM d")} → Present`;
                const s = logSessionStats.get(ls.id) ?? { total: 0, completed: 0, failed: 0, hardlocked: 0 };
                return (
                  <Card key={ls.id} className="glass-panel border-cyan-900/20 bg-cyan-950/5">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between mb-3">
                        <div>
                          <p className="text-sm font-semibold text-cyan-300/80">{ls.title}</p>
                          <p className="text-[10px] font-mono text-muted-foreground/50 mt-0.5">{windowLabel}</p>
                        </div>
                        <button
                          onClick={() => deleteLogSession.mutate(ls.id)}
                          className="text-muted-foreground/30 hover:text-red-400/70 transition-colors"
                          data-testid={`button-delete-log-session-${ls.id}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-2 text-center">
                        {[
                          { label: "Sessions", value: s.total, color: "text-foreground/70" },
                          { label: "Passed", value: s.completed, color: "text-green-400" },
                          { label: "Failed", value: s.failed, color: "text-red-400/60" },
                          { label: "Locked", value: s.hardlocked, color: "text-red-400" },
                        ].map(({ label, value, color }) => (
                          <div key={label}>
                            <div className={`text-lg font-mono font-bold ${color}`}>{value}</div>
                            <div className="text-[9px] font-mono text-muted-foreground/30 uppercase">{label}</div>
                          </div>
                        ))}
                      </div>
                      <p className="text-[9px] font-mono text-muted-foreground/25 mt-2">Admin & test sessions excluded</p>
                    </CardContent>
                  </Card>
                );
              });
            })()}
          </div>
        )}
      </div>

      {/* ── Main panel ── */}
      <Card className="glass-panel border-t-4 border-t-accent overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 py-3 border-b border-border/40 bg-black/20 flex items-center gap-3 flex-wrap">
          {selectedSessionId !== null && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedSessionId(null)}
              className="h-7 px-2 text-[10px] font-mono text-muted-foreground hover:text-foreground"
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
                  className={`h-7 px-2.5 text-[10px] font-mono rounded transition-colors ${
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
                SES-{String(selectedSessionId).padStart(4, "0")}
              </span>
              <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                selectedSession.status === "completed" ? "bg-green-950/40 text-green-400" :
                selectedSession.status === "hardlocked" ? "bg-red-950/40 text-red-400" :
                selectedSession.status === "failed" ? "bg-red-950/20 text-red-400/60" :
                "bg-blue-950/40 text-blue-400"
              }`}>{selectedSession.status.replace("_", " ").toUpperCase()}</span>
              <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded ${
                classifySession(selectedSession) === "user"
                  ? "bg-blue-950/30 text-blue-400/70"
                  : classifySession(selectedSession) === "admin_test"
                  ? "bg-orange-950/30 text-orange-400/70"
                  : "bg-zinc-900 text-zinc-500"
              }`}>
                {classifySession(selectedSession) === "user" ? "LIVE" :
                 classifySession(selectedSession) === "admin_test" ? "ADMIN TEST" : "INTERNAL"}
              </span>
              {(() => {
                const label = getLogSessionLabel(String(selectedSession.createdAt), logSessions);
                return label ? (
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-950/30 text-cyan-400/70">
                    {label}
                  </span>
                ) : null;
              })()}
              <Link href={`/sessions/${selectedSessionId}`} className="text-[10px] font-mono text-primary/60 hover:text-primary">
                Open runner →
              </Link>
            </div>
          )}
        </div>

        {/* ── ALL SESSIONS VIEW ── */}
        {selectedSessionId === null && (
          <div className="overflow-x-auto">
            <div className="min-w-[700px]">
            {/* Column headers */}
            <div className="flex items-center gap-4 px-4 py-2 bg-black/30 border-b border-border/20">
              <span className="text-[9px] font-mono text-muted-foreground/30 uppercase w-20 shrink-0 cursor-pointer select-none hover:text-muted-foreground/60 transition-colors" onClick={() => toggleAuditSort("id")} data-testid="sort-audit-id">
                Session{sortIndicator("id", auditSort)}
              </span>
              <span className="text-[9px] font-mono text-muted-foreground/30 uppercase w-20 shrink-0 cursor-pointer select-none hover:text-muted-foreground/60 transition-colors" onClick={() => toggleAuditSort("status")} data-testid="sort-audit-status">
                Status{sortIndicator("status", auditSort)}
              </span>
              <span className="text-[9px] font-mono text-muted-foreground/30 uppercase w-24 shrink-0">Profile</span>
              <span className="text-[9px] font-mono text-muted-foreground/30 uppercase w-28 shrink-0">Client IP</span>
              <span className="text-[9px] font-mono text-muted-foreground/30 uppercase w-20 shrink-0">Type</span>
              <span className="text-[9px] font-mono text-muted-foreground/30 uppercase w-[100px] shrink-0">Log Session</span>
              <div className="flex-1" />
              <span className="text-[9px] font-mono text-muted-foreground/30 uppercase">Activity</span>
              <span className="text-[9px] font-mono text-muted-foreground/30 uppercase w-28 text-right shrink-0 cursor-pointer select-none hover:text-muted-foreground/60 transition-colors" onClick={() => toggleAuditSort("createdAt")} data-testid="sort-audit-createdAt">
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
                    logSessions={logSessions}
                    onSelect={() => setSelectedSessionId(s.id)}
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
            {(sessionContent?.userInput || sessionContent?.finalOutput) && (
              <div className="grid grid-cols-2 divide-x divide-border/20 border-b border-border/20">
                {/* User Input */}
                <div className="p-4 space-y-2 bg-black/10">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground/40">User Input</span>
                    {sessionContent?.userInput && (
                      <span className="text-[9px] font-mono text-muted-foreground/25">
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
                {/* Protocol Output */}
                <div className="p-4 space-y-2 bg-black/10">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground/40">Protocol Output</span>
                    {sessionContent?.finalOutput && (
                      <span className="text-[9px] font-mono text-muted-foreground/25">
                        {sessionContent.finalOutput.length.toLocaleString()} chars
                      </span>
                    )}
                  </div>
                  {sessionContent?.finalOutput ? (
                    <pre className="text-xs font-mono text-foreground/70 whitespace-pre-wrap bg-black/20 rounded p-3 border border-border/20 max-h-48 overflow-auto leading-relaxed">
                      {sessionContent.finalOutput}
                    </pre>
                  ) : (
                    <p className="text-xs text-muted-foreground/30 italic">No output recorded — session may still be running or hardlocked before completion</p>
                  )}
                </div>
              </div>
            )}

            {/* Phase grid */}
            <div className="px-4 py-4 border-b border-border/20 bg-black/10">
              <PhaseGrid
                sessionId={selectedSessionId}
                sessionDone={sessionDone}
                phaseRoute={selectedSession?.phaseRoute as string[] | null}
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
                  <span className="text-[10px] font-mono text-muted-foreground/50 uppercase tracking-widest">Phase Incident Report</span>
                  <span className="text-[10px] font-mono text-muted-foreground/30">
                    ({phaseGroups.length} phases · {phaseGroups.reduce((a, g) => a + g.retryCount, 0)} retries · {phaseGroups.filter(g => g.outcome === "hardlocked").length} hardlocks)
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
