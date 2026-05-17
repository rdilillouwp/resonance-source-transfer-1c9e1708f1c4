import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, adminFetch } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Shield, Plus, Download, Eye, ChevronDown, ChevronUp,
  Loader2, Check, X, RefreshCw, FileText, AlertTriangle,
  Lock, Unlock, Hash, Link2
} from "lucide-react";

interface NdaAgreement {
  id: number;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface NdaVersion {
  id: number;
  agreementId: number;
  versionNumber: number;
  contentText: string;
  contentHash: string;
  effectiveDate: string;
  isRevoked: boolean;
  revokedAt: string | null;
  revokedReason: string | null;
  createdAt: string;
  acceptanceCount: number;
}

interface NdaAcceptanceEvent {
  id: number;
  acceptanceEventId: string;
  ndaVersionId: number;
  inviteCodeId: number;
  userSessionId: number | null;
  sessionId: number | null;
  agreementHash: string;
  snapshotHash: string;
  acceptanceHash: string;
  integrityHash: string;
  ipAddress: string | null;
  userAgent: string | null;
  acceptedAt: string;
  confirmationText: string | null;
  accessTierGranted: string | null;
  createdAt: string;
}

const ACCESS_TIER_LABELS: Record<string, string> = {
  public: "Public",
  nda_demo: "NDA Demo",
  pilot: "Pilot Customer",
  strategic: "Strategic Partner",
  acquisition_dd: "Acquisition DD",
};

function HashBadge({ hash }: { hash: string }) {
  return (
    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded" style={{ background: "rgba(0,229,255,0.06)", color: "rgba(0,229,255,0.55)", border: "1px solid rgba(0,229,255,0.10)" }}>
      {hash.slice(0, 16)}…
    </span>
  );
}

interface InviteCode {
  id: number;
  code: string;
  label: string | null;
  ndaRequired: boolean;
  ndaVersionId: number | null;
  ndaAccessTier: string | null;
  ndaBlockBeforeAccess: boolean;
}

export default function NdaPanel() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"agreements" | "versions" | "acceptances" | "invites">("agreements");
  const [showCreateAgreement, setShowCreateAgreement] = useState(false);
  const [newAgreementName, setNewAgreementName] = useState("");
  const [newAgreementDesc, setNewAgreementDesc] = useState("");
  const [showCreateVersion, setShowCreateVersion] = useState(false);
  const [createVersionAgreementId, setCreateVersionAgreementId] = useState<number | null>(null);
  const [newVersionText, setNewVersionText] = useState("");
  const [newVersionNumber, setNewVersionNumber] = useState(1);
  const [loadingTemplate, setLoadingTemplate] = useState(false);
  const [expandedVersionId, setExpandedVersionId] = useState<number | null>(null);
  const [revokeVersionId, setRevokeVersionId] = useState<number | null>(null);
  const [revokeReason, setRevokeReason] = useState("");

  const { data: agreementsData, isLoading: agreementsLoading, refetch: refetchAgreements } = useQuery({
    queryKey: ["/api/admin/nda/agreements"],
    queryFn: () => adminFetch("/api/admin/nda/agreements").then(r => r.json()),
  });

  const { data: versionsData, isLoading: versionsLoading, refetch: refetchVersions } = useQuery({
    queryKey: ["/api/admin/nda/versions"],
    queryFn: () => adminFetch("/api/admin/nda/versions").then(r => r.json()),
  });

  const { data: acceptancesData, isLoading: acceptancesLoading } = useQuery({
    queryKey: ["/api/admin/nda/acceptances"],
    queryFn: () => adminFetch("/api/admin/nda/acceptances").then(r => r.json()),
    enabled: activeTab === "acceptances",
  });

  // Invite code binding
  const [bindingInviteId, setBindingInviteId] = useState<number | null>(null);
  const [bindNdaRequired, setBindNdaRequired] = useState(false);
  const [bindNdaVersionId, setBindNdaVersionId] = useState<number | null>(null);
  const [bindNdaAccessTier, setBindNdaAccessTier] = useState("nda_demo");
  const [bindNdaBlockBeforeAccess, setBindNdaBlockBeforeAccess] = useState(true);

