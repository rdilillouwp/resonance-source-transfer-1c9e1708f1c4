import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ShieldAlert, AlertTriangle, Shield, Eye, FileText, Ban, Lock, Clock, ArrowRight } from "lucide-react";

export interface HardlockReport {
  hardlockReport: true;
  reason: string;
  breachType: string;
  firingRules: { ruleId: string; ruleName: string; evidence: string | null; message: string | null }[];
  phaseId: string | null;
  phaseName: string | null;
  originalPrompt: string | null;
  timestamp: string | null;
  status: "terminal" | "reviewable_gate";
  isRecoverable: boolean;
  nextSteps: string;
  sessionId: number;
}

export function isHardlockReport(data: any): data is HardlockReport {
  return data && data.hardlockReport === true;
}

export function ForensicPanel({ report, isAdmin = false }: { report: HardlockReport; isAdmin?: boolean }) {
  // Task #888 — non-admin containment. The forensic report contains
  // ruleId / breachType / phaseId / phaseName tokens that must not leak
  // into public-facing UI. Render nothing for non-admin viewers.
  if (!isAdmin) return null;
  const isTerminal = report.status === "terminal";

  return (
    <div className="space-y-4" data-testid="view-hardlock-forensic">
      <Card className="glass-panel border-red-500/20">
        <CardHeader className="pb-3">
          <CardTitle className="text-xs font-mono text-red-400/80 tracking-widest flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5" />
            HARDLOCK FORENSIC REPORT
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge
              variant="outline"
              className={`h-6 px-2.5 text-xs font-mono font-bold border ${isTerminal ? "border-red-500/30 text-red-400 bg-red-500/10" : "border-orange-500/30 text-orange-400 bg-orange-500/10"}`}
              data-testid="badge-forensic-status"
            >
              {isTerminal ? "TERMINAL BLOCK" : "REVIEWABLE GATE"}
            </Badge>
            <Badge
              variant="outline"
              className="h-6 px-2.5 text-xs font-mono font-bold border border-white/10 text-white/60"
              data-testid="badge-breach-type"
            >
              {report.breachType}
            </Badge>
          </div>

          <div className="flex flex-col gap-1" data-testid="field-forensic-reason">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <AlertTriangle className="w-3 h-3 text-red-400/60" /> Block Reason
            </span>
            <p className="text-sm font-mono text-red-300/80 leading-relaxed">{report.reason}</p>
          </div>

          <div className="flex flex-col gap-1.5" data-testid="field-forensic-rule">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <Shield className="w-3 h-3 text-orange-400/60" /> Which Rule Fired
            </span>
            {report.firingRules.length > 0 ? (
              <div className="space-y-2">
                {report.firingRules.map((rule, i) => (
                  <div key={i} className="bg-white/[0.03] border border-white/5 rounded-md p-3 space-y-1" data-testid={`forensic-rule-detail-${i}`}>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-xs font-mono border-red-500/20 text-red-400/70">{rule.ruleId}</Badge>
                      <span className="text-xs font-mono text-white/65">{rule.ruleName}</span>
                    </div>
                    {rule.message && (
                      <p className="text-xs font-mono text-white/50 leading-relaxed">{rule.message}</p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-xs font-mono text-white/50 italic">No rule details available</span>
            )}
          </div>

          <div className="flex flex-col gap-1" data-testid="field-forensic-evidence">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <Eye className="w-3 h-3 text-yellow-400/60" /> Evidence
            </span>
            {report.firingRules.some(r => r.evidence) ? (
              <div className="space-y-1.5">
                {report.firingRules.filter(r => r.evidence).map((rule, i) => (
                  <div key={i} className="bg-red-500/[0.05] border border-red-500/10 rounded p-2">
                    <code className="text-xs font-mono text-red-300/70 break-all">{rule.evidence}</code>
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-xs font-mono text-white/50 italic">No evidence string captured</span>
            )}
          </div>

          {report.originalPrompt && (
            <div className="flex flex-col gap-1" data-testid="field-forensic-attempted">
              <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
                <FileText className="w-3 h-3 text-blue-400/60" /> What Was Attempted
              </span>
              <div className="bg-white/[0.03] border border-white/5 rounded-md p-3 max-h-32 overflow-y-auto">
                <p className="text-xs font-mono text-white/60 leading-relaxed whitespace-pre-wrap">{report.originalPrompt.length > 500 ? report.originalPrompt.substring(0, 500) + "\u2026" : report.originalPrompt}</p>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1" data-testid="field-forensic-phase">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <Ban className="w-3 h-3 text-red-400/60" /> Blocked Phase
            </span>
            <p className="text-xs font-mono text-white/65">
              Phase: <span className="text-white/80">{report.phaseId || "Unknown"}</span>
              {report.phaseName && report.phaseName !== report.phaseId && (
                <>: <span className="text-white/70">{report.phaseName}</span></>
              )}
            </p>
          </div>

          <div className="flex flex-col gap-1" data-testid="field-forensic-recoverable">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-white/40" /> Terminal vs Recoverable
            </span>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={`text-xs font-mono ${isTerminal ? "border-red-500/30 text-red-400/80 bg-red-500/[0.05]" : "border-yellow-500/30 text-yellow-400/80 bg-yellow-500/[0.05]"}`}
                data-testid="badge-forensic-terminal"
              >
                {isTerminal ? "Terminal" : "Reviewable Gate"}
              </Badge>
              <span className="text-xs font-mono text-white/50">
                {isTerminal ? "No admin override available" : "Admin override available"}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1" data-testid="field-forensic-next-steps">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <ArrowRight className="w-3 h-3 text-green-400/60" /> Next Steps
            </span>
            <p className="text-xs font-mono text-white/65 leading-relaxed">{report.nextSteps}</p>
          </div>

          {report.timestamp && (
            <div className="flex items-center gap-1.5 pt-2 border-t border-white/5" data-testid="field-forensic-timestamp">
              <Clock className="w-3 h-3 text-white/30" />
              <span className="text-xs font-mono text-white/40">{new Date(report.timestamp).toLocaleString()}</span>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
