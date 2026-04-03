import { useState, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { WolfPageHeader } from "@/components/wolf-page-header";
import {
  Play, Download, Loader2, CheckCircle, XCircle, AlertTriangle, Clock,
  Users, BarChart3, FileText, ChevronDown, ChevronRight,
} from "lucide-react";
import { adminFetch } from "@/lib/queryClient";

type EvaluationPhase = "idle" | "running" | "scoring" | "synthesizing" | "complete" | "error";

interface PersonaProgress {
  personaId: string;
  personaName: string;
  role: "user" | "admin_buyer";
  phase: EvaluationPhase;
  question: string;
  protocolOutput?: string;
  judgeNarrative?: string;
  error?: string;
  startedAt?: number;
  completedAt?: number;
}

interface FinalScores {
  clarity: number;
  outputQuality: number;
  realWorldUsefulness: number;
  trust: number;
  pricingAcceptance: number;
  consistency: number;
}

interface EvaluationProgress {
  status: EvaluationPhase;
  currentPersonaIndex: number;
  totalPersonas: number;
  currentPersonaName?: string;
  currentPersonaPhase?: EvaluationPhase;
  personas: PersonaProgress[];
  finalScores?: FinalScores;
  synthesisNarrative?: string;
  error?: string;
}

interface EvaluationReport {
  json: object;
  markdown: string;
}

function ScoreBar({ label, score }: { label: string; score: number }) {
  const color =
    score >= 80 ? "bg-emerald-500" :
    score >= 60 ? "bg-amber-500" :
    "bg-red-500";

  return (
    <div className="space-y-1" data-testid={`score-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono font-semibold">{score}/100</span>
      </div>
      <div className="h-2 bg-muted rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${color}`}
          style={{ width: `${score}%` }}
        />
      </div>
    </div>
  );
}

function PhaseIcon({ phase }: { phase: EvaluationPhase }) {
  if (phase === "complete") return <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0" />;
  if (phase === "error") return <XCircle className="h-4 w-4 text-red-500 shrink-0" />;
  if (phase === "running" || phase === "scoring") return <Loader2 className="h-4 w-4 animate-spin text-blue-400 shrink-0" />;
  if (phase === "synthesizing") return <Loader2 className="h-4 w-4 animate-spin text-purple-400 shrink-0" />;
  return <Clock className="h-4 w-4 text-muted-foreground shrink-0" />;
}

function phaseBadgeVariant(phase: EvaluationPhase): "default" | "secondary" | "destructive" | "outline" {
  if (phase === "complete") return "default";
  if (phase === "error") return "destructive";
  if (phase === "running" || phase === "scoring") return "secondary";
  return "outline";
}

function phaseLabel(phase: EvaluationPhase, currentPhase?: EvaluationPhase): string {
  if (phase === "complete") return "Complete";
  if (phase === "error") return "Error";
  if (phase === "running") return "Running protocol...";
  if (phase === "scoring") return "Judging...";
  if (phase === "synthesizing") return "Synthesizing...";
  if (phase === "idle" && currentPhase === "running") return "Queued";
  return "Waiting";
}

function formatDuration(startedAt?: number, completedAt?: number): string {
  if (!startedAt || !completedAt) return "";
  const ms = completedAt - startedAt;
  if (ms < 60000) return `${Math.round(ms / 1000)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
}

function PersonaCard({
  persona,
  isActive,
  globalPhase,
}: {
  persona: PersonaProgress;
  isActive: boolean;
  globalPhase: EvaluationPhase;
}) {
  const [expanded, setExpanded] = useState(false);
  const duration = formatDuration(persona.startedAt, persona.completedAt);

  return (
    <Card
      className={`transition-all duration-200 ${isActive ? "ring-1 ring-blue-400/60 bg-blue-500/5" : ""} ${persona.phase === "error" ? "border-red-500/30" : ""}`}
      data-testid={`persona-card-${persona.personaId}`}
    >
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <PhaseIcon phase={persona.phase} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-medium text-sm truncate" data-testid={`persona-name-${persona.personaId}`}>
                {persona.personaName}
              </span>
              <Badge variant="outline" className="text-xs shrink-0">
                {persona.role === "admin_buyer" ? "Buyer" : "User"}
              </Badge>
              <Badge variant={phaseBadgeVariant(persona.phase)} className="text-xs shrink-0" data-testid={`persona-status-${persona.personaId}`}>
                {phaseLabel(persona.phase, globalPhase)}
              </Badge>
              {duration && (
                <span className="text-xs text-muted-foreground shrink-0">{duration}</span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{persona.question}</p>

            {persona.error && (
              <p className="text-xs text-red-400 mt-1" data-testid={`persona-error-${persona.personaId}`}>{persona.error}</p>
            )}

            {persona.judgeNarrative && (
              <div className="mt-2">
                <button
                  onClick={() => setExpanded(e => !e)}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                  data-testid={`persona-expand-${persona.personaId}`}
                >
                  {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  {expanded ? "Hide reaction" : "Show reaction"}
                </button>
                {expanded && (
                  <div
                    className="mt-2 text-xs text-muted-foreground whitespace-pre-wrap bg-muted/30 rounded p-3 max-h-64 overflow-y-auto"
                    data-testid={`persona-narrative-${persona.personaId}`}
                  >
                    {persona.judgeNarrative}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function LiveEvaluation() {
  const { toast } = useToast();
  const [inviteCode, setInviteCode] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<EvaluationProgress | null>(null);
  const [report, setReport] = useState<EvaluationReport | null>(null);
  const [globalStatus, setGlobalStatus] = useState<EvaluationPhase>("idle");
  const abortRef = useRef<AbortController | null>(null);

  async function startEvaluation() {
    if (!inviteCode.trim()) {
      toast({ title: "Invite code required", description: "Enter an invite code to run the evaluation.", variant: "destructive" });
      return;
    }

    setIsRunning(true);
    setReport(null);
    setProgress(null);
    setGlobalStatus("running");
    abortRef.current = new AbortController();

    try {
      const res = await adminFetch("/api/admin/evaluation/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: inviteCode.trim() }),
        signal: abortRef.current.signal,
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as any).message || `Server error ${res.status}`);
      }

      if (!res.body) throw new Error("No response body");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const event = JSON.parse(line.slice(6));

            if (event.type === "progress" && event.progress) {
              setProgress(event.progress);
              setGlobalStatus(event.progress.status);
            } else if (event.type === "complete") {
              if (event.progress) setProgress(event.progress);
              if (event.report) setReport(event.report);
              setGlobalStatus("complete");
            } else if (event.type === "error") {
              if (event.progress) setProgress(event.progress);
              if (event.report) setReport(event.report);
              const errMsg = event.message ?? event.progress?.error ?? "Evaluation did not complete successfully.";
              toast({ title: "Evaluation error", description: errMsg, variant: "destructive" });
              setGlobalStatus("error");
            }
          } catch {
            // malformed SSE line
          }
        }
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        const msg = err instanceof Error ? err.message : String(err);
        toast({ title: "Evaluation failed", description: msg, variant: "destructive" });
        setGlobalStatus("error");
      }
    } finally {
      setIsRunning(false);
    }
  }

  function downloadJson() {
    if (!report?.json) return;
    const blob = new Blob([JSON.stringify(report.json, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resonance-evaluation-${new Date().toISOString().split("T")[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadMarkdown() {
    if (!report?.markdown) return;
    const blob = new Blob([report.markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resonance-evaluation-${new Date().toISOString().split("T")[0]}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const completedCount = progress?.personas.filter(p => p.phase === "complete").length ?? 0;
  const errorCount = progress?.personas.filter(p => p.phase === "error").length ?? 0;
  const totalPersonas = progress?.totalPersonas ?? 17;

  return (
    <div className="space-y-6 p-6">
      <WolfPageHeader
        title="Live Evaluation Runner"
        subtitle="Run all 17 personas through the live public session flow and generate a scored evaluation report"
        icon={Users}
      />

      <Card>
        <CardContent className="p-6 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <Input
                placeholder="Enter invite code (generate one from Invites)"
                value={inviteCode}
                onChange={e => setInviteCode(e.target.value)}
                disabled={isRunning}
                data-testid="input-invite-code"
                onKeyDown={e => { if (e.key === "Enter" && !isRunning) startEvaluation(); }}
              />
              <p className="text-xs text-muted-foreground mt-1">
                The invite code must have sufficient uses for all 17 personas. Set max uses to at least 34 before running (each persona
                consumes 2 uses: one on redemption and one on run).
              </p>
            </div>
            <Button
              onClick={startEvaluation}
              disabled={isRunning || !inviteCode.trim()}
              className="shrink-0"
              data-testid="button-run-evaluation"
            >
              {isRunning ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Running...</>
              ) : (
                <><Play className="h-4 w-4 mr-2" />Run Full Evaluation</>
              )}
            </Button>
          </div>

          {isRunning && (
            <div className="flex items-center gap-3 py-2 text-sm" data-testid="status-running">
              <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
              <span>
                {globalStatus === "synthesizing"
                  ? "Synthesizing results across all personas..."
                  : progress?.currentPersonaName
                  ? `Processing: ${progress.currentPersonaName} (${completedCount + errorCount}/${totalPersonas})`
                  : "Starting evaluation..."}
              </span>
              {(completedCount + errorCount) > 0 && (
                <span className="text-muted-foreground">
                  {completedCount} complete{errorCount > 0 ? `, ${errorCount} failed` : ""}
                </span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {progress?.finalScores && (
        <Card data-testid="panel-final-scores">
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-muted-foreground" />
                <h2 className="text-base font-semibold">Final Scores</h2>
              </div>
              {report && (
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={downloadJson} data-testid="button-download-json">
                    <Download className="h-4 w-4 mr-1" />JSON
                  </Button>
                  <Button size="sm" variant="outline" onClick={downloadMarkdown} data-testid="button-download-markdown">
                    <FileText className="h-4 w-4 mr-1" />Markdown
                  </Button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <ScoreBar label="Clarity" score={progress.finalScores.clarity} />
              <ScoreBar label="Output Quality" score={progress.finalScores.outputQuality} />
              <ScoreBar label="Real-World Usefulness" score={progress.finalScores.realWorldUsefulness} />
              <ScoreBar label="Trust" score={progress.finalScores.trust} />
              <ScoreBar label="Pricing Acceptance" score={progress.finalScores.pricingAcceptance} />
              <ScoreBar label="Consistency" score={progress.finalScores.consistency} />
            </div>

            {(() => {
              const avg = Math.round(
                Object.values(progress.finalScores).reduce((a, b) => a + b, 0) /
                Object.values(progress.finalScores).length
              );
              return (
                <div className="pt-2 border-t flex justify-between text-sm" data-testid="score-overall">
                  <span className="font-medium">Overall Average</span>
                  <span className="font-mono font-bold text-base">{avg}/100</span>
                </div>
              );
            })()}

            {errorCount > 0 && (
              <div className="pt-2 border-t">
                <p className="text-xs text-amber-400" data-testid="text-partial-run-notice">
                  Partial run: {errorCount} persona(s) failed. Scores are based on {progress.personas.filter(p => p.phase === "complete").length} of {totalPersonas} personas and may not be fully representative.
                </p>
              </div>
            )}

            {progress.synthesisNarrative && (
              <div className="pt-2 border-t space-y-2">
                <h3 className="text-sm font-medium">System Verdict</h3>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap" data-testid="text-verdict">
                  {progress.synthesisNarrative}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {progress && (
        <div className="space-y-3" data-testid="panel-personas">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Users className="h-4 w-4" />
            <span>Persona Progress ({completedCount}/{totalPersonas} complete{errorCount > 0 ? `, ${errorCount} errors` : ""})</span>
            {globalStatus === "complete" && (
              <Badge variant="default" className="ml-auto" data-testid="badge-evaluation-complete">Evaluation Complete</Badge>
            )}
            {globalStatus === "error" && !progress.finalScores && (
              <Badge variant="destructive" className="ml-auto" data-testid="badge-evaluation-error">
                <AlertTriangle className="h-3 w-3 mr-1" />Error
              </Badge>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2">
            {progress.personas.map((persona, idx) => (
              <PersonaCard
                key={persona.personaId}
                persona={persona}
                isActive={idx === progress.currentPersonaIndex && isRunning}
                globalPhase={globalStatus}
              />
            ))}
          </div>
        </div>
      )}

      {!progress && !isRunning && (
        <Card className="border-dashed">
          <CardContent className="p-8 text-center space-y-3">
            <Users className="h-8 w-8 text-muted-foreground mx-auto" />
            <p className="text-sm text-muted-foreground">
              Enter an invite code and click Run Full Evaluation to start the 17-persona live system test.
            </p>
            <p className="text-xs text-muted-foreground">
              Each persona submits their question through the live public flow. Results are scored by an AI judge across 10 dimensions.
              The full evaluation typically takes 30-60 minutes.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
