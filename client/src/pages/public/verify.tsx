import { useState } from "react";
import { Shield, CheckCircle2, XCircle, Loader2, Hash, FileCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PatentNoticeFooter } from "@/components/patent-notice";

export default function VerifyPage() {
  const [sessionId, setSessionId] = useState("");
  const [verifyState, setVerifyState] = useState<"idle" | "loading" | "valid" | "invalid">("idle");
  const [verifyDetails, setVerifyDetails] = useState<string | null>(null);
  const [proofMeta, setProofMeta] = useState<{ runId?: string; version?: string; steps?: number } | null>(null);

  const handleVerify = async () => {
    if (!sessionId.trim()) return;
    setVerifyState("loading");
    setVerifyDetails(null);
    setProofMeta(null);

    try {
      const viewRes = await fetch(`/api/public/session/${sessionId}/view`);
      if (!viewRes.ok) {
        setVerifyState("invalid");
        setVerifyDetails("Session not found or not publicly accessible.");
        return;
      }
      const viewData = await viewRes.json();
      const proof = viewData.proof;
      if (!proof?.hashChain) {
        setVerifyState("invalid");
        setVerifyDetails("No proof chain available for this session.");
        return;
      }

      const verifyRes = await fetch("/v1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chain: proof.hashChain.chain,
          rootHash: proof.hashChain.rootHash,
          steps: proof.hashChain.steps,
          proofVersion: proof.hashChain.proofVersion,
        }),
      });
      const result = await verifyRes.json();

      setProofMeta({
        runId: proof.runId,
        version: proof.protocolVersion,
        steps: result.stepCount,
      });

      if (result.valid) {
        setVerifyState("valid");
        setVerifyDetails(`All ${result.stepCount} execution steps verified. Proof version ${result.proofVersion}.`);
      } else {
        setVerifyState("invalid");
        setVerifyDetails(result.reason || "Hash chain verification failed.");
      }
    } catch {
      setVerifyState("invalid");
      setVerifyDetails("Verification request failed. Please try again.");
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
            Independently verify the cryptographic proof chain of any RESONANCE analysis session.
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
                onKeyDown={(e) => e.key === "Enter" && handleVerify()}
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
                onClick={handleVerify}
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

        {verifyState !== "idle" && verifyState !== "loading" && (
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
                <div className="grid grid-cols-3 gap-3">
                  {proofMeta.runId && (
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Run ID</div>
                      <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.6)" }}>{proofMeta.runId}</div>
                    </div>
                  )}
                  {proofMeta.version && (
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Protocol Version</div>
                      <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.6)" }}>{proofMeta.version}</div>
                    </div>
                  )}
                  {proofMeta.steps && (
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Steps Verified</div>
                      <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.6)" }}>{proofMeta.steps}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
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
