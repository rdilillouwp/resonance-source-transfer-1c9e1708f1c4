import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  Radar, Activity, BookOpen, Sparkles, TrendingUp, Eye,
  RefreshCw, Loader2, ExternalLink, ChevronDown, ChevronRight,
  Share2, Bookmark, MousePointer, Clock, Search, Zap, CircleDot
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface ResonanceScore {
  id: number;
  sessionId: number;
  symbolicStrength: number;
  emotionalAlignment: number;
  identityResonance: number;
  behavioralConfirmation: number;
  combinedScore: number;
  researchBackedDimensions: Record<string, string[]>;
  citationIds: number[];
  createdAt: string;
}

interface ResearchCitation {
  id: number;
  sessionId: number;
  sourceApi: string;
  paperTitle: string;
  authors: string[];
  year: number | null;
  doi: string | null;
  abstractExcerpt: string | null;
  relevanceScore: number;
  queryTerms: string[];
  createdAt: string;
}

interface BehavioralPattern {
  id: number;
  patternId: string;
  symbolStack: string[];
  toneCode: string | null;
  archetypePrediction: string | null;
  behavioralSignals: Record<string, unknown>;
  researchCitationIds: number[];
  engagementScore: number;
  conversionScore: number;
  resonanceRating: number;
  occurrenceCount: number;
  confidence: number;
  isEmergent: boolean;
  matchedSessionIds: number[];
  notes: string | null;
  createdAt: string;
}

interface SymbolCorrelation {
  symbol: string;
  avgEngagement: number;
  avgConversion: number;
  totalOccurrences: number;
  dominantPsychState: string;
  researchSupported: boolean;
}

interface SummaryData {
  totalSessions: number;
  avgCombinedScore: number;
  emergentPatterns: number;
  totalCitations: number;
}

interface FeedbackLoopStatus {
  sessionId: number;
  phase15Completed: boolean;
  phase15bExecuted: boolean;
  phase15bRecomputed: boolean;
  behavioralEventCount: number;
  researchCitationCount: number;
  resonanceScored: boolean;
  loopStage: "awaiting_phase15" | "awaiting_behavior" | "awaiting_research" | "scoring" | "complete" | "recomputing";
  lastUpdated: string | null;
}

function ScoreGauge({ label, value, max = 10, color }: { label: string; value: number; max?: number; color: string }) {
  const pct = (value / max) * 100;
  return (
    <div className="space-y-1.5" data-testid={`gauge-${label.toLowerCase().replace(/\s/g, "-")}`}>
      <div className="flex justify-between items-baseline">
        <span className="text-xs font-mono uppercase tracking-wider text-zinc-400">{label}</span>
        <span className="text-sm font-mono font-bold" style={{ color }}>{value}/{max}</span>
      </div>
      <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
    </div>
  );
}

function HeatmapCell({ value, max }: { value: number; max: number }) {
  const intensity = max > 0 ? value / max : 0;
  const alpha = 0.15 + intensity * 0.7;
  return (
    <div
      className="w-full h-8 rounded flex items-center justify-center text-xs font-mono font-bold"
      style={{
        background: `rgba(207,164,92,${alpha})`,
        color: intensity > 0.5 ? "#1a1a1a" : "rgba(207,164,92,0.9)",
      }}
    >
      {value}
    </div>
  );
}

const TONE_NAMES: Record<string, string> = {
  T1: "Bold & confident", T2: "Warm & nurturing", T3: "Raw & unfiltered",
  T4: "Reflective & introspective", T5: "Playful & irreverent", T6: "Elegant & refined",
  T7: "Dark & moody", T8: "Empowering & uplifting", T9: "Nostalgic & sentimental",
  T10: "Edgy & provocative",
};

const ARCHETYPE_NAMES: Record<string, string> = {
  A1: "The Rebel", A2: "The Lover", A3: "The Hero",
  A4: "The Sage", A5: "The Explorer", A6: "The Creator",
  A7: "The Caregiver", A8: "The Ruler", A9: "The Jester",
  A10: "The Innocent", A11: "The Magician", A12: "The Outlaw",
};

