import { useState, useEffect } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { AnimatedBackground } from "./shared-ui";
import { suggestions as welcomeSuggestions } from "@/lib/suggestion-config";
import { RequestAccessDialog } from "./modals";
import { Loader2, CheckCircle2, AlertCircle, Shield, Zap, Activity, Layers, FileText, LogIn } from "lucide-react";
import wolfMaskPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";

function getRandomSuggestion(): { main: string; category: string } | null {
  try {
    const active = welcomeSuggestions.filter(s => s.active);
    if (active.length === 0) return null;
    const pick = active[Math.floor(Math.random() * active.length)];
    return { main: pick.main, category: pick.category };
  } catch {
    return null;
  }
}

interface CertificateOnlyData {
  certificate: { sessionId: number; document: string; generatedAt: string; sessionStatus: string } | null;
  sessionStatus: string | null;
}

function CertificateOnlyView({ data }: { data: CertificateOnlyData }) {
  const handleDownload = () => {
    if (!data.certificate) return;
    const blob = new Blob([data.certificate.document], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resonance-certificate-${data.certificate.sessionId}.html`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const isPending = !data.certificate && data.sessionStatus && ["running", "pending", "queued"].includes(data.sessionStatus);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(4,8,14,0.97)" }}
      data-testid="view-certificate-only"
    >
      <div
        className="relative w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl animate-fade-up"
        style={{
          background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
          border: "1px solid rgba(0,229,255,0.26)",
          boxShadow: "0 0 60px rgba(0,229,255,0.10), 0 0 0 1px rgba(0,229,255,0.06), inset 0 1px 0 rgba(0,229,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.40)",
        }}
      >
        <div className="px-5 py-6 sm:px-8 sm:py-8">
          <div className="text-center mb-6">
            <div className="flex justify-center mb-4">
              <div
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center"
                style={{
                  border: "2px solid rgba(0,229,255,0.45)",
                  boxShadow: "0 0 24px rgba(0,229,255,0.20), inset 0 0 12px rgba(0,229,255,0.06)",
                  background: "rgba(0,229,255,0.06)",
                }}
              >
                <FileText className="w-7 h-7 sm:w-8 sm:h-8" style={{ color: "rgba(0,229,255,0.80)" }} />
              </div>
            </div>
            <div className="font-orbitron text-[12px] tracking-[0.25em] uppercase leading-none mb-1.5" style={{ color: "rgba(0,229,255,0.95)" }}>
              urbanwolfprotocol.com
            </div>
            <div className="font-orbitron text-base sm:text-lg tracking-[0.12em] leading-tight mb-1" style={{ color: "rgba(229,233,240,0.90)" }}>
              EXECUTION CERTIFICATE
            </div>
            <div className="text-[12px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.55)" }}>
              Your invite code has been fully used. Your certificate is below.
            </div>
          </div>

          {isPending ? (
            <div className="rounded-lg px-4 py-6 text-center" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.15)" }}>
              <Loader2 className="w-8 h-8 mx-auto mb-3 animate-spin" style={{ color: "rgba(0,229,255,0.70)" }} />
              <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-certificate-pending">
                Your session is still processing. The certificate will be available once the analysis is complete.
              </div>
              <div className="text-[11px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.45)" }}>
                Status: {data.sessionStatus?.toUpperCase()}
              </div>
            </div>
          ) : data.certificate ? (
            <>
              <div
                className="rounded-lg overflow-hidden mb-5"
                style={{ border: "1px solid rgba(0,229,255,0.15)", background: "rgba(6,8,12,0.80)" }}
              >
                <iframe
                  srcDoc={data.certificate.document}
                  className="w-full border-0"
                  style={{ minHeight: "500px", background: "#080a10" }}
                  title="Execution Certificate"
                  data-testid="text-certificate-content"
                  sandbox="allow-same-origin"
                />
              </div>
              <div className="flex justify-center gap-3">
                <Button
                  onClick={handleDownload}
                  className="font-orbitron text-[12px] tracking-widest px-8"
                  style={{ background: "#00e5ff", color: "#0b0f14" }}
                  data-testid="button-download-certificate"
                >
                  <FileText className="w-4 h-4 mr-2" />
                  DOWNLOAD CERTIFICATE
                </Button>
                <Button
                  onClick={() => { window.history.pushState({}, "", "/profile"); window.dispatchEvent(new PopStateEvent("popstate")); }}
                  className="font-orbitron text-[12px] tracking-widest px-6"
                  style={{ background: "rgba(0,229,255,0.12)", border: "1px solid rgba(0,229,255,0.3)", color: "#00e5ff" }}
                  data-testid="button-view-profile"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-2">
                    <circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/>
                  </svg>
                  VIEW PROFILE
                </Button>
              </div>
            </>
          ) : (
            <div className="rounded-lg px-4 py-6 text-center" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.15)" }}>
              <AlertCircle className="w-8 h-8 mx-auto mb-3" style={{ color: "rgba(229,233,240,0.45)" }} />
              <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.65)" }} data-testid="text-certificate-unavailable">
                No session record found for this invite code. The execution certificate is not available.
              </div>
              <Button
                onClick={() => { window.history.pushState({}, "", "/profile"); window.dispatchEvent(new PopStateEvent("popstate")); }}
                className="font-orbitron text-[12px] tracking-widest px-6 mt-4"
                style={{ background: "rgba(0,229,255,0.12)", border: "1px solid rgba(0,229,255,0.3)", color: "#00e5ff" }}
                data-testid="button-view-profile-no-cert"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-2">
                  <circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/>
                </svg>
                VIEW PROFILE
              </Button>
            </div>
          )}

          <div className="mt-6 text-center">
            <div className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
              Urban Wolf Protocol: Resonance v1.1
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function InviteGate({ onUnlocked, initialError }: { onUnlocked: (token: string, code: string, isAdmin?: boolean, remainingUses?: number) => void; initialError?: string | null }) {
  const [code, setCode]       = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState<string | null>(initialError ?? null);
  useEffect(() => { if (initialError) setError(initialError); }, [initialError]);
  const [requestAccessOpen, setRequestAccessOpen] = useState(false);
  const [welcomeData, setWelcomeData] = useState<{ token: string; code: string; isAdmin: boolean; remainingUses: number; expiresAt: string | null; suggestion: { main: string; category: string } | null } | null>(null);
  const [certificateOnlyData, setCertificateOnlyData] = useState<CertificateOnlyData | null>(null);

  const handleRedeem = async () => {
    const trimmed = code.trim();
    if (!trimmed) return;
    setLoading(true); setError(null);
    try {
      const res = await fetch("/api/public/invite/redeem", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed, termsAccepted: true }),
      });
      if (res.status === 410) {
        const data = await res.json().catch(() => ({}));
        if (data.fullyUsed) {
          setCertificateOnlyData({
            certificate: data.certificate || null,
            sessionStatus: data.sessionStatus || null,
          });
        } else if (data.expired) {
          setError("This invite code has expired.");
        } else if (data.certificateOnly) {
          setCertificateOnlyData({
            certificate: data.certificate || null,
            sessionStatus: data.sessionStatus || null,
          });
        } else {
          setError("This code has already been used the maximum number of times.");
        }
      } else if (!res.ok) {
        setError("Invalid invite code. Please check and try again.");
      } else {
        const data = await res.json();
        
        if (data.isAdmin) {
          onUnlocked(data.token, trimmed, true, data.remainingUses);
        } else {
          let expiresAt: string | null = null;
          try {
            const infoRes = await fetch("/api/public/token-info", { credentials: "include" });
            if (infoRes.ok) {
              const info = await infoRes.json();
              expiresAt = info.expiresAt ?? null;
            }
          } catch {}
          setWelcomeData({
            token: data.token,
            code: trimmed,
            isAdmin: false,
            remainingUses: data.remainingUses ?? 0,
            expiresAt,
            suggestion: getRandomSuggestion(),
          });
        }
      }
    } catch {
      setError("Connection error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (certificateOnlyData) {
    return <CertificateOnlyView data={certificateOnlyData} />;
  }

  if (welcomeData) {
    return (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4"
        style={{ background: "rgba(4,8,14,0.96)" }}
        data-testid="modal-invite-welcome"
      >
        <div
          className="relative w-full max-w-[min(22rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-xl animate-fade-up"
          style={{
            background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
            border: "1px solid rgba(0,229,255,0.26)",
            boxShadow: "0 0 60px rgba(0,229,255,0.10), 0 0 0 1px rgba(0,229,255,0.06), inset 0 1px 0 rgba(0,229,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.40)"
          }}
        >
          <div className="px-4 py-5 sm:px-6 sm:py-7 text-center space-y-4 sm:space-y-5">
            <div className="flex justify-center">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center"
                style={{ border: "2px solid rgba(34,197,94,0.45)", boxShadow: "0 0 24px rgba(34,197,94,0.20), inset 0 0 12px rgba(34,197,94,0.06)", background: "rgba(34,197,94,0.06)" }}>
                <CheckCircle2 className="w-7 h-7 sm:w-8 sm:h-8" style={{ color: "rgba(34,197,94,0.80)" }} />
              </div>
            </div>
            <div>
              <div className="font-orbitron text-[12px] tracking-[0.25em] uppercase leading-none mb-1.5" style={{ color: "rgba(0,229,255,0.95)" }}>urbanwolfprotocol.com</div>
              <div className="font-orbitron text-base sm:text-lg tracking-[0.12em] leading-tight mb-1" style={{ color: "rgba(229,233,240,0.90)" }}>ACCESS GRANTED</div>
              <div className="text-[12px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.68)" }}>
                Welcome to the RESONANCE Engine.
              </div>
            </div>
            <div className="rounded-lg px-3.5 py-2.5"
              style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.15)" }}>
              <div className="text-[9px] font-mono uppercase tracking-[0.18em] mb-1" style={{ color: "rgba(0,229,255,0.92)" }}>Code Status</div>
              <div className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.92)" }} data-testid="text-welcome-remaining">
                {welcomeData.remainingUses > 0
                  ? <>{welcomeData.remainingUses} use{welcomeData.remainingUses !== 1 ? "s" : ""} remaining on your code</>
                  : welcomeData.remainingUses === 0
                    ? <>This was the last use of your code</>
                    : <>Code redeemed successfully</>
                }
              </div>
              <div className="text-[11px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.50)" }} data-testid="text-welcome-expires">
                {welcomeData.expiresAt ? (
                  <>Valid until {new Date(welcomeData.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</>
                ) : (
                  <>No expiration</>
                )}
              </div>
            </div>
            {welcomeData.suggestion && (
              <div className="rounded-lg px-3.5 py-3"
                style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.12)" }}>
                <div className="text-[9px] font-mono uppercase tracking-[0.18em] mb-1.5" style={{ color: "rgba(0,229,255,0.88)" }}>Try This</div>
                <div className="text-[13px] font-mono leading-relaxed italic" style={{ color: "rgba(0,229,255,0.70)" }} data-testid="text-welcome-suggestion">
                  "{welcomeData.suggestion.main}"
                </div>
                <div className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.72)" }}>
                  {welcomeData.suggestion.category}
                </div>
              </div>
            )}
            <Button
              data-testid="button-welcome-begin"
              onClick={() => onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses)}
              className="w-full font-orbitron text-[12px] tracking-widest"
              style={{ background: "#00e5ff", color: "#0b0f14" }}
            >
              BEGIN
            </Button>
          </div>
          <div className="px-4 pb-3 sm:px-6 sm:pb-4 text-center">
            <div className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.62)" }}>
              Urban Wolf Protocol: Resonance v1.1
            </div>
          </div>
        </div>
      </div>
    );
  }

  const featureHighlights = [
    { icon: <Layers className="w-5 h-5 sm:w-6 sm:h-6" />, title: "Deep Analysis", desc: "Surface the hidden meaning, patterns, and connections that standard AI tools consistently miss" },
    { icon: <Shield className="w-5 h-5 sm:w-6 sm:h-6" />, title: "Verified Results", desc: "Every result includes a structured, traceable verification report" },
    { icon: <Zap className="w-5 h-5 sm:w-6 sm:h-6" />, title: "Compare AI Models", desc: "Compare results across different AI models side by side" },
    { icon: <Activity className="w-5 h-5 sm:w-6 sm:h-6" />, title: "Live Progress", desc: "Watch your analysis happen in real time with live progress tracking" },
  ];

  return (
    <div
      className="fixed inset-0 z-[60] overflow-y-auto"
      style={{ background: "rgba(4,8,14,0.97)" }}
      data-testid="modal-invite-gate"
    >
      <AnimatedBackground />

      <div className="absolute top-0 left-0 right-0 z-20 flex justify-between items-center px-4 py-3 sm:px-6 sm:py-4">
        <Link href="/login" data-testid="link-login-header">
          <Button
            variant="ghost"
            className="font-mono text-xs sm:text-sm tracking-wider gap-1.5 px-3 py-2 h-auto"
            style={{ color: "rgba(229,233,240,0.75)", background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.15)" }}
          >
            <LogIn className="w-3.5 h-3.5" />
            Sign In
          </Button>
        </Link>
      </div>

      <div className="relative z-10 min-h-[100dvh] flex flex-col items-center justify-center px-5 py-6 sm:px-8 sm:py-10 lg:py-14">
        <div className="w-full max-w-2xl lg:max-w-3xl animate-fade-up">

          <div className="flex justify-center mb-4 sm:mb-5">
            <div
              className="w-[80px] h-[80px] sm:w-[100px] sm:h-[100px] lg:w-[110px] lg:h-[110px] rounded-full sigil-running"
              style={{
                position: "relative",
                border: "2px solid rgba(0,229,255,0.38)",
                boxShadow: "0 0 40px rgba(0,229,255,0.22), 0 0 80px rgba(0,229,255,0.08), inset 0 0 20px rgba(0,229,255,0.06)",
                overflow: "hidden",
              }}
            >
              <img
                src={wolfMaskPath}
                alt="Urban Wolf Protocol"
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "center 25%",
                  filter: "brightness(0.75) saturate(0.85)",
                }}
              />
              <div style={{
                position: "absolute", inset: 0, borderRadius: "50%",
                background: "radial-gradient(circle at 50% 50%, transparent 42%, rgba(6,10,15,0.60) 100%)",
                pointerEvents: "none",
              }} />
            </div>
          </div>

          <div className="text-center mb-5 sm:mb-6">
            <div className="font-orbitron text-sm sm:text-base tracking-[0.3em] uppercase leading-none mb-2 sm:mb-3" style={{ color: "rgba(0,229,255,0.90)" }}>
              Urban Wolf Protocol
            </div>
            <h1 className="font-orbitron text-[28px] sm:text-[36px] lg:text-[42px] tracking-[0.14em] leading-tight mb-2 sm:mb-3" style={{ color: "rgba(229,233,240,0.97)", textShadow: "0 0 30px rgba(0,229,255,0.15)" }}>
              RESONANCE
            </h1>
            <p className="text-base sm:text-lg font-mono tracking-wide" style={{ color: "rgba(0,229,255,0.85)" }}>
              AI Content Intelligence Engine
            </p>
            <p className="text-sm sm:text-base font-mono mt-1.5 max-w-lg mx-auto leading-relaxed" style={{ color: "rgba(229,233,240,0.65)" }}>
              An AI analysis engine built to find what others miss. Deeper insights, verified findings, and meaning you can trust.
            </p>
          </div>

          <div className="w-full max-w-md mx-auto mb-8 sm:mb-10">
            <div
              className="rounded-xl px-5 py-6 sm:px-8 sm:py-8"
              style={{
                background: "linear-gradient(160deg, rgba(20,27,36,0.85) 0%, rgba(14,21,32,0.90) 60%, rgba(10,16,24,0.95) 100%)",
                border: "1px solid rgba(0,229,255,0.22)",
                boxShadow: "0 0 60px rgba(0,229,255,0.08), inset 0 1px 0 rgba(0,229,255,0.08)"
              }}
            >
              <div className="text-center mb-5">
                <div className="font-orbitron text-base sm:text-lg tracking-wider mb-1.5" style={{ color: "rgba(229,233,240,0.90)" }}>
                  Invite Only Access
                </div>
                <div className="text-base font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>
                  Enter your invite code to continue
                </div>
              </div>

              <div className="space-y-4">
                <input
                  data-testid="input-invite-code"
                  type="text"
                  value={code}
                  onChange={e => setCode(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleRedeem()}
                  placeholder="Enter invite code"
                  maxLength={64}
                  className="w-full rounded-lg px-5 py-3.5 text-center font-mono tracking-wider focus:outline-none transition-colors text-base"
                  style={{ background: "rgba(11,15,20,0.8)", border: "1px solid rgba(0,229,255,0.18)", color: "rgba(229,233,240,0.92)", fontSize: "16px" }}
                  onFocus={e => e.currentTarget.style.borderColor = "rgba(0,229,255,0.88)"}
                  onBlur={e => e.currentTarget.style.borderColor = "rgba(0,229,255,0.18)"}
                  autoComplete="off"
                  spellCheck={false}
                />
                {error && (
                  <div className="flex items-center gap-2.5 text-sm font-mono bg-red-950/20 border border-destructive/20 rounded-lg px-4 py-3 text-destructive/80" data-testid="text-invite-error">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {error}
                  </div>
                )}
                <Button
                  data-testid="button-unlock-access"
                  onClick={handleRedeem}
                  disabled={loading || code.trim().length < 4}
                  className="w-full font-orbitron text-sm tracking-widest py-3 h-auto"
                  style={{ background: "#00e5ff", color: "#0b0f14" }}
                >
                  {loading ? <><Loader2 className="w-4 h-4 mr-2.5 animate-spin" />Verifying...</> : "UNLOCK ACCESS"}
                </Button>
              </div>
            </div>

            <div className="text-center mt-5 space-y-2.5">
              <Button
                data-testid="button-request-access-gate"
                onClick={() => setRequestAccessOpen(true)}
                aria-label="Request an invite code"
                variant="outline"
                className="w-full font-mono text-sm tracking-wider py-3 h-auto"
                style={{ borderColor: "rgba(0,229,255,0.4)", color: "#00e5ff", background: "rgba(0,229,255,0.06)" }}
              >
                Don't have a code? Request Access
              </Button>
              <Link href="/login" data-testid="link-login-gate">
                <Button
                  variant="ghost"
                  className="w-full font-mono text-sm tracking-wider py-3 h-auto gap-2"
                  style={{ color: "rgba(229,233,240,0.75)" }}
                >
                  <LogIn className="w-4 h-4" />
                  Already have an account? Sign In
                </Button>
              </Link>
              <div className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.52)" }} data-testid="text-invite-expiry-note">
                Invite codes are valid for 5 days from creation. Single-use codes are removed 24 hours after use.
              </div>
              <div className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.62)" }}>
                Urban Wolf Protocol: Resonance v1.1
              </div>
            </div>
          </div>

          <div className="text-center mb-4 sm:mb-5">
            <div className="font-orbitron text-xs sm:text-sm tracking-[0.25em] uppercase" style={{ color: "rgba(0,229,255,0.60)" }}>
              What is RESONANCE
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            {featureHighlights.map((f, i) => (
              <div
                key={i}
                className="rounded-lg px-4 py-3.5 sm:px-5 sm:py-4 flex items-start gap-3 sm:gap-4"
                style={{
                  background: "rgba(0,229,255,0.03)",
                  border: "1px solid rgba(0,229,255,0.12)",
                  boxShadow: "inset 0 1px 0 rgba(0,229,255,0.05)"
                }}
                data-testid={`feature-highlight-${i}`}
              >
                <div className="shrink-0 mt-0.5" style={{ color: "rgba(0,229,255,0.80)" }}>
                  {f.icon}
                </div>
                <div>
                  <div className="font-orbitron text-[13px] sm:text-sm tracking-wider mb-1" style={{ color: "rgba(229,233,240,0.92)" }}>
                    {f.title}
                  </div>
                  <div className="text-[13px] sm:text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.70)" }}>
                    {f.desc}
                  </div>
                </div>
              </div>
            ))}
          </div>

        </div>
      </div>
      <RequestAccessDialog open={requestAccessOpen} onOpenChange={setRequestAccessOpen} />
    </div>
  );
}
