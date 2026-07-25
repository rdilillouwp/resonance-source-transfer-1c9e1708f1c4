import { useState, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import {
  Loader2, Zap, Shield, FileText, Terminal, Clock,
  Upload, XCircle, Mail, ChevronDown, ChevronRight,
  Gauge, Microscope, AlertTriangle, Lightbulb, Sparkles, CheckCircle2,
} from "lucide-react";
import { PAR_NOTICE_TEXT } from "@/lib/copy-constants";
import { useRuntimeStats } from "@/hooks/use-runtime-stats";
import { useToast } from "@/hooks/use-toast";
import { type SelectedAnalysisType } from "@/lib/analysis-types";
import { REASONING_ESCALATION_EXTRA_CREDIT_COST } from "@shared/constants";
import {
  type RunState, type ProviderName, type ExecutionMode,
  ACCEPTED_FILE_TYPES, PROVIDER_LIST, INPUT_LIMIT, INPUT_BYTE_LIMIT,
  DEMO_PROMPTS, type DemoPrompt,
  CALIBRATION_PROMPTS, type CalibrationPrompt,
} from "./types";
import { HelpIcon } from "./shared-ui";
import { AnalysisTypeSelector } from "./analysis-type-selector";

export function CommandInput({ input, setInput, onRun, runState, selectedProvider, contentType, setContentType, imageData, setImageData, documentId, setDocumentId, documentFilename, setDocumentFilename, onDocumentUploaded, viewOnly, isAdmin, analysisType, setAnalysisType, notifyEmail, setNotifyEmail, disableMemory, setDisableMemory, complexityWarning, onDismissWarning, creditBalance, executionMode, onExecutionModeChange, autoSuggestedMode, showParNotice, reasoningEscalationOptIn, setReasoningEscalationOptIn, reasoningEscalationAvailable }: {
  input: string; setInput: (v: string) => void;
  onRun: () => void; runState: RunState;
  selectedProvider: ProviderName;
  contentType: "auto" | "interpretive" | "factual";
  setContentType: (v: "auto" | "interpretive" | "factual") => void;
  imageData: string | null;
  setImageData: (v: string | null) => void;
  documentId: string | null;
  setDocumentId: (v: string | null) => void;
  documentFilename: string | null;
  setDocumentFilename: (v: string | null) => void;
  onDocumentUploaded?: (meta: { filename: string; charCount: number }) => void;
  viewOnly?: boolean;
  isAdmin?: boolean;
  analysisType: SelectedAnalysisType | null;
  setAnalysisType: (v: SelectedAnalysisType | null) => void;
  notifyEmail: string;
  setNotifyEmail: (v: string) => void;
  disableMemory?: boolean;
  setDisableMemory?: (v: boolean) => void;
  complexityWarning: string | null;
  onDismissWarning: () => void;
  creditBalance?: number | null;
  executionMode?: ExecutionMode | null;
  onExecutionModeChange?: (mode: ExecutionMode, manual: boolean) => void;
  autoSuggestedMode?: ExecutionMode | null;
  showParNotice?: boolean;
  reasoningEscalationOptIn?: boolean;
  setReasoningEscalationOptIn?: (v: boolean) => void;
  reasoningEscalationAvailable?: boolean;
}) {
  const isRunning = runState === "running";
  const [runEmailSubmitted, setRunEmailSubmitted] = useState(false);
  useEffect(() => { if (isRunning) setRunEmailSubmitted(false); }, [isRunning]);

  async function handleSubmitRunEmail() {
    const email = notifyEmail.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return;
    try {
      const res = await fetch("/api/public/active-session/notify-email", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email }),
      });
      if (!res.ok) throw new Error("Failed to save email");
      setRunEmailSubmitted(true);
    } catch {
      toast({ title: "Couldn't save email", description: "Try again in a moment.", variant: "destructive" });
    }
  }

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedCharCount, setUploadedCharCount] = useState<number | null>(null);
  const [uploadedWasTruncated, setUploadedWasTruncated] = useState(false);
  const fileConfig = ACCEPTED_FILE_TYPES[selectedProvider];
  const { tierTimes } = useRuntimeStats();
  const { toast } = useToast();
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const { data: systemStats, isSuccess: systemStatsLoaded } = useQuery<{ active: boolean; emailCapable: boolean }>({
    queryKey: ["/api/public/system-stats"],
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const emailCapable = systemStatsLoaded ? (systemStats?.emailCapable ?? false) : false;
  const [samplePromptsOpen, setSamplePromptsOpen] = useState(false);
  const [calibrationContext, setCalibrationContext] = useState<string | null>(null);
  const [calibrationPrompts, setCalibrationPrompts] = useState<CalibrationPrompt[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/public/calibration-profile", { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        if (data.enabled && data.profile?.contextPrimary && (data.completedSessionCount ?? 0) === 0) {
          const ctx = data.profile.contextPrimary;
          setCalibrationContext(ctx);
          const matched = CALIBRATION_PROMPTS[ctx] || [];
          setCalibrationPrompts(matched);
        }
      } catch { }
    })();
  }, []);

  const isImageFile = (file: File) => file.type.startsWith("image/");
  const isDocumentFile = (file: File) => {
    const name = file.name.toLowerCase();
    return (
      file.type === "application/pdf" || name.endsWith(".pdf") ||
      file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || name.endsWith(".docx")
    );
  };

  const [pdfParsing, setPdfParsing] = useState(false);

  function handleSetAnalysisType(v: SelectedAnalysisType | null) {
    setAnalysisType(v);
    if (v) setContentType(v.contentType);
  }

  const MAX_FILE_SIZE_MB = 50;
  const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_SIZE_BYTES) {
      toast({
        title: "File too large",
        description: `The selected file exceeds the ${MAX_FILE_SIZE_MB}MB limit. Please choose a smaller file.`,
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }

    e.target.value = "";

    if (isImageFile(file)) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = (ev.target?.result as string) ?? "";
        setImageData(dataUrl);
        setInput("");
        setDocumentId(null);
        setDocumentFilename(null);
        setUploadedFileName(file.name);
      };
      reader.readAsDataURL(file);
    } else if (isDocumentFile(file)) {
      setPdfParsing(true);
      try {
        const formData = new FormData();
        formData.append("file", file);
        const uploadRes = await fetch("/api/public/upload-document", {
          method: "POST",
          credentials: "include",
          body: formData,
        });
        if (!uploadRes.ok) {
          const errData = await uploadRes.json().catch(() => ({}));
          throw new Error((errData as { error?: string }).error || "Upload failed");
        }
        const { documentId: docId, charCount, filename: docFilename, wasTruncated } = await uploadRes.json() as { documentId: number; charCount: number; filename: string; wasTruncated: boolean };
        setDocumentId(String(docId));
        setDocumentFilename(docFilename ?? file.name);
        setImageData(null);
        setUploadedFileName(file.name);
        setUploadedCharCount(charCount);
        setUploadedWasTruncated(!!wasTruncated);
        onDocumentUploaded?.({ filename: docFilename ?? file.name, charCount });
        toast({
          title: "Document ready",
          description: `${docFilename ?? file.name} — ${charCount.toLocaleString()} characters extracted${wasTruncated ? " (first 150k used)" : ""} and attached for analysis.`,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Could not upload the document.";
        toast({
          title: "Document upload failed",
          description: msg,
          variant: "destructive",
        });
      } finally {
        setPdfParsing(false);
      }
    } else {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const text = (ev.target?.result as string) ?? "";
        setInput(isAdmin ? text : text.slice(0, INPUT_LIMIT));
        setImageData(null);
        setDocumentId(null);
        setDocumentFilename(null);
        setUploadedFileName(file.name);
      };
      reader.readAsText(file);
    }
  }

  function clearUpload() {
    setInput("");
    setImageData(null);
    setDocumentId(null);
    setDocumentFilename(null);
    setUploadedFileName(null);
    setUploadedCharCount(null);
    setUploadedWasTruncated(false);
  }

  function handleDemoSelect(demo: DemoPrompt) {
    setInput(demo.prompt);
    setImageData(null);
    setDocumentId(null);
    setDocumentFilename(null);
    setUploadedFileName(null);
    setUploadedCharCount(null);
    setUploadedWasTruncated(false);
    if (demo.contentTypeHint) {
      setContentType(demo.contentTypeHint);
    }
  }

  function handleCalibrationPromptSelect(cp: CalibrationPrompt) {
    setInput(cp.prompt);
    setImageData(null);
    setDocumentId(null);
    setDocumentFilename(null);
    setUploadedFileName(null);
    setUploadedCharCount(null);
    setUploadedWasTruncated(false);
    if (cp.contentTypeHint) {
      setContentType(cp.contentTypeHint);
    }
    onRun();
  }

  return (
    <div className="glass-panel rounded-xl overflow-hidden command-input" style={{ border: "1px solid rgba(74,222,128,0.10)" }}>
      <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b flex items-center gap-x-2 gap-y-1 justify-between" style={{ borderColor: "rgba(74,222,128,0.08)", background: "rgba(74,222,128,0.02)" }}>
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Terminal className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.88)" }} />
          <span className="text-sm font-semibold uppercase tracking-wider shrink-0" style={{ color: "rgba(229,233,240,0.60)" }}>Your Content</span>
          <span className="hidden sm:inline text-sm truncate" style={{ color: "rgba(74,222,128,0.38)" }} data-testid="text-runtime-tagline">- Paste text or upload a file to analyze</span>
          <HelpIcon testId="help-submit-input" text="Paste or type the content you want analyzed, or upload a file. The engine will examine it across multiple analytical dimensions." />
        </div>
        <div className="hidden sm:flex items-center gap-2 text-[12px] font-mono border px-2 sm:px-3 py-1 rounded-md shrink-0" style={{ borderColor: "rgba(74,222,128,0.12)", color: "rgba(229,233,240,0.65)" }}>
          <div className="w-1.5 h-1.5 rounded-full" style={{ background: "rgba(74,222,128,0.90)", boxShadow: "0 0 4px rgba(74,222,128,0.80)" }} />
          {PROVIDER_LIST.find(p => p.id === selectedProvider)?.label ?? "OpenAI"}
        </div>
      </div>
      {!input.trim() && !isRunning && calibrationPrompts.length > 0 && (
        <div className="px-3 sm:px-5 py-3 border-b border-white/5" data-testid="section-calibration-prompts">
          <div className="flex items-center gap-2 mb-2">
            <Sparkles className="w-3.5 h-3.5" style={{ color: "rgba(250,204,21,0.85)" }} />
            <span className="text-[12px] font-mono uppercase tracking-wider" style={{ color: "rgba(250,204,21,0.75)" }}>
              Matched to your profile
            </span>
            {calibrationContext && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ background: "rgba(250,204,21,0.08)", color: "rgba(250,204,21,0.55)", border: "1px solid rgba(250,204,21,0.15)" }}>
                {calibrationContext}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {calibrationPrompts.map((cp) => (
              <button
                key={cp.id}
                onClick={() => handleCalibrationPromptSelect(cp)}
                data-testid={`calibration-prompt-${cp.id}`}
                className="text-left px-3 py-2 rounded-md text-[12px] font-mono transition-all border group"
                style={{
                  borderColor: "rgba(250,204,21,0.18)",
                  background: "rgba(250,204,21,0.04)",
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLButtonElement).style.background = "rgba(250,204,21,0.10)";
                  (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(250,204,21,0.35)";
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLButtonElement).style.background = "rgba(250,204,21,0.04)";
                  (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(250,204,21,0.18)";
                }}
              >
                <span className="flex items-center gap-1.5">
                  <Gauge className="w-3 h-3" style={{ color: "rgba(250,204,21,0.70)" }} />
                  <span className="font-semibold tracking-wide" style={{ color: "rgba(250,204,21,0.90)" }}>
                    {cp.title}
                  </span>
                </span>
                <span className="block text-[10px] mt-0.5 opacity-50" style={{ color: "rgba(229,233,240,0.50)" }}>
                  Tap to run EXPRESS
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      {!input.trim() && !isRunning && (
        <div className="px-3 sm:px-5 py-3 border-b border-white/5" data-testid="section-getting-started">
          <Popover open={samplePromptsOpen} onOpenChange={setSamplePromptsOpen}>
            <PopoverTrigger asChild>
              <button
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12px] font-mono transition-all border cursor-pointer"
                style={{
                  borderColor: "rgba(74,222,128,0.20)",
                  background: "rgba(74,222,128,0.05)",
                  color: "rgba(74,222,128,0.85)",
                }}
                data-testid="sample-prompts-trigger"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                Try an example
                <ChevronDown className="w-3 h-3 ml-0.5 opacity-60" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              sideOffset={6}
              className="w-80 p-1.5 border rounded-lg shadow-xl backdrop-blur-md"
              style={{
                borderColor: "rgba(74,222,128,0.15)",
                background: "rgba(10,15,10,0.95)",
              }}
              data-testid="sample-prompts-dropdown"
            >
              <div className="space-y-0.5" data-testid="demo-gallery">
                {DEMO_PROMPTS.map((demo, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      handleDemoSelect(demo);
                      setSamplePromptsOpen(false);
                    }}
                    data-testid={`demo-card-${i}`}
                    className="w-full text-left px-3 py-2 rounded-md text-[12px] font-mono transition-all group"
                    style={{
                      background: "transparent",
                    }}
                    onMouseEnter={e => {
                      (e.currentTarget as HTMLButtonElement).style.background = "rgba(74,222,128,0.08)";
                    }}
                    onMouseLeave={e => {
                      (e.currentTarget as HTMLButtonElement).style.background = "transparent";
                    }}
                  >
                    <span className="block font-semibold tracking-wide transition-colors group-hover:brightness-125" style={{ color: "rgba(74,222,128,0.90)" }}>
                      {demo.title}
                    </span>
                    <span className="block leading-relaxed text-[11px] mt-0.5 line-clamp-1" style={{ color: "rgba(229,233,240,0.45)" }}>
                      {demo.prompt.split("\n")[0]}
                    </span>
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      )}
      {creditBalance !== null && creditBalance !== undefined && (
        <div className="px-3 sm:px-5 py-2 border-b border-white/5 flex items-center">
          <span className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.45)" }} data-testid="text-credit-balance">
            Runs remaining: <span className="font-semibold" style={{ color: "rgba(74,222,128,0.80)" }}>{creditBalance}</span>
          </span>
        </div>
      )}
      <div className="px-3 sm:px-5 py-2 border-b border-white/5 flex items-center gap-2 flex-wrap">
        <input
          ref={fileInputRef}
          type="file"
          accept={fileConfig.accept}
          className="hidden"
          data-testid="input-file-upload"
          onChange={handleFileChange}
          disabled={isRunning}
        />
        <button
          data-testid="button-upload-file"
          onClick={() => !isRunning && !pdfParsing && fileInputRef.current?.click()}
          disabled={isRunning || pdfParsing}
          aria-label="Upload a file for analysis"
          className="flex items-center gap-1.5 px-3 py-2 rounded text-[12px] font-mono tracking-wide border border-white/10 text-white/60 hover:text-white/80 hover:border-white/20 transition-all disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          {pdfParsing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
          {pdfParsing ? "Reading…" : "Upload File"}
        </button>
        <HelpIcon testId="help-upload" text="Upload a PDF or Word (.docx) document for analysis, or an image (.jpg, .png, .webp, .gif). For other text content, paste it directly into the input." />
        {uploadedFileName ? (
          <div className="flex items-center gap-2 text-[12px] font-mono min-w-0" style={{ color: "rgba(74,222,128,0.88)" }}>
            {imageData ? (
              <img src={imageData} alt="preview" className="w-6 h-6 rounded object-cover border border-white/10 shrink-0" data-testid="img-upload-preview" />
            ) : (
              <FileText className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate max-w-[150px]" data-testid="text-uploaded-filename">{uploadedFileName}</span>
            {uploadedCharCount !== null && !imageData && (
              <span className="text-[11px] shrink-0" style={{ color: uploadedWasTruncated ? "rgba(251,191,36,0.85)" : "rgba(74,222,128,0.65)" }} data-testid="text-uploaded-charcount">
                {uploadedCharCount.toLocaleString()} chars{uploadedWasTruncated ? " (capped)" : ""}
              </span>
            )}
            <button
              data-testid="button-clear-upload"
              onClick={clearUpload}
              disabled={isRunning}
              aria-label="Remove uploaded file"
              className="text-white/55 hover:text-white/75 transition-colors ml-0.5 shrink-0 touch-target-inline"
            >
              <XCircle className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <span className="text-[12px] font-mono text-white/60">
            PDF, Word (.docx), or image (.jpg .png .webp .gif)
          </span>
        )}
      </div>
      <div className="m-3 sm:m-4 rounded-lg input-glow-box" style={{ background: "rgba(74,222,128,0.08)", border: "1px solid rgba(74,222,128,0.30)", boxShadow: "0 0 15px rgba(74,222,128,0.12), 0 0 30px rgba(74,222,128,0.06), inset 0 1px 0 rgba(74,222,128,0.10), inset 0 2px 8px rgba(0, 0, 0, 0.25)" }}>
        <Textarea
          data-testid="input-subject"
          placeholder="e.g. 'Should I take this job offer?' or paste any text to analyze"
          value={input}
          autoComplete="off"
          onChange={e => {
            setInput(e.target.value);
          }}
          disabled={isRunning}
          className="resize-none h-32 border-0 bg-transparent text-base focus-visible:ring-0 rounded-none text-white/80 placeholder:text-white/50"
          style={{ fontSize: "16px" }}
        />
      </div>
      <div className="px-3 sm:px-5 py-2 border-t border-white/5">
        <button
          onClick={() => setAdvancedOpen(!advancedOpen)}
          data-testid="button-toggle-advanced"
          aria-expanded={advancedOpen}
          className="flex items-center gap-2 w-full text-left transition-colors group min-h-[44px]"
        >
          {advancedOpen ? (
            <ChevronDown className="w-3 h-3" style={{ color: "rgba(74,222,128,0.55)" }} />
          ) : (
            <ChevronRight className="w-3 h-3" style={{ color: "rgba(74,222,128,0.55)" }} />
          )}
          <span className="text-[12px] font-mono uppercase tracking-wider" style={{ color: "rgba(74,222,128,0.55)" }}>
            Advanced Options
          </span>
          {!advancedOpen && (
            <span className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
              Focus area, memory settings
            </span>
          )}
        </button>
      </div>

      {advancedOpen && (
        <>
          <div className="px-3 sm:px-5 py-2.5 border-t border-white/5 flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="text-sm font-semibold uppercase tracking-wider shrink-0" style={{ color: "rgba(74,222,128,0.65)" }}>Focus Area</span>
            <HelpIcon testId="help-analysis" text="Choose a specific focus area for targeted analysis depth, or leave on Auto for general analysis. Deeper modes take longer but uncover more." />
            <AnalysisTypeSelector
              analysisType={analysisType}
              setAnalysisType={handleSetAnalysisType}
              disabled={isRunning}
            />
          </div>
          {reasoningEscalationAvailable && setReasoningEscalationOptIn && (
            <div className="px-3 sm:px-5 py-2.5 border-t border-white/5 flex items-center gap-2 sm:gap-3 flex-wrap min-w-0" data-testid="row-reasoning-escalation">
              <span className="text-sm font-semibold uppercase tracking-wider shrink-0" style={{ color: "rgba(74,222,128,0.65)" }}>Deeper Reasoning</span>
              <HelpIcon
                testId="help-reasoning-escalation"
                text={`Opt in to escalate to a more advanced reasoning model when this run reaches a high-complexity point. Adds ${REASONING_ESCALATION_EXTRA_CREDIT_COST} extra credit${REASONING_ESCALATION_EXTRA_CREDIT_COST === 1 ? "" : "s"} to the cost of this run only — your choice does not change any future run.`}
              />
              <label className="flex items-center gap-2 cursor-pointer select-none min-h-[44px]">
                <input
                  type="checkbox"
                  data-testid="checkbox-reasoning-escalation"
                  checked={!!reasoningEscalationOptIn}
                  onChange={e => setReasoningEscalationOptIn(e.target.checked)}
                  disabled={isRunning}
                  className="w-4 h-4 accent-current disabled:cursor-not-allowed"
                  style={{ accentColor: "rgba(74,222,128,0.85)" }}
                />
                <span className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }} data-testid="text-reasoning-escalation-cost">
                  Enable (+{REASONING_ESCALATION_EXTRA_CREDIT_COST} credit{REASONING_ESCALATION_EXTRA_CREDIT_COST === 1 ? "" : "s"} for this run)
                </span>
              </label>
            </div>
          )}
        </>
      )}
      {executionMode && onExecutionModeChange && (
        <div className="px-3 sm:px-5 py-2 border-t border-white/5 flex items-center gap-2 sm:gap-3 flex-wrap" data-testid="row-execution-mode">
          <span className="text-sm font-semibold uppercase tracking-wider shrink-0" style={{ color: "rgba(74,222,128,0.65)" }}>Depth</span>
          <HelpIcon testId="help-execution-mode" text="Express delivers a focused, faster pass. Analyze runs the full multi-phase protocol for deeper coverage." />
          <div className="flex items-center gap-1" data-testid="toggle-execution-mode">
            {(["express", "analyze"] as const).map(mode => {
              const active = executionMode === mode;
              const label = mode === "express" ? "Express" : "Analyze";
              return (
                <button
                  key={mode}
                  type="button"
                  data-testid={`execution-mode-${mode}`}
                  onClick={() => !isRunning && onExecutionModeChange(mode, true)}
                  disabled={isRunning}
                  aria-pressed={active}
                  aria-label={`Execution depth: ${label}`}
                  className={`px-3 py-2 min-h-[44px] rounded text-[12px] font-mono tracking-wide transition-all ${
                    active ? "border" : "text-white/60 border border-white/8 hover:text-white/70 hover:border-white/15"
                  }`}
                  style={active ? { background: "rgba(74,222,128,0.15)", color: "rgba(74,222,128,0.95)", borderColor: "rgba(74,222,128,0.88)" } : undefined}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {autoSuggestedMode && autoSuggestedMode === executionMode && (
            <span
              data-testid="text-execution-mode-auto-hint"
              className="text-[11px] font-mono inline-flex items-center gap-1"
              style={{ color: "rgba(0,229,255,0.75)" }}
            >
              <Sparkles className="w-3 h-3" />
              We estimate this needs {autoSuggestedMode === "analyze" ? "Analyze" : "Express"} depth
            </span>
          )}
        </div>
      )}
      <div className="px-3 sm:px-5 py-1.5 border-t border-white/5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {!isAdmin ? (() => {
            const byteCount = new TextEncoder().encode(input).length;
            const byteKB = (byteCount / 1024).toFixed(1);
            const limitKB = (INPUT_BYTE_LIMIT / 1024).toFixed(0);
            const isOver = byteCount > INPUT_BYTE_LIMIT;
            const isNear = byteCount > INPUT_BYTE_LIMIT * 0.85;
            return (
              <>
                <span
                  className={`text-[12px] font-mono tabular-nums transition-colors ${isOver ? "text-red-400/80" : isNear ? "text-yellow-400/70" : "text-white/60"}`}
                  data-testid="text-byte-counter"
                >
                  {byteKB} KB / {limitKB} KB
                </span>
                <HelpIcon testId="help-char-limit" text="The 64 KB byte limit applies regardless of character count — multi-byte characters (e.g. Chinese, Japanese, Korean) use more bytes per character. Longer content can be uploaded as a file." />
              </>
            );
          })() : (
            <span className="text-[12px] font-mono tabular-nums text-white/60">
              {input.length.toLocaleString()} chars
            </span>
          )}
        </div>
        {!isAdmin && new TextEncoder().encode(input).length > INPUT_BYTE_LIMIT && (
          <span className="text-[12px] font-mono text-red-400/60" data-testid="text-byte-limit-reached">Input too large — shorten your text</span>
        )}
        {!isAdmin && new TextEncoder().encode(input).length > INPUT_BYTE_LIMIT * 0.85 && new TextEncoder().encode(input).length <= INPUT_BYTE_LIMIT && (
          <span className="text-[12px] font-mono text-yellow-400/60" data-testid="text-byte-limit-warning">Approaching size limit</span>
        )}
      </div>
      {/* PAR point-of-use notice — informational only. Failure to display must
          never block submission, alter routing, alter publication state, or
          alter any other runtime behavior. */}
      {showParNotice && !isRunning && (
        <div
          className="mx-3 sm:mx-5 mb-2 rounded-md px-3 py-2 text-[11px] font-mono leading-relaxed"
          style={{ background: "rgba(245,158,11,0.04)", border: "1px solid rgba(245,158,11,0.15)", color: "rgba(245,158,11,0.70)" }}
          data-testid="notice-par"
        >
          {PAR_NOTICE_TEXT}
        </div>
      )}
      <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-t border-white/5 flex items-center justify-between gap-2 sm:gap-3">
        <div className="text-[12px] sm:text-[12px] font-mono text-white/50 flex items-center gap-2">
          <div className="w-1 h-1 rounded-full" style={isRunning ? { background: "rgba(74,222,128,0.95)", boxShadow: "0 0 4px rgba(74,222,128,0.88)" } : { background: "rgba(255,255,255,0.20)" }} />
          {isRunning ? "EXECUTING..." : "READY"}
        </div>
        <Button
          data-testid="button-run-protocol"
          onClick={viewOnly ? undefined : onRun}
          disabled={viewOnly || (!input.trim() && !imageData && !documentId) || isRunning || pdfParsing || (!isAdmin && input.length > INPUT_LIMIT) || (!isAdmin && new TextEncoder().encode(input).length > INPUT_BYTE_LIMIT)}
          size="sm"
          className="font-orbitron tracking-widest text-sm min-w-[120px] sm:min-w-[160px] min-h-[44px] shrink-0"
          style={{ background: "rgba(74,222,128,0.95)", color: "#0b0f14", boxShadow: isRunning ? "none" : "0 0 20px rgba(74,222,128,0.38)" }}>
          {isRunning
            ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />EXECUTING...</>
            : <><Zap className="w-3.5 h-3.5 mr-2" />EXECUTE ANALYSIS</>}
        </Button>
      </div>
      {isRunning && (
        <div className="px-3 sm:px-5 py-2 border-t border-white/[0.03] space-y-2" data-testid="background-run-notice">
          <div className="flex items-center justify-center gap-2 text-[12px] font-mono" style={{ color: "rgba(74,222,128,0.65)" }}>
            <Shield className="w-3 h-3 shrink-0" />
            <span>Running server-side. You can safely close this tab and return later to view results.</span>
          </div>
          {emailCapable && !runEmailSubmitted && (
            <div className="flex items-center gap-2 rounded-md px-2.5 py-1.5 border" style={{ borderColor: "rgba(74,222,128,0.15)", background: "rgba(74,222,128,0.04)" }}>
              <Mail className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.45)" }} />
              <input
                type="text"
                inputMode="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                data-testid="input-notify-email"
                placeholder="Email me when it's done (optional)"
                value={notifyEmail}
                onChange={e => setNotifyEmail(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") handleSubmitRunEmail(); }}
                className="flex-1 bg-transparent text-[12px] font-mono text-white/70 placeholder:text-white/35 outline-none border-none min-w-0"
                style={{ fontSize: "16px" }}
              />
              <button
                onClick={handleSubmitRunEmail}
                disabled={!notifyEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(notifyEmail.trim())}
                data-testid="button-submit-run-email"
                className="px-2 py-0.5 text-[11px] font-mono rounded transition-all disabled:opacity-30 shrink-0"
                style={{ background: "rgba(74,222,128,0.15)", color: "rgba(74,222,128,0.90)", border: "1px solid rgba(74,222,128,0.30)" }}
              >
                Notify me
              </button>
            </div>
          )}
          {emailCapable && runEmailSubmitted && (
            <div className="flex items-center justify-center gap-2 text-[12px] font-mono" style={{ color: "rgba(74,222,128,0.70)" }}>
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span data-testid="text-email-notification-info">We'll email {notifyEmail.trim()} when it's done.</span>
            </div>
          )}
        </div>
      )}
      {!isRunning && (
        <div className="px-3 sm:px-5 py-2 border-t border-white/[0.03] space-y-1.5">
          <div className="flex items-center justify-center gap-1.5 text-[12px] sm:text-[12px] font-mono text-white/50">
            <Clock className="w-3 h-3 shrink-0" />
            {analysisType ? (
              <>
                <span className="hidden sm:inline">{analysisType.typeName}</span>
                <span className="hidden sm:inline text-white/55">·</span>
                <span className={`font-bold ${analysisType.timeColor}`}>{analysisType.minTime}–{analysisType.maxTime} min</span>
                <span className="text-white/55">·</span>
                <span>Do not refresh</span>
              </>
            ) : (
              <span>{tierTimes.analysis.min}–{tierTimes.full.max} min range · Do not refresh</span>
            )}
          </div>
          <div className="text-[12px] sm:text-[12px] font-mono text-center" style={{ color: "rgba(229,233,240,0.62)" }}>
            Every answer is checked before release and labeled based on what survives the review
          </div>
        </div>
      )}
    </div>
  );
}
