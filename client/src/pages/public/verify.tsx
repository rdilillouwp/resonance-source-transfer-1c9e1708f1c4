// terminal-writer-uniqueness-allow-file: Task #1058 — public verify page is a
// React component that READS verify-endpoint payloads for display. The client
// never writes terminal columns.
import { useState } from "react";
import { Shield, CheckCircle2, XCircle, Loader2, Hash, FileCheck, Code } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { NarrationSidebar } from "@/components/shared/narration-sidebar";
import type { NarrationEntry, PublicResponse } from "@shared/canonical-types";
import type { ArtifactDocument } from "@shared/artifact-contract";
import { PublicResponseCard } from "@/components/PublicResponseCard";

export default function VerifyPage() {
  const [sessionId, setSessionId] = useState("");
  const [manualJson, setManualJson] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [verifyState, setVerifyState] = useState<"idle" | "loading" | "valid" | "invalid" | "withheld">("idle");
  const [verifyDetails, setVerifyDetails] = useState<string | null>(null);
  // Task #940: structured withheld envelope returned by `/verify/:id` when
  // the underlying session is held back. Drives the badge + main line +
  // matching "why we held this back" reason line under the badge.
  const [withheldEnvelope, setWithheldEnvelope] = useState<{
    badge: string;
    message: string;
    withholdReason: string | null;
    reasonLine: string;
  } | null>(null);
  const [proofMeta, setProofMeta] = useState<{ runId?: string; protocolVersion?: string; proofVersion?: number; steps?: number } | null>(null);
  const [narration, setNarration] = useState<NarrationEntry[]>([]);
  // Task #775: typed PublicResponse from the verified session (server-side
  // gated by PUBLIC_RESPONSE_V2; absent ⇒ legacy verify card stays sole UI).
  const [publicResponse, setPublicResponse] = useState<PublicResponse | null>(null);
  const [artifactDocument, setArtifactDocument] = useState<ArtifactDocument | null>(null);

  const runVerification = async (proofData: { chain: any; rootHash: string; steps: any[]; proofVersion?: number }, meta?: { runId?: string; protocolVersion?: string }) => {
    const verifyRes = await fetch("/v1/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(proofData),
    });
    const result = await verifyRes.json();

    setProofMeta({
      runId: meta?.runId,
      protocolVersion: meta?.protocolVersion,
      proofVersion: result.proofVersion || proofData.proofVersion || 1,
      steps: result.stepCount,
    });

    if (result.valid) {
      setVerifyState("valid");
      setVerifyDetails(`All ${result.stepCount} execution steps verified. Proof version ${result.proofVersion || proofData.proofVersion || 1}.`);
    } else {
      setVerifyState("invalid");
      setVerifyDetails(result.reason || "Hash chain verification failed.");
    }
  };

  const handleVerifyById = async () => {
    if (!sessionId.trim()) return;
    setVerifyState("loading");
    setVerifyDetails(null);
    setProofMeta(null);
    setNarration([]);
    setPublicResponse(null);
    setArtifactDocument(null);
    setWithheldEnvelope(null);

    const rawId = sessionId.trim();
    const numericId = rawId.startsWith("RUN-") ? rawId.replace("RUN-", "").replace(/^0+/, "") : rawId;

    try {
      // Task #755: fetch the canonical narration alongside the proof verification.
      // Try the verification-id endpoint first (works for opaque verification IDs),
      // then fall back to the session-view endpoint when the user typed a session ID.
      // Decision is made on a local variable, not React state, to avoid staleness.
      try {
        let resolved: NarrationEntry[] = [];
        const verRes = await fetch(`/verify/${encodeURIComponent(rawId)}`);
        // Task #940: withheld sessions return 403 with a structured envelope
        // (badge / message / withholdReason / reasonLine). Render the locked
        // user-facing copy and short-circuit — no proof verification possible
        // when the underlying session was held back.
        if (verRes.status === 403) {
          const verData = await verRes.json().catch(() => ({}));
          if (verData?.publicationState === "withheld") {
            setWithheldEnvelope({
              badge: verData.badge ?? "Held back",
              message: verData.message ?? "",
              // terminal-write-allow: task-1058 client-side read of column field — projector-fed under V2
              withholdReason: verData.withholdReason ?? null,
              reasonLine: verData.reasonLine ?? "",
            });
            setVerifyState("withheld");
            return;
          }
        }
        if (verRes.ok) {
          const verData = await verRes.json();
          if (Array.isArray(verData?.narration) && verData.narration.length > 0) {
            resolved = verData.narration as NarrationEntry[];
          }
        }
        if (resolved.length === 0) {
          const viewRes = await fetch(`/api/public/session/${numericId}/view`);
          if (viewRes.ok) {
            const viewData = await viewRes.json();
            if (Array.isArray(viewData?.narration)) {
              resolved = viewData.narration as NarrationEntry[];
            }
          }
        }
        if (resolved.length > 0) setNarration(resolved);
      } catch { /* narration is best-effort */ }

      // Task #775: best-effort fetch of typed PublicResponse. Returns 404
      // when PUBLIC_RESPONSE_V2 is OFF, in which case we silently keep the
      // legacy verify card as the sole UI.
      try {
        const prRes = await fetch(`/api/sessions/${numericId}/public-response`);
        if (prRes.ok) {
          const body = await prRes.json();
          if (body?.publicResponse) setPublicResponse(body.publicResponse as PublicResponse);
          if (body?.artifactDocument) setArtifactDocument(body.artifactDocument as ArtifactDocument);
        }
      } catch { /* feature-flagged, optional */ }

      const res = await fetch(`/api/public/session/${numericId}/proof-payload`);
      if (!res.ok) {
        setVerifyState("invalid");
        setVerifyDetails("Session not found or not yet completed.");
        return;
      }
      const data = await res.json();
      const proof = data.proof;
      if (!proof?.hashChain) {
        setVerifyState("invalid");
        setVerifyDetails("No proof chain available for this session.");
        return;
      }

      await runVerification(
        {
          chain: proof.hashChain.chain,
          rootHash: proof.hashChain.rootHash,
          steps: proof.hashChain.steps,
          proofVersion: proof.hashChain.proofVersion,
        },
        { runId: proof.runId, protocolVersion: proof.protocolVersion }
      );
    } catch {
      setVerifyState("invalid");
      setVerifyDetails("Verification request failed. Please try again.");
    }
  };

  const handleVerifyManual = async () => {
    if (!manualJson.trim()) return;
    setVerifyState("loading");
    setVerifyDetails(null);
    setProofMeta(null);

    try {
      const parsed = JSON.parse(manualJson.trim());
      const proofData = parsed.chain && parsed.rootHash && parsed.steps
        ? parsed
        : parsed.hashChain
          ? { chain: parsed.hashChain.chain, rootHash: parsed.hashChain.rootHash, steps: parsed.hashChain.steps, proofVersion: parsed.hashChain.proofVersion }
          : null;

      if (!proofData || !proofData.chain || !proofData.rootHash || !proofData.steps) {
        setVerifyState("invalid");
        setVerifyDetails("Invalid proof JSON. Expected { chain, rootHash, steps } or { hashChain: { chain, rootHash, steps } }.");
        return;
      }

      await runVerification(proofData, { runId: parsed.runId, protocolVersion: parsed.protocolVersion });
    } catch {
      setVerifyState("invalid");
      setVerifyDetails("Invalid JSON format. Please paste valid proof chain data.");
    }
  };

  return (
    <div className="min-h-screen" style={{ background: "#060d14" }}>
      <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
        <div className="absolute inset-0 neural-grid" />
      </div>

      <div className="relative z-10 max-w-xl mx-auto px-4 py-16">
        <div className="text-center mb-10">
          <div className="flex items-center justify-center gap-3 mb-4">
            <Shield className="w-6 h-6" style={{ color: "#00e5ff" }} />
            <span className="font-orbitron text-lg tracking-[0.25em]" style={{ color: "rgba(0,229,255,0.7)" }}>
              RESONANCE
            </span>
          </div>
          <h1 className="font-orbitron text-xl tracking-wider mb-2" style={{ color: "rgba(255,255,255,0.85)" }}>
            Verify Analysis Result
          </h1>
          <p className="text-sm" style={{ color: "rgba(255,255,255,0.4)" }}>
            Confirm that any RESONANCE analysis is authentic and hasn't been altered. Every session is cryptographically signed so you can independently verify its integrity.
          </p>
        </div>

        <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(0,229,255,0.12)" }}>
          <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.08)", background: "rgba(0,229,255,0.02)" }}>
            <Hash className="w-4 h-4" style={{ color: "rgba(0,229,255,0.5)" }} />
            <span className="font-orbitron text-xs tracking-[0.15em]" style={{ color: "rgba(0,229,255,0.6)" }}>Enter Session ID</span>
          </div>
          <div className="p-5">
            <div className="flex gap-3">
              <input
                type="text"
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleVerifyById()}
                placeholder="e.g. 42"
                className="flex-1 px-3 py-2 rounded-lg text-sm font-mono"
                style={{
                  background: "rgba(0,0,0,0.4)",
                  border: "1px solid rgba(0,229,255,0.2)",
                  color: "#e5e9f0",
                  outline: "none",
                }}
                data-testid="input-verify-session-id"
              />
              <Button
                onClick={handleVerifyById}
                disabled={verifyState === "loading" || !sessionId.trim()}
                className="gap-1.5 px-5"
                style={{
                  background: "rgba(0,229,255,0.15)",
                  border: "1px solid rgba(0,229,255,0.3)",
                  color: "#00e5ff",
                }}
                data-testid="button-verify-submit"
              >
                {verifyState === "loading" ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCheck className="w-4 h-4" />}
                Verify
              </Button>
            </div>
          </div>
        </div>

        <div className="mb-6">
          <button
            onClick={() => setShowManual(!showManual)}
            className="flex items-center gap-2 text-xs transition-colors"
            style={{ color: "rgba(0,229,255,0.4)" }}
            data-testid="button-toggle-manual"
          >
            <Code className="w-3.5 h-3.5" />
            <span>{showManual ? "Hide" : "Show"} manual proof verification</span>
          </button>

          {showManual && (
            <div className="mt-3 rounded-xl overflow-hidden" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(139,92,246,0.15)" }}>
              <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(139,92,246,0.1)", background: "rgba(139,92,246,0.02)" }}>
                <Code className="w-3.5 h-3.5" style={{ color: "rgba(139,92,246,0.5)" }} />
                <span className="font-orbitron text-[10px] tracking-[0.15em]" style={{ color: "rgba(139,92,246,0.6)" }}>Paste Proof JSON</span>
              </div>
              <div className="p-4">
                <textarea
                  value={manualJson}
                  onChange={(e) => setManualJson(e.target.value)}
                  placeholder={'{"chain": [...], "rootHash": "...", "steps": [...], "proofVersion": 2}'}
                  rows={6}
                  className="w-full px-3 py-2 rounded-lg text-xs font-mono resize-none"
                  style={{
                    background: "rgba(0,0,0,0.4)",
                    border: "1px solid rgba(139,92,246,0.2)",
                    color: "#e5e9f0",
                    outline: "none",
                  }}
                  data-testid="textarea-manual-proof"
                />
                <Button
                  onClick={handleVerifyManual}
                  disabled={verifyState === "loading" || !manualJson.trim()}
                  className="mt-3 gap-1.5 w-full"
                  style={{
                    background: "rgba(139,92,246,0.15)",
                    border: "1px solid rgba(139,92,246,0.3)",
                    color: "rgb(139,92,246)",
                  }}
                  data-testid="button-verify-manual"
                >
                  {verifyState === "loading" ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCheck className="w-4 h-4" />}
                  Verify Pasted Proof
                </Button>
              </div>
            </div>
          )}
        </div>

        {verifyState === "withheld" && withheldEnvelope && (
          <div
            className="rounded-xl overflow-hidden mb-6"
            style={{
              background: "rgba(239,68,68,0.04)",
              border: "1px solid rgba(239,68,68,0.22)",
            }}
            data-testid="section-verify-withheld"
          >
            <div
              className="px-5 py-4 flex items-center gap-3"
              style={{ borderBottom: "1px solid rgba(239,68,68,0.12)" }}
            >
              <XCircle className="w-5 h-5" style={{ color: "rgba(239,68,68,0.9)" }} />
              <span
                className="font-orbitron text-xs tracking-[0.2em] uppercase px-2 py-0.5 rounded-full"
                style={{
                  background: "rgba(239,68,68,0.08)",
                  color: "rgba(239,68,68,0.9)",
                  border: "1px solid rgba(239,68,68,0.25)",
                }}
                data-testid="badge-verify-withheld"
              >
                {withheldEnvelope.badge}
              </span>
            </div>
            <div className="p-5 space-y-3">
              <p
                className="text-sm leading-relaxed"
                style={{ color: "rgba(255,255,255,0.75)" }}
                data-testid="text-verify-withheld-message"
              >
                {withheldEnvelope.message}
              </p>
              {withheldEnvelope.reasonLine && (
                <p
                  className="text-sm leading-relaxed"
                  style={{ color: "rgba(255,255,255,0.55)" }}
                  data-testid="text-verify-withheld-reason-line"
                >
                  {withheldEnvelope.reasonLine}
                </p>
              )}
            </div>
          </div>
        )}

        {verifyState !== "idle" && verifyState !== "loading" && verifyState !== "withheld" && (
          <div
            className="rounded-xl overflow-hidden mb-6"
            style={{
              background: verifyState === "valid" ? "rgba(34,197,94,0.03)" : "rgba(239,68,68,0.03)",
              border: `1px solid ${verifyState === "valid" ? "rgba(34,197,94,0.2)" : "rgba(239,68,68,0.2)"}`,
            }}
            data-testid="section-verify-result"
          >
            <div className="px-5 py-4 flex items-center gap-3" style={{
              borderBottom: `1px solid ${verifyState === "valid" ? "rgba(34,197,94,0.1)" : "rgba(239,68,68,0.1)"}`,
            }}>
              {verifyState === "valid" ? (
                <CheckCircle2 className="w-5 h-5" style={{ color: "rgba(34,197,94,0.9)" }} />
              ) : (
                <XCircle className="w-5 h-5" style={{ color: "rgba(239,68,68,0.9)" }} />
              )}
              <span className="font-orbitron text-sm tracking-wider" style={{
                color: verifyState === "valid" ? "rgba(34,197,94,0.9)" : "rgba(239,68,68,0.9)",
              }}>
                {verifyState === "valid" ? "Verification Passed" : "Verification Failed"}
              </span>
            </div>
            <div className="p-5">
              <p className="text-sm mb-4" style={{
                color: verifyState === "valid" ? "rgba(34,197,94,0.7)" : "rgba(239,68,68,0.7)",
              }} data-testid="text-verify-message">
                {verifyDetails}
              </p>
              {proofMeta && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {proofMeta.runId && (
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Run ID</div>
                      <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.6)" }} data-testid="text-verify-run-id">{proofMeta.runId}</div>
                    </div>
                  )}
                  {proofMeta.protocolVersion && (
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Protocol Version</div>
                      <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.6)" }} data-testid="text-verify-protocol-version">{proofMeta.protocolVersion}</div>
                    </div>
                  )}
                  <div className="space-y-0.5">
                    <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Proof Version</div>
                    <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.6)" }} data-testid="text-verify-proof-version">v{proofMeta.proofVersion || 1}</div>
                  </div>
                  {proofMeta.steps && (
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Steps Verified</div>
                      <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.6)" }} data-testid="text-verify-steps">{proofMeta.steps}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {verifyState === "valid" && publicResponse && (
          <div className="mb-6" data-testid="section-verify-public-response">
            <PublicResponseCard response={publicResponse} artifactDocument={artifactDocument} />
          </div>
        )}

        {verifyState === "valid" && narration.length > 0 && (
          <NarrationSidebar entries={narration} />
        )}

        <div className="text-center pt-8">
          <a href="/" className="text-sm transition-colors" style={{ color: "rgba(0,229,255,0.45)" }} data-testid="link-return-home">
            Return to RESONANCE
          </a>
        </div>
      </div>
      <PatentNoticeFooter />
    </div>
  );
}
