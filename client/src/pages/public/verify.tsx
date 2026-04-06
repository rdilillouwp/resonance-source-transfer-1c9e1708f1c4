import { useState } from "react";
import { Shield, CheckCircle2, XCircle, Loader2, Hash, FileCheck, Code } from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";

const GOLD = "rgba(207,164,92,";
const PANEL_BG = "linear-gradient(160deg,#0c1018 0%,#080c12 60%,#040609 100%)";

export default function VerifyPage() {
  const [sessionId, setSessionId] = useState("");
  const [manualJson, setManualJson] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [verifyState, setVerifyState] = useState<"idle" | "loading" | "valid" | "invalid">("idle");
  const [verifyDetails, setVerifyDetails] = useState<string | null>(null);
  const [proofMeta, setProofMeta] = useState<{ runId?: string; protocolVersion?: string; proofVersion?: number; steps?: number } | null>(null);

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
    const rawId = sessionId.trim();
    const numericId = rawId.startsWith("RUN-") ? rawId.replace("RUN-", "").replace(/^0+/, "") : rawId;
    try {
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
        { chain: proof.hashChain.chain, rootHash: proof.hashChain.rootHash, steps: proof.hashChain.steps, proofVersion: proof.hashChain.proofVersion },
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
    <div className="min-h-screen" style={{ background: "#040609" }}>
      <div className="fixed inset-0 pointer-events-none codex-grid-bg" style={{ zIndex: 0 }} />

      <div className="relative z-10 max-w-xl mx-auto px-4 py-16">
        <div className="text-center mb-10">
          <div className="flex items-center justify-center gap-3 mb-4">
            <Shield className="w-5 h-5" style={{ color: `${GOLD}0.70)` }} />
            <span className="font-orbitron text-sm tracking-[0.25em]" style={{ color: `${GOLD}0.65)` }}>
              URBAN WOLF PROTOCOL
            </span>
          </div>
          <h1 className="font-orbitron text-xl tracking-wider mb-2" style={{ color: "rgba(229,233,240,0.88)" }}>
            VERIFY ANALYSIS RESULT
          </h1>
          <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
            Confirm that any RESONANCE analysis is authentic and hasn't been altered. Every session is cryptographically signed so you can independently verify its integrity.
          </p>
        </div>

        <div
          className="rounded-sm overflow-hidden mb-5"
          style={{ background: PANEL_BG, border: `1px solid ${GOLD}0.18)`, boxShadow: `0 0 30px ${GOLD}0.05)` }}
        >
          <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: `1px solid ${GOLD}0.10)`, background: `${GOLD}0.03)` }}>
            <Hash className="w-4 h-4" style={{ color: `${GOLD}0.55)` }} />
            <span className="font-orbitron text-[10px] tracking-[0.18em]" style={{ color: `${GOLD}0.60)` }}>ENTER SESSION ID</span>
          </div>
          <div className="p-5">
            <div className="flex gap-3">
              <input
                type="text"
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleVerifyById()}
                placeholder="e.g. 42 or RUN-000042"
                className="flex-1 px-3 py-2 rounded-sm text-sm font-mono"
                style={{
                  background: "rgba(4,6,9,0.80)",
                  border: `1px solid ${GOLD}0.22)`,
                  color: "rgba(229,233,240,0.85)",
                  outline: "none",
                }}
                data-testid="input-verify-session-id"
              />
              <button
                onClick={handleVerifyById}
                disabled={verifyState === "loading" || !sessionId.trim()}
                className="flex items-center gap-1.5 px-5 py-2 rounded-sm font-orbitron text-[10px] tracking-[0.15em] uppercase transition-all disabled:opacity-40"
                style={{
                  background: `${GOLD}0.14)`,
                  border: `1px solid ${GOLD}0.38)`,
                  color: `${GOLD}0.88)`,
                }}
                data-testid="button-verify-submit"
              >
                {verifyState === "loading" ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCheck className="w-4 h-4" />}
                Verify
              </button>
            </div>
          </div>
        </div>

        <div className="mb-5">
          <button
            onClick={() => setShowManual(!showManual)}
            className="flex items-center gap-2 text-[11px] font-mono transition-colors hover:opacity-80"
            style={{ color: `${GOLD}0.50)` }}
            data-testid="button-toggle-manual"
          >
            <Code className="w-3.5 h-3.5" />
            <span>{showManual ? "Hide" : "Show"} manual proof verification</span>
          </button>

          {showManual && (
            <div
              className="mt-3 rounded-sm overflow-hidden"
              style={{ background: PANEL_BG, border: `1px solid ${GOLD}0.14)` }}
            >
              <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: `1px solid ${GOLD}0.08)`, background: `${GOLD}0.02)` }}>
                <Code className="w-3.5 h-3.5" style={{ color: `${GOLD}0.45)` }} />
                <span className="font-orbitron text-[10px] tracking-[0.15em]" style={{ color: `${GOLD}0.55)` }}>PASTE PROOF JSON</span>
              </div>
              <div className="p-4">
                <textarea
                  value={manualJson}
                  onChange={(e) => setManualJson(e.target.value)}
                  placeholder={'{"chain": [...], "rootHash": "...", "steps": [...], "proofVersion": 2}'}
                  rows={6}
                  className="w-full px-3 py-2 rounded-sm text-xs font-mono resize-none"
                  style={{
                    background: "rgba(4,6,9,0.80)",
                    border: `1px solid ${GOLD}0.18)`,
                    color: "rgba(229,233,240,0.80)",
                    outline: "none",
                  }}
                  data-testid="textarea-manual-proof"
                />
                <button
                  onClick={handleVerifyManual}
                  disabled={verifyState === "loading" || !manualJson.trim()}
                  className="mt-3 w-full flex items-center justify-center gap-1.5 py-2.5 rounded-sm font-orbitron text-[10px] tracking-[0.15em] uppercase transition-all disabled:opacity-40"
                  style={{
                    background: `${GOLD}0.10)`,
                    border: `1px solid ${GOLD}0.30)`,
                    color: `${GOLD}0.82)`,
                  }}
                  data-testid="button-verify-manual"
                >
                  {verifyState === "loading" ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCheck className="w-4 h-4" />}
                  Verify Pasted Proof
                </button>
              </div>
            </div>
          )}
        </div>

        {verifyState !== "idle" && verifyState !== "loading" && (
          <div
            className="rounded-sm overflow-hidden mb-6"
            style={{
              background: verifyState === "valid" ? "rgba(34,197,94,0.03)" : "rgba(239,68,68,0.03)",
              border: `1px solid ${verifyState === "valid" ? "rgba(34,197,94,0.25)" : "rgba(239,68,68,0.25)"}`,
            }}
            data-testid="section-verify-result"
          >
            <div
              className="px-5 py-4 flex items-center gap-3"
              style={{ borderBottom: `1px solid ${verifyState === "valid" ? "rgba(34,197,94,0.12)" : "rgba(239,68,68,0.12)"}` }}
            >
              {verifyState === "valid"
                ? <CheckCircle2 className="w-5 h-5" style={{ color: "rgba(34,197,94,0.9)" }} />
                : <XCircle className="w-5 h-5" style={{ color: "rgba(239,68,68,0.9)" }} />
              }
              <span className="font-orbitron text-sm tracking-wider" style={{ color: verifyState === "valid" ? "rgba(34,197,94,0.9)" : "rgba(239,68,68,0.9)" }}>
                {verifyState === "valid" ? "Verification Passed" : "Verification Failed"}
              </span>
            </div>
            <div className="p-5">
              <p className="text-sm font-mono mb-4" style={{ color: verifyState === "valid" ? "rgba(34,197,94,0.70)" : "rgba(239,68,68,0.70)" }} data-testid="text-verify-message">
                {verifyDetails}
              </p>
              {proofMeta && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {proofMeta.runId && (
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider font-mono" style={{ color: `${GOLD}0.40)` }}>Run ID</div>
                      <div className="text-xs font-mono font-bold" style={{ color: `${GOLD}0.70)` }} data-testid="text-verify-run-id">{proofMeta.runId}</div>
                    </div>
                  )}
                  {proofMeta.protocolVersion && (
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider font-mono" style={{ color: `${GOLD}0.40)` }}>Protocol Version</div>
                      <div className="text-xs font-mono font-bold" style={{ color: `${GOLD}0.70)` }} data-testid="text-verify-protocol-version">{proofMeta.protocolVersion}</div>
                    </div>
                  )}
                  <div className="space-y-0.5">
                    <div className="text-[10px] uppercase tracking-wider font-mono" style={{ color: `${GOLD}0.40)` }}>Proof Version</div>
                    <div className="text-xs font-mono font-bold" style={{ color: `${GOLD}0.70)` }} data-testid="text-verify-proof-version">v{proofMeta.proofVersion || 1}</div>
                  </div>
                  {proofMeta.steps && (
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider font-mono" style={{ color: `${GOLD}0.40)` }}>Steps Verified</div>
                      <div className="text-xs font-mono font-bold" style={{ color: `${GOLD}0.70)` }} data-testid="text-verify-steps">{proofMeta.steps}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="text-center pt-6">
          <a href="/" className="text-[11px] font-mono transition-colors hover:opacity-70" style={{ color: `${GOLD}0.50)` }} data-testid="link-return-home">
            Return to RESONANCE
          </a>
        </div>
      </div>
      <PatentNoticeFooter />
    </div>
  );
}
