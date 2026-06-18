import { useState, useMemo, useRef, useEffect } from "react";
import { Link } from "wouter";
import ReactMarkdown from "react-markdown";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Shield, Lock, Loader2, CheckCircle2, AlertTriangle, AlertCircle, ImageIcon, FileText, RefreshCw, ChevronRight, ChevronDown, ScrollText, X, Microscope, Gauge, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { DiffPanel } from "@/components/diff-panel";
import { triggerTextDownload } from "@/lib/export-utils";
import { normalizeRawProtocolText } from "@/lib/normalize-sections";
import { buildFullRunReport, buildTxtFromReport } from "@/lib/buildFullRunReport";
import { exportFullRunPdf } from "@/lib/exportFullRunPdf";
import { PhaseBreakdownSection } from "./phase-components";
import { StructureStreamPanel } from "./live-structure-stream";
import { RunOutcomeCard } from "./run-outcome-card";
import { DecisionGuidancePanel } from "./decision-guidance-panel";
import { VerificationDisclosurePanel } from "./verification-disclosure-panel";
import { BaselineUnvalidatedWarning, shouldShowBaselineWarning } from "@/components/baseline-warning";
import type { PublicStatus, RunState, PhaseTimelineEntry, ResultTab, StructureInteractionSignal } from "./types";
import { TOTAL_PHASES, isTerminalRunState } from "./types";
import type { EtaResult } from "./shared-ui";
import { REFUSAL_PATTERNS } from "@shared/refusal-patterns";
import { isCannedNoUsableAnswerEnvelope } from "@shared/source-precedence";

// task #2021 — tri-state quality gate helper.
// Returns true (pass), false (fail), or null (unknown).
// Null means unknown — call sites must NOT collapse it to false.
function isQualityGatePassed(
  qgp: boolean | null | undefined,
  score: number | null | undefined,
  publicState: string | null | undefined,
): boolean | null {
  if (qgp != null) return qgp;
  if ((publicState === "certified" || publicState === "grounded_certified") && score == null) return true;
  if (publicState === "advisory" && score == null) return null;
  if (score != null) return score >= 70;
  return null;
}

function containsLiveRefusal(text: string): boolean {
  if (!text || text.length < 20) return false;
  return REFUSAL_PATTERNS.some(p => { p.lastIndex = 0; return p.test(text); });
}

