import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Shield, CheckCircle2, AlertTriangle, XCircle,
  Copy, Download, ExternalLink, Loader2, Lock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { CERTIFIED_DEFINITION } from "@/lib/copy-constants";

interface CertifiedRecordData {
  recordId: string;
  publicationState: string;
  certificationTimestamp: string;
  proofRootHash: string | null;
  verificationUrl: string;
  canonicalPayload: Record<string, unknown>;
  createdAt: string;
  runId: string | null;
  provider: string | null;
  routeProfile: string | null;
  integrityScore: number | null;
  certificationStatusLabel: string | null;
  verificationId: string | null;
}

interface HmacVerifyResult {
  intact: boolean;
  recordId: string;
  storedHmac: string;
  computedHmac: string;
  verifiedAt: string;
}

function PublicationBadge({ state }: { state: string }) {
  const s = (state || "").toLowerCase();
  if (s === "certified") {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold tracking-widest border"
        style={{ background: "rgba(45,212,216,0.1)", borderColor: "rgba(45,212,216,0.5)", color: "#2DD4D8" }}
        data-testid="badge-publication-state"
      >
        <CheckCircle2 className="w-3.5 h-3.5" /> CERTIFIED
      </span>
    );
  }
  if (s === "advisory") {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold tracking-widest border"
        style={{ background: "rgba(245,158,11,0.1)", borderColor: "rgba(245,158,11,0.5)", color: "#f59e0b" }}
        data-testid="badge-publication-state"
      >
        <AlertTriangle className="w-3.5 h-3.5" /> ADVISORY
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold tracking-widest border"
      style={{ background: "rgba(239,68,68,0.1)", borderColor: "rgba(239,68,68,0.5)", color: "#ef4444" }}
      data-testid="badge-publication-state"
    >
      <XCircle className="w-3.5 h-3.5" /> {state.toUpperCase()}
    </span>
  );
}

function MetaField({ label, value, mono = false }: { label: string; value: string | null | undefined; mono?: boolean }) {
  if (!value) return null;
  return (
    <div
      className="rounded-lg p-4"
      style={{ background: "#0a1520", border: "1px solid rgba(45,212,216,0.12)" }}
    >
      <div
        className="text-xs uppercase tracking-widest mb-1"
        style={{ color: "rgba(205,214,244,0.45)", letterSpacing: "0.12em" }}
      >
        {label}
      </div>
      <div
        className={`text-sm break-all ${mono ? "font-mono" : ""}`}
        style={{ color: "#cdd6f4" }}
      >
        {value}
      </div>
    </div>
  );
}