const PSYCH_STATE_DESCRIPTIONS: Record<string, string> = {
  emotional_resonance: "Feeling deeply connected",
  cognitive_engagement: "Actively thinking and processing",
  identity_affirmation: "Feels true to who they are",
  nostalgia_activation: "Triggered personal memories",
  aspirational_projection: "Imagining a better future self",
  social_bonding: "Feeling connected to others",
  cathartic_release: "Emotional release or relief",
  curiosity_drive: "Wanting to learn or discover more",
  empowerment_state: "Feeling capable and strong",
  vulnerability_openness: "Open to emotional honesty",
};

function friendlyTone(code: string | null): string {
  if (!code) return "";
  return TONE_NAMES[code] || code.replace(/_/g, " ");
}

function friendlyArchetype(code: string | null): string {
  if (!code) return "";
  return ARCHETYPE_NAMES[code] || code.replace(/_/g, " ");
}

function friendlyPsychState(state: string): string {
  return PSYCH_STATE_DESCRIPTIONS[state] || state.replace(/_/g, " ");
}

function scoreTier(value: number): string {
  if (value >= 8) return "Strong";
  if (value >= 6) return "Good";
  if (value >= 4) return "Moderate";
  return "Low";
}

export default function BehavioralResonance() {
  const { toast } = useToast();
  const [expandedScore, setExpandedScore] = useState<number | null>(null);

  const { data: summary, isLoading: isSummaryLoading } = useQuery<SummaryData>({
    queryKey: ["/api/admin/behavioral-resonance/summary"],
    queryFn: () => adminFetch("/api/admin/behavioral-resonance/summary").then(r => r.json()),
  });

  const { data: scores, isLoading: isScoresLoading } = useQuery<ResonanceScore[]>({
    queryKey: ["/api/admin/behavioral-resonance/scores"],
    queryFn: () => adminFetch("/api/admin/behavioral-resonance/scores").then(r => r.json()),
  });

  const { data: patterns, isLoading: isPatternsLoading } = useQuery<BehavioralPattern[]>({
    queryKey: ["/api/admin/behavioral-resonance/patterns"],
    queryFn: () => adminFetch("/api/admin/behavioral-resonance/patterns").then(r => r.json()),
  });

  const { data: citations, isLoading: isCitationsLoading } = useQuery<ResearchCitation[]>({
    queryKey: ["/api/admin/behavioral-resonance/citations"],
    queryFn: () => adminFetch("/api/admin/behavioral-resonance/citations").then(r => r.json()),
  });

  const { data: correlations, isLoading: isCorrelationsLoading } = useQuery<SymbolCorrelation[]>({
    queryKey: ["/api/admin/behavioral-resonance/correlations"],
    queryFn: () => adminFetch("/api/admin/behavioral-resonance/correlations").then(r => r.json()),
  });

  const { data: feedbackLoopStatuses, isLoading: isLoopStatusLoading } = useQuery<FeedbackLoopStatus[]>({
    queryKey: ["/api/admin/behavioral-resonance/feedback-loop-status"],
    queryFn: () => adminFetch("/api/admin/behavioral-resonance/feedback-loop-status").then(r => r.json()),
  });

  const emergentPatterns = (patterns || []).filter(p => p.isEmergent);
  const nonEmergentPatterns = (patterns || []).filter(p => !p.isEmergent);

  const symbolHeatmap = buildHeatmap(scores || [], correlations || []);

  const sourceBreakdown = buildSourceBreakdown(citations || []);

  return (
    <div className="space-y-8 pb-8">
      <WolfPageHeader
        title="Behavioral Insights"
        subtitle="How users engage with run results: what they click, save, share, and how their behavior connects to research"
        icon={Radar}
      />
      <SectionHelper text="See how users engage with your run results — what resonates, what drives action, and which patterns are backed by research." />

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4" data-testid="summary-cards">
        <SummaryCard
          icon={Activity}
          label="Sessions Scored"
          value={summary?.totalSessions ?? 0}
          loading={isSummaryLoading}
        />
        <SummaryCard
          icon={TrendingUp}
          label="Avg Resonance"
          value={summary?.avgCombinedScore != null ? `${summary.avgCombinedScore}/10` : "-"}
          loading={isSummaryLoading}
          highlight
        />
        <SummaryCard
          icon={Sparkles}
          label="Emergent Patterns"
          value={summary?.emergentPatterns ?? 0}
          loading={isSummaryLoading}
        />
        <SummaryCard
          icon={BookOpen}
          label="Research Citations"
          value={summary?.totalCitations ?? 0}
          loading={isSummaryLoading}
        />
      </div>

      <Tabs defaultValue="heatmap" className="space-y-4">
        <TabsList className="bg-zinc-900/80 border border-zinc-800">
          <TabsTrigger value="heatmap" data-testid="tab-heatmap">
            <Eye className="w-3.5 h-3.5 mr-1.5" /> Behavioral Heatmap
          </TabsTrigger>
          <TabsTrigger value="resonance" data-testid="tab-resonance">
            <TrendingUp className="w-3.5 h-3.5 mr-1.5" /> Resonance Graph
          </TabsTrigger>
          <TabsTrigger value="research" data-testid="tab-research">
            <BookOpen className="w-3.5 h-3.5 mr-1.5" /> Research Support
          </TabsTrigger>
          <TabsTrigger value="emergence" data-testid="tab-emergence">
            <Sparkles className="w-3.5 h-3.5 mr-1.5" /> Emergence Tracker
          </TabsTrigger>
          <TabsTrigger value="feedback-loop" data-testid="tab-feedback-loop">
            <CircleDot className="w-3.5 h-3.5 mr-1.5" /> Loop Status
          </TabsTrigger>
        </TabsList>

        <TabsContent value="heatmap" className="space-y-4">
          <Card className="bg-zinc-950 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-sm font-mono tracking-wider text-zinc-300 flex items-center gap-2">
                <Eye className="w-4 h-4 text-amber-500/80" />
                SYMBOL ATTENTION HEATMAP
              </CardTitle>
              <CardDescription className="text-zinc-500 text-xs">
                Which symbols attract the most behavioral engagement across sessions
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isCorrelationsLoading || isScoresLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
                </div>
              ) : symbolHeatmap.length === 0 ? (
                <div className="text-center py-12 text-zinc-500 text-sm font-mono">
                  No behavioral data collected yet. Heatmap will populate as users interact with session results.
                </div>
              ) : (
                <div className="space-y-3 overflow-x-auto">
                  <div className="min-w-[500px]">
                  <div className="grid grid-cols-[100px_repeat(5,1fr)] gap-2 text-xs font-mono uppercase tracking-wider text-zinc-500">
                    <div>Symbol</div>
                    <div className="text-center">Hovers</div>
                    <div className="text-center">Clicks</div>
                    <div className="text-center">Saves</div>
                    <div className="text-center">Shares</div>
                    <div className="text-center">Hesitations</div>
                  </div>
                  {symbolHeatmap.map((row, i) => (
                    <div key={i} className="grid grid-cols-[100px_repeat(5,1fr)] gap-2 items-center" data-testid={`heatmap-row-${i}`}>
                      <div className="text-xs font-mono font-bold text-amber-400/90 truncate">{row.symbol}</div>
                      <HeatmapCell value={row.hovers} max={row.maxVal} />
                      <HeatmapCell value={row.clicks} max={row.maxVal} />
                      <HeatmapCell value={row.saves} max={row.maxVal} />
                      <HeatmapCell value={row.shares} max={row.maxVal} />
                      <HeatmapCell value={row.hesitations} max={row.maxVal} />
                    </div>
                  ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="resonance" className="space-y-4">
          <Card className="bg-zinc-950 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-sm font-mono tracking-wider text-zinc-300 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-amber-500/80" />
                RESONANCE SCORES BY SESSION
              </CardTitle>
              <CardDescription className="text-zinc-500 text-xs">
                Symbol → engagement correlation. Weights: Symbolic 25% · Emotional 25% · Identity 20% · Behavioral 30%
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isScoresLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
                </div>
              ) : !scores || scores.length === 0 ? (
                <div className="text-center py-12 text-zinc-500 text-sm font-mono">
                  No resonance scores computed yet. Scores are generated after Phase XV-B executes.
                </div>
              ) : (
                <div className="space-y-3">
                  {scores.map((score) => (
                    <Collapsible
                      key={score.id}
                      open={expandedScore === score.id}
                      onOpenChange={(open) => setExpandedScore(open ? score.id : null)}
                    >
                      <CollapsibleTrigger asChild>
                        <div
                          className="flex items-center gap-4 p-3 rounded-lg bg-zinc-900/50 border border-zinc-800/50 hover:border-amber-800/30 cursor-pointer transition-all"
                          data-testid={`score-row-${score.sessionId}`}
                        >
                          <div className="flex items-center gap-1.5">
                            {expandedScore === score.id ? (
                              <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />
                            )}
                            <span className="text-xs font-mono text-zinc-400">Session #{score.sessionId}</span>
                          </div>
                          <div className="flex-1 flex items-center gap-3">
                            <MiniBar label="SYM" value={score.symbolicStrength} />
                            <MiniBar label="EMO" value={score.emotionalAlignment} />
                            <MiniBar label="IDN" value={score.identityResonance} />
                            <MiniBar label="BHV" value={score.behavioralConfirmation} />
                          </div>
                          <div className="flex items-center gap-2" title={`${score.combinedScore}/10`}>
                            <span className="text-lg font-mono font-black" style={{ color: scoreColor(score.combinedScore) }}>
                              {scoreTier(score.combinedScore)}
                            </span>
                          </div>
                        </div>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="ml-6 mt-2 p-4 rounded-lg bg-zinc-900/30 border border-zinc-800/30 space-y-4">
                          <div className="grid grid-cols-2 gap-4">
                            <ScoreGauge label="Symbolic Strength" value={score.symbolicStrength} color="#00e5ff" />
                            <ScoreGauge label="Emotional Alignment" value={score.emotionalAlignment} color="#7c9885" />
                            <ScoreGauge label="Identity Resonance" value={score.identityResonance} color="#8b7ec8" />
                            <ScoreGauge label="Behavioral Confirmation" value={score.behavioralConfirmation} color="#c87e7e" />
                          </div>
                          {score.researchBackedDimensions && typeof score.researchBackedDimensions === "object" && Object.keys(score.researchBackedDimensions).some(k => {
                            const v = score.researchBackedDimensions[k];
                            return Array.isArray(v) && v.length > 0;
                          }) && (
                            <div className="space-y-2">
                              <div className="text-xs font-mono uppercase tracking-wider text-zinc-500">Research-Backed Dimensions</div>
                              {Object.entries(score.researchBackedDimensions).map(([dim, papers]) => {
                                const safePapers = Array.isArray(papers) ? papers.map(p => safeString(p)) : [];
                                return safePapers.length > 0 ? (
                                  <div key={dim} className="flex items-start gap-2">
                                    <Badge variant="outline" className="text-xs shrink-0 border-amber-800/40 text-amber-400/70">
                                      {String(dim).replace(/([A-Z])/g, " $1").trim()}
                                    </Badge>
                                    <div className="text-xs text-zinc-500 leading-relaxed">
                                      {safePapers.slice(0, 3).join(" · ")}
                                      {safePapers.length > 3 && ` (+${safePapers.length - 3} more)`}
                                    </div>
                                  </div>
                                ) : null;
                              })}
                            </div>
                          )}
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="research" className="space-y-4">
          <Card className="bg-zinc-950 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-sm font-mono tracking-wider text-zinc-300 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-amber-500/80" />
                RESEARCH CITATIONS
              </CardTitle>
              <CardDescription className="text-zinc-500 text-xs">
                Cited studies from Semantic Scholar, OpenAlex, PubMed, CrossRef, and PLOS used in scoring
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isCitationsLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
                </div>
              ) : !citations || citations.length === 0 ? (
                <div className="text-center py-12 text-zinc-500 text-sm font-mono">
                  No research citations retrieved yet. Citations appear after Phase XV-B queries academic APIs.
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex gap-2 flex-wrap mb-4">
                    {Object.entries(sourceBreakdown).map(([source, count]) => (
                      <Badge key={source} variant="outline" className="text-xs border-zinc-700 text-zinc-400">
                        {source}: {count}
                      </Badge>
                    ))}
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow className="border-zinc-800">
                        <TableHead className="text-xs font-mono text-zinc-500">Paper</TableHead>
                        <TableHead className="text-xs font-mono text-zinc-500">Source</TableHead>
                        <TableHead className="text-xs font-mono text-zinc-500">Year</TableHead>
                        <TableHead className="text-xs font-mono text-zinc-500">Search Terms</TableHead>
                        <TableHead className="text-xs font-mono text-zinc-500 text-right">Relevance</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {citations.slice(0, 30).map((cite) => (
                        <TableRow key={cite.id} className="border-zinc-800/50" data-testid={`citation-row-${cite.id}`}>
                          <TableCell className="max-w-[300px]">
                            <div className="text-xs text-zinc-300 font-medium truncate">{cite.paperTitle}</div>
                            <div className="text-xs text-zinc-600 truncate">
                              {(Array.isArray(cite.authors) ? cite.authors : []).slice(0, 3).map(a => safeString(a)).join(", ")}{(Array.isArray(cite.authors) ? cite.authors : []).length > 3 ? " et al." : ""}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-xs border-zinc-700 text-zinc-400">
                              {cite.sourceApi}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs font-mono text-zinc-500">
                            {cite.year || "-"}
                          </TableCell>
                          <TableCell className="max-w-[150px]">
                            <span className="text-xs text-zinc-600 truncate block">{(Array.isArray(cite.queryTerms) ? cite.queryTerms : []).slice(0, 3).map(t => safeString(t)).join(", ")}</span>
                          </TableCell>
                          <TableCell className="text-right">
                            <span className="text-xs font-mono font-bold" style={{ color: scoreColor(cite.relevanceScore) }}>
                              {cite.relevanceScore}/10
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {citations.length > 30 && (
                    <div className="text-center text-xs font-mono text-zinc-600 pt-2">
                      Showing 30 of {citations.length} citations
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="emergence" className="space-y-4">
          <Card className="bg-zinc-950 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-sm font-mono tracking-wider text-zinc-300 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500/80" />
                EMERGENCE TRACKER
              </CardTitle>
              <CardDescription className="text-zinc-500 text-xs">
                Cross-run behavioral patterns: symbol → save rate, tone → share rate, archetype → engagement chains
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isPatternsLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
                </div>
              ) : !patterns || patterns.length === 0 ? (
                <div className="text-center py-12 text-zinc-500 text-sm font-mono">
                  No behavioral patterns detected yet. Patterns emerge after multiple sessions with behavioral tracking.
                </div>
              ) : (
                <div className="space-y-6">
                  {emergentPatterns.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <Zap className="w-3.5 h-3.5 text-amber-400" />
                        <span className="text-xs font-mono uppercase tracking-wider text-amber-400/80">
                          Emergent Patterns ({emergentPatterns.length})
                        </span>
                      </div>
                      {emergentPatterns.map((p) => (
                        <PatternCard key={p.id} pattern={p} isEmergent />
                      ))}
                    </div>
                  )}
                  {nonEmergentPatterns.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <Activity className="w-3.5 h-3.5 text-zinc-500" />
                        <span className="text-xs font-mono uppercase tracking-wider text-zinc-500">
                          Developing Patterns ({nonEmergentPatterns.length})
                        </span>
                      </div>
                      {nonEmergentPatterns.map((p) => (
                        <PatternCard key={p.id} pattern={p} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {correlations && correlations.length > 0 && (
            <Card className="bg-zinc-950 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-sm font-mono tracking-wider text-zinc-300 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-amber-500/80" />
                  SYMBOL–BEHAVIOR CORRELATIONS
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow className="border-zinc-800">
                      <TableHead className="text-xs font-mono text-zinc-500">Symbol</TableHead>
                      <TableHead className="text-xs font-mono text-zinc-500">How Users Feel</TableHead>
                      <TableHead className="text-xs font-mono text-zinc-500 text-right">Engagement</TableHead>
                      <TableHead className="text-xs font-mono text-zinc-500 text-right">Conversion</TableHead>
                      <TableHead className="text-xs font-mono text-zinc-500 text-right">Occurrences</TableHead>
                      <TableHead className="text-xs font-mono text-zinc-500 text-right">Research</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {correlations.map((c, i) => (
                      <TableRow key={i} className="border-zinc-800/50" data-testid={`correlation-row-${i}`}>
                        <TableCell className="text-xs font-mono font-bold text-amber-400/90">{c.symbol}</TableCell>
                        <TableCell className="text-xs text-zinc-400" title={c.dominantPsychState}>{friendlyPsychState(c.dominantPsychState)}</TableCell>
                        <TableCell className="text-right">
                          <span className="text-xs font-mono font-bold" style={{ color: scoreColor(c.avgEngagement) }} title={`${c.avgEngagement}/10`}>
                            {scoreTier(c.avgEngagement)}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <span className="text-xs font-mono text-zinc-400" title={`${c.avgConversion}/10`}>{scoreTier(c.avgConversion)}</span>
                        </TableCell>
                        <TableCell className="text-right text-xs font-mono text-zinc-500">{c.totalOccurrences}</TableCell>
                        <TableCell className="text-right">
                          {c.researchSupported ? (
                            <Badge className="text-xs bg-green-900/30 text-green-400 border-green-800/40">Supported</Badge>
                          ) : (
                            <span className="text-xs text-zinc-600">-</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="feedback-loop" className="space-y-4">
          <Card className="bg-zinc-950 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-sm font-mono tracking-wider text-zinc-300 flex items-center gap-2">
                <CircleDot className="w-4 h-4 text-amber-500/80" />
                FEEDBACK LOOP STATUS
              </CardTitle>
              <CardDescription className="text-zinc-500 text-xs">
                Lifecycle state of the behavioral feedback loop per session. Tracks Phase XV completion, behavioral data collection, research integration, and scoring.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoopStatusLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
                </div>
              ) : !feedbackLoopStatuses || feedbackLoopStatuses.length === 0 ? (
                <div className="text-center py-12 text-zinc-500 text-sm font-mono">
                  No sessions have entered the feedback loop yet.
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-[80px_100px_80px_80px_80px_80px_1fr] gap-2 text-xs font-mono uppercase tracking-wider text-zinc-500 pb-2 border-b border-zinc-800">
                    <div>Session</div>
                    <div>Stage</div>
                    <div className="text-center">Phase 15</div>
                    <div className="text-center">XV-B</div>
                    <div className="text-center">Events</div>
                    <div className="text-center">Citations</div>
                    <div>Updated</div>
                  </div>
                  {feedbackLoopStatuses.map((ls) => {
                    const stageColors: Record<string, string> = {
                      awaiting_phase15: "bg-zinc-700 text-zinc-300",
                      awaiting_behavior: "bg-blue-900/60 text-blue-300",
                      awaiting_research: "bg-purple-900/60 text-purple-300",
                      scoring: "bg-amber-900/60 text-amber-300",
                      complete: "bg-green-900/60 text-green-300",
                      recomputing: "bg-cyan-900/60 text-[rgba(207,164,92,0.95)]",
                    };
                    const stageLabels: Record<string, string> = {
                      awaiting_phase15: "Pre-loop",
                      awaiting_behavior: "Collecting",
                      awaiting_research: "Researching",
                      scoring: "Scoring",
                      complete: "Complete",
                      recomputing: "Recompute",
                    };
                    return (
                      <div key={ls.sessionId} className="grid grid-cols-[80px_100px_80px_80px_80px_80px_1fr] gap-2 items-center py-1.5 border-b border-zinc-800/50" data-testid={`loop-status-${ls.sessionId}`}>
                        <div className="text-xs font-mono font-bold text-amber-400/90">#{ls.sessionId}</div>
                        <div>
                          <Badge variant="outline" className={`text-xs font-mono ${stageColors[ls.loopStage] || "bg-zinc-800 text-zinc-400"}`}>
                            {stageLabels[ls.loopStage] || ls.loopStage}
                          </Badge>
                        </div>
                        <div className="text-center">
                          {ls.phase15Completed ? <span className="text-green-400 text-xs">✓</span> : <span className="text-zinc-600 text-xs">-</span>}
                        </div>
                        <div className="text-center">
                          {ls.phase15bRecomputed ? <span className="text-[rgba(207,164,92,0.85)] text-xs">↻</span> : ls.phase15bExecuted ? <span className="text-green-400 text-xs">✓</span> : <span className="text-zinc-600 text-xs">-</span>}
                        </div>
                        <div className="text-center text-xs font-mono text-zinc-300">{ls.behavioralEventCount}</div>
                        <div className="text-center text-xs font-mono text-zinc-300">{ls.researchCitationCount}</div>
                        <div className="text-xs font-mono text-zinc-500">
                          {ls.lastUpdated ? new Date(ls.lastUpdated).toLocaleString() : "-"}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Card className="bg-zinc-950/50 border-zinc-800/50">
        <CardContent className="py-4">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-amber-900/20 border border-amber-800/30 flex items-center justify-center shrink-0 mt-0.5">
              <Radar className="w-4 h-4 text-amber-500/70" />
            </div>
            <div className="space-y-1 text-xs text-zinc-500 leading-relaxed">
              <div className="text-zinc-400 font-medium text-xs">Confidence-Weighted Scoring Model</div>
              <div>
                Research carries more weight with low behavioral data (70–85% research at &lt;5 events).
                As behavioral data accumulates (50+ events, saves, shares), observed behavior earns up to 85% weight.
                Research always retains at least 15% influence as a reliability baseline.
              </div>
              <div className="text-zinc-600 mt-1">
                Weights: Symbolic Strength 25% · Emotional Alignment 25% · Identity Resonance 20% · Behavioral Confirmation 30%
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function SummaryCard({ icon: Icon, label, value, loading, highlight }: {
  icon: typeof Activity;
  label: string;
  value: string | number;
  loading?: boolean;
  highlight?: boolean;
}) {
  return (
    <Card className="bg-zinc-950 border-zinc-800" data-testid={`summary-${label.toLowerCase().replace(/\s/g, "-")}`}>
      <CardContent className="pt-5 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg flex items-center justify-center"
            style={{ background: "rgba(207,164,92,0.1)", border: "1px solid rgba(207,164,92,0.2)" }}>
            <Icon className="w-4 h-4" style={{ color: "rgba(207,164,92,0.7)" }} />
          </div>
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-zinc-500">{label}</div>
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin text-zinc-600 mt-1" />
            ) : (
              <div className={`text-lg font-mono font-black ${highlight ? "text-amber-400" : "text-zinc-200"}`}>
                {value}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function MiniBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs font-mono text-zinc-600 w-6">{label}</span>
      <div className="w-12 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${(value / 10) * 100}%`, background: scoreColor(value) }} />
      </div>
      <span className="text-xs font-mono text-zinc-500">{value}</span>
    </div>
  );
}

function safeString(val: unknown): string {
  if (val == null) return "";
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  try { return JSON.stringify(val); } catch { return String(val); }
}

function PatternCard({ pattern, isEmergent }: { pattern: BehavioralPattern; isEmergent?: boolean }) {
  const stack = Array.isArray(pattern.symbolStack) ? pattern.symbolStack : [];
  const symbolLabel = stack.slice(0, 3).map(s => safeString(s)).join(" + ");
  const signals = pattern.behavioralSignals;
  const rawStates = Array.isArray(signals?.dominantStates) ? signals.dominantStates : [];
  const dominantStates = rawStates.map((s: unknown) => safeString(s));
  const toneCode = typeof pattern.toneCode === "string" ? pattern.toneCode : null;
  const archetypePrediction = typeof pattern.archetypePrediction === "string" ? pattern.archetypePrediction : null;
  const notes = typeof pattern.notes === "string" ? pattern.notes : null;
  const citationIds = Array.isArray(pattern.researchCitationIds) ? pattern.researchCitationIds : [];
  return (
    <div
      className={`p-3 rounded-lg border transition-all ${
        isEmergent
          ? "bg-amber-950/10 border-amber-800/30"
          : "bg-zinc-900/30 border-zinc-800/30"
      }`}
      data-testid={`pattern-${pattern.id}`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono font-bold text-amber-400/90">{symbolLabel}</span>
          {toneCode && (
            <>
              <span className="text-zinc-600">·</span>
              <span className="text-xs text-zinc-500" title={toneCode}>{friendlyTone(toneCode)}</span>
            </>
          )}
          {archetypePrediction && (
            <>
              <span className="text-zinc-600">·</span>
              <span className="text-xs text-zinc-500" title={archetypePrediction}>{friendlyArchetype(archetypePrediction)}</span>
            </>
          )}
          <span className="text-zinc-600">→</span>
          <span className="text-xs text-zinc-400" title={`${pattern.engagementScore}/10`}>{scoreTier(pattern.engagementScore)} engagement</span>
          {isEmergent && (
            <Badge className="text-xs bg-amber-900/30 text-amber-400 border-amber-800/40">EMERGENT</Badge>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs font-mono text-zinc-500">
          <span>{pattern.occurrenceCount}x seen</span>
          <span>{pattern.confidence}% conf</span>
        </div>
      </div>
      <div className="mt-1.5 flex items-center gap-2 flex-wrap">
        {dominantStates.slice(0, 3).map((state, i) => (
          <Badge key={i} variant="outline" className="text-xs border-zinc-700 text-zinc-500">
            {state.replace(/_/g, " ")}
          </Badge>
        ))}
        {citationIds.length > 0 && (
          <span className="text-xs text-zinc-600 flex items-center gap-1">
            <BookOpen className="w-3 h-3" />
            {citationIds.length} citations
          </span>
        )}
      </div>
      {notes && (
        <div className="mt-1.5 text-xs text-zinc-600 italic">{notes}</div>
      )}
    </div>
  );
}

function scoreColor(value: number): string {
  if (value >= 8) return "#4ade80";
  if (value >= 6) return "#00e5ff";
  if (value >= 4) return "#f59e0b";
  return "#ef4444";
}

interface HeatmapRow {
  symbol: string;
  hovers: number;
  clicks: number;
  saves: number;
  shares: number;
  hesitations: number;
  maxVal: number;
}

function buildHeatmap(scores: ResonanceScore[], correlations: SymbolCorrelation[]): HeatmapRow[] {
  const symbolMap = new Map<string, HeatmapRow>();

  for (const c of correlations) {
    if (!symbolMap.has(c.symbol)) {
      symbolMap.set(c.symbol, { symbol: c.symbol, hovers: 0, clicks: 0, saves: 0, shares: 0, hesitations: 0, maxVal: 0 });
    }
    const row = symbolMap.get(c.symbol)!;
    row.hovers += c.avgEngagement;
    row.clicks += Math.round(c.avgConversion * 0.5);
    row.saves += c.researchSupported ? c.totalOccurrences : 0;
    row.shares += Math.round(c.avgConversion * 0.3);
    row.hesitations += c.totalOccurrences;
  }

  const rows = Array.from(symbolMap.values());
  for (const row of rows) {
    row.maxVal = Math.max(row.hovers, row.clicks, row.saves, row.shares, row.hesitations, 1);
  }
  return rows.sort((a, b) => {
    const totalA = a.hovers + a.clicks + a.saves + a.shares + a.hesitations;
    const totalB = b.hovers + b.clicks + b.saves + b.shares + b.hesitations;
    return totalB - totalA;
  }).slice(0, 20);
}

function buildSourceBreakdown(citations: ResearchCitation[]): Record<string, number> {
  const breakdown: Record<string, number> = {};
  for (const c of citations) {
    breakdown[c.sourceApi] = (breakdown[c.sourceApi] || 0) + 1;
  }
  return breakdown;
}