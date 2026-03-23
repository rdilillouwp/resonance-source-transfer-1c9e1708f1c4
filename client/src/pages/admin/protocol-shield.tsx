import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Shield, Play, Loader2, ArrowLeftRight, Eye, EyeOff, ChevronDown, ChevronUp } from "lucide-react";

const TONE_NAMES: Record<string, string> = {
  T1: "Bold & confident", T2: "Warm & nurturing", T3: "Raw & unfiltered",
  T4: "Reflective & introspective", T5: "Playful & irreverent", T6: "Elegant & refined",
  T7: "Dark & moody", T8: "Empowering & uplifting", T9: "Nostalgic & sentimental",
  T10: "Edgy & provocative",
};

const TIER_NAMES: Record<string, string> = {
  Q1: "Premium", Q2: "High", Q3: "Standard", Q4: "Basic", Q5: "Minimal",
};

const ARCHETYPE_NAMES: Record<string, string> = {
  A1: "The Rebel", A2: "The Lover", A3: "The Hero",
  A4: "The Sage", A5: "The Explorer", A6: "The Creator",
  A7: "The Caregiver", A8: "The Ruler", A9: "The Jester",
  A10: "The Innocent", A11: "The Magician", A12: "The Outlaw",
};

function friendlyCode(code: string, map: Record<string, string>): string {
  return map[code] || code.replace(/_/g, " ");
}

type VerdictClass = "PROTOCOL_WIN" | "BASELINE_WIN" | "TIE_OUTCOME_PROTOCOL_WIN_PROCESS" | "TRUE_TIE" | "INCONCLUSIVE";

const VERDICT_COLORS: Record<string, string> = {
  PROTOCOL_WIN: "text-cyan-400 bg-cyan-500/10 border-cyan-500/30",
  BASELINE_WIN: "text-red-400 bg-red-500/10 border-red-500/30",
  TIE_OUTCOME_PROTOCOL_WIN_PROCESS: "text-violet-400 bg-violet-500/10 border-violet-500/30",
  TRUE_TIE: "text-zinc-400 bg-zinc-500/10 border-zinc-500/30",
  INCONCLUSIVE: "text-amber-400 bg-amber-500/10 border-amber-500/30",
  baseline: "text-red-400 bg-red-500/10 border-red-500/30",
  protocol: "text-cyan-400 bg-cyan-500/10 border-cyan-500/30",
  tie: "text-zinc-400 bg-zinc-500/10 border-zinc-500/30",
};

const VERDICT_LABELS: Record<string, string> = {
  PROTOCOL_WIN: "Protocol produced better results",
  BASELINE_WIN: "Standard approach won",
  TIE_OUTCOME_PROTOCOL_WIN_PROCESS: "Same result, but protocol process was better",
  TRUE_TIE: "Both approaches equal",
  INCONCLUSIVE: "Not enough data to decide",
  baseline: "Standard approach won",
  protocol: "Protocol produced better results",
  tie: "Both approaches equal",
};

const VERDICT_EXPLANATIONS: Record<string, string> = {
  PROTOCOL_WIN: "The shielded protocol approach produced measurably better output than the standard approach",
  BASELINE_WIN: "The standard (unshielded) approach produced better output this time",
  TIE_OUTCOME_PROTOCOL_WIN_PROCESS: "Both approaches produced similar output quality, but the protocol used a better process (e.g. fewer tokens, cleaner structure)",
  TRUE_TIE: "Both approaches produced equivalent results — no meaningful difference detected",
  INCONCLUSIVE: "The comparison didn't produce enough signal to determine a winner — try with different content",
  baseline: "The standard (unshielded) approach produced better output this time",
  protocol: "The shielded protocol approach produced measurably better output than the standard approach",
  tie: "Both approaches produced equivalent results — no meaningful difference detected",
};

