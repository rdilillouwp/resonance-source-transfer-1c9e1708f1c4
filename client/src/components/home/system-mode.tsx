import { useQuery } from "@tanstack/react-query";
import {
  Loader2, CheckCircle2, Lock, AlertCircle, Activity, ScrollText,
  Shield, FileText, Database, Hash, Scale, Layers, Package, Type,
} from "lucide-react";
import type { OutputBundle } from "@shared/canonical-types";

export function SystemBundleField({ label, value }: { label: string; value: string | number | boolean | null | undefined }) {
  const display = value === null || value === undefined || value === "" ? (
    <span style={{ color: "rgba(229,233,240,0.60)" }}>Pending</span>
  ) : (
    <span style={{ color: "rgba(229,233,240,0.72)" }}>{String(value)}</span>
  );
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.88)" }}>{label}</span>
      <p className="text-[12px] font-mono leading-relaxed">{display}</p>
    </div>
  );
}

export function SystemBundleList({ label, items }: { label: string; items: string[] | undefined }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.88)" }}>{label}</span>
      {!items?.length ? (
        <span className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.60)" }}>None</span>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((item, i) => (
            <span key={i} className="text-[12px] font-mono px-1.5 py-0.5 rounded"
              style={{ background: "rgba(207,164,92,0.06)", border: "1px solid rgba(207,164,92,0.12)", color: "rgba(229,233,240,0.90)" }}>
              {item}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function SystemBundleCard({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div className="rounded-xl overflow-hidden" style={{ background: "rgba(11,15,20,0.6)", border: "1px solid rgba(207,164,92,0.08)" }}>
      <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(207,164,92,0.06)" }}>
        <Icon className="w-3 h-3" style={{ color: "rgba(207,164,92,0.95)" }} />
        <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.90)" }}>{title}</span>
      </div>
      <div className="p-4 space-y-2">
        {children}
      </div>
    </div>
  );
}

