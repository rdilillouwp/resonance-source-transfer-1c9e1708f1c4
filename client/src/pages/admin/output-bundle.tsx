import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams } from "wouter";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, ArrowLeft, Package, FileText, Layers, Type, Hash, Shield, Scale, CheckCircle2, Lock, Activity, RefreshCw, AlertTriangle, ShieldAlert, Eye, Ban, Clock, ArrowRight } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { OutputBundle } from "@shared/canonical-types";

interface HardlockReport {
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

function isHardlockReport(data: any): data is HardlockReport {
  return data && data.hardlockReport === true;
}

function BundleCard({ title, icon: Icon, children, isEmpty }: { title: string; icon: React.ElementType; children: React.ReactNode; isEmpty?: boolean }) {
  return (
    <Card className="glass-panel border-white/5">
      <CardHeader className="pb-3">
        <CardTitle className="text-xs font-mono text-white/65 tracking-widest flex items-center gap-2">
          <Icon className="w-3.5 h-3.5" />
          {title}
          {isEmpty && <span className="ml-auto text-xs font-mono text-white/50 normal-case tracking-normal">no phase output</span>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {isEmpty ? (
          <p className="text-xs font-mono text-white/50 italic">No output was captured for this phase in the source session.</p>
        ) : children}
      </CardContent>
    </Card>
  );
}

function Field({ label, value }: { label: string; value: string | number | boolean | null | undefined }) {
  const display = value === null || value === undefined || value === "" ? (
    <span className="text-white/55 italic">—</span>
  ) : (
    <span className="text-white/75">{String(value)}</span>
  );
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs font-mono text-white/55 uppercase tracking-widest">{label}</span>
      <p className="text-xs font-mono leading-relaxed">{display}</p>
    </div>
  );
}

function ListField({ label, items }: { label: string; items: string[] | undefined }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-mono text-white/55 uppercase tracking-widest">{label}</span>
      {!items?.length ? (
        <span className="text-xs font-mono text-white/55 italic">—</span>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((item, i) => (
            <Badge key={i} variant="outline" className="text-xs font-mono border-white/10 text-white/65" data-testid={`badge-${label.toLowerCase().replace(/\s+/g, "-")}-${i}`}>
              {item}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}

function isEmptyStr(v: string | undefined | null) {
  return !v || v.trim() === "";
}

function HardlockReportView({ report }: { report: HardlockReport }) {
  const isTerminal = report.status === "terminal";

  return (
    <div className="space-y-4 max-w-3xl" data-testid="view-hardlock-report">
      <Card className="glass-panel border-red-500/20">
        <CardHeader className="pb-3">
          <CardTitle className="text-xs font-mono text-red-400/80 tracking-widest flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5" />
            HARDLOCK FORENSIC REPORT
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-col gap-1" data-testid="field-why-locked">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <AlertTriangle className="w-3 h-3 text-red-400/60" /> Why it locked
            </span>
            <p className="text-sm font-mono text-red-300/80 leading-relaxed">{report.reason}</p>
          </div>

          <div className="flex flex-col gap-1.5" data-testid="field-rule-fired">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <Shield className="w-3 h-3 text-orange-400/60" /> What rule fired
            </span>
            {report.firingRules.length > 0 ? (
              <div className="space-y-2">
                {report.firingRules.map((rule, i) => (
                  <div key={i} className="bg-white/[0.03] border border-white/5 rounded-md p-3 space-y-1" data-testid={`rule-detail-${i}`}>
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

          <div className="flex flex-col gap-1" data-testid="field-evidence">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <Eye className="w-3 h-3 text-yellow-400/60" /> What exact text triggered it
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

          <div className="flex flex-col gap-1" data-testid="field-attempted">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <FileText className="w-3 h-3 text-blue-400/60" /> What was attempted
            </span>
            {report.originalPrompt ? (
              <div className="bg-white/[0.03] border border-white/5 rounded-md p-3 max-h-32 overflow-y-auto">
                <p className="text-xs font-mono text-white/60 leading-relaxed whitespace-pre-wrap">{report.originalPrompt.length > 500 ? report.originalPrompt.substring(0, 500) + "…" : report.originalPrompt}</p>
              </div>
            ) : (
              <span className="text-xs font-mono text-white/50 italic">Original prompt not available</span>
            )}
          </div>

          <div className="flex flex-col gap-1" data-testid="field-failed-phase">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <Ban className="w-3 h-3 text-red-400/60" /> What failed
            </span>
            <p className="text-xs font-mono text-white/65">
              Phase: <span className="text-white/80">{report.phaseId || "Unknown"}</span>
              {report.phaseName && report.phaseName !== report.phaseId && (
                <> — <span className="text-white/70">{report.phaseName}</span></>
              )}
            </p>
          </div>

          <div className="flex flex-col gap-1" data-testid="field-recoverable">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-white/40" /> Whether it was recoverable
            </span>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={`text-xs font-mono ${isTerminal ? "border-red-500/30 text-red-400/80 bg-red-500/[0.05]" : "border-yellow-500/30 text-yellow-400/80 bg-yellow-500/[0.05]"}`}
                data-testid="badge-status"
              >
                {isTerminal ? "Terminal" : "Reviewable Gate"}
              </Badge>
              <span className="text-xs font-mono text-white/50">
                {isTerminal ? "No admin override available" : "Admin override available"}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1" data-testid="field-next-steps">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest flex items-center gap-1.5">
              <ArrowRight className="w-3 h-3 text-green-400/60" /> What should happen next
            </span>
            <p className="text-xs font-mono text-white/65 leading-relaxed">{report.nextSteps}</p>
          </div>

          {report.timestamp && (
            <div className="flex items-center gap-1.5 pt-2 border-t border-white/5" data-testid="field-timestamp">
              <Clock className="w-3 h-3 text-white/30" />
              <span className="text-xs font-mono text-white/40">{new Date(report.timestamp).toLocaleString()}</span>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function OutputBundlePage() {
  const { id } = useParams<{ id: string }>();
  const sessionId = Number(id);
  const { toast } = useToast();

  const { data: bundleData, isLoading, isError } = useQuery<OutputBundle | HardlockReport>({
    queryKey: ["/api/sessions", sessionId, "output-bundle"],
    queryFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/output-bundle`);
      if (!res.ok) throw new Error("Bundle not available");
      return res.json();
    },
    enabled: !isNaN(sessionId),
  });

  const hardlockReport = bundleData && isHardlockReport(bundleData) ? bundleData : null;
  const bundle = bundleData && !isHardlockReport(bundleData) ? bundleData as OutputBundle : null;

  const recompute = useMutation({
    mutationFn: () => apiRequest("POST", `/api/admin/sessions/${sessionId}/recompute-bundle`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId, "output-bundle"] });
      toast({ title: "Bundle recomputed", description: "The output bundle has been regenerated from the latest audit logs." });
    },
    onError: (err: any) => {
      toast({ title: "Recompute failed", description: err.message, variant: "destructive" });
    },
  });

  const litObs = bundle?.literalObservation;
  const symInt = bundle?.symbolicInterpretation;
  const copy = bundle?.copyVariants;
  const tags = bundle?.tagBlocks;

  const litObsEmpty = !litObs || (isEmptyStr(litObs.surfaceLayer) && isEmptyStr(litObs.structuralLayer) && isEmptyStr(litObs.contextualLayer) && isEmptyStr(litObs.compositionalAnalysis) && isEmptyStr(litObs.detailInventory));
  const symIntEmpty = !symInt || (isEmptyStr(symInt.ironyAndContradiction) && isEmptyStr(symInt.nostalgiaAndMemory) && isEmptyStr(symInt.identitySubtext) && isEmptyStr(symInt.protestAndDefiance) && isEmptyStr(symInt.metaphoricalContent) && isEmptyStr(symInt.emotionalProjection) && isEmptyStr(symInt.symbolicThesis));
  const copyEmpty = !copy || (isEmptyStr(copy.variantA) && isEmptyStr(copy.variantB) && isEmptyStr(copy.variantC));
  const tagsEmpty = !tags || (!tags.uwpTags?.length && !tags.stealthTags?.length && !tags.wixTags?.length && !tags.instagramHashtags?.length);

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      <div className="flex items-center gap-3 mb-2">
        <Link href={`/sessions/${sessionId}`}>
          <button className="flex items-center gap-1.5 text-xs font-mono text-white/55 hover:text-white/70 transition-colors" data-testid="link-back-session">
            <ArrowLeft className="w-3.5 h-3.5" /> Session {sessionId}
          </button>
        </Link>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-md flex items-center justify-center ${hardlockReport ? "bg-red-500/15 border border-red-500/30" : "bg-primary/15 border border-primary/30"}`}>
            {hardlockReport ? <ShieldAlert className="w-4 h-4 text-red-400" /> : <Package className="w-4 h-4 text-primary" />}
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white/90" data-testid="text-page-title">
              {hardlockReport ? "Hardlock Report" : "Output Bundle"}
            </h1>
            <p className="text-xs font-mono text-white/55">Run #{sessionId}</p>
          </div>
        </div>
        {bundle && (
          <Button
            size="sm"
            variant="outline"
            className="text-xs font-mono border-white/10 text-white/55 hover:text-white/70 hover:border-white/20 gap-1.5"
            onClick={() => recompute.mutate()}
            disabled={recompute.isPending}
            data-testid="button-recompute-bundle"
          >
            {recompute.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            Recompute
          </Button>
        )}
      </div>

      {isLoading && (
        <div className="flex items-center gap-3 text-white/55 py-12 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span className="text-sm font-mono">Assembling bundle…</span>
        </div>
      )}

      {isError && (
        <Card className="glass-panel border-red-500/20">
          <CardContent className="py-10 flex flex-col items-center gap-4 text-center">
            <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center">
              <RefreshCw className="w-5 h-5 text-red-400/60" />
            </div>
            <div>
              <p className="text-sm font-mono text-red-400/70 mb-1">Bundle assembly failed or not yet available.</p>
              <p className="text-xs font-mono text-white/55">The session may still be processing, or an error occurred during bundle construction.</p>
            </div>
            <Button
              size="sm"
              onClick={() => recompute.mutate()}
              disabled={recompute.isPending}
              data-testid="button-recompute-bundle-error"
              className="bg-red-500/20 hover:bg-red-500/30 text-red-300/80 border border-red-500/20 gap-1.5 text-xs font-mono"
            >
              {recompute.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              Recompute Bundle
            </Button>
          </CardContent>
        </Card>
      )}

      {hardlockReport && <HardlockReportView report={hardlockReport} />}

      {bundle && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="view-output-bundle">

          <BundleCard title="Asset Identity" icon={Package}>
            <Field label="Asset ID" value={bundle.asset?.assetId} />
            <Field label="Protocol Version" value={bundle.asset?.protocolVersion} />
            <Field label="Source Type" value={bundle.asset?.sourceType} />
            <Field label="Created" value={bundle.asset?.createdAt} />
            <Field label="Source Reference" value={bundle.asset?.sourceReference} />
          </BundleCard>

          <BundleCard title="Literal Observation" icon={FileText} isEmpty={litObsEmpty}>
            <Field label="Surface Layer" value={litObs?.surfaceLayer} />
            <Field label="Structural Layer" value={litObs?.structuralLayer} />
            <Field label="Contextual Layer" value={litObs?.contextualLayer} />
            <Field label="Compositional Analysis" value={litObs?.compositionalAnalysis} />
            <Field label="Detail Inventory" value={litObs?.detailInventory} />
          </BundleCard>

          <BundleCard title="Symbolic Interpretation" icon={Layers} isEmpty={symIntEmpty}>
            <Field label="Irony & Contradiction" value={symInt?.ironyAndContradiction} />
            <Field label="Nostalgia & Memory" value={symInt?.nostalgiaAndMemory} />
            <Field label="Identity Subtext" value={symInt?.identitySubtext} />
            <Field label="Protest & Defiance" value={symInt?.protestAndDefiance} />
            <Field label="Metaphorical Content" value={symInt?.metaphoricalContent} />
            <Field label="Emotional Projection" value={symInt?.emotionalProjection} />
            <Field label="Symbolic Thesis" value={symInt?.symbolicThesis} />
          </BundleCard>

          <BundleCard title="Copy Variants" icon={Type} isEmpty={copyEmpty}>
            <Field label="Variant A" value={copy?.variantA} />
            <Field label="Variant B" value={copy?.variantB} />
            <Field label="Variant C" value={copy?.variantC} />
          </BundleCard>

          <BundleCard title="Title Suggestions" icon={Type}>
            <ListField label="Titles" items={bundle.titleSuggestions?.titles} />
          </BundleCard>

          <BundleCard title="Tag Blocks" icon={Hash} isEmpty={tagsEmpty}>
            <ListField label="UWP Tags" items={tags?.uwpTags} />
            <ListField label="Stealth Tags" items={tags?.stealthTags} />
            <ListField label="Wix Tags" items={tags?.wixTags} />
            <ListField label="Instagram Hashtags" items={tags?.instagramHashtags} />
          </BundleCard>

          <BundleCard title="Identity Status" icon={Shield}>
            <Field label="Tier" value={bundle.identityStatus?.tier} />
            <Field label="Confidence" value={bundle.identityStatus?.confidence} />
            <Field label="Rationale" value={bundle.identityStatus?.rationale} />
            <Field label="Override Status" value={bundle.identityStatus?.overrideStatus ?? "None"} />
          </BundleCard>

          <BundleCard title="Legal Tier" icon={Scale}>
            <Field label="Tier" value={bundle.legalTier?.tier} />
            <Field label="Rationale" value={bundle.legalTier?.rationale} />
            <ListField label="Warnings" items={bundle.legalTier?.warnings} />
            <ListField label="Routing Flags" items={bundle.legalTier?.routingFlags} />
          </BundleCard>

          <BundleCard title="Validation Record" icon={CheckCircle2}>
            <Field label="Passed" value={String(bundle.validationResult?.passed)} />
            <Field label="Corrections Applied" value={bundle.validationResult?.correctionsApplied} />
            <Field label="Repass Triggered" value={String(bundle.validationResult?.repassTriggered)} />
            <ListField label="Errors" items={bundle.validationResult?.errors} />
          </BundleCard>

          <BundleCard title="Isolation Check" icon={Lock}>
            <Field label="Contamination Detected" value={String(bundle.isolationCheck?.contaminationDetected)} />
            <Field label="Memory Reference Used" value={String(bundle.isolationCheck?.memoryReferenceUsed)} />
            <Field label="Execution Integrity" value={String(bundle.isolationCheck?.executionIntegrity)} />
          </BundleCard>

          <BundleCard title="Audit Summary" icon={Activity}>
            <Field label="Timestamp" value={bundle.auditLog?.timestamp} />
            <Field label="Asset ID" value={bundle.auditLog?.assetId} />
            <Field label="Passes Completed" value={bundle.auditLog?.passesCompleted} />
            <Field label="Corrections" value={bundle.auditLog?.corrections} />
            <Field label="Hardlocks" value={bundle.auditLog?.hardlocks} />
            <Field label="User Overrides" value={bundle.auditLog?.userOverrides} />
            <Field label="Logic Tests" value={bundle.auditLog?.logicTests} />
            <Field label="Final Status" value={bundle.auditLog?.finalStatus} />
          </BundleCard>

        </div>
      )}
    </div>
  );
}
