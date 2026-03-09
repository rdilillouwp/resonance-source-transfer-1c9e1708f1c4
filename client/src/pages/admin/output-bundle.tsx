import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, ArrowLeft, Package, FileText, Layers, Type, Hash, Shield, Scale, CheckCircle2, Lock, Activity } from "lucide-react";
import type { OutputBundle } from "@shared/canonical-types";

function BundleCard({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <Card className="glass-panel border-white/5">
      <CardHeader className="pb-3">
        <CardTitle className="text-xs font-mono text-white/50 tracking-widest flex items-center gap-2">
          <Icon className="w-3.5 h-3.5" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {children}
      </CardContent>
    </Card>
  );
}

function Field({ label, value }: { label: string; value: string | number | boolean | null | undefined }) {
  const display = value === null || value === undefined || value === "" ? (
    <span className="text-white/15 italic">—</span>
  ) : (
    <span className="text-white/60">{String(value)}</span>
  );
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[9px] font-mono text-white/30 uppercase tracking-widest">{label}</span>
      <p className="text-[11px] font-mono leading-relaxed">{display}</p>
    </div>
  );
}

function ListField({ label, items }: { label: string; items: string[] | undefined }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[9px] font-mono text-white/30 uppercase tracking-widest">{label}</span>
      {!items?.length ? (
        <span className="text-[11px] font-mono text-white/15 italic">—</span>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((item, i) => (
            <Badge key={i} variant="outline" className="text-[10px] font-mono border-white/10 text-white/50" data-testid={`badge-${label.toLowerCase().replace(/\s+/g, "-")}-${i}`}>
              {item}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}

export default function OutputBundlePage() {
  const { id } = useParams<{ id: string }>();
  const sessionId = Number(id);

  const { data: bundle, isLoading, isError } = useQuery<OutputBundle>({
    queryKey: ["/api/sessions", sessionId, "output-bundle"],
    queryFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/output-bundle`);
      if (!res.ok) throw new Error("Bundle not available");
      return res.json();
    },
    enabled: !isNaN(sessionId),
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex items-center gap-3 mb-2">
        <Link href={`/sessions/${sessionId}`}>
          <button className="flex items-center gap-1.5 text-xs font-mono text-white/40 hover:text-white/70 transition-colors" data-testid="link-back-session">
            <ArrowLeft className="w-3.5 h-3.5" /> Session {sessionId}
          </button>
        </Link>
      </div>

      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-md bg-primary/15 border border-primary/30 flex items-center justify-center">
          <Package className="w-4 h-4 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white/90">Output Bundle</h1>
          <p className="text-xs font-mono text-white/30">Session SES-{String(sessionId).padStart(4, "0")}</p>
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center gap-3 text-white/40 py-12 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span className="text-sm font-mono">Assembling bundle…</span>
        </div>
      )}

      {isError && (
        <Card className="glass-panel border-red-500/20">
          <CardContent className="py-8 text-center">
            <p className="text-sm font-mono text-red-400/70">Bundle not available — session may not be completed.</p>
          </CardContent>
        </Card>
      )}

      {bundle && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="view-output-bundle">

          <BundleCard title="Asset Identity" icon={Package}>
            <Field label="Asset ID" value={bundle.asset?.assetId} />
            <Field label="Protocol Version" value={bundle.asset?.protocolVersion} />
            <Field label="Source Type" value={bundle.asset?.sourceType} />
            <Field label="Created" value={bundle.asset?.createdAt} />
            <Field label="Source Reference" value={bundle.asset?.sourceReference} />
          </BundleCard>

          <BundleCard title="Literal Observation" icon={FileText}>
            <Field label="Surface Layer" value={bundle.literalObservation?.surfaceLayer} />
            <Field label="Structural Layer" value={bundle.literalObservation?.structuralLayer} />
            <Field label="Contextual Layer" value={bundle.literalObservation?.contextualLayer} />
            <Field label="Compositional Analysis" value={bundle.literalObservation?.compositionalAnalysis} />
            <Field label="Detail Inventory" value={bundle.literalObservation?.detailInventory} />
          </BundleCard>

          <BundleCard title="Symbolic Interpretation" icon={Layers}>
            <Field label="Irony & Contradiction" value={bundle.symbolicInterpretation?.ironyAndContradiction} />
            <Field label="Nostalgia & Memory" value={bundle.symbolicInterpretation?.nostalgiaAndMemory} />
            <Field label="Identity Subtext" value={bundle.symbolicInterpretation?.identitySubtext} />
            <Field label="Protest & Defiance" value={bundle.symbolicInterpretation?.protestAndDefiance} />
            <Field label="Metaphorical Content" value={bundle.symbolicInterpretation?.metaphoricalContent} />
            <Field label="Emotional Projection" value={bundle.symbolicInterpretation?.emotionalProjection} />
            <Field label="Symbolic Thesis" value={bundle.symbolicInterpretation?.symbolicThesis} />
          </BundleCard>

          <BundleCard title="Copy Variants" icon={Type}>
            <Field label="Variant A" value={bundle.copyVariants?.variantA} />
            <Field label="Variant B" value={bundle.copyVariants?.variantB} />
            <Field label="Variant C" value={bundle.copyVariants?.variantC} />
          </BundleCard>

          <BundleCard title="Title Suggestions" icon={Type}>
            <ListField label="Titles" items={bundle.titleSuggestions?.titles} />
          </BundleCard>

          <BundleCard title="Tag Blocks" icon={Hash}>
            <ListField label="UWP Tags" items={bundle.tagBlocks?.uwpTags} />
            <ListField label="Stealth Tags" items={bundle.tagBlocks?.stealthTags} />
            <ListField label="Wix Tags" items={bundle.tagBlocks?.wixTags} />
            <ListField label="Instagram Hashtags" items={bundle.tagBlocks?.instagramHashtags} />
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
