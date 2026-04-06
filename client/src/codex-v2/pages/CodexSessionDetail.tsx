/**
 * CodexSessionDetail — v2 session detail view.
 * Fetches /api/public/session/:id/view and renders in pure v2 design system.
 * Replaces the legacy SessionView wrapped in CodexPublicShell.
 */
import { useParams, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Download, ArrowLeft } from "lucide-react";
import {
  CodexShell, CodexPanel, CodexButton, CodexConeThumb, toHexSessionId,
} from "../design-system";

const GOLD = "rgba(207,164,92,";

interface PhaseTimelineEntry {
  phaseNumber: number | string;
  state: "complete" | "retry" | "hardlock" | "skipped" | "pending" | "processing";
  retries: number;
}

interface SessionData {
  sessionId: number;
  status: "completed" | "hardlocked";
  provider?: string;
  createdAt: string;
  routeProfile: string;
  standardOutput: string | null;
  protocolOutput: string | null;
  integrityScore: number;
  phaseTimeline: PhaseTimelineEntry[];
  totalRetries: number;
  userInput?: string | null;
  trustSignals?: {
    confidenceLevel?: string;
    qualityGatePassed?: boolean;
    valuePerRunScore?: number;
  };
}

function MetricTile({ label, value, color, border = true }: { label: string; value: string; color: string; border?: boolean }) {
  return (
    <div className="flex-1 text-center px-4 py-5"
      style={{ borderRight: border ? `1px solid ${GOLD}0.07)` : "none" }}>
      <div className="font-orbitron text-2xl font-bold leading-none" style={{ color }}>{value}</div>
      <div className="font-mono text-[8px] uppercase tracking-[0.18em] mt-1.5" style={{ color: "rgba(255,255,255,0.28)" }}>{label}</div>
    </div>
  );
}