function ProtocolMarkdown({ text, textColor = "rgba(255,255,255,0.75)", fontSize = "12.5px", testId }: {
  text: string;
  textColor?: string;
  fontSize?: string;
  testId?: string;
}) {
  return (
    <div
      className="flex-1 leading-relaxed break-words"
      style={{ color: textColor, fontSize }}
      data-testid={testId}
    >
      <ReactMarkdown
        allowedElements={["p", "strong", "em", "ul", "ol", "li", "hr", "code", "pre", "h1", "h2", "h3", "h4"]}
        unwrapDisallowed={true}
        components={{
          p: ({ children }) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
          strong: ({ children }) => <strong className="font-semibold" style={{ color: "rgba(255,255,255,0.95)" }}>{children}</strong>,
          em: ({ children }) => <em className="italic" style={{ color: "rgba(255,255,255,0.80)" }}>{children}</em>,
          h1: ({ children }) => <h1 className="font-orbitron text-sm font-bold tracking-wider uppercase mb-2 mt-4 first:mt-0" style={{ color: "rgba(0,229,255,0.88)" }}>{children}</h1>,
          h2: ({ children }) => <h2 className="font-orbitron text-[13px] font-bold tracking-wider uppercase mb-2 mt-3 first:mt-0" style={{ color: "rgba(0,229,255,0.82)" }}>{children}</h2>,
          h3: ({ children }) => <h3 className="font-orbitron text-xs font-bold tracking-wide uppercase mb-1.5 mt-3 first:mt-0" style={{ color: "rgba(0,229,255,0.75)" }}>{children}</h3>,
          h4: ({ children }) => <h4 className="font-semibold text-xs uppercase tracking-wide mb-1 mt-2 first:mt-0" style={{ color: "rgba(0,229,255,0.65)" }}>{children}</h4>,
          ul: ({ children }) => <ul className="pl-4 mb-2 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="pl-4 mb-2 space-y-1">{children}</ol>,
          li: ({ children, ordered, index }: { children?: React.ReactNode; ordered?: boolean; index?: number }) => ordered ? (
            <li className="flex items-start gap-2 list-none">
              <span className="shrink-0 text-[11px] font-mono font-bold min-w-[1.1rem] text-right mt-0.5" style={{ color: "rgba(0,229,255,0.55)" }}>
                {(index ?? 0) + 1}.
              </span>
              <span>{children}</span>
            </li>
          ) : (
            <li className="flex items-start gap-2 list-none">
              <span className="mt-2 w-1 h-1 rounded-full shrink-0" style={{ background: "rgba(0,229,255,0.40)" }} />
              <span>{children}</span>
            </li>
          ),
          hr: () => <hr className="my-3" style={{ borderColor: "rgba(255,255,255,0.08)" }} />,
          code: ({ children }) => (
            <code className="px-1 py-0.5 rounded text-[11px] font-mono" style={{ background: "rgba(0,229,255,0.07)", color: "rgba(0,229,255,0.80)" }}>
              {children}
            </code>
          ),
          pre: ({ children }) => (
            <pre className="p-2 rounded text-[11px] font-mono overflow-x-auto mb-2" style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(255,255,255,0.06)" }}>
              {children}
            </pre>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function BaselineMarkdown({ text, testId }: { text: string; testId?: string }) {
  return (
    <div
      className="flex-1 leading-relaxed break-words"
      style={{ color: "rgba(255,255,255,0.48)", fontSize: "12px" }}
      data-testid={testId}
    >
      <ReactMarkdown
        allowedElements={["p", "strong", "em", "ul", "ol", "li", "code", "pre", "h1", "h2", "h3", "h4"]}
        unwrapDisallowed={true}
        components={{
          p: ({ children }) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
          strong: ({ children }) => <strong className="font-medium" style={{ color: "rgba(255,255,255,0.62)" }}>{children}</strong>,
          em: ({ children }) => <em className="italic" style={{ color: "rgba(255,255,255,0.52)" }}>{children}</em>,
          h1: ({ children }) => <h1 className="text-[13px] font-semibold mb-2 mt-4 first:mt-0 pb-1" style={{ color: "rgba(255,255,255,0.52)", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>{children}</h1>,
          h2: ({ children }) => <h2 className="text-[12.5px] font-semibold mb-1.5 mt-3 first:mt-0" style={{ color: "rgba(255,255,255,0.50)" }}>{children}</h2>,
          h3: ({ children }) => <h3 className="text-xs font-semibold mb-1 mt-2.5 first:mt-0" style={{ color: "rgba(255,255,255,0.46)" }}>{children}</h3>,
          h4: ({ children }) => <h4 className="text-xs font-medium mb-1 mt-2 first:mt-0" style={{ color: "rgba(255,255,255,0.42)" }}>{children}</h4>,
          ul: ({ children }) => <ul className="pl-3.5 mb-2 space-y-0.5" style={{ listStyleType: "disc" }}>{children}</ul>,
          ol: ({ children }) => <ol className="pl-3.5 mb-2 space-y-0.5" style={{ listStyleType: "decimal" }}>{children}</ol>,
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          code: ({ children }) => <code className="font-mono text-[11px] px-1 rounded" style={{ background: "rgba(255,255,255,0.05)", color: "rgba(255,255,255,0.42)" }}>{children}</code>,
          pre: ({ children }) => <pre className="font-mono text-[11px] p-2 rounded mb-2 overflow-x-auto" style={{ background: "rgba(0,0,0,0.20)", border: "1px solid rgba(255,255,255,0.05)" }}>{children}</pre>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function parseDepthPreview(text: string | null | undefined): { cleanOutput: string; depthBullets: string[] } {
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

// Task #754: Reproduce baseline UI. Lets the user supply a BYOK key and re-run
// the recorded baseline config so they can independently verify the Standard
// AI side of the comparison panel matches what the API claims.
function ReproduceBaselineSection({
  sessionId,
  baselineConfig,
  originalStandardOutput,
  comparisonFormattingNote,
  isTerminal,
  forceOpen,
  wrapperRef,
}: {
  sessionId: number | null;
  baselineConfig: Record<string, unknown> | null;
  originalStandardOutput: string | null;
  comparisonFormattingNote: {
    bothSidesProcessedIdentically: boolean;
    disclosure: string;
    baselineSide: { systemPrompt: string; phases: number };
    deepSide: { systemPrompt: string; phases: number };
  } | null;
  isTerminal: boolean;
  forceOpen?: boolean;
  wrapperRef?: React.RefObject<HTMLDivElement>;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  const [apiKey, setApiKey] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{
    configsMatch: boolean;
    configMismatchFields: string[];
    promptHashesMatch: boolean;
    reproduced: { provider: string; rawText: string | null; error: string | null; baselineConfig: Record<string, unknown> };
    original: { baselineConfig: Record<string, unknown> | null; standardOutput: string | null };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isTerminal || !sessionId) return null;

  // Provider/model are forced from the recorded baseline; user only supplies a key.
  const recordedProvider = baselineConfig && typeof (baselineConfig as Record<string, unknown>).provider === "string"
    ? (baselineConfig as Record<string, unknown>).provider as string
    : null;
  const recordedModel = baselineConfig && typeof (baselineConfig as Record<string, unknown>).model === "string"
    ? (baselineConfig as Record<string, unknown>).model as string
    : null;
  const reproductionSupported = recordedProvider === "anthropic" || recordedProvider === "gemini" || recordedProvider === "openai";

  const handleReproduce = async () => {
    if (!apiKey.trim() || running || !reproductionSupported) return;
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch(`/api/public/session/${sessionId}/reproduce-baseline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ apiKey: apiKey.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.message || `Request failed (${res.status})`);
        return;
      }
      setResult(data);
    } catch (e: any) {
      setError(e?.message || "Reproduction request failed.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div ref={wrapperRef} className="px-3 pb-3 pt-1" data-testid="section-reproduce-baseline">
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-[11px] font-mono uppercase tracking-wider transition-colors"
        style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.85)" }}
        data-testid="toggle-reproduce-baseline"
      >
        <span className="flex items-center gap-1.5"><RefreshCw className="w-3 h-3" />Reproduce Baseline (BYOK)</span>
        {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
      </button>
      {open && (
        <div className="mt-2 rounded p-2.5 space-y-2.5" style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(0,229,255,0.10)" }}>
          {comparisonFormattingNote && !comparisonFormattingNote.bothSidesProcessedIdentically && (
            <div className="rounded px-2 py-1.5 text-[10px] font-mono leading-relaxed" style={{ background: "rgba(250,204,21,0.04)", border: "1px solid rgba(250,204,21,0.15)", color: "rgba(250,204,21,0.75)" }} data-testid="text-asymmetry-disclosure">
              <span className="font-bold uppercase tracking-wider">Formatting Asymmetry: </span>
              {comparisonFormattingNote.disclosure}
            </div>
          )}
          {baselineConfig && (
            <div data-testid="block-baseline-config">
              <div className="text-[10px] font-mono uppercase tracking-wider mb-1" style={{ color: "rgba(255,255,255,0.45)" }}>Recorded Baseline Config</div>
              <pre className="text-[10px] font-mono leading-tight whitespace-pre-wrap break-all px-2 py-1.5 rounded" style={{ color: "rgba(255,255,255,0.65)", background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}>
{JSON.stringify(baselineConfig, null, 2)}
              </pre>
            </div>
          )}
          {!reproductionSupported && (
            <div className="rounded px-2 py-1.5 text-[10px] font-mono leading-relaxed" style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.20)", color: "rgba(239,68,68,0.85)" }} data-testid="text-reproduce-unsupported">
              Reproduction requires a recorded baseline on Anthropic, Gemini, or OpenAI. {recordedProvider ? `This session ran on '${recordedProvider}'.` : "No recorded provider found."}
            </div>
          )}
          {reproductionSupported && (
            <div className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.55)" }} data-testid="text-reproduce-target">
              Replay target: <span style={{ color: "rgba(0,229,255,0.85)" }}>{recordedProvider}</span> · model <span style={{ color: "rgba(0,229,255,0.85)" }}>{recordedModel}</span> (forced from recorded baseline)
            </div>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={reproductionSupported ? `Your ${recordedProvider} API key (not stored)` : "Reproduction unavailable"}
              disabled={!reproductionSupported}
              className="flex-1 px-2 py-1 rounded text-[11px] font-mono disabled:opacity-50"
              style={{ background: "rgba(0,0,0,0.4)", color: "rgba(255,255,255,0.85)", border: "1px solid rgba(0,229,255,0.20)" }}
              data-testid="input-reproduce-api-key"
            />
            <Button
              onClick={handleReproduce}
              disabled={running || !apiKey.trim() || !reproductionSupported}
              size="sm"
              className="text-[10px] font-mono uppercase tracking-wider h-7 px-3"
              style={{ background: "rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.95)", border: "1px solid rgba(0,229,255,0.40)" }}
              data-testid="button-reproduce-baseline-run"
            >
              {running ? <Loader2 className="w-3 h-3 animate-spin" /> : "Run"}
            </Button>
          </div>
          {error && (
            <div className="text-[10px] font-mono" style={{ color: "rgba(239,68,68,0.85)" }} data-testid="text-reproduce-error">{error}</div>
          )}
          {result && (
            <div className="space-y-2" data-testid="block-reproduce-result">
              <div className="rounded px-2 py-1.5 text-[10px] font-mono" style={{
                background: result.configsMatch ? "rgba(34,197,94,0.05)" : "rgba(239,68,68,0.05)",
                border: `1px solid ${result.configsMatch ? "rgba(34,197,94,0.25)" : "rgba(239,68,68,0.25)"}`,
                color: result.configsMatch ? "rgba(34,197,94,0.90)" : "rgba(239,68,68,0.90)",
              }} data-testid="text-configs-match">
                <div className="font-bold uppercase tracking-wider mb-0.5">
                  Full config match: {result.configsMatch ? "YES" : "NO"}
                </div>
                <div className="opacity-80">
                  {result.configsMatch
                    ? "Provider, model, max_tokens, temperature policy, system-prompt policy, and prompt hash all match the recorded baseline."
                    : `Mismatched fields: ${result.configMismatchFields.join(", ") || "(unknown)"} — reproduction is not byte-identical to the recorded baseline.`}
                </div>
              </div>
              <div className="text-[10px] font-mono" style={{ color: result.promptHashesMatch ? "rgba(34,197,94,0.85)" : "rgba(239,68,68,0.85)" }} data-testid="text-prompt-hash-match">
                Prompt hash match: {result.promptHashesMatch ? "yes — same input was used" : "no — input hashes differ"}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider mb-1" style={{ color: "rgba(255,255,255,0.5)" }}>Original Standard Output</div>
                  <pre className="text-[11px] font-mono whitespace-pre-wrap break-words leading-relaxed px-2 py-2 rounded max-h-[260px] overflow-auto" style={{ color: "rgba(255,255,255,0.7)", background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }} data-testid="text-original-standard-output">
{result.original.standardOutput || originalStandardOutput || "(no output recorded)"}
                  </pre>
                </div>
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider mb-1" style={{ color: "rgba(0,229,255,0.7)" }}>
                    Your Reproduction ({result.reproduced.provider} · {String((result.reproduced.baselineConfig as Record<string, unknown>).model ?? "")})
                  </div>
                  <pre className="text-[11px] font-mono whitespace-pre-wrap break-words leading-relaxed px-2 py-2 rounded max-h-[260px] overflow-auto" style={{ color: "rgba(255,255,255,0.7)", background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.10)" }} data-testid="text-reproduced-output">
{result.reproduced.error ? `[error] ${result.reproduced.error}` : (result.reproduced.rawText || "(empty response)")}
                  </pre>
                </div>
              </div>
            </div>
          )}
          <div className="text-[9px] font-mono leading-relaxed" style={{ color: "rgba(255,255,255,0.35)" }}>
            Your key is sent only for this single request and is not stored. The reproduction uses the same recorded config (no system prompt{baselineConfig && typeof (baselineConfig as Record<string, unknown>).maxTokens === "number" ? `, max_tokens ${(baselineConfig as Record<string, unknown>).maxTokens}` : ""}) so any difference is the model's own variance, not ours.
          </div>
        </div>
      )}
    </div>
  );
}

function HomeDepthPreviewPanel({ bullets, userInput, sessionId }: { bullets: string[]; userInput?: string | null; sessionId: number | null }) {
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();

  const handleRunFullAnalysis = async () => {
    if (!userInput || !sessionId || submitting) return;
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
      className="rounded-lg overflow-hidden mt-4"
      style={{
        background: "rgba(0,229,255,0.02)",
        border: "1px solid rgba(0,229,255,0.18)",
      }}
      data-testid="section-depth-preview-home"
    >
      <div className="px-3 py-2 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.04)" }}>
        <Microscope className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.80)" }} />
        <span className="text-[11px] font-mono uppercase tracking-wider font-bold" style={{ color: "rgba(0,229,255,0.85)" }}>
          What Full Analysis Would Uncover
        </span>
        <span className="text-[9px] ml-auto px-1.5 py-0.5 rounded-full" style={{
          background: "rgba(250,204,21,0.08)",
          color: "rgba(250,204,21,0.65)",
          border: "1px solid rgba(250,204,21,0.15)",
        }}>
          <Gauge className="w-2.5 h-2.5 inline mr-0.5" style={{ verticalAlign: "middle" }} />
          EXPRESS
        </span>
      </div>
      <div className="p-3 space-y-2">
        {bullets.map((bullet, idx) => (
          <div key={idx} className="flex gap-2 pl-1" data-testid={`depth-bullet-home-${idx}`}>
            <span className="shrink-0 mt-1.5 w-1.5 h-1.5 rounded-full" style={{ background: "rgba(0,229,255,0.5)" }} />
            <p className="text-[11px] leading-relaxed font-mono" style={{ color: "rgba(255,255,255,0.65)" }}>{bullet}</p>
          </div>
        ))}
        {userInput && sessionId && (
          <div className="pt-2 flex items-center gap-2" style={{ borderTop: "1px solid rgba(0,229,255,0.08)" }}>
            <Button
              onClick={handleRunFullAnalysis}
              disabled={submitting}
              size="sm"
              className="gap-1 text-[10px] font-mono tracking-wider h-7 px-2.5"
              style={{
                background: "rgba(0,229,255,0.15)",
                color: "rgba(0,229,255,0.95)",
                border: "1px solid rgba(0,229,255,0.40)",
              }}
              data-testid="button-run-full-analysis-home"
            >
              {submitting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Microscope className="w-3 h-3" />}
              Run Full Analysis
            </Button>
            <span className="text-[9px] font-mono" style={{ color: "rgba(255,255,255,0.25)" }}>
              Re-submits with full multi-phase verification
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function ComparisonPanels({ status, runState, elapsedSeconds, sessionId, isAdmin, activeTab, etaSecs, onInteractionSignal, interactionSignal, showInteraction, synthesizing: synthesizingProp, userInput, clarificationCountdown, sourceDocumentMeta }: {
  status: PublicStatus | null; runState: RunState; elapsedSeconds: number; sessionId: number | null; isAdmin?: boolean; activeTab?: ResultTab; etaSecs: EtaResult;
  onInteractionSignal?: (signal: StructureInteractionSignal) => void;
  interactionSignal?: StructureInteractionSignal | null;
  showInteraction?: boolean;
  synthesizing?: boolean;
  userInput?: string;
  clarificationCountdown?: number;
  sourceDocumentMeta?: { filename: string; charCount: number | null } | null;
}) {
  const [generatedImage, setGeneratedImage] = useState<{ imageBase64: string; prompt: string } | null>(null);
  const [showIpModal, setShowIpModal] = useState(false);
  const [ipDocument, setIpDocument] = useState<string | null>(null);
  const [innerWorkingsOpen, setInnerWorkingsOpen] = useState(false);
  const [innerWorkingsTrace, setInnerWorkingsTrace] = useState<string | null>(null);
  const [innerWorkingsLoading, setInnerWorkingsLoading] = useState(false);
  const [mobileTab, setMobileTab] = useState<"baseline" | "protocol">("protocol");
  const [baselineExpanded, setBaselineExpanded] = useState(false);
  const [exportingFullPdf, setExportingFullPdf] = useState(false);
  const [reproduceForceOpen, setReproduceForceOpen] = useState(false);
  const reproduceRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  const generateVisualMutation = useMutation({
    mutationFn: async (force: boolean = false) => {
      const url = `/api/sessions/${sessionId}/generate-visual${force ? "?force=true" : ""}`;
      const res = await apiRequest("POST", url);
      return res.json();
    },
    onSuccess: (data) => {
      setGeneratedImage({ imageBase64: data.imageBase64, prompt: data.prompt });
    },
    onError: (err: Error) => {
      toast({ title: "Visual generation failed", description: err.message, variant: "destructive" });
    },
  });

  const ipProtectionMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/ip-protection`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch IP document");
      return res.json();
    },
    onSuccess: (data) => {
      setIpDocument(data.document);
      setShowIpModal(true);
    },
  });

  // Task #1427 — track whether a synthesis retry was just initiated so the
  // protocol panel can show a clear "Retrying synthesis…" note while polling.
  const [isSynthesisRetryPending, setIsSynthesisRetryPending] = useState(false);
  // Guards against clearing the flag before the session has left its
  // pre-retry terminal state. Set to false on retry start, flipped to true
  // the first time we observe a non-terminal runState after the retry call.
  const seenNonTerminalAfterRetryRef = useRef(false);

  const retrySynthesisMutation = useMutation({
    mutationFn: async () => {
      // Use user-accessible endpoint (validates ownership server-side).
      const res = await apiRequest("POST", `/api/sessions/${sessionId}/retry-synthesis`);
      return res.json();
    },
    onSuccess: () => {
      seenNonTerminalAfterRetryRef.current = false;
      setIsSynthesisRetryPending(true);
      toast({ title: "Synthesis retry started", description: "The session will update automatically when synthesis completes." });
    },
    onError: (err: Error) => {
      toast({ title: "Retry failed", description: err.message || "Could not start synthesis retry.", variant: "destructive" });
    },
  });

  // Task #1427 — two-phase lifecycle for the retry-pending flag:
  // Phase 1: wait until we observe a non-terminal runState (session left
  //          its pre-retry "failed" state and entered "running"/synthesizing).
  // Phase 2: once a non-terminal state has been observed, clear the flag as
  //          soon as the session reaches a terminal state again (retry done).
  // Also reset if sessionId changes to prevent stale banner bleed-over.
  useEffect(() => {
    if (!isSynthesisRetryPending) return;
    if (!isTerminalRunState(runState)) {
      seenNonTerminalAfterRetryRef.current = true;
    } else if (seenNonTerminalAfterRetryRef.current) {
      seenNonTerminalAfterRetryRef.current = false;
      setIsSynthesisRetryPending(false);
    }
  }, [runState, isSynthesisRetryPending]);

  // Reset retry banner if the user navigates to a different session.
  useEffect(() => {
    if (isSynthesisRetryPending) {
      seenNonTerminalAfterRetryRef.current = false;
      setIsSynthesisRetryPending(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Auto-expand the baseline panel when the run is terminal and output is available,
  // so users see the comparison without having to manually click "Expand".
  useEffect(() => {
    if (isTerminalRunState(runState) && !!status?.standardOutput) {
      setBaselineExpanded(true);
    }
  }, [runState, status?.standardOutput]);

  // Task #1426 — diagnostic log guard: emit once per sessionId per mount.
  const loggedSessionRef = useRef<number | null>(null);

  const completedCount = status?.completedCount ?? 0;
  const routePhaseCount = status?.routePhaseCount ?? TOTAL_PHASES;
  const synthesizing = synthesizingProp ?? !!status?.synthesisInProgress;
  const hasProgressiveOutput = !!status?.protocolOutput && !status?.protocolComplete && !synthesizing && runState !== "hardlocked" && runState !== "awaiting_clarification" && !containsLiveRefusal(status?.protocolOutput ?? "");

  // Task #1426 — detect provisional fallback state. Conditions mirror the
  // render gate exactly so the log (below) only fires when the block renders.
  const isProvisionalFallback =
    !!status?.protocolOutput &&
    !containsLiveRefusal(status.protocolOutput) &&
    status?.finalPublicAnswerSource === "provisional_baseline_fallback" &&
    !status?.protocolComplete &&
    !synthesizing &&
    runState !== "hardlocked" &&
    runState !== "awaiting_clarification";

  // task #2021 — derived state booleans for state-truth rendering.
  // Note: isTerminal is declared below at its existing site (line 636).
  const publicState = status?.publicState ?? null;
  // Named boolean for the certified path. publicState has type
  // "certified" | "advisory" | "withheld" | null — "grounded_certified" is not
  // a publicState value; it surfaces through publicOutcome?.kind in the
  // CertificationSeal/Badge components instead.
  const isCertifiedLikeState = publicState === "certified";
  const hasUsableProtocolAnswer =
    !!status?.protocolOutput &&
    !isCannedNoUsableAnswerEnvelope(status.protocolOutput);
  // "withheld" is an outputStatus/publicState value, not a RunState.
  // Hard-unavailable = RunStates that have their own dedicated render branches.
  const isHardUnavailableState =
    runState === "failed" ||
    runState === "knowledge_gap" ||
    runState === "hardlocked";

  // Task #1426 — emit diagnostic log once per sessionId per mount via ref guard.
  // useEffect runs after paint so it never fires twice in strict-mode double-invoke.
  useEffect(() => {
    if (!isProvisionalFallback || sessionId === null) return;
    if (loggedSessionRef.current === sessionId) return;
    loggedSessionRef.current = sessionId;
    console.log(
      `[protocol-ui] provisional baseline fallback rendered sessionId=${sessionId} publicationState=${status?.publicState ?? null} finalPublicAnswerSource=provisional_baseline_fallback`,
    );
  }, [isProvisionalFallback, sessionId, status?.publicState]);

  const stageLabel = useMemo(() => {
    if (synthesizing) return "Synthesizing final answer";
    if (completedCount < 1) return "Initializing analysis";
    const pct = completedCount / Math.max(routePhaseCount, 1);
    if (pct < 0.35) return "Analyzing";
    if (pct < 0.7) return "Validating";
    return "Final checks";
  }, [completedCount, routePhaseCount, synthesizing]);

  const fmtTime = (secs: number) => {
    if (!Number.isFinite(secs) || secs < 0) return "0s";
    const rounded = Math.round(secs);
    const m = Math.floor(rounded / 60);
    const s = rounded % 60;
    return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
  };

  const smoothProgress = useMemo(() => {
    if (routePhaseCount <= 0) return 0;
    if (runState !== "running") return completedCount / routePhaseCount;
    return Math.min((completedCount + 0.5) / routePhaseCount, 1);
  }, [completedCount, routePhaseCount, runState]);

  const standardLoading = status?.standardLoading;
  const revealedStandardOutput = status?.standardOutput ?? null;

  // Task #660: derive honest panel label from baselineSourceType.
  // "raw" (or null/undefined for legacy sessions) → "Standard AI Response"
  // "formatted" → "Standard Response (Formatted)" — META_RESPONSE pre-built reply
  // "recovered_partial" → "Recovered Baseline"
  // "unavailable" → "Baseline Unavailable"
  const baselineSourceType = status?.baselineSourceType ?? null;
  const baselinePanelLabel = (() => {
    switch (baselineSourceType) {
      case "formatted": return "Standard Response (Formatted)";
      case "recovered_partial": return "Recovered Baseline";
      case "unavailable": return "Baseline Unavailable";
      case "summary": return "Baseline Summary";
      case "fallback": return "Baseline Fallback";
      case "raw":
      default: return "Standard AI First-Pass";
    }
  })();
  const baselinePanelSubtitle = (() => {
    switch (baselineSourceType) {
      case "formatted": return "Pre-built response returned for system-level input.";
      case "recovered_partial": return "Baseline recovered from a stalled or interrupted session.";
      case "unavailable": return "Standard AI response was not available for this run.";
      case "summary": return "Summarized baseline output.";
      case "fallback": return "Fallback output substituted for standard response.";
      case "raw":
      default: return "Direct, unvalidated single-pass call to the same underlying AI provider — no review, no post-processing. Responds immediately.";
    }
  })();

  const isTerminal = isTerminalRunState(runState);
  // task #2021 — sessions that are terminal but have no usable protocol answer.
  // !isHardUnavailableState guard required: hard states (knowledge_gap, failed,
  // withheld, hardlocked) are handled by their own earlier branches.
  const isUnavailableTerminalResult =
    isTerminal &&
    (isHardUnavailableState ||
      (!!status?.protocolComplete && !hasUsableProtocolAnswer));
  const showSection = (tab: ResultTab) => !activeTab || activeTab === tab;

  // Task #1100: visually de-emphasize the baseline panel — never let it match
  // the validated panel's cyan accent in any state. Use a neutral/amber palette
  // (consistent with the unvalidated warning) during the running state.
  const baselineWarningVisible = shouldShowBaselineWarning(baselineSourceType);
  const baselineAccentColor = baselineWarningVisible
    ? "rgba(245,158,11,0.85)"
    : "rgba(255,255,255,0.45)";
  const baselineAccentBg = baselineWarningVisible
    ? "rgba(245,158,11,0.06)"
    : "rgba(255,255,255,0.04)";
  const baselineAccentBorder = baselineWarningVisible
    ? "rgba(245,158,11,0.20)"
    : "rgba(255,255,255,0.10)";
  const baselineHeaderBorder = baselineWarningVisible
    ? "rgba(245,158,11,0.12)"
    : "rgba(255,255,255,0.06)";
  const baselinePanel = (
    <div className="rounded-lg overflow-hidden flex flex-col transition-all duration-500"
      role="region"
      aria-label="Unvalidated model output — comparison only."
      style={{
        background: "rgba(20,17,14,0.75)",
        border: "1px solid rgba(255,255,255,0.08)",
        boxShadow: "none",
      }}
      data-testid="panel-standard-ai">
      <div className="px-3 py-2 border-b flex flex-col gap-0.5 shrink-0 cursor-pointer"
        style={{ borderColor: baselineHeaderBorder, background: "rgba(0,0,0,0.15)" }}
        onClick={() => setBaselineExpanded(v => !v)}
        data-testid="toggle-baseline-panel">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className={`w-1.5 h-1.5 rounded-full transition-all duration-500 ${runState === "running" ? "animate-pulse" : ""}`}
              style={{ background: runState === "running" ? baselineAccentColor : "rgba(255,255,255,0.15)" }} />
            <span className="text-sm font-semibold tracking-wide" data-testid="label-baseline-source-type" style={{ color: "rgba(255,255,255,0.55)" }}>{baselinePanelLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            {runState === "running" ? (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono px-1.5 py-0.5 rounded"
                style={{ background: baselineAccentBg, border: `1px solid ${baselineAccentBorder}`, color: baselineAccentColor }}>
                {revealedStandardOutput ? "READY" : <><Loader2 className="w-2 h-2 animate-spin" />Rendering response…</>}
              </span>
            ) : (
              <span className="text-[12px] font-mono px-1.5 py-0.5 rounded" style={{ color: "rgba(255,255,255,0.18)", border: "1px solid rgba(255,255,255,0.06)" }}>BASELINE</span>
            )}
            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded flex items-center gap-1" style={{ color: "rgba(255,255,255,0.30)", border: "1px solid rgba(255,255,255,0.06)" }}>
              {baselineExpanded ? <><ChevronDown className="w-3 h-3" />Collapse</> : <><ChevronRight className="w-3 h-3" />Expand</>}
            </span>
          </div>
        </div>
        <span className="text-[10px] font-mono leading-tight pl-3.5" data-testid="subtitle-baseline-source-type" style={{ color: "rgba(255,255,255,0.30)" }}>
          {baselinePanelSubtitle}
        </span>
      </div>
      {baselineExpanded && (
        <>
          {/* Task #1193 — Baseline display contract.
              The unvalidated-baseline warning renders unconditionally
              whenever the baseline panel exposes a body. The previous
              `baselineWarningVisible` gate suppressed the warning for
              source types like `summary` / `fallback` / `recovered_partial`
              even though those bodies still pass through the raw-baseline
              slot — exactly the surface the public-viewer separation
              contract requires marked. The shouldShowBaselineWarning
              suppressor still drops the warning when there is no body
              (`unavailable`). */}
          {revealedStandardOutput && (
            <div className="px-3 pt-3">
              <BaselineUnvalidatedWarning sourceType={baselineSourceType} />
            </div>
          )}
          <div className="flex-1 p-3 min-h-[120px] flex flex-col overflow-auto" style={{ maxHeight: "600px" }}>
            {status?.standardError && !status?.standardOutput ? (() => {
              const reason = status.baselineFailureReason ?? null;
              const isKeyError = reason === "missing_key";
              const isTransientError = reason === "transient";
              return (
                <div className="flex flex-col items-center justify-center flex-1 gap-1.5 text-center px-2" data-testid="baseline-error-single-run">
                  {isKeyError ? (
                    <KeyRound className="w-3.5 h-3.5" style={{ color: "rgba(245,158,11,0.55)" }} />
                  ) : isTransientError ? (
                    <RefreshCw className="w-3.5 h-3.5" style={{ color: "rgba(245,158,11,0.55)" }} />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-white/30" />
                  )}
                  <span className="text-[12px] font-mono" style={{ color: isKeyError || isTransientError ? "rgba(245,158,11,0.65)" : "rgba(255,255,255,0.40)" }}>
                    {status.standardError}
                  </span>
                  {isKeyError && (
                    <span className="text-[11px] font-mono text-white/30">Protocol analysis is unaffected.</span>
                  )}
                </div>
              );
            })() : status?.standardLoading ? (
              <div className="flex items-center gap-2 text-[12px] text-white/55 m-auto font-mono">
                <Loader2 className="w-3 h-3 animate-spin" />Generating...
              </div>
            ) : revealedStandardOutput ? (
              <>
                <BaselineMarkdown text={revealedStandardOutput} testId="baseline-output-text" />
              </>
            ) : runState === "running" ? (
              <div className="flex flex-col items-center justify-center flex-1 gap-2">
                <Loader2 className="w-4 h-4 animate-spin" style={{ color: baselineAccentColor }} />
                <span className="text-[12px] font-mono" style={{ color: baselineAccentColor }}>
                  {completedCount < 1 ? "Generating..." : "Processing..."}
                </span>
                <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: baselineAccentBg }}>
                  <div className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${Math.max(5, smoothProgress * 100)}%`, background: baselineAccentColor }} />
                </div>
              </div>
            ) : isTerminal ? (
              <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/50">
                Baseline output was not available for this session.
              </div>
            ) : (
              <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/55">Awaiting input...</div>
            )}
          </div>
          <div className="px-3 pb-2.5 flex items-center gap-2">
            {[["Speed", "Fast"], ["Structure", "None"], ["Validation", "None"]].map(([l, v]) => (
              <div key={l} className="flex-1 py-1 rounded text-center" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)" }}>
                <div className="text-[12px] font-mono text-white/55 uppercase tracking-wider">{l}</div>
                <div className="text-[12px] font-mono text-white/60 font-semibold">{v}</div>
              </div>
            ))}
          </div>
          <ReproduceBaselineSection
            sessionId={sessionId}
            baselineConfig={status?.baselineConfig ?? null}
            originalStandardOutput={revealedStandardOutput}
            comparisonFormattingNote={status?.comparisonFormattingNote ?? null}
            isTerminal={isTerminal}
            forceOpen={reproduceForceOpen}
            wrapperRef={reproduceRef}
          />
        </>
      )}
    </div>
  );

  const protocolPanel = (
      <div className="rounded-lg overflow-hidden flex flex-col transition-all duration-500"
        style={{
          background: runState === "hardlocked" ? "rgba(30,8,8,0.5)" : runState === "knowledge_gap" ? "rgba(30,20,0,0.5)" : "rgba(10,12,18,0.65)",
          border: `1px solid ${runState === "hardlocked" ? "rgba(239,68,68,0.18)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.22)" : runState === "completed" ? "rgba(0,229,255,0.88)" : synthesizing ? "rgba(0,229,255,0.45)" : "rgba(0,229,255,0.10)"}`,
          boxShadow: runState === "completed" ? "0 0 24px rgba(0,229,255,0.08)" : runState === "hardlocked" ? "0 0 24px rgba(239,68,68,0.04)" : runState === "knowledge_gap" ? "0 0 24px rgba(245,158,11,0.04)" : synthesizing ? "0 0 20px rgba(0,229,255,0.05)" : "none",
        }}
        data-testid="panel-resonance">
        <div className="px-3 py-2 border-b flex flex-col gap-1 shrink-0"
          style={{
            borderColor: runState === "hardlocked" ? "rgba(239,68,68,0.12)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.12)" : "rgba(0,229,255,0.08)",
            background: runState === "hardlocked" ? "rgba(30,8,8,0.3)" : runState === "knowledge_gap" ? "rgba(30,20,0,0.3)" : "rgba(0,229,255,0.03)",
          }}>
          <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-3 h-3" style={{ color: runState === "hardlocked" ? "rgba(239,68,68,0.65)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.65)" : "rgba(0,229,255,0.88)" }} />
            <span className="font-orbitron text-sm tracking-wider" style={{ color: runState === "hardlocked" ? "rgba(239,68,68,0.7)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.7)" : publicState === "advisory" ? "rgba(245,158,11,0.88)" : "rgba(0,229,255,0.88)" }}>
              {!isAdmin
                ? (isCertifiedLikeState && hasUsableProtocolAnswer
                    ? "Validated Analysis"
                    : publicState === "advisory" && hasUsableProtocolAnswer
                    ? "Review Recommended"
                    : status?.protocolComplete
                    ? "Analysis Complete"
                    : "Deep Analysis")
                : (publicState === "advisory" && hasUsableProtocolAnswer
                    ? "Review Recommended"
                    : status?.protocolComplete
                    ? "Validated Analysis"
                    : "Deep Analysis")}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {runState === "hardlocked" && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-1.5 py-0.5 rounded"
                style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)", color: "rgba(239,68,68,0.75)" }}>
                <Lock className="w-2 h-2" />LOCKED
              </span>
            )}
            {runState === "knowledge_gap" && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-1.5 py-0.5 rounded"
                style={{ background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.30)", color: "rgba(245,158,11,0.85)" }}
                data-testid="badge-knowledge-gap">
                <AlertTriangle className="w-2 h-2" />KNOWLEDGE GAP
              </span>
            )}
            {status?.protocolComplete && (() => {
              // task #2021 — Constraint C: advisory sessions never show "COMPLETED — NEEDS REVIEW".
              const qualityPassed = isQualityGatePassed(status?.qualityGatePassed, status?.integrityScore, publicState);
              const isAdvisory = publicState === "advisory";
              type CfgShape = { bg: string; border: string; color: string; label: string; icon: React.ReactNode };
              let cfg: CfgShape;
              if (isAdvisory && !hasUsableProtocolAnswer) {
                cfg = { bg: "rgba(245,158,11,0.10)", border: "rgba(245,158,11,0.30)", color: "rgba(245,158,11,0.70)", label: "No Answer", icon: <AlertTriangle className="w-2 h-2" /> };
              } else if (isAdvisory) {
                cfg = { bg: "rgba(245,158,11,0.10)", border: "rgba(245,158,11,0.30)", color: "rgba(245,158,11,0.70)", label: "Review Recommended", icon: <AlertTriangle className="w-2 h-2" /> };
              } else if (qualityPassed === true) {
                cfg = { bg: "rgba(0,229,255,0.10)", border: "rgba(0,229,255,0.38)", color: "rgba(0,229,255,0.92)", label: "Validated", icon: <CheckCircle2 className="w-2 h-2" /> };
              } else {
                // qualityPassed === false or null on non-advisory → conservative amber
                cfg = { bg: "rgba(255,191,0,0.10)", border: "rgba(255,191,0,0.30)", color: "rgba(255,191,0,0.70)", label: "Review Recommended", icon: <AlertTriangle className="w-2 h-2" /> };
              }
              return (
                <span className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-1.5 py-0.5 rounded"
                  style={{ background: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.color }}>
                  {cfg.icon}{cfg.label}
                </span>
              );
            })()}
            {/* Task #888 — synthesizing chrome is suppressed on every
                terminal run state. Once the run is locked, the Run
                Outcome card is the single source of truth for the
                user-facing verdict. */}
            {synthesizing && !isTerminal && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono px-1.5 py-0.5 rounded animate-pulse"
                style={{ background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.30)", color: "rgba(0,229,255,0.92)" }}
                data-testid="badge-synthesizing">
                <Loader2 className="w-2 h-2 animate-spin" />SYNTHESIZING
              </span>
            )}
            {runState === "running" && !synthesizing && !hasProgressiveOutput && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono px-1.5 py-0.5 rounded"
                style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.88)" }}>
                <Loader2 className="w-2 h-2 animate-spin" />{stageLabel.toUpperCase()}
              </span>
            )}
            {runState === "running" && !synthesizing && hasProgressiveOutput && (
              isAdmin ? (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-mono px-1.5 py-0.5 rounded"
                  style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.88)" }}>
                  {completedCount}/{routePhaseCount}
                  {elapsedSeconds > 0 && <span className="opacity-50">{fmtTime(elapsedSeconds)}</span>}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[12px] font-mono px-1.5 py-0.5 rounded"
                  style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.88)" }}>
                  <Loader2 className="w-2 h-2 animate-spin" />{stageLabel.toUpperCase()}
                </span>
              )
            )}
          </div>
          </div>
          {sourceDocumentMeta && (
            <div className="flex items-center gap-2 pt-0.5" data-testid="row-source-document-protocol">
              <span
                className="inline-flex items-center gap-1 text-[11px] font-mono px-1.5 py-0.5 rounded"
                style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.18)", color: "rgba(0,229,255,0.70)" }}
                data-testid="badge-source-document-protocol"
              >
                <FileText className="w-2.5 h-2.5" />
                SOURCE DOCUMENT
              </span>
              <span className="text-[11px] font-mono truncate max-w-[180px]" style={{ color: "rgba(255,255,255,0.60)" }} data-testid="text-source-document-filename-protocol">
                {sourceDocumentMeta.filename}
              </span>
              {sourceDocumentMeta.charCount != null && (
                <span className="text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }} data-testid="text-source-document-charcount-protocol">
                  {sourceDocumentMeta.charCount.toLocaleString()} chars
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex-1 p-3 min-h-[120px] flex flex-col overflow-auto" style={{ maxHeight: "600px" }}>
          {runState === "knowledge_gap" ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center px-4" data-testid="panel-knowledge-gap">
              <AlertTriangle className="w-6 h-6" style={{ color: "rgba(245,158,11,0.6)" }} />
              <span className="text-[12px] font-mono font-bold" style={{ color: "rgba(245,158,11,0.7)" }}>Knowledge Gap Detected</span>
              <span className="text-[12px] font-mono max-w-full sm:max-w-[300px] leading-relaxed" style={{ color: "rgba(245,158,11,0.45)" }}>
                The AI model does not have sufficient training data on this subject. This is not a content violation. The model simply lacks information about this topic.
              </span>
              {status?.standardOutput && (
                // Task #1193 — knowledge-gap baseline render is now an
                // explicitly-marked raw comparison panel. The previous
                // "MODEL RESPONSE" label promoted standardOutput as if it
                // were the protocol answer; per the public viewer
                // baseline-separation contract every public render of
                // standardOutput must surface the binding warning copy.
                <div className="mt-2 w-full text-left rounded-lg p-3 flex flex-col gap-2" style={{ background: "rgba(245,158,11,0.04)", border: "1px solid rgba(245,158,11,0.12)" }} data-testid="knowledge-gap-baseline-comparison">
                  <BaselineUnvalidatedWarning sourceType={baselineSourceType} variant="compact" />
                  <pre className="text-[12px] font-mono whitespace-pre-wrap break-words leading-relaxed" style={{ color: "rgba(255,255,255,0.55)" }}>{status.standardOutput}</pre>
                </div>
              )}
            </div>
          ) : runState === "hardlocked" && !status?.protocolOutput && !isAdmin && status?.standardOutput ? (
            // Task #1193 — withheld / hardlocked fallback contract.
            // The previous behavior surfaced standardOutput as the SOLE
            // primary visible body when the gate hardlocked and the
            // protocol body was absent (only a small "Unvalidated: review
            // did not complete" caption was attached). That promoted raw
            // baseline as recovery, which the contract forbids. Baseline
            // is now collapsed into a clearly-labeled comparison block
            // beneath the canonical "Content Rejected" hardlock state so
            // the viewer never sees raw baseline as the answer.
            <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center" data-testid="panel-hardlocked-no-protocol">
              <Lock className="w-6 h-6" style={{ color: "rgba(239,68,68,0.5)" }} />
              <span className="text-[12px] font-mono font-bold" style={{ color: "rgba(239,68,68,0.6)" }}>Content Rejected</span>
              <span className="text-[12px] text-white/50 font-mono max-w-full sm:max-w-[260px]">This submission could not be cleared for output. The validated protocol answer is not available.</span>
              <details className="w-full mt-2 text-left" data-testid="details-hardlocked-baseline-comparison">
                <summary className="cursor-pointer text-[11px] font-mono px-2 py-1 rounded" style={{ color: "rgba(245,158,11,0.7)", background: "rgba(245,158,11,0.04)", border: "1px solid rgba(245,158,11,0.12)" }}>
                  Show raw baseline (unvalidated comparison)
                </summary>
                <div className="mt-2 rounded-lg p-3 flex flex-col gap-2" style={{ background: "rgba(245,158,11,0.04)", border: "1px solid rgba(245,158,11,0.12)" }}>
                  <BaselineUnvalidatedWarning sourceType={baselineSourceType} variant="compact" />
                  <pre className="text-[12px] font-mono whitespace-pre-wrap break-words leading-relaxed" style={{ color: "rgba(255,255,255,0.55)" }} data-testid="text-hardlocked-baseline">{status.standardOutput}</pre>
                </div>
              </details>
            </div>
          ) : runState === "hardlocked" && !status?.protocolOutput ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-center">
              <Lock className="w-6 h-6" style={{ color: "rgba(239,68,68,0.5)" }} />
              <span className="text-[12px] font-mono font-bold" style={{ color: "rgba(239,68,68,0.6)" }}>Content Rejected</span>
              <span className="text-[12px] text-white/50 font-mono max-w-full sm:max-w-[260px]">This submission could not be cleared for output.</span>
            </div>
          ) : runState === "awaiting_clarification" ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center px-4" data-testid="panel-awaiting-clarification">
              <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.25)" }}>
                <AlertTriangle className="w-5 h-5" style={{ color: "rgba(245,158,11,0.85)" }} />
              </div>
              <span className="text-[13px] font-semibold tracking-wide" style={{ color: "rgba(245,158,11,0.92)" }}>
                Analysis Paused
              </span>
              <span className="text-[11px] font-mono max-w-[320px] leading-relaxed" style={{ color: "rgba(255,255,255,0.45)" }}>
                Answering the question above will resume the analysis.
              </span>
              {clarificationCountdown !== undefined && (
                <div data-testid="text-clarification-countdown-panel" className="text-[11px] font-mono font-semibold tabular-nums" style={{ color: clarificationCountdown === 0 ? "rgba(255,255,255,0.50)" : "rgba(245,158,11,0.80)" }}>
                  {clarificationCountdown === 0
                    ? "Resuming analysis…"
                    : `Auto-resumes in ${Math.floor(clarificationCountdown / 60)}:${String(clarificationCountdown % 60).padStart(2, "0")}`}
                </div>
              )}
            </div>
          ) : synthesizing && !isTerminal ? (
            (() => {
              const steps = status?.synthesisProgressSteps ?? [];
              const completedSteps = steps.filter(s => s.status === "complete").length;
              const failedSteps = steps.filter(s => s.status === "failed").length;
              const runningStep = steps.find(s => s.status === "running");
              const elapsedSyn = steps.length > 0
                ? Math.floor((Date.now() - Math.min(...steps.map(s => s.startedAt))) / 1000)
                : elapsedSeconds;
              const longWait = elapsedSyn > 180;
              return (
                <div className="flex flex-col items-center justify-start flex-1 gap-3 text-center px-4 pt-4" data-testid="synthesis-placeholder">
                  {/* Task #1427 — retry-pending banner shown inside synthesizing placeholder */}
                  {isSynthesisRetryPending && (
                    <div
                      className="flex items-center gap-2 w-full max-w-[360px] px-3 py-2 rounded-lg text-left"
                      style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.22)" }}
                      data-testid="banner-synthesis-retry-pending"
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" style={{ color: "rgba(0,229,255,0.80)" }} />
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-semibold font-mono" style={{ color: "rgba(0,229,255,0.92)" }}>
                          Retrying synthesis…
                        </p>
                        <p className="text-[11px] font-mono leading-snug mt-0.5" style={{ color: "rgba(255,255,255,0.40)" }}>
                          Re-running synthesis using existing phase outputs. This typically takes under a minute.
                        </p>
                      </div>
                    </div>
                  )}
                  <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.20)" }}>
                    <Loader2 className="w-5 h-5 animate-spin" style={{ color: "rgba(0,229,255,0.90)" }} />
                  </div>
                  <span className="text-[13px] font-semibold tracking-wide" style={{ color: "rgba(0,229,255,0.92)" }} data-testid="synthesis-heading">
                    Synthesizing Final Analysis
                  </span>
                  <span className="text-[11px] font-mono max-w-[320px] leading-relaxed" style={{ color: "rgba(255,255,255,0.45)" }}>
                    {steps.length === 0
                      ? "Multi-phase reasoning is complete. Compiling the validated final answer."
                      : runningStep
                        ? `Currently: ${runningStep.name.toLowerCase()}.`
                        : "Finishing the validated final answer."}
                  </span>
                  {steps.length > 0 ? (
                    <div className="flex flex-col gap-1 mt-1 w-full max-w-[360px] text-left" data-testid="synthesis-step-list">
                      {steps.map((step) => {
                        const isDone = step.status === "complete";
                        const isFailed = step.status === "failed";
                        const isRunning = step.status === "running";
                        const color = isFailed
                          ? "rgba(248,113,113,0.85)"
                          : isDone
                            ? "rgba(0,229,255,0.55)"
                            : "rgba(0,229,255,0.95)";
                        const Icon = isFailed ? AlertCircle : isDone ? CheckCircle2 : Loader2;
                        return (
                          <div
                            key={step.id}
                            className="flex items-start gap-2 text-[11px] font-mono leading-snug"
                            style={{ color }}
                            data-testid={`synthesis-step-${step.id}`}
                          >
                            <Icon className={`w-3 h-3 mt-0.5 shrink-0 ${isRunning ? "animate-spin" : ""}`} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span>{step.name}</span>
                                {step.count && (
                                  <span className="text-[10px]" style={{ color: "rgba(255,255,255,0.35)" }}>
                                    {step.count.current}/{step.count.total}
                                  </span>
                                )}
                              </div>
                              {step.sanitizedSummary && (isDone || isFailed) && (
                                <div className="text-[10px] mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
                                  {step.sanitizedSummary}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5 mt-1">
                      <div className="flex items-center gap-2 text-[11px] font-mono" style={{ color: "rgba(0,229,255,0.65)" }}>
                        <CheckCircle2 className="w-3 h-3" />
                        Reasoning complete
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-mono" style={{ color: "rgba(0,229,255,0.90)" }}>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Final synthesis starting
                      </div>
                    </div>
                  )}
                  <span className="text-[10px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.25)" }} data-testid="synthesis-progress-meta">
                    {steps.length > 0
                      ? `${completedSteps} of ${steps.length} step${steps.length === 1 ? "" : "s"} complete${failedSteps > 0 ? ` · ${failedSteps} retried` : ""}`
                      : typeof etaSecs === "number" && Number.isFinite(etaSecs) && etaSecs > 5
                        ? `~${fmtTime(etaSecs)} remaining. The result will appear automatically.`
                        : etaSecs === "imminent"
                          ? "Any moment… The result will appear automatically."
                          : "Usually under 1 minute. The result will appear automatically."}
                  </span>
                  {longWait && (
                    <span
                      className="text-[10px] font-mono mt-1 max-w-[340px] leading-relaxed"
                      style={{ color: "rgba(245,158,11,0.70)" }}
                      data-testid="synthesis-long-wait-notice"
                    >
                      {runningStep
                        ? `Still working on "${runningStep.name.toLowerCase()}". Complex prompts can take a few extra minutes — the page will update on its own.`
                        : "Synthesis is taking longer than usual. Complex prompts can take a few extra minutes — the page will update on its own."}
                    </span>
                  )}
                </div>
              );
            })()
          ) : isUnavailableTerminalResult && !isHardUnavailableState ? (
            // task #2021 — advisory+canned-envelope: terminal session with no usable answer.
            // !isHardUnavailableState guard ensures knowledge_gap/hardlocked/withheld/failed
            // are never caught here — they have their own earlier branches.
            <div className="flex flex-col items-center justify-center flex-1 gap-3 py-6 px-4 text-center" data-testid="no-usable-answer-card">
              <div className="w-12 h-12 rounded-full border flex items-center justify-center"
                style={{ borderColor: "rgba(245,158,11,0.40)", background: "rgba(245,158,11,0.05)" }}>
                <AlertTriangle className="w-5 h-5" style={{ color: "rgba(245,158,11,0.75)" }} />
              </div>
              <div>
                <div className="font-orbitron text-[13px] tracking-[0.15em] font-bold mb-1" style={{ color: "rgba(245,158,11,0.90)" }}>No Usable Answer</div>
                <div className="text-[12px] font-mono" style={{ color: "rgba(255,255,255,0.45)" }}>
                  A result was produced, but one or more validation signals were reduced.
                </div>
              </div>
            </div>
          ) : status?.protocolComplete && hasUsableProtocolAnswer ? (
            (() => {
              const completedReport = buildFullRunReport({ sessionId, userInput, status, runState });
              const { cleanOutput, depthBullets } = parseDepthPreview(completedReport.protocolOutput.rawOutput);
              const normalizedOutput = normalizeRawProtocolText(cleanOutput);
              const isAdvisoryOutput = publicState === "advisory";
              const bannerColor = isAdvisoryOutput ? "rgba(245,158,11,0.90)" : "rgba(0,229,255,0.90)";
              const bannerBg = isAdvisoryOutput ? "rgba(245,158,11,0.04)" : "rgba(0,229,255,0.04)";
              const bannerBorder = isAdvisoryOutput ? "1px solid rgba(245,158,11,0.15)" : "1px solid rgba(0,229,255,0.15)";
              const heroShieldColor = isAdvisoryOutput ? "rgba(245,158,11,0.80)" : "rgba(0,229,255,0.80)";
              const heroBg = isAdvisoryOutput ? "rgba(245,158,11,0.020)" : "rgba(0,229,255,0.025)";
              const heroBorder = isAdvisoryOutput ? "1px solid rgba(245,158,11,0.18)" : "1px solid rgba(0,229,255,0.18)";
              const heroBorderLeft = isAdvisoryOutput ? "3px solid rgba(245,158,11,0.60)" : "3px solid rgba(0,229,255,0.75)";
              return (
                <>
                  <div className="mb-3 px-3 py-2 rounded-lg flex items-center gap-2" style={{ background: bannerBg, border: bannerBorder }} data-testid="completion-banner">
                    <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: bannerColor }} />
                    <div>
                      <span className="text-[12px] font-semibold" style={{ color: bannerColor }}>
                        {isAdvisoryOutput ? "Advisory output ready" : "Final analysis ready"}
                      </span>
                      {isAdvisoryOutput && (
                        <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(255,255,255,0.45)" }}>
                          A result was produced, but one or more validation signals were reduced.
                        </span>
                      )}
                      {!isAdvisoryOutput && (status?.standardOutput ? (
                        <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(255,255,255,0.35)" }}>
                          A standard AI response is shown alongside for comparison.
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono ml-2 flex items-center gap-1" style={{ color: "rgba(245,158,11,0.65)" }} data-testid="banner-baseline-failed">
                          <AlertTriangle className="w-3 h-3 shrink-0 inline" />
                          Baseline generation failed — standard AI response unavailable.
                        </span>
                      ))}
                    </div>
                  </div>
                  <div
                    className="rounded-xl mb-3"
                    style={{
                      background: heroBg,
                      border: heroBorder,
                      borderLeft: heroBorderLeft,
                      padding: "20px 18px 20px 20px",
                      boxShadow: "0 0 20px rgba(0,229,255,0.04)",
                    }}
                    data-testid="hero-validated-output"
                  >
                    <div className="flex items-center gap-2 mb-3">
                      <Shield className="w-3.5 h-3.5 shrink-0" style={{ color: heroShieldColor }} />
                      <span className="font-orbitron text-[11px] tracking-[0.18em] uppercase" style={{ color: heroShieldColor }}>
                        {isAdvisoryOutput ? "Review Recommended" : "Validated Analysis"}
                      </span>
                    </div>
                    <ProtocolMarkdown text={normalizedOutput} textColor="rgba(255,255,255,0.82)" fontSize="13px" testId="protocol-output-completed" />
                  </div>
                  {depthBullets.length > 0 && (
                    <HomeDepthPreviewPanel bullets={depthBullets} userInput={userInput} sessionId={sessionId} />
                  )}
                </>
              );
            })()
          ) : !isTerminal && status?.protocolOutput && !containsLiveRefusal(status.protocolOutput) ? (
            (() => {
              // Task #1426 — provisional fallback guard.
              // containsLiveRefusal already cleared above so true refusal/safety states
              // are never masked. If source is provisional_baseline_fallback, render a
              // distinctive warning block and suppress ALL baseline-derived body text.
              if (isProvisionalFallback) {
                const canRetryProvisional = completedCount > 0 && sessionId !== null;
                return (
                  <div className="flex flex-col flex-1 gap-3" data-testid="panel-provisional-fallback">
                    <div className="flex items-start gap-3 p-3 rounded-lg" style={{ background: "rgba(245,158,11,0.05)", border: "1px solid rgba(245,158,11,0.20)" }}>
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "rgba(245,158,11,0.75)" }} />
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-semibold font-mono mb-1" style={{ color: "rgba(245,158,11,0.90)" }} data-testid="text-provisional-fallback-heading">
                          Deep analysis did not produce a unique result
                        </p>
                        <p className="text-[11px] font-mono leading-relaxed" style={{ color: "rgba(255,255,255,0.45)" }} data-testid="text-provisional-fallback-body">
                          The standard AI baseline is the only output available for this run. The comparison panel on the left contains that result.
                        </p>
                      </div>
                    </div>
                    {canRetryProvisional && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => retrySynthesisMutation.mutate()}
                          disabled={retrySynthesisMutation.isPending}
                          className="text-[11px] font-mono h-7 gap-1.5"
                          style={{ borderColor: "rgba(245,158,11,0.30)", color: "rgba(245,158,11,0.85)" }}
                          data-testid="button-retry-synthesis-provisional"
                        >
                          {retrySynthesisMutation.isPending
                            ? <Loader2 className="w-3 h-3 animate-spin" />
                            : <RefreshCw className="w-3 h-3" />
                          }
                          Retry Synthesis
                        </Button>
                        <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.25)" }}>
                          Re-runs synthesis using existing phase outputs
                        </span>
                      </div>
                    )}
                  </div>
                );
              }

              const { cleanOutput } = parseDepthPreview(status.protocolOutput);
              const normalizedOutput = normalizeRawProtocolText(cleanOutput);
              return (
                <>
                  <ProtocolMarkdown text={normalizedOutput} textColor="rgba(255,255,255,0.70)" fontSize="12px" testId="protocol-output-progressive" />
                  {hasProgressiveOutput && (
                    <div className="mt-2 pt-2 flex items-center justify-between gap-2 text-[12px] font-mono" style={{ borderTop: "1px solid rgba(0,229,255,0.06)", color: "rgba(0,229,255,0.88)" }}>
                      <span className="flex items-center gap-1.5">
                        <Loader2 className="w-2.5 h-2.5 animate-spin" style={{ color: "rgba(0,229,255,0.92)" }} />
                        {completedCount}/{routePhaseCount} · {stageLabel.toLowerCase()}
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {elapsedSeconds > 0 && <span className="text-white/55">{fmtTime(elapsedSeconds)} elapsed</span>}
                        {etaSecs === "calculating" && <span style={{ color: "rgba(0,229,255,0.38)" }}>Calculating…</span>}
                        {etaSecs === "imminent" && <span style={{ color: "rgba(0,229,255,0.38)" }}>Any moment…</span>}
                        {typeof etaSecs === "number" && etaSecs > 5 && <span style={{ color: "rgba(0,229,255,0.38)" }}>~{fmtTime(etaSecs)} left</span>}
                      </span>
                    </div>
                  )}
                </>
              );
            })()
          ) : runState === "failed" ? (
            (() => {
              // Determine the specific failure state for clear provenance labeling.
              const phasesCompleted = completedCount;
              const totalPhases = routePhaseCount;
              const synthFailed = status?.synthesisPassed === false;
              const baselineAvailable = !!status?.standardOutput;
              const emergencyOutput = status?.emergencyFallbackOutput;
              const emergencyLabel = status?.emergencyFallbackLabel ?? "Fallback Output";
              const failureReason = status?.synthesisFailureReason;
              // Retry is available to any session owner (server validates ownership).
              // Gated on synthesis-failure evidence: synthesisPassed === false or
              // synthesisFailureReason present — prevents showing retry for plain phase failures.
              const retryCount = status?.synthesisRetryCount ?? 0;
              const hasSynthesisFailureEvidence = synthFailed || !!failureReason;
              const canRetry = phasesCompleted > 0 && sessionId !== null && hasSynthesisFailureEvidence;

              // Four failure states (in priority order):
              // 1. All phases completed + synthesis explicitly failed → retry is possible
              // 2. Some phases completed + synthesis failed → partial data, retry possible
              // 3. Phases didn't all complete → phase-level failure, no synthesis attempted
              // 4. Total failure → nothing completed
              const failureLabel = synthFailed && phasesCompleted === totalPhases
                ? "Synthesis failed after all phases completed"
                : synthFailed && phasesCompleted > 0
                ? `Synthesis failed after ${phasesCompleted} of ${totalPhases} phases`
                : phasesCompleted > 0
                ? `Run interrupted at phase ${phasesCompleted} of ${totalPhases}`
                : "Run failed before any phases completed";

              const baselineNote = baselineAvailable
                ? "Standard AI baseline output is available for reference."
                : "Standard AI baseline is also unavailable for this run.";

              return (
                <div className="flex flex-col flex-1 gap-3">
                  {/* Failure explanation */}
                  <div className="flex items-start gap-3 p-3 rounded-lg" style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.18)" }} data-testid="panel-synthesis-failure">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "rgba(239,68,68,0.65)" }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-[12px] font-semibold font-mono mb-1" style={{ color: "rgba(239,68,68,0.85)" }} data-testid="text-failure-label">{failureLabel}</p>
                      <p className="text-[11px] font-mono leading-relaxed" style={{ color: "rgba(255,255,255,0.45)" }}>{baselineNote}</p>
                      {failureReason && (
                        <p className="text-[10px] font-mono mt-1.5 leading-relaxed" style={{ color: "rgba(255,255,255,0.30)" }} data-testid="text-failure-reason">
                          Reason: {failureReason}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Retry synthesis button — available to any session owner (server validates ownership) */}
                  {canRetry && (
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => retrySynthesisMutation.mutate()}
                        disabled={retrySynthesisMutation.isPending}
                        className="text-[11px] font-mono h-7 gap-1.5"
                        style={{ borderColor: "rgba(0,229,255,0.25)", color: "rgba(0,229,255,0.80)" }}
                        data-testid="button-retry-synthesis"
                      >
                        {retrySynthesisMutation.isPending
                          ? <Loader2 className="w-3 h-3 animate-spin" />
                          : <RefreshCw className="w-3 h-3" />
                        }
                        Retry Synthesis
                      </Button>
                      <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.25)" }}>
                        Reuses {phasesCompleted} phase outputs · baseline preserved
                        {retryCount > 0 && ` · ${retryCount} prior attempt${retryCount > 1 ? "s" : ""}`}
                      </span>
                    </div>
                  )}

                  {/* Emergency fallback output — shown only with explicit provenance labeling */}
                  {emergencyOutput && (
                    <div className="flex-1 min-h-0 overflow-hidden flex flex-col gap-2">
                      <div className="flex items-center gap-2 px-2 py-1 rounded" style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.20)" }} data-testid="banner-fallback-provenance">
                        <AlertTriangle className="w-3 h-3 shrink-0" style={{ color: "rgba(245,158,11,0.70)" }} />
                        <span className="text-[10px] font-mono font-semibold uppercase tracking-wider" style={{ color: "rgba(245,158,11,0.75)" }} data-testid="text-fallback-label">
                          {emergencyLabel}
                        </span>
                        <span className="text-[10px] font-mono ml-1" style={{ color: "rgba(255,255,255,0.30)" }}>
                          — not final synthesis
                        </span>
                      </div>
                      <pre className="text-[11px] font-mono text-white/55 whitespace-pre-wrap break-words leading-relaxed flex-1 overflow-y-auto max-h-64" data-testid="text-fallback-output">
                        {emergencyOutput}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })()
          ) : (
            <div className="flex flex-col flex-1 gap-3">
              {/* Task #1427 — retry-pending banner in the running (non-synthesizing) fallback state */}
              {isSynthesisRetryPending && (
                <div
                  className="flex items-center gap-2 px-3 py-2 rounded-lg"
                  style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.22)" }}
                  data-testid="banner-synthesis-retry-pending-running"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" style={{ color: "rgba(0,229,255,0.80)" }} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[12px] font-semibold font-mono" style={{ color: "rgba(0,229,255,0.92)" }}>
                      Retrying synthesis…
                    </p>
                    <p className="text-[11px] font-mono leading-snug mt-0.5" style={{ color: "rgba(255,255,255,0.40)" }}>
                      Re-running synthesis using existing phase outputs. This typically takes under a minute.
                    </p>
                  </div>
                </div>
              )}
              <div className="flex items-center gap-3 mb-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: "rgba(0,229,255,0.90)" }} />
                <span className="text-[12px] font-mono font-semibold" style={{ color: "rgba(0,229,255,0.92)" }}>
                  {stageLabel}
                </span>
                <span className="ml-auto text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
                  {completedCount}/{routePhaseCount}
                </span>
              </div>
              <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.04)" }}>
                <div className="h-full rounded-full transition-all duration-700"
                  data-testid="progress-bar"
                  style={{ width: `${smoothProgress * 100}%`, background: "rgba(0,229,255,0.90)" }} />
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono" style={{ color: "rgba(0,229,255,0.60)" }}>
                <span>
                  {elapsedSeconds > 0 && <span className="text-white/45">{fmtTime(elapsedSeconds)} elapsed</span>}
                </span>
                <span>
                  {etaSecs === "calculating" && <span style={{ color: "rgba(0,229,255,0.38)" }}>Calculating…</span>}
                  {etaSecs === "imminent" && <span style={{ color: "rgba(0,229,255,0.38)" }}>Any moment…</span>}
                  {typeof etaSecs === "number" && etaSecs > 5 && <span style={{ color: "rgba(0,229,255,0.38)" }}>~{fmtTime(etaSecs)} left</span>}
                </span>
              </div>
              {(status?.structureBlocks && status.structureBlocks.length > 0) ? (
                <div className="flex-1 mt-1">
                  <StructureStreamPanel
                    blocks={status.structureBlocks}
                    isRunning={runState === "running"}
                    completedCount={completedCount}
                    totalPhases={routePhaseCount}
                    onInteractionSignal={onInteractionSignal}
                    interactionSignal={interactionSignal}
                    showInteraction={showInteraction}
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center flex-1 gap-2 pt-2">
                  <span className="text-[10px] font-mono text-center max-w-[280px] leading-relaxed" style={{ color: "rgba(255,255,255,0.25)" }}>
                    Deep analysis in progress
                  </span>
                  <span className="text-[10px] font-mono text-center max-w-[300px] leading-relaxed" style={{ color: "rgba(255,255,255,0.20)" }}>
                    RESONANCE validates, compares, and synthesizes rather than returning an instant draft.
                  </span>
                </div>
              )}
              {elapsedSeconds > 180 && (
                <span className="text-[10px] font-mono text-center max-w-[280px] leading-relaxed self-center" style={{ color: "rgba(255,255,255,0.30)" }}>
                  This analysis is taking longer due to complexity, but it is still progressing.
                </span>
              )}
            </div>
          )}
        </div>
        {isAdmin && (
          <div className="px-3 pb-2.5 flex items-center gap-2">
            {[["Validation", "Enforced"], ["Output", status?.protocolComplete ? "Delivered" : runState === "failed" ? "Unavailable" : isTerminal ? "Finalizing…" : "Pending"]].map(([l, v]) => (
              <div key={l} className="flex-1 py-1 rounded text-center" style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.08)" }}>
                <div className="text-[12px] font-mono text-white/50 uppercase tracking-wider">{l}</div>
                <div className="text-[12px] font-mono font-semibold" style={{ color: runState === "completed" ? "rgba(0,229,255,0.88)" : runState === "hardlocked" ? "rgba(239,68,68,0.45)" : "rgba(0,229,255,0.88)" }}>{v}</div>
              </div>
            ))}
          </div>
        )}
      </div>
  );

  return (
    <div className="animate-fade-up space-y-3">
      {showSection("results") && (
        <>
          <div className="md:hidden flex rounded-lg overflow-hidden mb-2" role="tablist" aria-label="Analysis view" style={{ border: "1px solid rgba(255,255,255,0.08)" }}>
            <button
              data-testid="tab-protocol"
              role="tab"
              aria-selected={mobileTab === "protocol"}
              aria-label="View deep analysis protocol output"
              onClick={() => setMobileTab("protocol")}
              className="flex-1 py-3 min-h-[44px] text-[12px] font-mono font-semibold tracking-wide text-center transition-colors"
              style={{
                background: mobileTab === "protocol" ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.02)",
                color: mobileTab === "protocol" ? "rgba(0,229,255,0.92)" : "rgba(255,255,255,0.55)",
                borderRight: "1px solid rgba(255,255,255,0.08)",
              }}
            >
              {synthesizing && !isTerminal ? "SYNTHESIZING..." : (status?.outputStatus === "withheld" || status?.outputStatus === "missing" || status?.outputStatus === "partial") ? (status?.outputStatus === "withheld" ? "WITHHELD" : status?.outputStatus === "partial" ? "PARTIAL" : "INCOMPLETE") : status?.protocolComplete && hasUsableProtocolAnswer ? (publicState === "advisory" ? "ADVISORY" : "COMPLETE") : status?.protocolComplete ? "NO ANSWER" : "DEEP ANALYSIS"}
            </button>
            <button
              data-testid="tab-baseline"
              role="tab"
              aria-selected={mobileTab === "baseline"}
              aria-label="View standard AI baseline output"
              onClick={() => setMobileTab("baseline")}
              className="flex-1 py-3 min-h-[44px] text-[12px] font-mono font-semibold tracking-wide text-center transition-colors"
              style={{
                background: mobileTab === "baseline" ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.02)",
                color: mobileTab === "baseline" ? "rgba(0,229,255,0.92)" : "rgba(255,255,255,0.55)",
              }}
            >
              FIRST-PASS
            </button>
          </div>

          <div className="hidden md:grid md:grid-cols-2 gap-3" style={{ alignItems: "stretch" }}>
            {protocolPanel}
            {baselinePanel}
          </div>

          <div className="md:hidden">
            {mobileTab === "baseline" ? baselinePanel : protocolPanel}
          </div>
        </>
      )}

      {showSection("results") && isTerminal && (() => {
        // task #2021 — tri-state gate; certified+null score is optimistic true.
        // qualityPassed === true required (not truthy) per Constraint B.
        const qualityPassed = isQualityGatePassed(status?.qualityGatePassed, status?.integrityScore, publicState);
        const isCompleted = runState === "completed";
        const outputDelivered = status?.outputStatus === "delivered";
        const isOutputWithheld = status?.outputStatus === "withheld";
        const isOutputPartial = status?.outputStatus === "partial";
        const isOutputMissing = status?.outputStatus === "missing";
        const isHonestComplete = isCompleted && outputDelivered && qualityPassed === true;
        // Task #888 — suppress the legacy seal for any non-certified
        // terminal run so the RunOutcomeCard below is the sole result
        // surface. The certified seal still renders for honest deliveries.
        if (!isHonestComplete) return null;
        const sealConfig = isHonestComplete
          ? { border: "rgba(0,229,255,0.92)", bg: "rgba(0,229,255,0.05)", shadow: "0 0 30px rgba(0,229,255,0.10)", icon: <Shield className="w-6 h-6" style={{ color: "rgba(0,229,255,0.92)" }} />, label: "Validated", labelColor: "rgba(0,229,255,0.95)" }
          : isOutputWithheld
          ? { border: "rgba(255,191,0,0.40)", bg: "rgba(255,191,0,0.05)", shadow: "0 0 30px rgba(255,191,0,0.08)", icon: <AlertTriangle className="w-6 h-6" style={{ color: "rgba(255,191,0,0.60)" }} />, label: "OUTPUT WITHHELD", labelColor: "rgba(255,191,0,0.80)" }
          : isOutputMissing
          ? { border: "rgba(255,191,0,0.40)", bg: "rgba(255,191,0,0.05)", shadow: "0 0 30px rgba(255,191,0,0.08)", icon: <AlertTriangle className="w-6 h-6" style={{ color: "rgba(255,191,0,0.60)" }} />, label: "INCOMPLETE — NO OUTPUT", labelColor: "rgba(255,191,0,0.80)" }
          : isOutputPartial
          ? { border: "rgba(255,191,0,0.40)", bg: "rgba(255,191,0,0.05)", shadow: "0 0 30px rgba(255,191,0,0.08)", icon: <AlertTriangle className="w-6 h-6" style={{ color: "rgba(255,191,0,0.60)" }} />, label: "PARTIAL", labelColor: "rgba(255,191,0,0.80)" }
          : isCompleted
          ? { border: "rgba(255,191,0,0.40)", bg: "rgba(255,191,0,0.05)", shadow: "0 0 30px rgba(255,191,0,0.08)", icon: <AlertTriangle className="w-6 h-6" style={{ color: "rgba(255,191,0,0.60)" }} />, label: "COMPLETED — NEEDS REVIEW", labelColor: "rgba(255,191,0,0.80)" }
          : { border: "rgba(239,68,68,0.30)", bg: "rgba(239,68,68,0.05)", shadow: "0 0 30px rgba(239,68,68,0.08)", icon: <Lock className="w-6 h-6" style={{ color: "rgba(239,68,68,0.60)" }} />, label: "REVIEW REQUIRED", labelColor: "rgba(239,68,68,0.70)" };
        return (
          <div className="flex items-center justify-center gap-3 py-3" data-testid="certification-seal">
            <div className="w-14 h-14 rounded-full border flex items-center justify-center shrink-0"
              style={{ borderColor: sealConfig.border, background: sealConfig.bg, boxShadow: sealConfig.shadow }}>
              {sealConfig.icon}
            </div>
            <div>
              <div className="font-orbitron text-[12px] tracking-[0.25em] font-bold"
                style={{ color: sealConfig.labelColor }}>
                {sealConfig.label}
              </div>
              {status?.integrityScore != null && (
                <div className="text-[12px] font-mono mt-0.5" style={{ color: "rgba(255,255,255,0.55)" }}>
                  Integrity: {status.integrityScore}%
                </div>
              )}
              {status?.proof?.runId && (
                <div className="text-[11px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.45)" }} data-testid="text-run-id">
                  Run ID: {status.proof.runId}
                </div>
              )}
              {status?.proof?.executionHash && (
                <div className="text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.45)" }} data-testid="text-verification-id">
                  Verify ID: {status.proof.executionHash.slice(0, 16)}...
                </div>
              )}
              {isTerminal && (status?.proof?.runId || sessionId) && (
                <Link
                  to={`/verify?id=${status?.proof?.runId ?? sessionId}`}
                  className="text-[11px] font-mono mt-1 inline-block transition-colors"
                  style={{ color: "rgba(0,229,255,0.55)" }}
                  data-testid="link-verify-result"
                >
                  Verify this result →
                </Link>
              )}
            </div>
          </div>
        );
      })()}

      {/* Task #888 — Run Outcome card for every non-certified terminal
          run. Renders even when status.publicState is null/unknown so
          the fail-closed withheld-safe card is the default; the legacy
          certified seal above is suppressed for non-certified runs so
          this card is the sole surface. */}
      {showSection("results")
        && isTerminal
        && (() => {
          // task #2021 — tri-state; null means unknown not failed (Constraint B).
          const qualityPassed = isQualityGatePassed(status?.qualityGatePassed, status?.integrityScore, publicState);
          const isCompleted = runState === "completed";
          const outputDelivered = status?.outputStatus === "delivered";
          const isHonestComplete = isCompleted && outputDelivered && qualityPassed === true;
          if (isHonestComplete && isCertifiedLikeState) return null;
          return (
            <RunOutcomeCard
              status={status ?? null}
              userInput={userInput ?? ""}
              sessionId={sessionId}
              onRetry={() => retrySynthesisMutation.mutate()}
            />
          );
        })()}

      {showSection("results") && isTerminal && (
        <p className="text-[11px] text-center italic leading-relaxed px-4" style={{ color: "rgba(255,255,255,0.35)" }} data-testid="text-ai-disclaimer-home">
          This system is built for high-confidence decisions. As with all AI systems, rare imperfections are possible, but checks are in place to surface them before you act.
        </p>
      )}

      {showSection("results") && (
        <DecisionGuidancePanel
          guidance={status?.guidance}
          calibrationProfile={status?.calibrationProfile}
          publicationState={status?.publicState}
          publicationReasonCode={status?.publicationReasonCode}
          isTerminal={isTerminal}
          sessionId={sessionId}
        />
      )}

      {showSection("results") && isTerminal && (isCertifiedLikeState || status?.publicState === "advisory") && hasUsableProtocolAnswer && (
        <VerificationDisclosurePanel
          sessionId={sessionId}
          runId={status?.proof?.runId ?? status?.runId}
          verificationHash={status?.proof?.executionHash ?? status?.proof?.hashChain?.rootHash}
          completedStepCount={
            status?.phaseTimeline
              ? status.phaseTimeline.filter(p => p.state === "complete" || p.state === "retry").length
              : (status?.completedCount ?? 0)
          }
          publicState={status?.publicState}
          calibrationProfile={status?.calibrationProfile}
          isAdmin={!!isAdmin}
          onReproduce={() => {
            setReproduceForceOpen(true);
            setTimeout(() => {
              reproduceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 80);
          }}
        />
      )}

      {showSection("analysis") && runState === "completed" && status?.standardOutput && status?.protocolOutput && (() => {
        const diffReport = buildFullRunReport({ sessionId, userInput, status, runState });
        return <DiffPanel baseline={status.standardOutput} protocol={normalizeRawProtocolText(parseDepthPreview(diffReport.comparison.protocolOutput || "").cleanOutput)} sessionId={sessionId} isAdmin={isAdmin} baselineSourceType={baselineSourceType} />;
      })()}


      {/* Task #888 — Full-report exports are gated to honest, certified
          completions only. For non-certified terminal runs the public
          export surface is the Incident Receipt (TXT/PDF) inside the
          Run Outcome card above; the full-report path is suppressed
          here so internal content cannot be smuggled out via that
          channel. */}
      {showSection("actions") && runState === "completed" && status?.outputStatus === "delivered" && isQualityGatePassed(status?.qualityGatePassed, status?.integrityScore, publicState) === true && isCertifiedLikeState && sessionId && (
        <div className="flex flex-col gap-2" data-testid="results-actions">
          <button
            data-testid="button-export-full-report-pdf"
            disabled={exportingFullPdf}
            onClick={async () => {
              if (!sessionId || exportingFullPdf) return;
              setExportingFullPdf(true);
              let objectiveScoreResult = null;
              try {
                const res = await fetch(`/api/sessions/${sessionId}/objective-scores`, { credentials: "include" });
                if (res.ok) {
                  objectiveScoreResult = await res.json();
                }
              } catch {
                // If fetch fails, proceed without objective scores
              }
              try {
                const report = buildFullRunReport({ sessionId, userInput, status, runState, objectiveScoreResult, sourceDocumentMeta: sourceDocumentMeta ? { filename: sourceDocumentMeta.filename, charCount: sourceDocumentMeta.charCount ?? 0 } : null });
                exportFullRunPdf(report);
              } finally {
                setExportingFullPdf(false);
              }
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-mono transition-all duration-200 hover:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: "rgba(0,229,255,0.10)", border: "1px solid rgba(0,229,255,0.25)", color: "rgba(0,229,255,1)" }}
          >
            {exportingFullPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
            {exportingFullPdf ? "Preparing..." : "Export Full Report"}
          </button>
          <div className="flex gap-2">
          <button
            data-testid="button-export-report"
            onClick={() => {
              const report = buildFullRunReport({ sessionId, userInput, status, runState, sourceDocumentMeta: sourceDocumentMeta ? { filename: sourceDocumentMeta.filename, charCount: sourceDocumentMeta.charCount ?? 0 } : null });
              const doc = buildTxtFromReport(report);
              const proof = status?.proof;
              triggerTextDownload(doc, `resonance-report-${proof?.runId || sessionId}.txt`);
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-mono transition-all duration-200 hover:opacity-80"
            style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.90)" }}
          >
            <FileText className="w-3.5 h-3.5" /> Export Report
          </button>
          <a
            href={`/session/${sessionId}/view`}
            data-testid="link-view-session"
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-mono transition-all duration-200 hover:opacity-80"
            style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.70)" }}
          >
            <ScrollText className="w-3.5 h-3.5" /> View Full Session
          </a>
          </div>
        </div>
      )}

      {showSection("certification") && isTerminal && status?.phaseTimeline && (
        <PhaseBreakdownSection phaseTimeline={status.phaseTimeline} isAdmin={!!isAdmin} />
      )}

      {isAdmin && runState === "completed" && sessionId && (
        <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(255,165,0,0.12)" }}>
          <button
            onClick={async () => {
              const next = !innerWorkingsOpen;
              setInnerWorkingsOpen(next);
              if (next && !innerWorkingsTrace && !innerWorkingsLoading) {
                setInnerWorkingsLoading(true);
                try {
                  const res = await fetch(`/api/public/session/${sessionId}/view`, { credentials: "include" });
                  if (res.ok) {
                    const json = await res.json();
                    setInnerWorkingsTrace(json.adminRawOutput || null);
                  }
                } catch {
                  setInnerWorkingsTrace(null);
                } finally {
                  setInnerWorkingsLoading(false);
                }
              }
            }}
            className="w-full flex items-center justify-between px-4 py-3 transition-opacity hover:opacity-80"
            style={{ background: "none", border: "none", cursor: "pointer" }}
            data-testid="toggle-admin-inner-workings"
          >
            <div className="flex items-center gap-2">
              <Microscope className="w-3.5 h-3.5" style={{ color: "rgba(255,165,0,0.60)" }} />
              <span className="text-[11px] font-mono" style={{ color: "rgba(255,165,0,0.70)" }}>Inner workings</span>
            </div>
            {innerWorkingsOpen
              ? <ChevronDown className="w-3.5 h-3.5" style={{ color: "rgba(255,165,0,0.40)" }} />
              : <ChevronRight className="w-3.5 h-3.5" style={{ color: "rgba(255,165,0,0.40)" }} />}
          </button>
          {innerWorkingsOpen && (
            <div className="px-4 pb-4 border-t" style={{ borderColor: "rgba(255,165,0,0.08)" }}>
              {innerWorkingsLoading ? (
                <div className="flex items-center gap-2 pt-3" style={{ color: "rgba(255,255,255,0.35)" }}>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span className="text-[11px] font-mono">Loading trace…</span>
                </div>
              ) : innerWorkingsTrace ? (
                <pre
                  className="text-[11px] font-mono leading-relaxed mt-3 overflow-auto"
                  style={{
                    color: "rgba(255,255,255,0.52)",
                    maxHeight: "520px",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                  }}
                  data-testid="admin-inner-workings-trace"
                >
                  {innerWorkingsTrace}
                </pre>
              ) : (
                <div className="pt-3 text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>
                  No raw trace available for this session.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {showSection("actions") && isAdmin && runState === "completed" && sessionId && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <button
              data-testid="button-generate-visual"
              onClick={() => {
                if (!generatedImage) generateVisualMutation.mutate(false);
              }}
              disabled={generateVisualMutation.isPending}
              className="flex-1 flex items-center justify-between px-5 py-3 rounded-xl glass-panel border-white/5 hover:border-violet-400/20 text-white/55 hover:text-white/75 transition-all duration-200 group disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <div className="flex items-center gap-2.5">
                {generateVisualMutation.isPending
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : <ImageIcon className="w-4 h-4 group-hover:text-violet-400 transition-colors" />}
                <span className="text-xs font-mono">
                  {generateVisualMutation.isPending
                    ? "Generating symbolic visual…"
                    : generatedImage
                    ? "Visual Generated"
                    : "Generate Symbolic Visual"}
                </span>
              </div>
              {!generateVisualMutation.isPending && !generatedImage && (
                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              )}
              {generatedImage && !generateVisualMutation.isPending && (
                <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.90)" }}>Ready</span>
              )}
            </button>
            {generateVisualMutation.isError && (
              <span className="text-xs font-mono text-red-400/60 self-center">Generation failed</span>
            )}
          </div>

          {generatedImage && (
            <div className="glass-panel rounded-xl overflow-hidden border border-violet-500/10">
              <img
                src={generatedImage.imageBase64}
                alt="Generated symbolic visual"
                className="w-full object-cover rounded-t-xl"
                data-testid="img-generated-visual"
              />
              <div className="px-4 py-2 bg-black/20 flex items-center justify-between gap-3">
                <span className="text-[12px] font-mono text-white/50 truncate">
                  {generatedImage.prompt.slice(0, 80)}…
                </span>
                <button
                  data-testid="button-regenerate-visual"
                  onClick={() => generateVisualMutation.mutate(true)}
                  disabled={generateVisualMutation.isPending}
                  className="shrink-0 flex items-center gap-1 text-[12px] font-mono text-white/55 hover:text-violet-400/70 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {generateVisualMutation.isPending
                    ? <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    : <RefreshCw className="w-2.5 h-2.5" />}
                  Regenerate
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showSection("actions") && isAdmin && runState === "completed" && sessionId && (
        <div>
          <button
            data-testid="button-ip-protection"
            onClick={() => {
              if (ipDocument) {
                setShowIpModal(true);
              } else {
                ipProtectionMutation.mutate();
              }
            }}
            disabled={ipProtectionMutation.isPending}
            className="w-full flex items-center justify-between px-5 py-3 rounded-xl glass-panel border-white/5 hover:border-amber-400/20 text-white/55 hover:text-white/75 transition-all duration-200 group disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <div className="flex items-center gap-2.5">
              {ipProtectionMutation.isPending
                ? <Loader2 className="w-4 h-4 animate-spin" />
                : <ScrollText className="w-4 h-4 group-hover:text-amber-400 transition-colors" />}
              <span className="text-xs font-mono">
                {ipProtectionMutation.isPending ? "Building IP Record…" : "IP Protection Document"}
              </span>
            </div>
            {!ipProtectionMutation.isPending && (
              <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            )}
          </button>
          {ipProtectionMutation.isError && (
            <span className="text-xs font-mono text-red-400/60 ml-2">Failed to generate document</span>
          )}
        </div>
      )}

      {isAdmin && showIpModal && ipDocument && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          data-testid="modal-ip-protection"
        >
          <div className="relative w-full max-w-[min(42rem,calc(100vw-2rem))] max-h-[85vh] flex flex-col rounded-2xl glass-panel border border-amber-400/20 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/5 shrink-0">
              <div className="flex items-center gap-2.5">
                <ScrollText className="w-4 h-4 text-amber-400" />
                <span className="text-sm font-bold tracking-wider">Certified IP Record</span>
              </div>
              <button
                data-testid="button-close-ip-modal"
                onClick={() => setShowIpModal(false)}
                className="text-white/55 hover:text-white/75 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="flex-1 overflow-y-auto p-5 text-[12px] font-mono text-white/65 whitespace-pre-wrap leading-relaxed">
              {ipDocument}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}