  const { data: invitesData, isLoading: invitesLoading } = useQuery({
    queryKey: ["/api/admin/invites"],
    queryFn: () => adminFetch("/api/admin/invites").then(r => r.json()),
    enabled: activeTab === "invites",
  });

  const bindNdaMutation = useMutation({
    mutationFn: async ({ id }: { id: number }) => {
      const res = await adminFetch(`/api/admin/invites/${id}/nda`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ndaRequired: bindNdaRequired,
          ndaVersionId: bindNdaRequired ? bindNdaVersionId : null,
          ndaAccessTier: bindNdaAccessTier,
          ndaBlockBeforeAccess: bindNdaBlockBeforeAccess,
        }),
      });
      if (!res.ok) throw new Error("Failed to update NDA settings");
    },
    onSuccess: () => {
      toast({ title: "NDA settings saved" });
      setBindingInviteId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] });
    },
    onError: (err: any) => toast({ title: "Failed to save NDA settings", description: err?.message, variant: "destructive" }),
  });

  const createAgreementMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/nda/agreements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newAgreementName, description: newAgreementDesc || null }),
      });
      return res;
    },
    onSuccess: () => {
      toast({ title: "Agreement created" });
      setShowCreateAgreement(false);
      setNewAgreementName("");
      setNewAgreementDesc("");
      queryClient.invalidateQueries({ queryKey: ["/api/admin/nda/agreements"] });
    },
    onError: (err: any) => toast({ title: "Failed to create agreement", description: err?.message, variant: "destructive" }),
  });

  const createVersionMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/nda/versions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agreementId: createVersionAgreementId, contentText: newVersionText, versionNumber: newVersionNumber }),
      });
      return res;
    },
    onSuccess: () => {
      toast({ title: "NDA version created" });
      setShowCreateVersion(false);
      setNewVersionText("");
      setCreateVersionAgreementId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/nda/versions"] });
    },
    onError: (err: any) => toast({ title: "Failed to create version", description: err?.message, variant: "destructive" }),
  });

  const revokeVersionMutation = useMutation({
    mutationFn: async () => {
      await adminFetch(`/api/admin/nda/versions/${revokeVersionId}/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: revokeReason }),
      });
    },
    onSuccess: () => {
      toast({ title: "Version revoked" });
      setRevokeVersionId(null);
      setRevokeReason("");
      queryClient.invalidateQueries({ queryKey: ["/api/admin/nda/versions"] });
    },
    onError: (err: any) => toast({ title: "Failed to revoke version", description: err?.message, variant: "destructive" }),
  });

  const toggleAgreementActiveMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: number; isActive: boolean }) => {
      await adminFetch(`/api/admin/nda/agreements/${id}/active`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/nda/agreements"] });
    },
    onError: (err: any) => toast({ title: "Failed to update agreement", description: err?.message, variant: "destructive" }),
  });

  const loadTemplate = async () => {
    setLoadingTemplate(true);
    try {
      const res = await adminFetch("/api/admin/nda/template");
      const data = await res.json();
      setNewVersionText(data.template ?? "");
    } catch {
      toast({ title: "Failed to load template", variant: "destructive" });
    } finally {
      setLoadingTemplate(false);
    }
  };

  const handleExportCsv = () => {
    window.open("/api/admin/nda/acceptances/export", "_blank");
  };

  const handleDownloadArtifact = (eventId: number) => {
    window.open(`/api/admin/nda/acceptances/${eventId}/artifact`, "_blank");
  };

  const agreements: NdaAgreement[] = agreementsData?.agreements ?? [];
  const versions: NdaVersion[] = versionsData?.versions ?? [];
  const acceptances: NdaAcceptanceEvent[] = acceptancesData?.events ?? [];

  const panelStyle = {
    background: "rgba(8,12,20,0.60)",
    border: "1px solid rgba(0,229,255,0.10)",
  };

  return (
    <div className="space-y-6" data-testid="page-nda-panel">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Shield className="w-5 h-5" style={{ color: "rgba(251,191,36,0.80)" }} />
            <span className="font-orbitron text-sm tracking-[0.15em] uppercase" style={{ color: "rgba(229,233,240,0.90)" }}>NDA Enforcement</span>
          </div>
          <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.45)" }}>
            Manage confidentiality agreements, versioned text, and immutable acceptance records
          </div>
        </div>
        <div className="flex gap-2">
          <Button data-testid="button-nda-export-csv" onClick={handleExportCsv} variant="outline" size="sm"
            className="text-xs font-mono gap-1.5" style={{ border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.70)" }}>
            <Download className="w-3.5 h-3.5" />Export Acceptance Log
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 rounded-lg p-1" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(0,229,255,0.08)" }}>
        {(["agreements", "versions", "acceptances", "invites"] as const).map(tab => (
          <button
            key={tab}
            data-testid={`tab-nda-${tab}`}
            onClick={() => setActiveTab(tab)}
            className={`flex-1 py-2 text-xs font-mono rounded-md transition-all uppercase tracking-widest ${activeTab === tab ? "text-[rgba(0,229,255,0.90)]" : "text-white/40 hover:text-white/60"}`}
            style={activeTab === tab ? { background: "rgba(0,229,255,0.10)" } : {}}
          >
            {tab === "agreements" ? "Agreements" : tab === "versions" ? "Versions" : tab === "acceptances" ? "Acceptances" : "Invite Setup"}
          </button>
        ))}
      </div>

      {/* ─── AGREEMENTS TAB ─── */}
      {activeTab === "agreements" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button data-testid="button-nda-create-agreement" onClick={() => setShowCreateAgreement(p => !p)} size="sm"
              className="text-xs font-mono gap-1.5" style={{ background: "rgba(0,229,255,0.12)", border: "1px solid rgba(0,229,255,0.20)", color: "rgba(0,229,255,0.85)" }}>
              <Plus className="w-3.5 h-3.5" />New Agreement
            </Button>
          </div>

          {showCreateAgreement && (
            <div className="rounded-xl p-4 space-y-3" style={panelStyle}>
              <div className="text-xs font-mono uppercase tracking-wider mb-2" style={{ color: "rgba(0,229,255,0.70)" }}>New Agreement</div>
              <div>
                <label className="text-[11px] font-mono mb-1 block" style={{ color: "rgba(229,233,240,0.55)" }}>Agreement Name *</label>
                <input data-testid="input-nda-agreement-name" value={newAgreementName} onChange={e => setNewAgreementName(e.target.value)}
                  className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
                  style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(0,229,255,0.12)", color: "rgba(229,233,240,0.85)", fontSize: "16px" }}
                  placeholder="e.g. RESONANCE Evaluation NDA v1" />
              </div>
              <div>
                <label className="text-[11px] font-mono mb-1 block" style={{ color: "rgba(229,233,240,0.55)" }}>Description</label>
                <input data-testid="input-nda-agreement-desc" value={newAgreementDesc} onChange={e => setNewAgreementDesc(e.target.value)}
                  className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
                  style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(0,229,255,0.12)", color: "rgba(229,233,240,0.85)", fontSize: "16px" }}
                  placeholder="Optional description" />
              </div>
              <div className="flex gap-2">
                <Button data-testid="button-nda-save-agreement" onClick={() => createAgreementMutation.mutate()} disabled={!newAgreementName.trim() || createAgreementMutation.isPending} size="sm"
                  className="text-xs font-mono gap-1.5" style={{ background: "rgba(34,197,94,0.80)", color: "#000" }}>
                  {createAgreementMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}Save
                </Button>
                <Button onClick={() => setShowCreateAgreement(false)} size="sm" variant="outline" className="text-xs font-mono"
                  style={{ border: "1px solid rgba(255,255,255,0.10)", color: "rgba(229,233,240,0.45)" }}>Cancel</Button>
              </div>
            </div>
          )}

          {agreementsLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin" style={{ color: "rgba(0,229,255,0.60)" }} />
            </div>
          ) : agreements.length === 0 ? (
            <div className="rounded-xl p-8 text-center" style={panelStyle}>
              <Shield className="w-8 h-8 mx-auto mb-3 opacity-30" />
              <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>No NDA agreements yet. Create one above.</div>
            </div>
          ) : (
            <div className="space-y-3">
              {agreements.map(a => (
                <div key={a.id} className="rounded-xl p-4" style={panelStyle} data-testid={`card-nda-agreement-${a.id}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="font-mono text-sm font-medium" style={{ color: "rgba(229,233,240,0.90)" }}>{a.name}</span>
                        <Badge variant="outline" className={`text-[10px] font-mono ${a.isActive ? "border-green-500/30 text-green-400/70" : "border-red-500/30 text-red-400/70"}`}>
                          {a.isActive ? "ACTIVE" : "INACTIVE"}
                        </Badge>
                        <span className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>ID:{a.id}</span>
                      </div>
                      {a.description && (
                        <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.50)" }}>{a.description}</div>
                      )}
                      <div className="text-[10px] font-mono mt-1" style={{ color: "rgba(229,233,240,0.35)" }}>
                        Created {new Date(a.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <button
                      data-testid={`button-toggle-agreement-${a.id}`}
                      onClick={() => toggleAgreementActiveMutation.mutate({ id: a.id, isActive: !a.isActive })}
                      className="text-[10px] font-mono flex items-center gap-1.5 transition-colors px-2 py-1 rounded"
                      style={{ border: "1px solid rgba(255,255,255,0.10)", color: a.isActive ? "rgba(239,68,68,0.65)" : "rgba(34,197,94,0.65)" }}
                    >
                      {a.isActive ? <><X className="w-3 h-3" />Deactivate</> : <><Check className="w-3 h-3" />Activate</>}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ─── VERSIONS TAB ─── */}
      {activeTab === "versions" && (
        <div className="space-y-4">
          <div className="flex justify-end gap-2">
            <Button data-testid="button-nda-create-version" onClick={() => setShowCreateVersion(p => !p)} size="sm"
              className="text-xs font-mono gap-1.5" style={{ background: "rgba(0,229,255,0.12)", border: "1px solid rgba(0,229,255,0.20)", color: "rgba(0,229,255,0.85)" }}>
              <Plus className="w-3.5 h-3.5" />New Version
            </Button>
          </div>

          {showCreateVersion && (
            <div className="rounded-xl p-4 space-y-3" style={panelStyle}>
              <div className="text-xs font-mono uppercase tracking-wider mb-2" style={{ color: "rgba(0,229,255,0.70)" }}>New NDA Version</div>
              <div className="flex gap-3 flex-wrap">
                <div className="flex-1 min-w-[160px]">
                  <label className="text-[11px] font-mono mb-1 block" style={{ color: "rgba(229,233,240,0.55)" }}>Agreement *</label>
                  <select data-testid="select-nda-version-agreement" value={createVersionAgreementId ?? ""}
                    onChange={e => setCreateVersionAgreementId(e.target.value ? parseInt(e.target.value, 10) : null)}
                    className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
                    style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(0,229,255,0.12)", color: "rgba(229,233,240,0.85)" }}>
                    <option value="">Select agreement...</option>
                    {agreements.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
                <div className="w-24">
                  <label className="text-[11px] font-mono mb-1 block" style={{ color: "rgba(229,233,240,0.55)" }}>Version #</label>
                  <input data-testid="input-nda-version-number" type="number" min={1} value={newVersionNumber}
                    onChange={e => setNewVersionNumber(parseInt(e.target.value, 10) || 1)}
                    className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
                    style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(0,229,255,0.12)", color: "rgba(229,233,240,0.85)" }} />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>Agreement Text *</label>
                  <button data-testid="button-nda-load-template" onClick={loadTemplate} disabled={loadingTemplate}
                    className="text-[10px] font-mono flex items-center gap-1 transition-colors"
                    style={{ color: "rgba(0,229,255,0.60)" }}>
                    {loadingTemplate ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                    Load default template
                  </button>
                </div>
                <textarea data-testid="textarea-nda-version-text" value={newVersionText} onChange={e => setNewVersionText(e.target.value)}
                  rows={14} className="w-full rounded-lg px-3 py-2 text-xs font-mono focus:outline-none resize-y"
                  style={{ background: "rgba(4,6,10,0.80)", border: "1px solid rgba(0,229,255,0.10)", color: "rgba(200,210,220,0.80)", lineHeight: "1.6" }}
                  placeholder="Paste or type the full agreement text here..." />
              </div>
              {newVersionText.trim() && (
                <div className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
                  <Hash className="w-3 h-3 inline mr-1" />
                  Content will be SHA-256 hashed at save time for tamper-evidence.
                </div>
              )}
              <div className="flex gap-2">
                <Button data-testid="button-nda-save-version" onClick={() => createVersionMutation.mutate()}
                  disabled={!createVersionAgreementId || !newVersionText.trim() || createVersionMutation.isPending} size="sm"
                  className="text-xs font-mono gap-1.5" style={{ background: "rgba(34,197,94,0.80)", color: "#000" }}>
                  {createVersionMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}Save Version
                </Button>
                <Button onClick={() => { setShowCreateVersion(false); setNewVersionText(""); }} size="sm" variant="outline" className="text-xs font-mono"
                  style={{ border: "1px solid rgba(255,255,255,0.10)", color: "rgba(229,233,240,0.45)" }}>Cancel</Button>
              </div>
            </div>
          )}

          {versionsLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin" style={{ color: "rgba(0,229,255,0.60)" }} />
            </div>
          ) : versions.length === 0 ? (
            <div className="rounded-xl p-8 text-center" style={panelStyle}>
              <FileText className="w-8 h-8 mx-auto mb-3 opacity-30" />
              <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>No NDA versions yet. Create an agreement first, then add versions.</div>
            </div>
          ) : (
            <div className="space-y-3">
              {versions.map(v => (
                <div key={v.id} className="rounded-xl" style={panelStyle} data-testid={`card-nda-version-${v.id}`}>
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className="font-mono text-sm font-medium" style={{ color: "rgba(229,233,240,0.90)" }}>Version {v.versionNumber}</span>
                          <span className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>ID:{v.id} · Agreement:{v.agreementId}</span>
                          {v.isRevoked ? (
                            <Badge variant="outline" className="text-[10px] font-mono border-red-500/30 text-red-400/70">REVOKED</Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] font-mono border-green-500/30 text-green-400/70">ACTIVE</Badge>
                          )}
                          <span className="text-[10px] font-mono" style={{ color: "rgba(0,229,255,0.55)" }}>
                            {v.acceptanceCount} acceptance{v.acceptanceCount !== 1 ? "s" : ""}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
                          <span>Effective: {new Date(v.effectiveDate).toLocaleDateString()}</span>
                          <HashBadge hash={v.contentHash} />
                        </div>
                        {v.isRevoked && v.revokedReason && (
                          <div className="mt-1 text-[10px] font-mono" style={{ color: "rgba(239,68,68,0.65)" }}>
                            Revoked: {v.revokedReason}
                          </div>
                        )}
                      </div>
                      <div className="flex gap-2 flex-none">
                        <button
                          data-testid={`button-nda-expand-version-${v.id}`}
                          onClick={() => setExpandedVersionId(expandedVersionId === v.id ? null : v.id)}
                          className="text-[10px] font-mono flex items-center gap-1 transition-colors px-2 py-1 rounded"
                          style={{ border: "1px solid rgba(255,255,255,0.08)", color: "rgba(229,233,240,0.45)" }}>
                          {expandedVersionId === v.id ? <><ChevronUp className="w-3 h-3" />Collapse</> : <><Eye className="w-3 h-3" />Preview</>}
                        </button>
                        {!v.isRevoked && (
                          <button
                            data-testid={`button-nda-revoke-version-${v.id}`}
                            onClick={() => setRevokeVersionId(v.id)}
                            className="text-[10px] font-mono flex items-center gap-1 transition-colors px-2 py-1 rounded"
                            style={{ border: "1px solid rgba(239,68,68,0.20)", color: "rgba(239,68,68,0.65)" }}>
                            <Lock className="w-3 h-3" />Revoke
                          </button>
                        )}
                      </div>
                    </div>

                    {expandedVersionId === v.id && (
                      <div className="mt-3 rounded-lg overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.08)" }}>
                        <div className="text-[10px] font-mono uppercase tracking-wider px-3 py-2" style={{ background: "rgba(0,229,255,0.04)", color: "rgba(0,229,255,0.55)" }}>
                          Agreement Text Snapshot
                        </div>
                        <div className="p-3 text-[11px] font-mono whitespace-pre-wrap overflow-y-auto max-h-64" style={{ background: "rgba(4,6,10,0.80)", color: "rgba(200,210,220,0.70)", lineHeight: "1.6" }}>
                          {v.contentText}
                        </div>
                      </div>
                    )}

                    {revokeVersionId === v.id && (
                      <div className="mt-3 p-3 rounded-lg space-y-2" style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.15)" }}>
                        <div className="text-[11px] font-mono" style={{ color: "rgba(239,68,68,0.80)" }}>
                          <AlertTriangle className="w-3 h-3 inline mr-1" />
                          Revoking this version prevents future use but does not invalidate existing acceptances.
                          {v.acceptanceCount > 0 && ` (${v.acceptanceCount} existing acceptance${v.acceptanceCount !== 1 ? "s" : ""} remain valid)`}
                        </div>
                        <input data-testid={`input-nda-revoke-reason-${v.id}`} value={revokeReason} onChange={e => setRevokeReason(e.target.value)}
                          placeholder="Revocation reason (required)"
                          className="w-full rounded-lg px-3 py-2 text-xs font-mono focus:outline-none"
                          style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(239,68,68,0.20)", color: "rgba(229,233,240,0.75)", fontSize: "16px" }} />
                        <div className="flex gap-2">
                          <Button data-testid={`button-nda-confirm-revoke-${v.id}`} onClick={() => revokeVersionMutation.mutate()}
                            disabled={!revokeReason.trim() || revokeVersionMutation.isPending} size="sm"
                            className="text-xs font-mono" style={{ background: "rgba(239,68,68,0.70)", color: "#fff" }}>
                            {revokeVersionMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null}Confirm Revoke
                          </Button>
                          <Button onClick={() => { setRevokeVersionId(null); setRevokeReason(""); }} size="sm" variant="outline" className="text-xs font-mono"
                            style={{ border: "1px solid rgba(255,255,255,0.08)", color: "rgba(229,233,240,0.45)" }}>Cancel</Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ─── ACCEPTANCES TAB ─── */}
      {activeTab === "acceptances" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.45)" }}>
              {acceptances.length} acceptance record{acceptances.length !== 1 ? "s" : ""} — all records are immutable
            </div>
            <Button data-testid="button-nda-export-csv-tab" onClick={handleExportCsv} size="sm"
              className="text-xs font-mono gap-1.5" style={{ background: "rgba(0,229,255,0.10)", border: "1px solid rgba(0,229,255,0.18)", color: "rgba(0,229,255,0.75)" }}>
              <Download className="w-3.5 h-3.5" />Export CSV
            </Button>
          </div>

          {acceptancesLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin" style={{ color: "rgba(0,229,255,0.60)" }} />
            </div>
          ) : acceptances.length === 0 ? (
            <div className="rounded-xl p-8 text-center" style={panelStyle}>
              <Check className="w-8 h-8 mx-auto mb-3 opacity-30" />
              <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>No acceptance records yet.</div>
            </div>
          ) : (
            <div className="space-y-2">
              {acceptances.map(e => (
                <div key={e.id} className="rounded-xl p-4" style={panelStyle} data-testid={`card-nda-acceptance-${e.id}`}>
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="font-mono text-[11px]" style={{ color: "rgba(34,197,94,0.80)" }}>
                          <Check className="w-3 h-3 inline mr-1" />ACCEPTED
                        </span>
                        {e.accessTierGranted && (
                          <Badge variant="outline" className="text-[10px] font-mono border-amber-500/25 text-amber-400/70">
                            {ACCESS_TIER_LABELS[e.accessTierGranted] ?? e.accessTierGranted}
                          </Badge>
                        )}
                        <span className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
                          v{e.ndaVersionId} · invite:{e.inviteCodeId} · session:{e.userSessionId ?? "—"}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono mb-1" style={{ color: "rgba(229,233,240,0.50)" }}>
                        {new Date(e.acceptedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "long" })}
                        {e.ipAddress && <span className="ml-2">· {e.ipAddress}</span>}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <HashBadge hash={e.acceptanceHash} />
                        <span className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.30)" }}>
                          Event: {e.acceptanceEventId.slice(0, 16)}…
                        </span>
                      </div>
                    </div>
                    <button
                      data-testid={`button-nda-download-artifact-${e.id}`}
                      onClick={() => handleDownloadArtifact(e.id)}
                      className="text-[10px] font-mono flex items-center gap-1.5 transition-colors px-2 py-1.5 rounded flex-none"
                      style={{ border: "1px solid rgba(251,191,36,0.18)", color: "rgba(251,191,36,0.70)" }}>
                      <Download className="w-3 h-3" />Legal Artifact
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ─── INVITE SETUP TAB ─── */}
      {activeTab === "invites" && (() => {
        const invites: InviteCode[] = Array.isArray(invitesData) ? invitesData : [];
        return (
          <div className="space-y-4">
            <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
              Bind NDA agreements to invite codes. When NDA is required, users must accept before accessing the system (if block-before-access is enabled) or before running analyses (server-enforced).
            </div>

            {invitesLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin" style={{ color: "rgba(0,229,255,0.60)" }} />
              </div>
            ) : invites.length === 0 ? (
              <div className="rounded-xl p-8 text-center" style={panelStyle}>
                <Link2 className="w-8 h-8 mx-auto mb-3 opacity-30" />
                <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>No invite codes found. Create invite codes first.</div>
              </div>
            ) : (
              <div className="space-y-3">
                {invites.map((inv: InviteCode) => (
                  <div key={inv.id} className="rounded-xl p-4" style={panelStyle} data-testid={`card-invite-nda-${inv.id}`}>
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className="font-mono text-sm font-medium" style={{ color: "rgba(229,233,240,0.90)" }}>{inv.code}</span>
                          {inv.label && <span className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.50)" }}>{inv.label}</span>}
                          {inv.ndaRequired ? (
                            <Badge variant="outline" className="text-[10px] font-mono border-amber-500/30 text-amber-400/70">NDA REQUIRED</Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] font-mono border-white/10 text-white/30">NO NDA</Badge>
                          )}
                          {inv.ndaRequired && inv.ndaAccessTier && (
                            <Badge variant="outline" className="text-[10px] font-mono border-cyan-500/25 text-cyan-400/60">
                              {ACCESS_TIER_LABELS[inv.ndaAccessTier] ?? inv.ndaAccessTier}
                            </Badge>
                          )}
                          {inv.ndaRequired && (
                            <span className="text-[10px] font-mono" style={{ color: inv.ndaBlockBeforeAccess ? "rgba(239,68,68,0.65)" : "rgba(34,197,94,0.65)" }}>
                              {inv.ndaBlockBeforeAccess ? "BLOCKS ACCESS" : "SERVER-GATED"}
                            </span>
                          )}
                        </div>
                        {inv.ndaRequired && inv.ndaVersionId && (
                          <div className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
                            NDA Version ID: {inv.ndaVersionId}
                          </div>
                        )}
                      </div>
                      <button
                        data-testid={`button-invite-nda-configure-${inv.id}`}
                        onClick={() => {
                          if (bindingInviteId === inv.id) {
                            setBindingInviteId(null);
                          } else {
                            setBindingInviteId(inv.id);
                            setBindNdaRequired(inv.ndaRequired);
                            setBindNdaVersionId(inv.ndaVersionId);
                            setBindNdaAccessTier(inv.ndaAccessTier ?? "nda_demo");
                            setBindNdaBlockBeforeAccess(inv.ndaBlockBeforeAccess);
                          }
                        }}
                        className="text-[10px] font-mono flex items-center gap-1.5 transition-colors px-2 py-1.5 rounded flex-none"
                        style={{ border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.65)" }}>
                        <Link2 className="w-3 h-3" />{bindingInviteId === inv.id ? "Close" : "Configure"}
                      </button>
                    </div>

                    {bindingInviteId === inv.id && (
                      <div className="mt-4 p-3 rounded-lg space-y-3" style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.10)" }}>
                        <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.65)" }}>NDA Settings for {inv.code}</div>

                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              data-testid={`checkbox-invite-nda-required-${inv.id}`}
                              type="checkbox"
                              checked={bindNdaRequired}
                              onChange={e => setBindNdaRequired(e.target.checked)}
                              className="rounded"
                            />
                            <span className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.75)" }}>NDA Required</span>
                          </label>
                        </div>

                        {bindNdaRequired && (
                          <>
                            <div>
                              <label className="text-[11px] font-mono mb-1 block" style={{ color: "rgba(229,233,240,0.55)" }}>NDA Version</label>
                              <select
                                data-testid={`select-invite-nda-version-${inv.id}`}
                                value={bindNdaVersionId ?? ""}
                                onChange={e => setBindNdaVersionId(e.target.value ? parseInt(e.target.value, 10) : null)}
                                className="w-full rounded-lg px-3 py-2 text-xs font-mono focus:outline-none"
                                style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(0,229,255,0.12)", color: "rgba(229,233,240,0.85)" }}>
                                {/* "None" is omitted — backend rejects ndaRequired=true without a version */}
                                {(versionsData?.versions ?? []).filter((v: NdaVersion) => !v.isRevoked).map((v: NdaVersion) => (
                                  <option key={v.id} value={v.id}>Version {v.versionNumber} (ID:{v.id}) — Agreement {v.agreementId}</option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="text-[11px] font-mono mb-1 block" style={{ color: "rgba(229,233,240,0.55)" }}>Access Tier Granted on Acceptance</label>
                              <select
                                data-testid={`select-invite-nda-tier-${inv.id}`}
                                value={bindNdaAccessTier}
                                onChange={e => setBindNdaAccessTier(e.target.value)}
                                className="w-full rounded-lg px-3 py-2 text-xs font-mono focus:outline-none"
                                style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(0,229,255,0.12)", color: "rgba(229,233,240,0.85)" }}>
                                {Object.entries(ACCESS_TIER_LABELS).filter(([k]) => k !== "public").map(([k, label]) => (
                                  <option key={k} value={k}>{label}</option>
                                ))}
                              </select>
                            </div>

                            <div className="flex items-center gap-3">
                              <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                  data-testid={`checkbox-invite-nda-block-${inv.id}`}
                                  type="checkbox"
                                  checked={bindNdaBlockBeforeAccess}
                                  onChange={e => setBindNdaBlockBeforeAccess(e.target.checked)}
                                  className="rounded"
                                />
                                <span className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.75)" }}>Block access before acceptance</span>
                              </label>
                              <span className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
                                {bindNdaBlockBeforeAccess ? "Hard gate: user cannot reach the app at all" : "Soft gate: UI accessible, operations server-blocked"}
                              </span>
                            </div>
                          </>
                        )}

                        <div className="flex gap-2 pt-1">
                          <Button
                            data-testid={`button-invite-nda-save-${inv.id}`}
                            onClick={() => bindNdaMutation.mutate({ id: inv.id })}
                            disabled={bindNdaMutation.isPending}
                            size="sm"
                            className="text-xs font-mono gap-1.5"
                            style={{ background: "rgba(34,197,94,0.80)", color: "#000" }}>
                            {bindNdaMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}Save
                          </Button>
                          <Button
                            onClick={() => setBindingInviteId(null)}
                            size="sm" variant="outline" className="text-xs font-mono"
                            style={{ border: "1px solid rgba(255,255,255,0.10)", color: "rgba(229,233,240,0.45)" }}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
