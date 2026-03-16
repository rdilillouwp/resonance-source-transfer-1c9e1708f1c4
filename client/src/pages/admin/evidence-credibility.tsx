import { useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { adminFetch, apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Shield, AlertTriangle, CheckCircle2, XCircle, ChevronDown, ChevronRight, Eye, Ban, Flag, Trash2, FileSearch } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

interface EvidenceObject {
  id: number;
  sessionId: number | null;
  runId: string;
  sourceType: string;
  evidenceType: string;
  rawContent: string;
  normalizedContent: string | null;
  sourceMetadata: Record<string, unknown> | null;
  transformationHistory: unknown;
  isQuarantined: boolean;
  quarantineReason: string | null;
  isFlaggedAdversarial: boolean;
  adminOverride: unknown;
  createdAt: string;
  updatedAt: string;
}

interface ClaimWithScores {
  id: number;
  evidenceId: number;
  claimText: string;
  claimType: string;
  sourceAttribution: string | null;
  provenanceChain: unknown;
  isMemoryEligible: boolean;
  memoryIneligibleReason: string | null;
  credibilityScore: {
    traceability: number;
    verification: number;
    methodologicalQuality: number;
    sampleAdequacy: number;
    domainRelevance: number;
    temporalRelevance: number;
    independence: number;
    internalConsistency: number;
    crossEvidenceConsistency: number;
    falsifiability: number;
    constructPrecision: number;
    manipulationRisk: number;
    baseCredibilityScore: number;
  } | null;
  reasoningWeight: {
    directness: number;
    effectMagnitude: number;
    specificity: number;
    claimTypeWeight: number;
    replicationSupport: number;
    strengthScore: number;
    reasoningWeight: number;
    eliminationEligible: boolean;
    eliminationCondition: string | null;
    memoryEligible: boolean;
    memoryIneligibleReason: string | null;
  } | null;
}

interface MemoryPattern {
  id: number;
  claimId: number;
  patternSignature: string;
  credibilityScore: number;
  strengthScore: number;
  reasoningWeight: number;
  independentSourceCount: number;
  hasUnresolvedContradictions: boolean;
  memoryStatus: string;
  storedBy: string;
  createdAt: string;
  updatedAt: string;
}

interface EvidenceDetail {
  evidence: EvidenceObject;
  claims: ClaimWithScores[];
}

const SOURCE_TYPE_COLORS: Record<string, string> = {
  DirectTelemetry: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
  PeerReviewedResearch: "text-blue-400 border-blue-500/30 bg-blue-500/10",
  ExpertAssessment: "text-cyan-400 border-cyan-500/30 bg-cyan-500/10",
  InstitutionalReport: "text-indigo-400 border-indigo-500/30 bg-indigo-500/10",
  SystemGenerated: "text-zinc-400 border-zinc-500/30 bg-zinc-500/10",
  CrossRunPattern: "text-purple-400 border-purple-500/30 bg-purple-500/10",
  AdminInput: "text-amber-400 border-amber-500/30 bg-amber-500/10",
  CrowdsourcedData: "text-orange-400 border-orange-500/30 bg-orange-500/10",
  AnecdotalReport: "text-yellow-400 border-yellow-500/30 bg-yellow-500/10",
  PromptProvidedClaim: "text-red-400 border-red-500/30 bg-red-500/10",
};

const CREDIBILITY_DIMENSIONS = [
  { key: "traceability", label: "Traceability" },
  { key: "verification", label: "Verification" },
  { key: "methodologicalQuality", label: "Methodological Quality" },
  { key: "sampleAdequacy", label: "Sample Adequacy" },
  { key: "domainRelevance", label: "Domain Relevance" },
  { key: "temporalRelevance", label: "Temporal Relevance" },
  { key: "independence", label: "Independence" },
  { key: "internalConsistency", label: "Internal Consistency" },
  { key: "crossEvidenceConsistency", label: "Cross-Evidence Consistency" },
  { key: "falsifiability", label: "Falsifiability" },
  { key: "constructPrecision", label: "Construct Precision" },
  { key: "manipulationRisk", label: "Manipulation Risk" },
];

function scoreColor(score: number): string {
  if (score >= 0.85) return "text-emerald-400";
  if (score >= 0.70) return "text-blue-400";
  if (score >= 0.50) return "text-amber-400";
  return "text-red-400";
}

function scoreBg(score: number): string {
  if (score >= 0.85) return "bg-emerald-500";
  if (score >= 0.70) return "bg-blue-500";
  if (score >= 0.50) return "bg-amber-500";
  return "bg-red-500";
}

function DimensionBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-2" data-testid={`dimension-${label}`}>
      <span className="text-xs text-zinc-400 w-40 truncate">{label}</span>
      <div className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${scoreBg(value)}`} style={{ width: `${value * 100}%` }} />
      </div>
      <span className={`text-xs font-mono w-12 text-right ${scoreColor(value)}`}>{(value * 100).toFixed(0)}%</span>
    </div>
  );
}

function ClaimCard({ claim }: { claim: ClaimWithScores }) {
  const [expanded, setExpanded] = useState(false);
  const [showOverrideDialog, setShowOverrideDialog] = useState(false);
  const [overrideScore, setOverrideScore] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const { toast } = useToast();
  const cs = claim.credibilityScore;
  const rw = claim.reasoningWeight;

  const overrideMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/admin/evidence/claims/${claim.id}/override`, {
        score: parseFloat(overrideScore),
        reason: overrideReason,
        adminUser: "admin",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/evidence"] });
      toast({ title: "Credibility score overridden" });
      setShowOverrideDialog(false);
      setOverrideScore("");
      setOverrideReason("");
    },
  });

  return (
    <>
      <div className="border border-zinc-700/50 rounded-lg p-3 bg-zinc-900/30" data-testid={`claim-card-${claim.id}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <Badge variant="outline" className="text-xs">{claim.claimType}</Badge>
              {rw?.eliminationEligible && (
                <Badge variant="outline" className="text-xs text-emerald-400 border-emerald-500/30 bg-emerald-500/10">
                  Elimination Eligible {rw.eliminationCondition ? `(${rw.eliminationCondition})` : ""}
                </Badge>
              )}
              {claim.isMemoryEligible ? (
                <Badge variant="outline" className="text-xs text-blue-400 border-blue-500/30 bg-blue-500/10">Memory Eligible</Badge>
              ) : (
                <Badge variant="outline" className="text-xs text-red-400 border-red-500/30 bg-red-500/10">Memory Ineligible</Badge>
              )}
            </div>
            <p className="text-sm text-zinc-300 line-clamp-2">{claim.claimText}</p>
            {claim.sourceAttribution && (
              <p className="text-xs text-zinc-500 mt-1">{claim.sourceAttribution}</p>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {cs && (
              <div className="text-center">
                <div className={`text-lg font-mono font-bold ${scoreColor(cs.baseCredibilityScore)}`}>
                  {(cs.baseCredibilityScore * 100).toFixed(0)}%
                </div>
                <div className="text-[10px] text-zinc-500">CREDIBILITY</div>
              </div>
            )}
            {rw && (
              <>
                <div className="text-center">
                  <div className={`text-lg font-mono font-bold ${scoreColor(rw.strengthScore)}`}>
                    {(rw.strengthScore * 100).toFixed(0)}%
                  </div>
                  <div className="text-[10px] text-zinc-500">STRENGTH</div>
                </div>
                <div className="text-center">
                  <div className={`text-lg font-mono font-bold ${scoreColor(rw.reasoningWeight)}`}>
                    {(rw.reasoningWeight * 100).toFixed(0)}%
                  </div>
                  <div className="text-[10px] text-zinc-500">WEIGHT</div>
                </div>
              </>
            )}
            {cs && (
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-amber-400 hover:text-amber-300"
                onClick={() => setShowOverrideDialog(true)}
                data-testid={`override-btn-${claim.id}`}
              >
                Override
              </Button>
            )}
            <button onClick={() => setExpanded(!expanded)} className="text-zinc-500 hover:text-zinc-300" data-testid={`expand-claim-${claim.id}`}>
              {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {expanded && cs && (
          <div className="mt-3 pt-3 border-t border-zinc-700/50 space-y-1.5">
            <h4 className="text-xs font-semibold text-zinc-400 mb-2">12 Credibility Dimensions</h4>
            {CREDIBILITY_DIMENSIONS.map(dim => (
              <DimensionBar
                key={dim.key}
                label={dim.label}
                value={(cs as Record<string, number>)[dim.key] ?? 0}
              />
            ))}
            {rw && (
              <>
                <h4 className="text-xs font-semibold text-zinc-400 mt-3 mb-2">Strength Factors</h4>
                <DimensionBar label="Directness" value={rw.directness} />
                <DimensionBar label="Effect Magnitude" value={rw.effectMagnitude} />
                <DimensionBar label="Specificity" value={rw.specificity} />
                <DimensionBar label="Claim Type Weight" value={rw.claimTypeWeight} />
                <DimensionBar label="Replication Support" value={rw.replicationSupport} />
              </>
            )}
            {claim.memoryIneligibleReason && (
              <div className="mt-2 text-xs text-red-400 bg-red-500/5 p-2 rounded">
                Memory Ineligible: {claim.memoryIneligibleReason}
              </div>
            )}
            {claim.provenanceChain != null && (
              <div className="mt-2">
                <h4 className="text-xs font-semibold text-zinc-400 mb-1">Provenance Chain</h4>
                <pre className="text-[10px] text-zinc-500 bg-zinc-900/50 p-2 rounded overflow-auto max-h-32">
                  {JSON.stringify(claim.provenanceChain, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>

      <Dialog open={showOverrideDialog} onOpenChange={setShowOverrideDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-700">
          <DialogHeader>
            <DialogTitle>Override Credibility Score — Claim #{claim.id}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="text-xs text-zinc-400">New Score (0.0 – 1.0)</label>
              <Input
                type="number"
                step="0.01"
                min="0"
                max="1"
                placeholder="e.g. 0.75"
                value={overrideScore}
                onChange={e => setOverrideScore(e.target.value)}
                className="bg-zinc-800 border-zinc-700"
                data-testid="override-score-input"
              />
            </div>
            <div>
              <label className="text-xs text-zinc-400">Reason</label>
              <Input
                placeholder="Override reason..."
                value={overrideReason}
                onChange={e => setOverrideReason(e.target.value)}
                className="bg-zinc-800 border-zinc-700"
                data-testid="override-reason-input"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowOverrideDialog(false)} data-testid="override-cancel-btn">Cancel</Button>
            <Button
              onClick={() => overrideMutation.mutate()}
              disabled={!overrideScore || !overrideReason || overrideMutation.isPending}
              data-testid="override-confirm-btn"
            >
              Override Score
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function EvidenceRow({ evidence }: { evidence: EvidenceObject }) {
  const [expanded, setExpanded] = useState(false);
  const { toast } = useToast();

  const { data: detail, isLoading: detailLoading } = useQuery<EvidenceDetail>({
    queryKey: ["/api/admin/evidence", evidence.id],
    enabled: expanded,
  });

  const quarantineMutation = useMutation({
    mutationFn: async (reason: string) => {
      await apiRequest("POST", `/api/admin/evidence/${evidence.id}/quarantine`, { reason });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/evidence"] });
      toast({ title: "Evidence quarantined" });
    },
  });

  const flagMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/admin/evidence/${evidence.id}/flag-adversarial`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/evidence"] });
      toast({ title: "Evidence flagged as adversarial" });
    },
  });

  const [showQuarantineDialog, setShowQuarantineDialog] = useState(false);
  const [quarantineReason, setQuarantineReason] = useState("");

  const sourceTypeClass = SOURCE_TYPE_COLORS[evidence.sourceType] || "text-zinc-400 border-zinc-500/30 bg-zinc-500/10";

  return (
    <>
      <Card className="bg-zinc-900/50 border-zinc-700/50" data-testid={`evidence-row-${evidence.id}`}>
        <CardContent className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <Badge variant="outline" className={`text-xs ${sourceTypeClass}`}>{evidence.sourceType}</Badge>
                <Badge variant="outline" className="text-xs">{evidence.evidenceType}</Badge>
                <span className="text-xs text-zinc-500">Run: {evidence.runId}</span>
                {evidence.sessionId && <span className="text-xs text-zinc-500">Session #{evidence.sessionId}</span>}
                {evidence.isQuarantined && (
                  <Badge variant="outline" className="text-xs text-red-400 border-red-500/30 bg-red-500/10">
                    <Ban className="w-3 h-3 mr-1" /> Quarantined
                  </Badge>
                )}
                {evidence.isFlaggedAdversarial && (
                  <Badge variant="outline" className="text-xs text-orange-400 border-orange-500/30 bg-orange-500/10">
                    <AlertTriangle className="w-3 h-3 mr-1" /> Adversarial
                  </Badge>
                )}
              </div>
              <p className="text-sm text-zinc-300 line-clamp-2">{evidence.rawContent}</p>
              <div className="text-xs text-zinc-500 mt-1">{new Date(evidence.createdAt).toLocaleString()}</div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {!evidence.isQuarantined && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs text-red-400 hover:text-red-300"
                  onClick={() => setShowQuarantineDialog(true)}
                  data-testid={`quarantine-btn-${evidence.id}`}
                >
                  <Ban className="w-3 h-3 mr-1" /> Quarantine
                </Button>
              )}
              {!evidence.isFlaggedAdversarial && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs text-orange-400 hover:text-orange-300"
                  onClick={() => flagMutation.mutate()}
                  disabled={flagMutation.isPending}
                  data-testid={`flag-btn-${evidence.id}`}
                >
                  <Flag className="w-3 h-3 mr-1" /> Flag
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setExpanded(!expanded)}
                data-testid={`expand-evidence-${evidence.id}`}
              >
                {expanded ? <ChevronDown className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </Button>
            </div>
          </div>

          {expanded && (
            <div className="mt-3 pt-3 border-t border-zinc-700/50">
              {detailLoading ? (
                <div className="flex items-center justify-center py-4">
                  <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
                </div>
              ) : detail ? (
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold text-zinc-400">
                    Claims ({detail.claims.length})
                  </h4>
                  {detail.claims.map(claim => (
                    <ClaimCard key={claim.id} claim={claim} />
                  ))}
                  {evidence.transformationHistory != null && (
                    <div>
                      <h4 className="text-xs font-semibold text-zinc-400 mb-1">Transformation History</h4>
                      <pre className="text-[10px] text-zinc-500 bg-zinc-900/50 p-2 rounded overflow-auto max-h-24">
                        {JSON.stringify(evidence.transformationHistory, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">No detail available</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={showQuarantineDialog} onOpenChange={setShowQuarantineDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-700">
          <DialogHeader>
            <DialogTitle>Quarantine Evidence #{evidence.id}</DialogTitle>
          </DialogHeader>
          <Input
            placeholder="Quarantine reason..."
            value={quarantineReason}
            onChange={e => setQuarantineReason(e.target.value)}
            className="bg-zinc-800 border-zinc-700"
            data-testid="quarantine-reason-input"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowQuarantineDialog(false)} data-testid="quarantine-cancel-btn">Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => {
                quarantineMutation.mutate(quarantineReason);
                setShowQuarantineDialog(false);
                setQuarantineReason("");
              }}
              disabled={!quarantineReason}
              data-testid="quarantine-confirm-btn"
            >
              Quarantine
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function MemoryPatternRow({ pattern }: { pattern: MemoryPattern }) {
  const { toast } = useToast();
  const [showRemoveDialog, setShowRemoveDialog] = useState(false);
  const [removeReason, setRemoveReason] = useState("");

  const removeMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/admin/ecpe-memory/${pattern.id}/remove`, { reason: removeReason });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ecpe-memory"] });
      toast({ title: "Pattern removed" });
      setShowRemoveDialog(false);
      setRemoveReason("");
    },
  });

  return (
    <>
      <Card className="bg-zinc-900/50 border-zinc-700/50" data-testid={`memory-pattern-${pattern.id}`}>
        <CardContent className="p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <Badge variant="outline" className={`text-xs ${pattern.memoryStatus === "STORED" ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10" : "text-red-400 border-red-500/30 bg-red-500/10"}`}>
                  {pattern.memoryStatus}
                </Badge>
                <span className="text-xs text-zinc-500">Claim #{pattern.claimId}</span>
                <span className="text-xs text-zinc-500">Signature: {pattern.patternSignature}</span>
              </div>
              <div className="flex items-center gap-4 text-xs text-zinc-400">
                <span>Credibility: <span className={scoreColor(pattern.credibilityScore)}>{(pattern.credibilityScore * 100).toFixed(0)}%</span></span>
                <span>Strength: <span className={scoreColor(pattern.strengthScore)}>{(pattern.strengthScore * 100).toFixed(0)}%</span></span>
                <span>Weight: <span className={scoreColor(pattern.reasoningWeight)}>{(pattern.reasoningWeight * 100).toFixed(0)}%</span></span>
                <span>Sources: {pattern.independentSourceCount}</span>
              </div>
            </div>
            {pattern.memoryStatus === "STORED" && (
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-red-400 hover:text-red-300"
                onClick={() => setShowRemoveDialog(true)}
                data-testid={`remove-memory-btn-${pattern.id}`}
              >
                <Trash2 className="w-3 h-3 mr-1" /> Remove
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Dialog open={showRemoveDialog} onOpenChange={setShowRemoveDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-700">
          <DialogHeader>
            <DialogTitle>Remove Corrupted Pattern #{pattern.id}</DialogTitle>
          </DialogHeader>
          <Input
            placeholder="Removal reason..."
            value={removeReason}
            onChange={e => setRemoveReason(e.target.value)}
            className="bg-zinc-800 border-zinc-700"
            data-testid="remove-reason-input"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowRemoveDialog(false)} data-testid="remove-cancel-btn">Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => removeMutation.mutate()}
              disabled={!removeReason || removeMutation.isPending}
              data-testid="remove-confirm-btn"
            >
              Remove Pattern
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

interface ContradictionNode {
  id: number;
  sourceType: string;
  credibility: number;
  claimCount: number;
}

interface ContradictionEdge {
  from: number;
  to: number;
  type: "supports" | "contradicts";
  scoreDelta: number;
}

interface ContradictionData {
  nodes: ContradictionNode[];
  edges: ContradictionEdge[];
}

function ContradictionGraph() {
  const { data, isLoading } = useQuery<ContradictionData>({
    queryKey: ["/api/admin/ecpe-contradictions"],
  });

  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />;
  if (!data || (data.nodes.length === 0 && data.edges.length === 0)) return null;

  const contradictions = data.edges.filter(e => e.type === "contradicts");
  const supports = data.edges.filter(e => e.type === "supports");

  return (
    <div className="space-y-3" data-testid="contradiction-graph">
      <h3 className="text-sm font-semibold text-zinc-400">Contradiction & Support Graph</h3>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <Card className="bg-zinc-900/50 border-zinc-700/50">
          <CardContent className="p-3 text-center">
            <div className="text-xl font-mono font-bold text-red-400" data-testid="contradiction-count">{contradictions.length}</div>
            <div className="text-xs text-zinc-500">Contradictions</div>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-700/50">
          <CardContent className="p-3 text-center">
            <div className="text-xl font-mono font-bold text-emerald-400" data-testid="support-count">{supports.length}</div>
            <div className="text-xs text-zinc-500">Supports</div>
          </CardContent>
        </Card>
      </div>

      {data.nodes.length > 0 && (
        <div className="relative border border-zinc-700/50 rounded-lg p-4 bg-zinc-900/20 overflow-auto" style={{ minHeight: 200 }}>
          <div className="flex flex-wrap gap-4 justify-center items-center">
            {data.nodes.map(node => (
              <div
                key={node.id}
                className={`relative p-3 rounded-lg border text-center min-w-[100px] ${
                  node.credibility >= 0.70
                    ? "border-emerald-500/40 bg-emerald-500/5"
                    : node.credibility >= 0.50
                    ? "border-amber-500/40 bg-amber-500/5"
                    : "border-red-500/40 bg-red-500/5"
                }`}
                data-testid={`graph-node-${node.id}`}
              >
                <div className="text-[10px] text-zinc-500">E#{node.id}</div>
                <div className={`text-sm font-mono font-bold ${scoreColor(node.credibility)}`}>
                  {(node.credibility * 100).toFixed(0)}%
                </div>
                <Badge variant="outline" className={`text-[9px] mt-1 ${SOURCE_TYPE_COLORS[node.sourceType] ?? "text-zinc-400"}`}>
                  {node.sourceType}
                </Badge>
                <div className="text-[9px] text-zinc-500 mt-0.5">{node.claimCount} claims</div>
              </div>
            ))}
          </div>

          {contradictions.length > 0 && (
            <div className="mt-3 space-y-1">
              {contradictions.map((edge, i) => (
                <div key={`c-${i}`} className="flex items-center gap-2 text-xs text-red-400" data-testid={`contradiction-edge-${i}`}>
                  <XCircle className="w-3 h-3" />
                  <span>E#{edge.from} ↔ E#{edge.to} — contradiction (Δ{(edge.scoreDelta * 100).toFixed(0)}%)</span>
                </div>
              ))}
            </div>
          )}

          {supports.length > 0 && (
            <div className="mt-2 space-y-1">
              {supports.map((edge, i) => (
                <div key={`s-${i}`} className="flex items-center gap-2 text-xs text-emerald-400" data-testid={`support-edge-${i}`}>
                  <CheckCircle2 className="w-3 h-3" />
                  <span>E#{edge.from} ↔ E#{edge.to} — supporting (Δ{(edge.scoreDelta * 100).toFixed(0)}%)</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EvidenceIntakeSection({ evidenceList }: { evidenceList: EvidenceObject[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2">
        <span className="text-[10px] font-mono text-white/45 uppercase tracking-widest flex items-center gap-2">
          <FileSearch className="w-3.5 h-3.5" /> Evidence Intake Log — All evidence objects submitted to the system ({evidenceList.length} items)
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-white/35" /> : <ChevronRight className="w-4 h-4 text-white/35" />}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-3">
          {evidenceList.map(evidence => (
            <EvidenceRow key={evidence.id} evidence={evidence} />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function MemoryPatternsSection({ memoryPatterns }: { memoryPatterns: MemoryPattern[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2">
        <span className="text-[10px] font-mono text-white/45 uppercase tracking-widest flex items-center gap-2">
          <Shield className="w-3.5 h-3.5" /> Pattern Memory — Evidence patterns stored for long-term learning ({memoryPatterns.length} patterns)
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-white/35" /> : <ChevronRight className="w-4 h-4 text-white/35" />}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-3">
          {memoryPatterns.map((pattern) => (
            <MemoryPatternRow key={pattern.id} pattern={pattern} />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export default function EvidenceCredibility() {
  const { data: evidenceList, isLoading } = useQuery<EvidenceObject[]>({
    queryKey: ["/api/admin/evidence"],
  });

  const { data: memoryPatterns } = useQuery<MemoryPattern[]>({
    queryKey: ["/api/admin/ecpe-memory"],
  });

  const totalEvidence = evidenceList?.length ?? 0;
  const quarantinedCount = evidenceList?.filter(e => e.isQuarantined).length ?? 0;
  const adversarialCount = evidenceList?.filter(e => e.isFlaggedAdversarial).length ?? 0;
  const memoryCount = memoryPatterns?.filter((m) => m.memoryStatus === "STORED").length ?? 0;

  return (
    <div className="space-y-8" data-testid="evidence-credibility-page">
      <WolfPageHeader
        title="Evidence Quality"
        subtitle="Score and verify evidence used in runs — check credibility, track where information came from, and decide what gets stored in memory"
        icon={Shield}
      />
      <SectionHelper text="Scores each piece of evidence for credibility, tracks its source, and determines whether it qualifies for long-term memory." />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="bg-zinc-900/50 border-zinc-700/50" data-testid="stat-total-evidence">
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-mono font-bold text-zinc-200">{totalEvidence}</div>
            <div className="text-xs text-zinc-500 mt-1">Total Evidence</div>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-700/50" data-testid="stat-quarantined">
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-mono font-bold text-red-400">{quarantinedCount}</div>
            <div className="text-xs text-zinc-500 mt-1">Quarantined</div>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-700/50" data-testid="stat-adversarial">
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-mono font-bold text-orange-400">{adversarialCount}</div>
            <div className="text-xs text-zinc-500 mt-1">Adversarial Flagged</div>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-700/50" data-testid="stat-memory-stored">
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-mono font-bold text-blue-400">{memoryCount}</div>
            <div className="text-xs text-zinc-500 mt-1">Memory Patterns</div>
          </CardContent>
        </Card>
      </div>

      <ContradictionGraph />

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-zinc-500" />
        </div>
      ) : !evidenceList || evidenceList.length === 0 ? (
        <Card className="bg-zinc-900/50 border-zinc-700/50">
          <CardContent className="p-8 text-center">
            <FileSearch className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
            <p className="text-zinc-400">No evidence objects found</p>
            <p className="text-xs text-zinc-500 mt-1">Evidence is created automatically during protocol runs or via the intake API</p>
          </CardContent>
        </Card>
      ) : (
        <EvidenceIntakeSection evidenceList={evidenceList} />
      )}

      {memoryPatterns && memoryPatterns.length > 0 && (
        <MemoryPatternsSection memoryPatterns={memoryPatterns} />
      )}
    </div>
  );
}