export function RawPhaseOutputs({ sessionId, accessToken }: { sessionId: number; accessToken: string | null }) {
  const { data, isLoading } = useQuery<{ phaseOutputs: { phaseId: string | null; output: string | null; createdAt: string }[] }>({
    queryKey: ["/api/public/sessions", sessionId, "phases"],
    queryFn: async () => {
      const res = await fetch(`/api/public/sessions/${sessionId}/phases`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Phases not available");
      return res.json();
    },
    enabled: !!sessionId && !!accessToken,
    staleTime: 60000,
  });

  if (isLoading) {
    return (
      <div className="glass-panel rounded-xl p-4 flex items-center gap-3 animate-fade-up" data-testid="panel-raw-phases-loading">
        <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(207,164,92,0.92)" }} />
        <span className="text-xs font-mono" style={{ color: "rgba(207,164,92,0.95)" }}>Loading raw phase outputs…</span>
      </div>
    );
  }

  const outputs = data?.phaseOutputs ?? [];
  if (outputs.length === 0) return null;

  return (
    <div className="space-y-3 animate-fade-up" data-testid="panel-raw-phase-outputs">
      <div className="flex items-center gap-2 px-1">
        <ScrollText className="w-3.5 h-3.5" style={{ color: "rgba(207,164,92,0.90)" }} />
        <span className="text-[12px] font-mono uppercase tracking-[0.2em] font-semibold" style={{ color: "rgba(207,164,92,0.92)" }}>
          RAW STEP OUTPUTS
        </span>
      </div>
      <div className="space-y-3">
        {outputs.map((phase, i) => (
          <div key={i} className="glass-panel rounded-xl border border-white/5 overflow-hidden">
            <div className="px-4 py-2 border-b border-white/5 bg-white/[0.02] flex items-center justify-between">
              <span className="text-[12px] font-mono text-white/55 tracking-widest uppercase">
                {`Step ${i + 1}`}
              </span>
              {phase.createdAt && (
                <span className="text-[12px] font-mono" style={{ color: "rgba(207,164,92,0.38)" }}>
                  {new Date(phase.createdAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <pre className="p-4 text-[12px] font-mono text-white/70 whitespace-pre-wrap leading-relaxed max-h-[400px] overflow-y-auto">
              {phase.output ?? "Pending"}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SystemModeArtifacts({ sessionId, accessToken }: { sessionId: number; accessToken: string | null }) {
  const { data: bundle, isLoading, isError } = useQuery<OutputBundle>({
    queryKey: ["/api/sessions", sessionId, "output-bundle"],
    queryFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/output-bundle`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Bundle not available");
      return res.json();
    },
    enabled: !!sessionId && !!accessToken,
    staleTime: 60000,
  });

  if (isLoading) {
    return (
      <div className="glass-panel rounded-xl p-6 flex items-center justify-center gap-3 animate-fade-up" data-testid="panel-system-artifacts-loading">
        <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(207,164,92,0.92)" }} />
        <span className="text-xs font-mono" style={{ color: "rgba(207,164,92,0.95)" }}>Assembling system artifacts…</span>
      </div>
    );
  }

  if (isError || !bundle) {
    return (
      <div className="glass-panel rounded-xl p-4 flex items-center gap-3 animate-fade-up" style={{ borderColor: "rgba(255,92,92,0.15)" }} data-testid="panel-system-artifacts-error">
        <AlertCircle className="w-4 h-4 shrink-0" style={{ color: "rgba(255,92,92,0.50)" }} />
        <span className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.62)" }}>System artifacts not available for this session.</span>
      </div>
    );
  }

  const litObs = bundle.literalObservation;
  const symInt = bundle.symbolicInterpretation;
  const copy = bundle.copyVariants;
  const tags = bundle.tagBlocks;

  return (
    <div className="space-y-3 animate-fade-up" data-testid="panel-system-artifacts">
      <div className="flex items-center gap-2 px-1">
        <Database className="w-3.5 h-3.5" style={{ color: "rgba(207,164,92,0.90)" }} />
        <span className="text-[12px] font-mono uppercase tracking-[0.2em] font-semibold" style={{ color: "rgba(207,164,92,0.92)" }}>
          SYSTEM ARTIFACTS - SESSION {sessionId}
        </span>
        <span className="text-[12px] font-mono ml-auto" style={{ color: "rgba(207,164,92,0.92)" }}>
          {bundle.generatedAt ? new Date(bundle.generatedAt).toLocaleString() : ""}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <SystemBundleCard title="Validation Record" icon={CheckCircle2}>
          <SystemBundleField label="Passed" value={String(bundle.validationResult?.passed)} />
          <SystemBundleField label="Corrections Applied" value={bundle.validationResult?.correctionsApplied} />
          <SystemBundleField label="Correction Triggered" value={String(bundle.validationResult?.repassTriggered)} />
          <SystemBundleList label="Errors" items={bundle.validationResult?.errors} />
        </SystemBundleCard>

        <SystemBundleCard title="Isolation Check" icon={Lock}>
          <SystemBundleField label="Contamination Detected" value={String(bundle.isolationCheck?.contaminationDetected)} />
          <SystemBundleField label="Memory Reference Used" value={String(bundle.isolationCheck?.memoryReferenceUsed)} />
          <SystemBundleField label="Execution Integrity" value={String(bundle.isolationCheck?.executionIntegrity)} />
        </SystemBundleCard>

        <SystemBundleCard title="Audit Summary" icon={Activity}>
          <SystemBundleField label="Timestamp" value={bundle.auditLog?.timestamp} />
          <SystemBundleField label="Asset ID" value={bundle.auditLog?.assetId} />
          <SystemBundleField label="Passes Completed" value={bundle.auditLog?.passesCompleted} />
          <SystemBundleField label="Corrections" value={bundle.auditLog?.corrections} />
          <SystemBundleField label="Paused Steps" value={bundle.auditLog?.hardlocks} />
          <SystemBundleField label="User Overrides" value={bundle.auditLog?.userOverrides} />
          <SystemBundleField label="Logic Tests" value={bundle.auditLog?.logicTests} />
          <SystemBundleField label="Final Status" value={bundle.auditLog?.finalStatus} />
        </SystemBundleCard>

        <SystemBundleCard title="Asset Identity" icon={Package}>
          <SystemBundleField label="Asset ID" value={bundle.asset?.assetId} />
          <SystemBundleField label="Version" value={bundle.asset?.protocolVersion} />
          <SystemBundleField label="Source Type" value={bundle.asset?.sourceType} />
          <SystemBundleField label="Created" value={bundle.asset?.createdAt} />
          <SystemBundleField label="Source Reference" value={bundle.asset?.sourceReference} />
        </SystemBundleCard>

        <SystemBundleCard title="Content Reading" icon={FileText}>
          <SystemBundleField label="Surface Layer" value={litObs?.surfaceLayer} />
          <SystemBundleField label="Structural Layer" value={litObs?.structuralLayer} />
          <SystemBundleField label="Contextual Layer" value={litObs?.contextualLayer} />
          <SystemBundleField label="Compositional Analysis" value={litObs?.compositionalAnalysis} />
          <SystemBundleField label="Detail Inventory" value={litObs?.detailInventory} />
        </SystemBundleCard>

        <SystemBundleCard title="Deep Interpretation" icon={Layers}>
          <SystemBundleField label="Irony & Contradiction" value={symInt?.ironyAndContradiction} />
          <SystemBundleField label="Nostalgia & Memory" value={symInt?.nostalgiaAndMemory} />
          <SystemBundleField label="Identity Subtext" value={symInt?.identitySubtext} />
          <SystemBundleField label="Protest & Defiance" value={symInt?.protestAndDefiance} />
          <SystemBundleField label="Metaphorical Content" value={symInt?.metaphoricalContent} />
          <SystemBundleField label="Emotional Projection" value={symInt?.emotionalProjection} />
          <SystemBundleField label="Symbolic Thesis" value={symInt?.symbolicThesis} />
        </SystemBundleCard>

        <SystemBundleCard title="Copy Variants" icon={Type}>
          <SystemBundleField label="Variant A" value={copy?.variantA} />
          <SystemBundleField label="Variant B" value={copy?.variantB} />
          <SystemBundleField label="Variant C" value={copy?.variantC} />
        </SystemBundleCard>

        <SystemBundleCard title="Title Suggestions" icon={Type}>
          <SystemBundleList label="Titles" items={bundle.titleSuggestions?.titles} />
        </SystemBundleCard>

        <SystemBundleCard title="Tag Blocks" icon={Hash}>
          <SystemBundleList label="UWP Tags" items={tags?.uwpTags} />
          <SystemBundleList label="Stealth Tags" items={tags?.stealthTags} />
          <SystemBundleList label="Wix Tags" items={tags?.wixTags} />
          <SystemBundleList label="Instagram Hashtags" items={tags?.instagramHashtags} />
        </SystemBundleCard>

        <SystemBundleCard title="Identity Status" icon={Shield}>
          <SystemBundleField label="Tier" value={bundle.identityStatus?.tier} />
          <SystemBundleField label="Confidence" value={bundle.identityStatus?.confidence} />
          <SystemBundleField label="Rationale" value={bundle.identityStatus?.rationale} />
        </SystemBundleCard>

        <SystemBundleCard title="Legal Tier" icon={Scale}>
          <SystemBundleField label="Tier" value={bundle.legalTier?.tier} />
          <SystemBundleField label="Rationale" value={bundle.legalTier?.rationale} />
          <SystemBundleList label="Warnings" items={bundle.legalTier?.warnings} />
          <SystemBundleList label="Routing Flags" items={bundle.legalTier?.routingFlags} />
        </SystemBundleCard>
      </div>
    </div>
  );
}