export default function CertifiedRecordPage() {
  const { recordId } = useParams<{ recordId: string }>();
  const { toast } = useToast();
  const [verifyState, setVerifyState] = useState<"idle" | "loading" | "intact" | "tampered" | "error">("idle");
  const [verifyResult, setVerifyResult] = useState<HmacVerifyResult | null>(null);
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading, error } = useQuery<CertifiedRecordData>({
    queryKey: ["/api/shared-records", recordId],
    queryFn: async () => {
      const res = await fetch(`/api/shared-records/${recordId}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Not found" }));
        throw new Error(err.message || "Record not found");
      }
      return res.json();
    },
    enabled: !!recordId,
    retry: false,
  });

  const handleVerify = async () => {
    if (!recordId) return;
    setVerifyState("loading");
    setVerifyResult(null);
    try {
      const res = await fetch(`/api/shared-records/${recordId}/verify`);
      if (!res.ok) throw new Error("Verification request failed");
      const result: HmacVerifyResult = await res.json();
      setVerifyResult(result);
      setVerifyState(result.intact ? "intact" : "tampered");
    } catch (err) {
      setVerifyState("error");
      toast({ title: "Verification failed", description: String((err as Error)?.message || err), variant: "destructive" });
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    toast({ title: "Link copied", description: "Shareable record URL copied to clipboard." });
  };

  const handleDownloadExport = async () => {
    if (!recordId || downloading) return;
    setDownloading(true);
    try {
      const res = await fetch(`/api/shared-records/${recordId}/export`);
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `resonance-certified-record-${recordId}.html`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({ title: "Exported", description: "Open the HTML file in any browser to view and verify offline." });
    } catch (err) {
      toast({ title: "Export failed", description: String((err as Error)?.message || err), variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  const outputSnippet = (data?.canonicalPayload?.outputSnippet as string | null) ?? null;

  return (
    <div
      className="min-h-screen px-4 py-12"
      style={{ background: "#060d14" }}
      data-testid="page-certified-record"
    >
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <div
            className="text-xs uppercase tracking-widest mb-3"
            style={{ color: "rgba(45,212,216,0.45)", letterSpacing: "0.3em" }}
          >
            RESONANCE Runtime Engine
          </div>
          <h1 className="text-2xl font-bold text-white mb-2" title={CERTIFIED_DEFINITION}>Certified Analysis Record</h1>
          <p className="text-sm" style={{ color: "rgba(205,214,244,0.55)" }}>
            This record is cryptographically signed and tamper-evident. No RESONANCE account required to verify.
          </p>
          <p className="text-xs mt-2" style={{ color: "rgba(205,214,244,0.38)" }}>
            {CERTIFIED_DEFINITION}
          </p>
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="flex items-center justify-center py-20" data-testid="loading-record">
            <Loader2 className="w-7 h-7 animate-spin" style={{ color: "#2DD4D8" }} />
          </div>
        )}

        {/* Error */}
        {!isLoading && (error || !data) && (
          <div
            className="rounded-xl p-8 text-center"
            style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.2)" }}
            data-testid="error-record-not-found"
          >
            <XCircle className="w-10 h-10 mx-auto mb-3" style={{ color: "#ef4444" }} />
            <p className="text-white font-semibold mb-1">Record Not Found</p>
            <p className="text-sm" style={{ color: "rgba(205,214,244,0.5)" }}>
              This record may have been revoked, or the URL may be incorrect.
            </p>
          </div>
        )}

        {/* Content */}
        {data && (
          <>
            {/* Publication state + run ID */}
            <div
              className="rounded-xl p-5 mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
              style={{ background: "#0a1520", border: "1px solid rgba(45,212,216,0.15)" }}
              data-testid="section-record-header"
            >
              <div className="flex items-center gap-3">
                <PublicationBadge state={data.publicationState} />
                {data.runId && (
                  <span className="text-sm font-mono" style={{ color: "rgba(205,214,244,0.5)" }}>
                    {data.runId}
                  </span>
                )}
              </div>
              {data.integrityScore !== null && (
                <div className="text-right">
                  <div className="text-xs uppercase tracking-widest mb-0.5" style={{ color: "rgba(205,214,244,0.4)" }}>
                    Integrity Score
                  </div>
                  <div className="text-xl font-bold" style={{ color: "#2DD4D8" }}>
                    {(data.integrityScore * 100).toFixed(0)}%
                  </div>
                </div>
              )}
            </div>

            {/* Meta fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
              <MetaField label="Record ID" value={data.recordId} mono />
              <MetaField label="Certified At" value={new Date(data.certificationTimestamp).toUTCString()} mono />
              {data.provider && <MetaField label="AI Provider" value={data.provider.toUpperCase()} />}
              {data.routeProfile && <MetaField label="Route Profile" value={data.routeProfile} />}
              {data.proofRootHash && (
                <MetaField label="Proof Root Hash" value={`${data.proofRootHash.slice(0, 32)}…`} mono />
              )}
              {data.verificationId && (
                <MetaField label="Verification ID" value={data.verificationId} mono />
              )}
            </div>

            {/* Output snippet */}
            {outputSnippet && (
              <div
                className="rounded-xl p-5 mb-6"
                style={{ background: "#0a1520", border: "1px solid rgba(45,212,216,0.12)" }}
                data-testid="section-output-snippet"
              >
                <div
                  className="text-xs uppercase tracking-widest mb-3"
                  style={{ color: "rgba(205,214,244,0.45)", letterSpacing: "0.12em" }}
                >
                  Analysis Output (signed excerpt)
                </div>
                <p
                  className="text-sm leading-relaxed whitespace-pre-wrap"
                  style={{ color: "#cdd6f4" }}
                  data-testid="text-output-snippet"
                >
                  {outputSnippet}
                </p>
              </div>
            )}

            {/* HMAC Integrity Verification */}
            <div
              className="rounded-xl p-5 mb-6"
              style={{ background: "#0a1520", border: "1px solid rgba(45,212,216,0.15)" }}
              data-testid="section-integrity-check"
            >
              <div className="flex items-center gap-2 mb-3">
                <Lock className="w-4 h-4" style={{ color: "#2DD4D8" }} />
                <span
                  className="text-xs uppercase tracking-widest font-semibold"
                  style={{ color: "rgba(45,212,216,0.8)", letterSpacing: "0.12em" }}
                >
                  Tamper-Evident Signature
                </span>
              </div>
              <p
                className="text-xs mb-4"
                style={{ color: "rgba(205,214,244,0.5)", lineHeight: "1.6" }}
              >
                RESONANCE signs each record with an HMAC-SHA256 over the canonical payload fields.
                Click below to re-verify the signature server-side.
              </p>

              <Button
                variant="outline"
                size="sm"
                onClick={handleVerify}
                disabled={verifyState === "loading"}
                className="gap-2 text-sm"
                style={{ borderColor: "rgba(45,212,216,0.25)", color: "rgba(45,212,216,0.8)" }}
                data-testid="button-verify-hmac"
              >
                {verifyState === "loading" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Shield className="w-3.5 h-3.5" />
                )}
                Verify Integrity
              </Button>

              {verifyState === "intact" && verifyResult && (
                <div
                  className="mt-4 rounded-lg p-4 flex items-start gap-3"
                  style={{ background: "rgba(45,212,216,0.06)", border: "1px solid rgba(45,212,216,0.25)" }}
                  data-testid="result-verify-intact"
                >
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#2DD4D8" }} />
                  <div>
                    <p className="text-sm font-semibold" style={{ color: "#2DD4D8" }}>Integrity verified</p>
                    <p className="text-xs mt-0.5" style={{ color: "rgba(205,214,244,0.55)" }}>
                      Record has not been tampered with. Verified at {new Date(verifyResult.verifiedAt).toUTCString()}.
                    </p>
                    <p className="text-xs mt-1 font-mono break-all" style={{ color: "rgba(45,212,216,0.5)" }}>
                      HMAC: {verifyResult.storedHmac}
                    </p>
                  </div>
                </div>
              )}

              {verifyState === "tampered" && (
                <div
                  className="mt-4 rounded-lg p-4 flex items-start gap-3"
                  style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.3)" }}
                  data-testid="result-verify-tampered"
                >
                  <XCircle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#ef4444" }} />
                  <div>
                    <p className="text-sm font-semibold" style={{ color: "#ef4444" }}>Integrity check failed</p>
                    <p className="text-xs mt-0.5" style={{ color: "rgba(205,214,244,0.55)" }}>
                      The HMAC signature does not match. This record may have been modified.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex flex-wrap gap-3 mb-6" data-testid="section-record-actions">
              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyLink}
                className="gap-2 text-sm"
                style={{ borderColor: "rgba(45,212,216,0.2)", color: "rgba(45,212,216,0.7)" }}
                data-testid="button-copy-record-link"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Link
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadExport}
                disabled={downloading}
                className="gap-2 text-sm"
                style={{ borderColor: "rgba(45,212,216,0.2)", color: "rgba(45,212,216,0.7)" }}
                data-testid="button-download-record-export"
              >
                {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Download Offline Copy
              </Button>
              {data.verificationId && (
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="gap-2 text-sm"
                  style={{ borderColor: "rgba(45,212,216,0.2)", color: "rgba(45,212,216,0.7)" }}
                  data-testid="link-view-session"
                >
                  <a href={`/v/${data.verificationId}`} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="w-3.5 h-3.5" /> View Session
                  </a>
                </Button>
              )}
            </div>

            {/* Footer */}
            <div
              className="text-center text-xs pt-6 mt-2"
              style={{ color: "rgba(205,214,244,0.3)", borderTop: "1px solid rgba(45,212,216,0.08)" }}
            >
              Generated by RESONANCE Runtime Engine &bull; Controlled AI, Certified Output
            </div>
          </>
        )}
      </div>
    </div>
  );
}
