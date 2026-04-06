import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import {
  Loader2, Zap, Shield, FileText, Terminal, Clock,
  Upload, XCircle, Mail, ChevronDown, ChevronRight,
  Gauge, Microscope, AlertTriangle, Lightbulb, Sparkles,
} from "lucide-react";
import { useRuntimeStats } from "@/hooks/use-runtime-stats";
import { useToast } from "@/hooks/use-toast";
import { type SelectedAnalysisType } from "@/lib/analysis-types";
import {
  type RunState, type ProviderName, type ExecutionMode,
  CONTENT_TYPE_OPTIONS, ACCEPTED_FILE_TYPES, PROVIDER_LIST, INPUT_LIMIT,
  DEMO_PROMPTS, type DemoPrompt,
  CALIBRATION_PROMPTS, type CalibrationPrompt,
} from "./types";
import { HelpIcon } from "./shared-ui";
import { AnalysisTypeSelector } from "./analysis-type-selector";

export function CommandInput({ input, setInput, onRun, runState, selectedProvider, contentType, setContentType, imageData, setImageData, viewOnly, isAdmin, analysisType, setAnalysisType, notifyEmail, setNotifyEmail, disableMemory, setDisableMemory, executionMode, setExecutionMode, complexityWarning, onDismissWarning }: {
  input: string; setInput: (v: string) => void;
  onRun: () => void; runState: RunState;
  selectedProvider: ProviderName;
  contentType: "auto" | "interpretive" | "factual";
  setContentType: (v: "auto" | "interpretive" | "factual") => void;
  imageData: string | null;
  setImageData: (v: string | null) => void;
  viewOnly?: boolean;
  isAdmin?: boolean;
  analysisType: SelectedAnalysisType | null;
  setAnalysisType: (v: SelectedAnalysisType | null) => void;
  notifyEmail: string;
  setNotifyEmail: (v: string) => void;
  disableMemory?: boolean;
  setDisableMemory?: (v: boolean) => void;
  executionMode: ExecutionMode | null;
  setExecutionMode: (v: ExecutionMode | null) => void;
  complexityWarning: string | null;
  onDismissWarning: () => void;
}) {
  const isRunning = runState === "running";
  const selectedOption = CONTENT_TYPE_OPTIONS.find(o => o.value === contentType)!;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const fileConfig = ACCEPTED_FILE_TYPES[selectedProvider];
  const { tierTimes } = useRuntimeStats();
  const { toast } = useToast();
  const [advancedOpen, setAdvancedOpen] = useState(false);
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

  function handleSetAnalysisType(v: SelectedAnalysisType | null) {
    setAnalysisType(v);
    if (v) setContentType(v.contentType);
  }

  const MAX_FILE_SIZE_MB = 10;
  const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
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
    const reader = new FileReader();
    if (isImageFile(file)) {
      reader.onload = (ev) => {
        const dataUrl = (ev.target?.result as string) ?? "";
        setImageData(dataUrl);
        setInput("");
        setUploadedFileName(file.name);
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = (ev) => {
        const text = (ev.target?.result as string) ?? "";
        setInput(isAdmin ? text : text.slice(0, INPUT_LIMIT));
        setImageData(null);
        setUploadedFileName(file.name);
      };
      reader.readAsText(file);
    }
    e.target.value = "";
  }

  function clearUpload() {
    setInput("");
    setImageData(null);
    setUploadedFileName(null);
  }

  function handleDemoSelect(demo: DemoPrompt) {
    setInput(demo.prompt);
    setImageData(null);
    setUploadedFileName(null);
    if (demo.contentTypeHint) {
      setContentType(demo.contentTypeHint);
    }
  }

  const [pendingCalibrationRun, setPendingCalibrationRun] = useState(false);

  useEffect(() => {
    if (pendingCalibrationRun && input.trim() && executionMode === "express" && !isRunning) {
      setPendingCalibrationRun(false);
      onRun();
    }
  }, [pendingCalibrationRun, input, executionMode, isRunning, onRun]);

  function handleCalibrationPromptSelect(cp: CalibrationPrompt) {
    setInput(cp.prompt);
    setImageData(null);
    setUploadedFileName(null);
    if (cp.contentTypeHint) {
      setContentType(cp.contentTypeHint);
    }
    setExecutionMode("express");
    setPendingCalibrationRun(true);
  }

  return (
    <div className="glass-panel rounded-xl overflow-hidden command-input" style={{ border: "1px solid rgba(74,222,128,0.10)" }}>
      <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b flex flex-wrap items-center gap-x-2 gap-y-1 justify-between" style={{ borderColor: "rgba(74,222,128,0.08)", background: "rgba(74,222,128,0.02)" }}>
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.88)" }} />
          <span className="text-sm font-semibold uppercase tracking-wider shrink-0" style={{ color: "rgba(229,233,240,0.60)" }}>Your Content</span>
          <span className="hidden sm:inline text-sm" style={{ color: "rgba(74,222,128,0.38)" }} data-testid="text-runtime-tagline">- Paste text or upload a file to analyze</span>
          <HelpIcon testId="help-submit-input" text="Paste or type the content you want analyzed, or upload a file. The engine will examine it across multiple analytical dimensions." />
        </div>
        <div className="flex items-center gap-2 text-[12px] font-mono border px-2 sm:px-3 py-1 rounded-md shrink-0" style={{ borderColor: "rgba(74,222,128,0.12)", color: "rgba(229,233,240,0.65)" }}>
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
      <div className="px-3 sm:px-5 py-2.5 border-b border-white/5 flex items-center gap-2 sm:gap-3 min-w-0">
        <span className="text-sm font-semibold uppercase tracking-wider shrink-0" style={{ color: "rgba(74,222,128,0.65)" }}>Focus Area</span>
        <HelpIcon testId="help-analysis" text="Choose a specific focus area for targeted analysis depth, or leave on Auto for general analysis. Deeper modes take longer but uncover more." />
        <AnalysisTypeSelector
          analysisType={analysisType}
          setAnalysisType={handleSetAnalysisType}
          disabled={isRunning}
        />
      </div>
      <div className="px-3 sm:px-5 py-2.5 border-b border-white/5">
        <div className="flex items-center gap-2 sm:gap-3 mb-2">
          <span className="text-sm font-semibold uppercase tracking-wider shrink-0" style={{ color: "rgba(74,222,128,0.65)" }}>Mode</span>
          <HelpIcon testId="help-execution-mode" text="EXPRESS delivers a fast, focused answer in 15-20 seconds. ANALYZE runs the full multi-phase protocol for maximum depth and verification." />
        </div>
        <div className="flex items-center gap-2" data-testid="toggle-execution-mode">
          <button
            data-testid="mode-express"
            onClick={() => !isRunning && setExecutionMode("express")}
            disabled={isRunning}
            aria-pressed={executionMode === "express"}
            className={`flex flex-col items-start gap-0.5 px-3 sm:px-4 py-2 min-h-[44px] rounded-md text-[12px] font-mono tracking-wide transition-all border ${
              executionMode === "express"
                ? "border"
                : "text-white/60 border border-white/8 hover:text-white/70 hover:border-white/15"
            }`}
            style={executionMode === "express" ? { background: "rgba(250,204,21,0.12)", color: "rgba(250,204,21,0.95)", borderColor: "rgba(250,204,21,0.50)" } : undefined}
          >
            <span className="flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5" />
              EXPRESS
            </span>
            <span className="text-[10px] font-normal opacity-70 tracking-normal">Fast, focused answer</span>
          </button>
          <button
            data-testid="mode-analyze"
            onClick={() => !isRunning && setExecutionMode("analyze")}
            disabled={isRunning}
            aria-pressed={executionMode === "analyze"}
            className={`flex flex-col items-start gap-0.5 px-3 sm:px-4 py-2 min-h-[44px] rounded-md text-[12px] font-mono tracking-wide transition-all border ${
              executionMode === "analyze"
                ? "border"
                : "text-white/60 border border-white/8 hover:text-white/70 hover:border-white/15"
            }`}
            style={executionMode === "analyze" ? { background: "rgba(207,164,92,0.12)", color: "rgba(207,164,92,0.95)", borderColor: "rgba(207,164,92,0.50)" } : undefined}
          >
            <span className="flex items-center gap-1.5">
              <Microscope className="w-3.5 h-3.5" />
              ANALYZE
            </span>
            <span className="text-[10px] font-normal opacity-70 tracking-normal">Full multi-phase verification</span>
          </button>
        </div>
        {executionMode === "analyze" && !isRunning && (
          <div className="mt-2 flex items-start gap-2 px-3 py-2 rounded-md" style={{ background: "rgba(207,164,92,0.04)", border: "1px solid rgba(207,164,92,0.15)" }} data-testid="analyze-entry-message">
            <Microscope className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: "rgba(207,164,92,0.70)" }} />
            <p className="text-[12px] font-mono leading-relaxed" style={{ color: "rgba(207,164,92,0.80)" }}>
              You are entering deep analysis mode. The system will break your problem down and surface structural insights before delivering a final answer.
            </p>
          </div>
        )}
        {complexityWarning && (
          <div className="mt-2 flex items-start gap-2 px-3 py-2 rounded-md" style={{ background: "rgba(250,204,21,0.06)", border: "1px solid rgba(250,204,21,0.20)" }} data-testid="complexity-warning">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: "rgba(250,204,21,0.80)" }} />
            <div className="flex-1">
              <p className="text-[12px] font-mono" style={{ color: "rgba(250,204,21,0.85)" }}>{complexityWarning}</p>
              <div className="flex items-center gap-2 mt-1.5">
                <button
                  data-testid="button-switch-to-analyze"
                  onClick={() => { setExecutionMode("analyze"); onDismissWarning(); }}
                  className="text-[11px] font-mono px-2 py-1 rounded border transition-colors"
                  style={{ borderColor: "rgba(207,164,92,0.30)", color: "rgba(207,164,92,0.85)", background: "rgba(207,164,92,0.06)" }}
                >
                  Switch to ANALYZE
                </button>
                <button
                  data-testid="button-dismiss-warning"
                  onClick={onDismissWarning}
                  className="text-[11px] font-mono px-2 py-1 rounded border transition-colors"
                  style={{ borderColor: "rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.50)" }}
                >
                  Continue with EXPRESS
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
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
          onClick={() => !isRunning && fileInputRef.current?.click()}
          disabled={isRunning}
          aria-label="Upload a file for analysis"
          className="flex items-center gap-1.5 px-3 py-2 rounded text-[12px] font-mono tracking-wide border border-white/10 text-white/60 hover:text-white/80 hover:border-white/20 transition-all disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          <Upload className="w-3 h-3" />
          Upload File
        </button>
        <HelpIcon testId="help-upload" text="Upload text files (.txt, .md, .csv, .json) or images (.jpg, .png, .webp, .gif) for analysis. You can also paste content directly." />
        {uploadedFileName ? (
          <div className="flex items-center gap-2 text-[12px] font-mono min-w-0" style={{ color: "rgba(74,222,128,0.88)" }}>
            {imageData ? (
              <img src={imageData} alt="preview" className="w-6 h-6 rounded object-cover border border-white/10 shrink-0" data-testid="img-upload-preview" />
            ) : (
              <FileText className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate max-w-[180px]">{uploadedFileName}</span>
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
            Text (.txt .md .csv .json) or image (.jpg .png .webp .gif)
          </span>
        )}
      </div>
      <div className="m-3 sm:m-4 rounded-lg input-glow-box" style={{ background: "rgba(74,222,128,0.08)", border: "1px solid rgba(74,222,128,0.30)", boxShadow: "0 0 15px rgba(74,222,128,0.12), 0 0 30px rgba(74,222,128,0.06), inset 0 1px 0 rgba(74,222,128,0.10), inset 0 2px 8px rgba(0, 0, 0, 0.25)" }}>
        <Textarea
          data-testid="input-subject"
          placeholder="Your text here."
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
              Content type, email notification, memory settings
            </span>
          )}
        </button>
      </div>

      {advancedOpen && (
        <>
          <div className="px-3 sm:px-5 py-2.5 border-t border-white/5 flex items-center gap-2 sm:gap-3 flex-wrap">
            <span className="text-sm text-white/55 uppercase tracking-wider shrink-0">Content Type</span>
            <HelpIcon testId="help-content-type" text="Auto-Detect figures out your content type automatically. Factual is for news, research, and documents. Interpretive/Art is for poetry, fiction, dreams, and creative writing." />
            <div className="flex items-center gap-1 flex-wrap" data-testid="toggle-content-type">
              {CONTENT_TYPE_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  data-testid={`content-type-${opt.value}`}
                  onClick={() => !isRunning && setContentType(opt.value)}
                  disabled={isRunning}
                  aria-label={`Content type: ${opt.label}`}
                  aria-pressed={contentType === opt.value}
                  className={`px-3 sm:px-3 py-2 min-h-[44px] rounded text-[12px] sm:text-[12px] font-mono tracking-wide transition-all ${
                    contentType === opt.value
                      ? "border"
                      : "text-white/60 border border-white/8 hover:text-white/70 hover:border-white/15"
                  }`}
                  style={contentType === opt.value ? { background: "rgba(74,222,128,0.15)", color: "rgba(74,222,128,0.95)", borderColor: "rgba(74,222,128,0.88)" } : undefined}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="text-[12px] font-mono text-white/55 ml-1 hidden sm:inline">{selectedOption.desc}</span>
          </div>
          {!isRunning && (
            <div className="px-3 sm:px-5 py-2 border-t border-white/5 flex items-center gap-2">
              <Mail className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.45)" }} />
              <input
                type="email"
                data-testid="input-notify-email"
                placeholder="Email for notification when done (optional)"
                value={notifyEmail}
                onChange={e => setNotifyEmail(e.target.value)}
                className="flex-1 bg-transparent text-xs font-mono text-white/70 placeholder:text-white/30 outline-none border-none"
                style={{ fontSize: "16px", lineHeight: "1.5" }}
              />
              {notifyEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) && (
                <span className="text-[10px] font-mono text-red-400/60 shrink-0">Invalid email</span>
              )}
            </div>
          )}
        </>
      )}
      <div className="px-3 sm:px-5 py-1.5 border-t border-white/5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className={`text-[12px] font-mono tabular-nums transition-colors ${!isAdmin && input.length >= INPUT_LIMIT ? "text-red-400/80" : !isAdmin && input.length > INPUT_LIMIT * 0.9 ? "text-yellow-400/70" : "text-white/60"}`}>
            {input.length.toLocaleString()}{!isAdmin ? ` / ${INPUT_LIMIT.toLocaleString()}` : ""}
          </span>
          {!isAdmin && <HelpIcon testId="help-char-limit" text="Maximum input length is 10,000 characters. Longer content can be uploaded as a file." />}
        </div>
        {!isAdmin && input.length >= INPUT_LIMIT && (
          <span className="text-[12px] font-mono text-red-400/60">Input limit reached</span>
        )}
      </div>
      <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-t border-white/5 flex items-center justify-between gap-2 sm:gap-3">
        <div className="text-[12px] sm:text-[12px] font-mono text-white/50 flex items-center gap-2">
          <div className="w-1 h-1 rounded-full" style={isRunning ? { background: "rgba(74,222,128,0.95)", boxShadow: "0 0 4px rgba(74,222,128,0.88)" } : { background: "rgba(255,255,255,0.20)" }} />
          {isRunning ? "EXECUTING..." : "READY"}
        </div>
        <Button
          data-testid="button-run-protocol"
          onClick={viewOnly ? undefined : onRun}
          disabled={viewOnly || (!input.trim() && !imageData) || isRunning || (!isAdmin && input.length > INPUT_LIMIT)}
          size="sm"
          className="font-orbitron tracking-widest text-sm min-w-[120px] sm:min-w-[160px] min-h-[44px] shrink-0"
          style={{ background: "rgba(74,222,128,0.95)", color: "#0b0f14", boxShadow: isRunning ? "none" : "0 0 20px rgba(74,222,128,0.38)" }}>
          {isRunning
            ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />ANALYZING...</>
            : <><Zap className="w-3.5 h-3.5 mr-2" />ANALYZE</>}
        </Button>
      </div>
      {isRunning && (
        <div className="px-3 sm:px-5 py-2 border-t border-white/[0.03] space-y-1" data-testid="phase-progress">
          <div className="flex items-center justify-center gap-2 text-[12px] font-mono" style={{ color: "rgba(74,222,128,0.65)" }}>
            <Shield className="w-3 h-3 shrink-0" />
            <span>Running server-side. You can safely close this tab and return later to view results.</span>
          </div>
          <div className="flex items-center justify-center gap-2 text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>
            <span data-testid="text-email-notification-info">
            {notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim())
              ? `Notification will be sent to ${notifyEmail.trim()} when complete.`
              : "Email notification will be sent when your analysis completes (if configured)."}
          </span>
          </div>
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
              <span>Select a focus area above · {tierTimes.analysis.min}–{tierTimes.full.max} min range · Do not refresh</span>
            )}
          </div>
          <div className="text-[12px] sm:text-[12px] font-mono text-center" style={{ color: "rgba(229,233,240,0.62)" }}>
            Uncover insights other AI tools miss - verified, traceable, and uniquely yours
          </div>
        </div>
      )}
    </div>
  );
}