export default function CodexSessionDetail() {
  const { id } = useParams<{ id: string }>();
  const sessionId = parseInt(id!, 10);
  const [, setLocation] = useLocation();

  const { data, isLoading, error } = useQuery<SessionData>({
    queryKey: ["/api/public/session", sessionId, "view", "detail"],
    queryFn: async () => {
      const res = await fetch(`/api/public/session/${sessionId}/view?forcePublic=true`);
      if (!res.ok) throw new Error("Failed to load session");
      return res.json();
    },
    staleTime: 60_000,
  });

  const topStatus: "COMPLETE" | "HARDLOCK" | "READY" = !data ? "READY"
    : data.status === "completed" ? "COMPLETE"
    : "HARDLOCK";

  if (isLoading) {
    return (
      <CodexShell topBarStatus="READY">
        <div className="flex items-center justify-center h-full gap-3">
          <Loader2 className="w-5 h-5 animate-spin" style={{ color: `${GOLD}0.50)` }} />
          <span className="font-mono text-[11px] uppercase tracking-widest" style={{ color: `${GOLD}0.35)` }}>Loading session…</span>
        </div>
      </CodexShell>
    );
  }

  if (error || !data) {
    return (
      <CodexShell topBarStatus="READY">
        <div className="flex flex-col items-center justify-center h-full gap-4">
          <p className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.38)" }}>Session not found or access denied.</p>
          <CodexButton variant="ghost" size="sm" onClick={() => setLocation("/session-history")}>
            <ArrowLeft className="w-3 h-3" />
            Back to History
          </CodexButton>
        </div>
      </CodexShell>
    );
  }

  const completedPhases = data.phaseTimeline.filter(p => p.state === "complete").length;
  const totalPhases = data.phaseTimeline.length;
  const output = data.protocolOutput ?? data.standardOutput ?? "";
  const isCompleted = data.status === "completed";

  const handleExport = () => {
    const lines = [
      `URBAN WOLF PROTOCOL · RESONANCE`,
      `Session: #${toHexSessionId(data.sessionId)}`,
      `Date: ${new Date(data.createdAt).toLocaleString()}`,
      `Route: ${data.routeProfile}`,
      `Convergence: ${data.integrityScore}%`,
      `Tiers: ${completedPhases}/${totalPhases}`,
      ``,
      output,
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resonance-${toHexSessionId(data.sessionId)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <CodexShell sessionId={data.sessionId} topBarStatus={topStatus}>
      <div className="flex flex-col h-full min-h-0 overflow-y-auto">

        {/* ── Header bar ── */}
        <div className="flex items-center justify-between px-6 py-4 shrink-0"
          style={{ borderBottom: `1px solid ${GOLD}0.10)`, background: "rgba(4,6,9,0.85)" }}
          data-testid="session-detail-header">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setLocation("/session-history")}
              data-testid="button-back-to-history"
              className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-widest transition-opacity hover:opacity-70"
              style={{ color: `${GOLD}0.38)` }}>
              <ArrowLeft className="w-3 h-3" />
              HISTORY
            </button>
            <div className="w-px h-5" style={{ background: `${GOLD}0.12)` }} />
            <div>
              <div className="flex items-center gap-2.5">
                <span className="font-orbitron text-sm font-bold tracking-[0.16em]" style={{ color: `${GOLD}0.92)` }} data-testid="text-session-hex-id">
                  #{toHexSessionId(data.sessionId)}
                </span>
                <span className="px-2 py-0.5 font-mono text-[8px] uppercase tracking-widest rounded-sm"
                  style={{
                    color: isCompleted ? "rgba(54,215,183,0.85)" : "rgba(220,38,38,0.80)",
                    background: isCompleted ? "rgba(54,215,183,0.08)" : "rgba(220,38,38,0.08)",
                    border: `1px solid ${isCompleted ? "rgba(54,215,183,0.22)" : "rgba(220,38,38,0.22)"}`,
                  }}
                  data-testid="badge-session-status">
                  {data.status.toUpperCase()}
                </span>
              </div>
              <div className="font-mono text-[9px] mt-0.5" style={{ color: "rgba(229,233,240,0.32)" }}>
                {new Date(data.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}
                {" · "}
                {data.routeProfile}
              </div>
            </div>
          </div>
          <CodexButton variant="secondary" size="sm" onClick={handleExport} data-testid="button-export-session">
            <Download className="w-3 h-3" />
            EXPORT
          </CodexButton>
        </div>

        {/* ── Cone + Metrics section ── */}
        <div className="flex items-stretch shrink-0" style={{ borderBottom: `1px solid ${GOLD}0.08)` }}>
          {/* Cone */}
          <div className="flex flex-col items-center justify-center px-10 py-6 shrink-0"
            style={{
              background: `radial-gradient(ellipse at 50% 50%, ${GOLD}0.04) 0%, transparent 70%)`,
              borderRight: `1px solid ${GOLD}0.08)`,
            }}
            data-testid="panel-cone-visualization">
            <CodexConeThumb runState={data.status} size={100} />
            <div className="mt-3 font-mono text-[8px] uppercase tracking-[0.22em]"
              style={{ color: isCompleted ? "rgba(54,215,183,0.45)" : "rgba(220,38,38,0.45)" }}>
              {isCompleted ? "SYNTHESIS COMPLETE" : "HARDLOCKED"}
            </div>
          </div>

          {/* Metrics row */}
          <div className="flex-1 flex items-stretch overflow-x-auto scrollbar-hide" data-testid="panel-session-metrics">
            <MetricTile label="Convergence" value={`${data.integrityScore}%`} color={`${GOLD}0.90)`} />
            <MetricTile label="Tiers Complete" value={`${completedPhases}/${totalPhases}`} color="rgba(54,215,183,0.85)" />
            {data.trustSignals?.qualityGatePassed !== undefined && (
              <MetricTile
                label="Quality Gate"
                value={data.trustSignals.qualityGatePassed ? "PASS" : "REVIEW"}
                color={data.trustSignals.qualityGatePassed ? "rgba(54,215,183,0.85)" : "rgba(245,158,11,0.85)"}
              />
            )}
            {data.trustSignals?.confidenceLevel && (
              <MetricTile
                label="Confidence"
                value={data.trustSignals.confidenceLevel.toUpperCase()}
                color="rgba(168,85,247,0.80)"
              />
            )}
            <MetricTile
              label="Retries"
              value={String(data.totalRetries ?? 0)}
              color="rgba(229,233,240,0.38)"
              border={false}
            />
          </div>
        </div>

        {/* ── Phase Timeline strip ── */}
        {data.phaseTimeline.length > 0 && (
          <div className="flex items-center gap-0 px-6 py-2 shrink-0 overflow-x-auto scrollbar-hide"
            style={{ borderBottom: `1px solid ${GOLD}0.06)`, background: "rgba(4,6,9,0.70)" }}
            data-testid="panel-phase-timeline">
            <span className="font-mono text-[8px] uppercase tracking-[0.18em] shrink-0 mr-4" style={{ color: `${GOLD}0.28)` }}>
              TIMELINE
            </span>
            {data.phaseTimeline.map((p, i) => (
              <div key={i} className="flex items-center shrink-0">
                <div className="w-4 h-4 rounded-sm flex items-center justify-center"
                  title={`Phase ${p.phaseNumber}: ${p.state}`}
                  style={{
                    background: p.state === "complete" ? "rgba(54,215,183,0.08)" : p.state === "hardlock" ? "rgba(220,38,38,0.08)" : "rgba(255,255,255,0.02)",
                    border: `1px solid ${p.state === "complete" ? "rgba(54,215,183,0.22)" : p.state === "hardlock" ? "rgba(220,38,38,0.22)" : `${GOLD}0.07)`}`,
                  }}>
                  <span className="font-mono text-[7px]"
                    style={{ color: p.state === "complete" ? "rgba(54,215,183,0.70)" : p.state === "hardlock" ? "rgba(220,38,38,0.70)" : "rgba(255,255,255,0.18)" }}>
                    {p.state === "complete" ? "✓" : p.state === "hardlock" ? "!" : p.state === "retry" ? "↻" : "—"}
                  </span>
                </div>
                {i < data.phaseTimeline.length - 1 && (
                  <div className="w-2 h-px shrink-0"
                    style={{ background: p.state === "complete" ? "rgba(54,215,183,0.18)" : `${GOLD}0.06)` }} />
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── Output content ── */}
        <div className="flex-1 p-6 space-y-5 overflow-y-auto">

          {/* User input */}
          {data.userInput && (
            <CodexPanel className="p-4" data-testid="panel-user-input">
              <div className="font-mono text-[9px] uppercase tracking-[0.20em] mb-3" style={{ color: `${GOLD}0.36)` }}>INPUT</div>
              <p className="font-mono text-sm leading-relaxed" style={{ color: "rgba(229,233,240,0.58)" }}>
                {data.userInput}
              </p>
            </CodexPanel>
          )}

          {/* Main output */}
          {output ? (
            <CodexPanel className="p-5" data-testid="panel-session-output">
              <div className="flex items-center justify-between mb-4">
                <div className="font-mono text-[9px] uppercase tracking-[0.20em]" style={{ color: `${GOLD}0.36)` }}>
                  RESONANCE OUTPUT
                </div>
                <div className="flex items-center gap-2">
                  {data.protocolOutput && (
                    <span className="font-mono text-[8px] uppercase tracking-[0.14em] px-2 py-0.5 rounded-sm"
                      style={{ color: `${GOLD}0.60)`, background: `${GOLD}0.06)`, border: `1px solid ${GOLD}0.14)` }}>
                      PROTOCOL MODE
                    </span>
                  )}
                  <span className="font-mono text-[8px] uppercase tracking-[0.14em] px-2 py-0.5 rounded-sm"
                    style={{ color: "rgba(54,215,183,0.60)", background: "rgba(54,215,183,0.06)", border: "1px solid rgba(54,215,183,0.14)" }}>
                    {data.integrityScore}% CONVERGENCE
                  </span>
                </div>
              </div>
              <div
                className="font-mono text-sm leading-relaxed whitespace-pre-wrap"
                style={{ color: "rgba(229,233,240,0.80)" }}
                data-testid="text-session-output">
                {output.length > 10000
                  ? output.slice(0, 10000) + "\n\n[Output truncated — use EXPORT for full document]"
                  : output}
              </div>
            </CodexPanel>
          ) : (
            <CodexPanel className="p-8 text-center" data-testid="panel-no-output">
              <p className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.28)" }}>
                No output recorded for this session.
              </p>
            </CodexPanel>
          )}

          {/* Footer */}
          <div className="pt-4 pb-8 text-center space-y-1.5">
            <div className="flex items-center justify-center gap-1" style={{ color: `${GOLD}0.15)` }}>
              <div className="h-px flex-1" style={{ background: `${GOLD}0.08)` }} />
              <span className="font-mono text-[7px] uppercase tracking-[0.22em] px-4">VERITAS OMNIA VINCIT</span>
              <div className="h-px flex-1" style={{ background: `${GOLD}0.08)` }} />
            </div>
            <p className="font-mono text-[8px] uppercase tracking-[0.18em]" style={{ color: `${GOLD}0.14)` }}>
              URBAN WOLF PROTOCOL · RESONANCE PROTOCOL · #{toHexSessionId(data.sessionId)}
            </p>
          </div>
        </div>
      </div>
    </CodexShell>
  );
}