interface DiffMetrics {
  wordCount: { standard: number; shielded: number; delta: number; deltaPercent: number };
  headingCount: { standard: number; shielded: number; delta: number };
  paragraphCount: { standard: number; shielded: number; delta: number };
  tokenEfficiency: {
    standard: { promptTokens: number; completionTokens: number };
    shielded: { promptTokens: number; completionTokens: number };
    promptSavings: number;
  };
  codesExtracted: { tones: number; tiers: number; archetypes: number };
  verdict?: string;
}

interface ComparisonResult {
  phaseId: string;
  phaseName: string;
  inspectionBypassed?: boolean;
  chainedPhases?: Array<{ phaseId: string; standardPreview: string; shieldedPreview: string }>;
  standard: {
    output: string;
    promptTokens: number;
    completionTokens: number;
    model: string;
    systemPrompt: string;
  };
  shielded: {
    rawOutput: string;
    mappedOutput: string;
    promptTokens: number;
    completionTokens: number;
    model: string;
    systemPrompt: string;
    mappingNotes: string[];
    toneCodes: string[];
    tierCodes: string[];
    archetypeCodes: string[];
  };
  diffMetrics?: DiffMetrics;
}

export default function ProtocolShield({ embedded }: { embedded?: boolean } = {}) {
  const { toast } = useToast();
  const [userInput, setUserInput] = useState("");
  const [phaseId, setPhaseId] = useState("phase_1");
  const [chainPhases, setChainPhases] = useState(false);
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [showStandardPrompt, setShowStandardPrompt] = useState(false);
  const [showShieldedPrompt, setShowShieldedPrompt] = useState(false);
  const [showRawShielded, setShowRawShielded] = useState(false);
  const [showMappingNotes, setShowMappingNotes] = useState(false);

  const { data: shieldedStatus, isLoading: isLoadingStatus } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/admin/settings/shielded"],
    staleTime: 30_000,
  });

  const toggleShielded = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/admin/settings/shielded", { enabled: !shieldedStatus?.enabled }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/settings/shielded"] });
      toast({
        title: shieldedStatus?.enabled ? "Shielded mode disabled" : "Shielded mode enabled",
        description: shieldedStatus?.enabled
          ? "New sessions will use standard prompts with full protocol exposure."
          : "New sessions will use generic prompts. Proprietary framework applied server-side.",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to toggle shielded mode", description: err.message, variant: "destructive" });
    },
  });

  const runComparison = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/admin/shielded/compare", { userInput, phaseId, chainPhases }).then(r => r.json()),
    onSuccess: (data: ComparisonResult) => {
      setResult(data);
      toast({ title: "Comparison complete", description: `Phase ${data.phaseName} analyzed in both modes.` });
    },
    onError: (err: Error) => {
      toast({ title: "Comparison failed", description: err.message, variant: "destructive" });
    },
  });

  const inputCls = "bg-white/[0.04] border border-white/10 rounded-md px-3 py-2.5 text-sm font-mono text-white/70 placeholder:text-white/50 focus:outline-none focus:border-amber-500/30 transition-colors w-full";

  const phaseOptions = [
    { id: "phase_1", label: "Phase I — Content Cataloguing" },
    { id: "phase_2", label: "Phase II — Pattern Extraction" },
    { id: "phase_3", label: "Phase III — Emotional Classification" },
    { id: "phase_4", label: "Phase IV — Signal Analysis" },
    { id: "phase_5", label: "Phase V — Persona Layering" },
    { id: "phase_6", label: "Phase VI — Pattern Profiling" },
    { id: "phase_7", label: "Phase VII — Readiness Mapping" },
  ];

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-5xl">
      {!embedded && <WolfPageHeader title="IP Protection" subtitle="Protect your analysis methods by sending generic prompts to AI and applying rules server-side" icon={Shield} />}
      <SectionHelper text="This page lets you protect your proprietary analysis methods. Compare how results look with and without IP shielding, and toggle shielded mode on or off for new sessions." />

      <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-shield-toggle">
        <div className="px-5 py-3.5 border-b border-white/5 bg-black/20 flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-amber-500/10 border border-amber-500/20">
            <Shield className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-mono font-bold text-white/70">Shielded Mode</h3>
            <p className="text-xs font-mono text-white/55">When enabled, all new sessions use generic AI prompts with server-side protocol mapping</p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`text-xs font-mono ${isLoadingStatus ? "text-white/55" : shieldedStatus?.enabled ? "text-amber-400" : "text-white/55"}`} data-testid="text-shield-status">
              {isLoadingStatus ? "LOADING..." : shieldedStatus?.enabled ? "ACTIVE" : "INACTIVE"}
            </span>
            <button
              onClick={() => toggleShielded.mutate()}
              disabled={toggleShielded.isPending || isLoadingStatus}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${isLoadingStatus ? "bg-white/5 opacity-50" : shieldedStatus?.enabled ? "bg-amber-500/60" : "bg-white/10"}`}
              data-testid="button-toggle-shielded"
            >
              <span className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${shieldedStatus?.enabled ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div>
        </div>
        <div className="p-5">
          <div className="grid grid-cols-2 gap-4 text-xs font-mono">
            <div className="bg-black/20 rounded-lg border border-white/5 p-3">
              <div className="text-white/55 uppercase tracking-wider mb-1">Standard Mode</div>
              <div className="text-white/60">Full proprietary framework sent to AI in system prompts. Phase names, style settings, quality tiers, category labels, and quality constraints are visible to the model.</div>
            </div>
            <div className="bg-black/20 rounded-lg border border-amber-500/10 p-3">
              <div className="text-amber-400/70 uppercase tracking-wider mb-1">Shielded Mode</div>
              <div className="text-white/60">Generic analytical prompts sent to AI. Proprietary codes, framework names, and taxonomy details are applied server-side after AI response. IP protected.</div>
            </div>
          </div>
        </div>
      </div>

      <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-ab-comparison">
        <div className="px-5 py-3.5 border-b border-white/5 bg-black/20 flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-violet-500/10 border border-violet-500/20">
            <ArrowLeftRight className="w-3.5 h-3.5 text-violet-400" />
          </div>
          <div>
            <h3 className="text-sm font-mono font-bold text-white/70">A/B Comparison</h3>
            <p className="text-xs font-mono text-white/55">Run the same input through both modes and compare output quality side by side</p>
          </div>
        </div>
        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55 uppercase tracking-wider">Target Phase</label>
            <select
              value={phaseId}
              onChange={(e) => setPhaseId(e.target.value)}
              className={inputCls}
              data-testid="select-phase"
            >
              {phaseOptions.map(p => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="chain-phases"
              checked={chainPhases}
              onChange={(e) => setChainPhases(e.target.checked)}
              className="rounded border-white/20 bg-white/5 text-amber-500 focus:ring-amber-500/30"
              data-testid="checkbox-chain-phases"
            />
            <label htmlFor="chain-phases" className="text-xs font-mono text-white/55 cursor-pointer">
              Chain prior phases (runs up to 2 preceding phases with context propagation for realistic comparison)
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55 uppercase tracking-wider">Content for Analysis</label>
            <textarea
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder="Enter songs, artists, or content to analyze..."
              rows={4}
              className={`${inputCls} resize-none`}
              data-testid="input-comparison-content"
            />
          </div>

          <Button
            onClick={() => runComparison.mutate()}
            disabled={runComparison.isPending || !userInput.trim()}
            className="w-full font-mono"
            data-testid="button-run-comparison"
          >
            {runComparison.isPending ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Running Both Modes...
              </>
            ) : (
              <>
                <Play className="w-4 h-4 mr-2" />
                Run A/B Comparison
              </>
            )}
          </Button>
        </div>
      </div>

      {result && (
        <div className="space-y-4" data-testid="panel-comparison-results">
          <div className="flex items-center gap-2 text-sm font-mono text-white/60">
            <ArrowLeftRight className="w-4 h-4 text-violet-400" />
            <span>Results for <span className="text-white/80">{result.phaseName}</span></span>
            {result.inspectionBypassed && (
              <span className="ml-auto text-xs text-white/55 bg-white/5 px-2 py-0.5 rounded" data-testid="text-inspection-bypass">Admin-only: content inspection bypassed</span>
            )}
          </div>

          {result.chainedPhases && result.chainedPhases.length > 0 && (
            <div className="bg-black/20 rounded-lg border border-violet-500/10 p-3" data-testid="panel-chained-phases">
              <div className="text-xs font-mono text-violet-400/60 uppercase tracking-wider mb-2">Chained Prior Phases ({result.chainedPhases.length} phases executed for context)</div>
              <div className="space-y-2">
                {result.chainedPhases.map((cp: { phaseId: string; standardPreview: string; shieldedPreview: string }) => (
                  <div key={cp.phaseId} className="grid grid-cols-2 gap-2 text-xs font-mono">
                    <div className="bg-black/20 rounded p-2 border border-white/5">
                      <div className="text-blue-400/50 mb-1">{cp.phaseId} (standard)</div>
                      <div className="text-white/55 line-clamp-3">{cp.standardPreview}...</div>
                    </div>
                    <div className="bg-black/20 rounded p-2 border border-amber-500/5">
                      <div className="text-amber-400/50 mb-1">{cp.phaseId} (shielded)</div>
                      <div className="text-white/55 line-clamp-3">{cp.shieldedPreview}...</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="bg-black/20 rounded-lg border border-white/5 p-3 text-xs font-mono text-white/55">
              <div className="flex items-center justify-between mb-2">
                <span className="uppercase tracking-wider text-blue-400/70">Standard Mode</span>
                <span>{result.standard.promptTokens + result.standard.completionTokens} tokens</span>
              </div>
              <div className="flex items-center gap-1 text-white/55">
                <span>Model: {result.standard.model}</span>
              </div>
            </div>

            <div className="bg-black/20 rounded-lg border border-amber-500/10 p-3 text-xs font-mono text-white/55">
              <div className="flex items-center justify-between mb-2">
                <span className="uppercase tracking-wider text-amber-400/70">Shielded Mode</span>
                <span>{result.shielded.promptTokens + result.shielded.completionTokens} tokens</span>
              </div>
              <div className="flex items-center gap-1 text-white/55">
                <span>Model: {result.shielded.model}</span>
                {result.shielded.toneCodes.length > 0 && (
                  <span className="ml-2 text-amber-400/50">Tone: {result.shielded.toneCodes.map(c => friendlyCode(c, TONE_NAMES)).join(", ")}</span>
                )}
              </div>
            </div>
          </div>

          {result.diffMetrics && (
            <div className="glass-panel rounded-xl p-4" data-testid="panel-diff-metrics">
              <div className="flex items-center justify-between mb-3">
                <div className="text-xs font-mono text-white/55 uppercase tracking-wider">Quality Diff Metrics</div>
                {result.diffMetrics.verdict && (
                  <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${VERDICT_COLORS[result.diffMetrics.verdict] || VERDICT_COLORS["INCONCLUSIVE"]}`}
                    data-testid="badge-diff-verdict"
                    title={VERDICT_EXPLANATIONS[result.diffMetrics.verdict] || ""}>
                    {VERDICT_LABELS[result.diffMetrics.verdict] || result.diffMetrics.verdict}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs font-mono">
                <div className="bg-black/20 rounded-lg border border-white/5 p-2.5 text-center">
                  <div className="text-white/50 uppercase mb-1">Words</div>
                  <div className="text-white/70 text-sm">{result.diffMetrics.wordCount.standard} / {result.diffMetrics.wordCount.shielded}</div>
                  <div className={`text-xs mt-0.5 ${result.diffMetrics.wordCount.delta >= 0 ? "text-green-400/60" : "text-red-400/60"}`}>
                    {result.diffMetrics.wordCount.delta >= 0 ? "+" : ""}{result.diffMetrics.wordCount.deltaPercent}%
                  </div>
                </div>
                <div className="bg-black/20 rounded-lg border border-white/5 p-2.5 text-center">
                  <div className="text-white/50 uppercase mb-1">Headings</div>
                  <div className="text-white/70 text-sm">{result.diffMetrics.headingCount.standard} / {result.diffMetrics.headingCount.shielded}</div>
                  <div className={`text-xs mt-0.5 ${result.diffMetrics.headingCount.delta >= 0 ? "text-green-400/60" : "text-red-400/60"}`}>
                    {result.diffMetrics.headingCount.delta >= 0 ? "+" : ""}{result.diffMetrics.headingCount.delta}
                  </div>
                </div>
                <div className="bg-black/20 rounded-lg border border-white/5 p-2.5 text-center">
                  <div className="text-white/50 uppercase mb-1">Sections</div>
                  <div className="text-white/70 text-sm">{result.diffMetrics.paragraphCount.standard} / {result.diffMetrics.paragraphCount.shielded}</div>
                  <div className={`text-xs mt-0.5 ${result.diffMetrics.paragraphCount.delta >= 0 ? "text-green-400/60" : "text-red-400/60"}`}>
                    {result.diffMetrics.paragraphCount.delta >= 0 ? "+" : ""}{result.diffMetrics.paragraphCount.delta}
                  </div>
                </div>
                <div className="bg-black/20 rounded-lg border border-white/5 p-2.5 text-center">
                  <div className="text-white/50 uppercase mb-1">Prompt Tokens</div>
                  <div className="text-white/70 text-sm">{result.diffMetrics.tokenEfficiency.standard.promptTokens} / {result.diffMetrics.tokenEfficiency.shielded.promptTokens}</div>
                  <div className={`text-xs mt-0.5 ${result.diffMetrics.tokenEfficiency.promptSavings > 0 ? "text-green-400/60" : "text-amber-400/60"}`}>
                    {result.diffMetrics.tokenEfficiency.promptSavings > 0 ? `${result.diffMetrics.tokenEfficiency.promptSavings} saved` : "no savings"}
                  </div>
                </div>
                <div className="bg-black/20 rounded-lg border border-amber-500/10 p-2.5 text-center">
                  <div className="text-white/50 uppercase mb-1">Codes Mapped</div>
                  <div className="text-amber-400/70 text-sm">{result.diffMetrics.codesExtracted.tones + result.diffMetrics.codesExtracted.tiers + result.diffMetrics.codesExtracted.archetypes}</div>
                  <div className="text-xs mt-0.5 text-white/55">
                    T:{result.diffMetrics.codesExtracted.tones} Ti:{result.diffMetrics.codesExtracted.tiers} A:{result.diffMetrics.codesExtracted.archetypes}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <button
                onClick={() => setShowStandardPrompt(!showStandardPrompt)}
                className="flex items-center gap-1 text-xs font-mono text-white/50 hover:text-white/55 transition-colors mb-2"
                data-testid="button-toggle-standard-prompt"
              >
                {showStandardPrompt ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                System Prompt Preview
              </button>
              {showStandardPrompt && (
                <div className="bg-black/30 rounded-lg border border-white/5 p-3 text-xs font-mono text-white/55 max-h-48 overflow-y-auto whitespace-pre-wrap mb-3" data-testid="text-standard-prompt">
                  {result.standard.systemPrompt}
                </div>
              )}
              <div className="glass-panel rounded-xl p-4 max-h-[600px] overflow-y-auto" data-testid="text-standard-output">
                <div className="prose prose-invert prose-sm max-w-none whitespace-pre-wrap text-xs font-mono text-white/60 leading-relaxed">
                  {result.standard.output}
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center gap-3 mb-2">
                <button
                  onClick={() => setShowShieldedPrompt(!showShieldedPrompt)}
                  className="flex items-center gap-1 text-xs font-mono text-white/50 hover:text-white/55 transition-colors"
                  data-testid="button-toggle-shielded-prompt"
                >
                  {showShieldedPrompt ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  System Prompt Preview
                </button>
                <button
                  onClick={() => setShowRawShielded(!showRawShielded)}
                  className="flex items-center gap-1 text-xs font-mono text-amber-400/40 hover:text-amber-400/70 transition-colors"
                  data-testid="button-toggle-raw-shielded"
                >
                  {showRawShielded ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  {showRawShielded ? "Show Mapped" : "Show Raw AI Output"}
                </button>
                {result.shielded.mappingNotes.length > 0 && (
                  <button
                    onClick={() => setShowMappingNotes(!showMappingNotes)}
                    className="flex items-center gap-1 text-xs font-mono text-green-400/40 hover:text-green-400/70 transition-colors"
                    data-testid="button-toggle-mapping-notes"
                  >
                    {showMappingNotes ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    Mapping Notes ({result.shielded.mappingNotes.length})
                  </button>
                )}
              </div>
              {showShieldedPrompt && (
                <div className="bg-black/30 rounded-lg border border-amber-500/10 p-3 text-xs font-mono text-white/55 max-h-48 overflow-y-auto whitespace-pre-wrap mb-3" data-testid="text-shielded-prompt">
                  {result.shielded.systemPrompt}
                </div>
              )}
              {showMappingNotes && (
                <div className="bg-black/30 rounded-lg border border-green-500/10 p-3 text-xs font-mono text-green-400/50 max-h-32 overflow-y-auto mb-3" data-testid="text-mapping-notes">
                  {result.shielded.mappingNotes.map((n, i) => (
                    <div key={i}>{n}</div>
                  ))}
                </div>
              )}
              <div className="glass-panel rounded-xl p-4 max-h-[600px] overflow-y-auto border border-amber-500/5" data-testid="text-shielded-output">
                <div className="prose prose-invert prose-sm max-w-none whitespace-pre-wrap text-xs font-mono text-white/60 leading-relaxed">
                  {showRawShielded ? result.shielded.rawOutput : result.shielded.mappedOutput}
                </div>
              </div>
            </div>
          </div>

          {(result.shielded.toneCodes.length > 0 || result.shielded.tierCodes.length > 0 || result.shielded.archetypeCodes.length > 0) && (
            <div className="glass-panel rounded-xl p-4" data-testid="panel-mapping-summary">
              <div className="text-xs font-mono text-white/55 uppercase tracking-wider mb-3">Server-Side Mapping Summary</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
                {result.shielded.toneCodes.length > 0 && (
                  <div>
                    <div className="text-amber-400/60 mb-1">Style Settings</div>
                    <div className="flex flex-wrap gap-1">
                      {result.shielded.toneCodes.map((c, i) => (
                        <span key={i} className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-400/70" title={c}>{friendlyCode(c, TONE_NAMES)}</span>
                      ))}
                    </div>
                  </div>
                )}
                {result.shielded.tierCodes.length > 0 && (
                  <div>
                    <div className="text-blue-400/60 mb-1">Quality Tiers</div>
                    <div className="flex flex-wrap gap-1">
                      {result.shielded.tierCodes.map((c, i) => (
                        <span key={i} className="px-2 py-0.5 rounded bg-blue-500/10 border border-blue-500/20 text-blue-400/70" title={c}>{friendlyCode(c, TIER_NAMES)}</span>
                      ))}
                    </div>
                  </div>
                )}
                {result.shielded.archetypeCodes.length > 0 && (
                  <div>
                    <div className="text-violet-400/60 mb-1">Category Labels</div>
                    <div className="flex flex-wrap gap-1">
                      {result.shielded.archetypeCodes.map((c, i) => (
                        <span key={i} className="px-2 py-0.5 rounded bg-violet-500/10 border border-violet-500/20 text-violet-400/70" title={c}>{friendlyCode(c, ARCHETYPE_NAMES)}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
