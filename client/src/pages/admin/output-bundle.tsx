import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams } from "wouter";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Loader2, ArrowLeft, Package, FileText, Layers, Type, Hash, Shield, Scale,
  CheckCircle2, Lock, Activity, RefreshCw, ShieldAlert, Database, BarChart3,
  AlertTriangle, ChevronDown, ChevronRight,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { OutputBundle } from "@shared/canonical-types";
import { ForensicPanel, isHardlockReport, type HardlockReport } from "@/components/forensic-panel";

const GOLD = "rgba(207,164,92,";
const PANEL_BG = "linear-gradient(160deg,#0c1018 0%,#080c12 60%,#040609 100%)";

function AuditField({ label, value }: { label: string; value: string | number | boolean | null | undefined }) {
  const display = value === null || value === undefined || value === "" ? (
    <span style={{ color: "rgba(229,233,240,0.28)", fontStyle: "italic" }}>—</span>
  ) : (
    <span style={{ color: "rgba(229,233,240,0.80)" }}>{String(value)}</span>
  );
  return (
    <div className="flex flex-col gap-0.5 py-2 border-b last:border-b-0" style={{ borderColor: `${GOLD}0.06)` }}>
      <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: `${GOLD}0.45)` }}>{label}</span>
      <p className="text-xs font-mono leading-relaxed">{display}</p>
    </div>
  );
}

function AuditSection({ title, icon: Icon, children, empty, emptyMsg }: {
  title: string; icon: React.ElementType; children: React.ReactNode; empty?: boolean; emptyMsg?: string;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="rounded-sm overflow-hidden" style={{ border: `1px solid ${GOLD}0.14)`, background: PANEL_BG }}>
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-2 px-4 py-2.5 text-left"
        style={{ borderBottom: open ? `1px solid ${GOLD}0.10)` : "none", background: `${GOLD}0.04)` }}
      >
        <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: `${GOLD}0.65)` }} />
        <span className="font-mono text-[10px] tracking-[0.18em] uppercase flex-1" style={{ color: `${GOLD}0.70)` }}>{title}</span>
        {empty && <span className="text-[9px] font-mono italic" style={{ color: "rgba(229,233,240,0.30)" }}>no output</span>}
        {open ? <ChevronDown className="w-3 h-3" style={{ color: `${GOLD}0.40)` }} /> : <ChevronRight className="w-3 h-3" style={{ color: `${GOLD}0.40)` }} />}
      </button>
      {open && (
        <div className="px-4 py-3">
          {empty ? (
            <p className="text-xs font-mono italic" style={{ color: "rgba(229,233,240,0.30)" }}>
              {emptyMsg || "No output was captured for this phase."}
            </p>
          ) : children}
        </div>
      )}
    </div>
  );
}

function TagList({ label, items }: { label: string; items: string[] | undefined }) {
  return (
    <div className="flex flex-col gap-1.5 py-2 border-b last:border-b-0" style={{ borderColor: `${GOLD}0.06)` }}>
      <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: `${GOLD}0.45)` }}>{label}</span>
      {!items?.length ? (
        <span className="text-xs font-mono italic" style={{ color: "rgba(229,233,240,0.28)" }}>—</span>
      ) : (
        <div className="flex flex-wrap gap-1">
          {items.map((item, i) => (
            <span
              key={i}
              className="text-[10px] font-mono px-2 py-0.5 rounded-sm"
              style={{ border: `1px solid ${GOLD}0.20)`, color: `${GOLD}0.75)`, background: `${GOLD}0.05)` }}
            >
              {item}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const TAB_LABELS = ["OVERVIEW", "TIER BREAKDOWN", "INSIGHTS", "SYSTEM METRICS", "RAW DATA"] as const;
type TabType = (typeof TAB_LABELS)[number];

function isEmptyStr(v: string | undefined | null) {
  return !v || v.trim() === "";
}

function HardlockView({ report }: { report: HardlockReport }) {
  return (
    <div className="max-w-3xl" data-testid="view-hardlock-report">
      <ForensicPanel report={report} />
    </div>
  );
}

export default function OutputBundlePage() {
  const { id } = useParams<{ id: string }>();
  const sessionId = Number(id);
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<TabType>("OVERVIEW");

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
      toast({ title: "Bundle recomputed", description: "Output bundle regenerated from latest audit logs." });
    },
    onError: () => {
      toast({ title: "Recompute failed", description: "Could not recompute. Please try again.", variant: "destructive" });
    },
  });

  const litObs = bundle?.literalObservation;
  const symInt = bundle?.symbolicInterpretation;
  const copy = bundle?.copyVariants;
  const tags = bundle?.tagBlocks;
  const litObsEmpty = !litObs || (isEmptyStr(litObs.surfaceLayer) && isEmptyStr(litObs.structuralLayer) && isEmptyStr(litObs.contextualLayer));
  const symIntEmpty = !symInt || (isEmptyStr(symInt.ironyAndContradiction) && isEmptyStr(symInt.nostalgiaAndMemory) && isEmptyStr(symInt.identitySubtext));
  const copyEmpty = !copy || (isEmptyStr(copy.variantA) && isEmptyStr(copy.variantB) && isEmptyStr(copy.variantC));
  const tagsEmpty = !tags || (!tags.uwpTags?.length && !tags.stealthTags?.length && !tags.wixTags?.length && !tags.instagramHashtags?.length);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex items-center gap-3 mb-2">
        <Link href={`/sessions/${sessionId}`}>
          <button className="flex items-center gap-1.5 text-xs font-mono transition-colors" style={{ color: "rgba(229,233,240,0.40)" }} data-testid="link-back-session">
            <ArrowLeft className="w-3.5 h-3.5" /> Session {sessionId}
          </button>
        </Link>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-sm flex items-center justify-center"
            style={{
              background: hardlockReport ? "rgba(239,68,68,0.10)" : `${GOLD}0.10)`,
              border: `1px solid ${hardlockReport ? "rgba(239,68,68,0.30)" : `${GOLD}0.30)`}`,
            }}
          >
            {hardlockReport
              ? <ShieldAlert className="w-4 h-4 text-red-400" />
              : <Package className="w-4 h-4" style={{ color: `${GOLD}0.80)` }} />}
          </div>
          <div>
            <h1 className="font-orbitron text-sm tracking-[0.16em] uppercase" style={{ color: `${GOLD}0.90)` }} data-testid="text-page-title">
              {hardlockReport ? "Hardlock Report" : "Output Bundle"}
            </h1>
            <p className="text-[10px] font-mono tracking-widest mt-0.5" style={{ color: "rgba(229,233,240,0.35)" }}>
              RUN #{sessionId} · ADMINISTRATIVE AUDIT VIEW
            </p>
          </div>
        </div>
        {bundle && (
          <button
            className="flex items-center gap-1.5 text-[10px] font-mono tracking-widest uppercase px-3 py-1.5 rounded-sm transition-all"
            style={{
              border: `1px solid ${GOLD}0.22)`,
              color: `${GOLD}0.65)`,
              background: `${GOLD}0.04)`,
            }}
            onClick={() => recompute.mutate()}
            disabled={recompute.isPending}
            data-testid="button-recompute-bundle"
          >
            {recompute.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            Recompute
          </button>
        )}
      </div>

      {isLoading && (
        <div className="flex items-center gap-3 py-16 justify-center" style={{ color: "rgba(229,233,240,0.40)" }}>
          <Loader2 className="w-4 h-4 animate-spin" style={{ color: `${GOLD}0.70)` }} />
          <span className="text-sm font-mono">Assembling bundle…</span>
        </div>
      )}

      {isError && (
        <div
          className="py-10 flex flex-col items-center gap-4 text-center rounded-sm"
          style={{ background: PANEL_BG, border: "1px solid rgba(239,68,68,0.20)" }}
        >
          <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5 text-red-400/60" />
          </div>
          <div>
            <p className="text-sm font-mono text-red-400/70 mb-1">Bundle assembly failed or not yet available.</p>
            <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
              The session may still be processing, or an error occurred during bundle construction.
            </p>
          </div>
          <button
            className="flex items-center gap-1.5 text-xs font-mono px-4 py-2 rounded-sm"
            style={{ background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.25)", color: "rgba(239,68,68,0.80)" }}
            onClick={() => recompute.mutate()}
            disabled={recompute.isPending}
            data-testid="button-recompute-bundle-error"
          >
            {recompute.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            Recompute Bundle
          </button>
        </div>
      )}

      {hardlockReport && <HardlockView report={hardlockReport} />}

      {bundle && (
        <div data-testid="view-output-bundle">
          <div
            className="flex gap-0 overflow-x-auto mb-4 rounded-sm"
            style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.12)` }}
          >
            {TAB_LABELS.map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                data-testid={`tab-bundle-${tab.toLowerCase().replace(/\s+/g, "-")}`}
                className="flex-shrink-0 px-4 py-2 text-[10px] font-mono tracking-[0.14em] uppercase transition-all"
                style={{
                  color: activeTab === tab ? `${GOLD}0.92)` : "rgba(229,233,240,0.40)",
                  background: activeTab === tab ? `${GOLD}0.12)` : "transparent",
                  borderBottom: activeTab === tab ? `2px solid ${GOLD}0.70)` : "2px solid transparent",
                }}
              >
                {tab}
              </button>
            ))}
          </div>

          {activeTab === "OVERVIEW" && (
            <div className="space-y-3" data-testid="panel-overview">
              <AuditSection title="Final Decision Output — Asset Identity" icon={Package}>
                <AuditField label="Asset ID" value={bundle.asset?.assetId} />
                <AuditField label="Protocol Version" value={bundle.asset?.protocolVersion} />
                <AuditField label="Source Type" value={bundle.asset?.sourceType} />
                <AuditField label="Generated At" value={bundle.generatedAt} />
                <AuditField label="Analysis Profile" value={bundle.analysisProfile} />
                <AuditField label="Source Reference" value={bundle.asset?.sourceReference} />
              </AuditSection>

              <AuditSection title="Identity Classification" icon={Shield}>
                <AuditField label="Tier" value={bundle.identityStatus?.tier} />
                <AuditField label="Confidence" value={bundle.identityStatus?.confidence} />
                <AuditField label="Rationale" value={bundle.identityStatus?.rationale} />
                <AuditField label="Override Status" value={bundle.identityStatus?.overrideStatus ?? "None"} />
              </AuditSection>

              <AuditSection title="Execution Audit Summary" icon={Activity}>
                <AuditField label="Timestamp" value={bundle.auditLog?.timestamp} />
                <AuditField label="Passes Completed" value={bundle.auditLog?.passesCompleted} />
                <AuditField label="Corrections Applied" value={bundle.auditLog?.corrections} />
                <AuditField label="Hardlocks" value={bundle.auditLog?.hardlocks} />
                <AuditField label="User Overrides" value={bundle.auditLog?.userOverrides} />
                <AuditField label="Logic Tests" value={bundle.auditLog?.logicTests} />
                <AuditField label="Final Status" value={bundle.auditLog?.finalStatus} />
              </AuditSection>
            </div>
          )}

          {activeTab === "TIER BREAKDOWN" && (
            <div className="space-y-3" data-testid="panel-tier-breakdown">
              <AuditSection title="Raw Input Cataloguing — Literal Observation" icon={FileText} empty={litObsEmpty} emptyMsg="No literal observation output captured for this session.">
                {!litObsEmpty && <>
                  <AuditField label="Surface Layer" value={litObs?.surfaceLayer} />
                  <AuditField label="Structural Layer" value={litObs?.structuralLayer} />
                  <AuditField label="Contextual Layer" value={litObs?.contextualLayer} />
                  <AuditField label="Compositional Analysis" value={litObs?.compositionalAnalysis} />
                  <AuditField label="Detail Inventory" value={litObs?.detailInventory} />
                </>}
              </AuditSection>

              <AuditSection title="Symbolic Interpretation" icon={Layers} empty={symIntEmpty} emptyMsg="No symbolic interpretation output captured for this session.">
                {!symIntEmpty && <>
                  <AuditField label="Irony & Contradiction" value={symInt?.ironyAndContradiction} />
                  <AuditField label="Nostalgia & Memory" value={symInt?.nostalgiaAndMemory} />
                  <AuditField label="Identity Subtext" value={symInt?.identitySubtext} />
                  <AuditField label="Protest & Defiance" value={symInt?.protestAndDefiance} />
                  <AuditField label="Metaphorical Content" value={symInt?.metaphoricalContent} />
                  <AuditField label="Emotional Projection" value={symInt?.emotionalProjection} />
                  <AuditField label="Symbolic Thesis" value={symInt?.symbolicThesis} />
                </>}
              </AuditSection>

              {bundle.psychologicalProfile && (
                <AuditSection title="Psychological Profile" icon={BarChart3}>
                  {(Object.entries(bundle.psychologicalProfile) as [string, { raw?: string; summary?: string; keyFindings?: string[] }][]).map(([key, section]) => (
                    section?.summary ? (
                      <AuditField key={key} label={key.replace(/([A-Z])/g, " $1").trim()} value={section.summary} />
                    ) : null
                  ))}
                </AuditSection>
              )}
            </div>
          )}

          {activeTab === "INSIGHTS" && (
            <div className="space-y-3" data-testid="panel-insights">
              <AuditSection title="Copy Variants" icon={Type} empty={copyEmpty} emptyMsg="No copy variants generated for this session.">
                {!copyEmpty && <>
                  <AuditField label="Variant A" value={copy?.variantA} />
                  <AuditField label="Variant B" value={copy?.variantB} />
                  <AuditField label="Variant C" value={copy?.variantC} />
                </>}
              </AuditSection>

              <AuditSection title="Title Suggestions" icon={Type}>
                <TagList label="Generated Titles" items={bundle.titleSuggestions?.titles} />
              </AuditSection>

              <AuditSection title="Tag Blocks" icon={Hash} empty={tagsEmpty} emptyMsg="No tag blocks generated for this session.">
                {!tagsEmpty && <>
                  <TagList label="UWP Tags" items={tags?.uwpTags} />
                  <TagList label="Stealth Tags" items={tags?.stealthTags} />
                  <TagList label="Wix Tags" items={tags?.wixTags} />
                  <TagList label="Instagram Hashtags" items={tags?.instagramHashtags} />
                </>}
              </AuditSection>
            </div>
          )}

          {activeTab === "SYSTEM METRICS" && (
            <div className="space-y-3" data-testid="panel-system-metrics">
              <AuditSection title="Validation Record — Certification Status" icon={CheckCircle2}>
                <AuditField label="Validation Passed" value={String(bundle.validationResult?.passed)} />
                <AuditField label="Corrections Applied" value={bundle.validationResult?.correctionsApplied} />
                <AuditField label="Re-pass Triggered" value={String(bundle.validationResult?.repassTriggered)} />
                {bundle.validationResult?.errors?.length ? (
                  <div className="pt-2">
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: `${GOLD}0.45)` }}>Validation Errors</span>
                    <div className="mt-1 space-y-1">
                      {bundle.validationResult.errors.map((err, i) => (
                        <div key={i} className="text-xs font-mono px-2 py-1 rounded-sm" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.15)", color: "rgba(239,68,68,0.80)" }}>
                          {err}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <AuditField label="Validation Errors" value="None" />
                )}
              </AuditSection>

              <AuditSection title="Isolation & Execution Integrity" icon={Lock}>
                <AuditField label="Contamination Detected" value={String(bundle.isolationCheck?.contaminationDetected)} />
                <AuditField label="Memory Reference Used" value={String(bundle.isolationCheck?.memoryReferenceUsed)} />
                <AuditField label="Execution Integrity" value={String(bundle.isolationCheck?.executionIntegrity)} />
              </AuditSection>

              <AuditSection title="Legal Tier Assessment" icon={Scale}>
                <AuditField label="Tier Classification" value={bundle.legalTier?.tier} />
                <AuditField label="Rationale" value={bundle.legalTier?.rationale} />
                <TagList label="Warnings" items={bundle.legalTier?.warnings} />
                <TagList label="Routing Flags" items={bundle.legalTier?.routingFlags} />
              </AuditSection>
            </div>
          )}

          {activeTab === "RAW DATA" && (
            <div data-testid="panel-raw-data">
              <div className="rounded-sm overflow-hidden" style={{ border: `1px solid ${GOLD}0.14)`, background: "#040609" }}>
                <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderBottom: `1px solid ${GOLD}0.10)`, background: `${GOLD}0.04)` }}>
                  <Database className="w-3.5 h-3.5" style={{ color: `${GOLD}0.65)` }} />
                  <span className="font-mono text-[10px] tracking-[0.18em] uppercase" style={{ color: `${GOLD}0.70)` }}>
                    Raw Bundle — Session {sessionId}
                  </span>
                  <span className="ml-auto text-[10px] font-mono italic" style={{ color: "rgba(229,233,240,0.30)" }}>
                    JSON · Uncompressed
                  </span>
                </div>
                <pre
                  className="text-[10px] font-mono leading-relaxed p-4 overflow-x-auto max-h-[60vh] overflow-y-auto"
                  style={{ color: "rgba(229,233,240,0.60)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}
                >
                  {JSON.stringify(bundle, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
