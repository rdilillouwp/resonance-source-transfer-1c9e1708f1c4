import { useState, useEffect } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { suggestions as welcomeSuggestions } from "@/lib/suggestion-config";
import { RequestAccessDialog } from "./modals";
import { Loader2, CheckCircle2, AlertCircle, FileText, LogIn, Info, UserPlus, ChevronDown, ChevronUp, Brain } from "lucide-react";
import wolfMaskPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import { CalibrationIntake, PersonalizedLanding, type CalibrationResult } from "./calibration-intake";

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

export function InviteGate({ onUnlocked, initialError, onClose, showTermsConsent }: { onUnlocked: (token: string, code: string, isAdmin?: boolean, remainingUses?: number, prefillPrompt?: string) => void; initialError?: string | null; onClose?: () => void; showTermsConsent?: boolean }) {
  const [code, setCode]       = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState<string | null>(initialError ?? null);
  useEffect(() => { if (initialError) setError(initialError); }, [initialError]);
  const [requestAccessOpen, setRequestAccessOpen] = useState(false);

  useEffect(() => {
    const slug = sessionStorage.getItem("referralSlug");
    if (slug) {
      setRequestAccessOpen(true);
    }
  }, []);
  const [welcomeData, setWelcomeData] = useState<{ token: string; code: string; isAdmin: boolean; remainingUses: number; expiresAt: string | null; suggestion: { main: string; category: string } | null; personalization: { recipientName: string; generatedPitch: string } | null; adaptiveCalibrationEnabled?: boolean; calibrationProfile?: { completed: boolean; personalizedLanding: any } | null; showCalibrationOption?: boolean } | null>(null);
  const [certificateOnlyData, setCertificateOnlyData] = useState<CertificateOnlyData | null>(null);
  const [termsChecked, setTermsChecked] = useState(!showTermsConsent);
  const [intakeExpanded, setIntakeExpanded] = useState(false);
  const [skipHovered, setSkipHovered] = useState(false);
  const [intakeSubmitting, setIntakeSubmitting] = useState(false);
  const [landingData, setLandingData] = useState<{ greeting: string; description: string; prompts: { title: string; prompt: string }[] } | null>(null);

  const handleRedeem = async () => {
    const trimmed = code.trim();
    if (!trimmed || trimmed.length < 4 || !termsChecked) return;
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
          const welcomePayload = {
            token: data.token,
            code: trimmed,
            isAdmin: false,
            remainingUses: data.remainingUses ?? 0,
            expiresAt,
            suggestion: getRandomSuggestion(),
            personalization: data.personalization ?? null,
            adaptiveCalibrationEnabled: data.adaptiveCalibrationEnabled ?? false,
            calibrationProfile: data.calibrationProfile ?? null,
            showCalibrationOption: (data.adaptiveCalibrationEnabled ?? false) && !(data.calibrationProfile?.completed),
          };
          setWelcomeData(welcomePayload);

          if (welcomePayload.adaptiveCalibrationEnabled && welcomePayload.calibrationProfile?.completed) {
            if (welcomePayload.calibrationProfile?.personalizedLanding) {
              setLandingData(welcomePayload.calibrationProfile.personalizedLanding);
            } else {
              setIntakeSubmitting(true);
              try {
                const landingRes = await fetch("/api/public/generate-landing", {
                  method: "POST",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                });
                if (landingRes.ok) {
                  const landing = await landingRes.json();
                  setLandingData(landing);
                }
              } catch {} finally {
                setIntakeSubmitting(false);
              }
            }
          }
        }
      }
    } catch {
      setError("Connection error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleIntakeComplete = async (result: CalibrationResult) => {
    if (!welcomeData) return;
    setIntakeSubmitting(true);
    try {
      const saveRes = await fetch("/api/public/calibration-profile", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result),
      });
      if (!saveRes.ok && saveRes.status !== 409) {
        console.error("Failed to save calibration profile");
      }

      const landingRes = await fetch("/api/public/generate-landing", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (landingRes.ok) {
        const landing = await landingRes.json();
        setLandingData(landing);
      } else {
        onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses);
      }
    } catch {
      onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses);
    } finally {
      setIntakeSubmitting(false);
      setIntakeExpanded(false);
    }
  };

  if (certificateOnlyData) {
    return <CertificateOnlyView data={certificateOnlyData} />;
  }

  if (intakeSubmitting) {
    return (
      <div className="fixed inset-0 z-[60] flex items-center justify-center" style={{ background: "rgba(4,8,14,0.97)" }} data-testid="modal-intake-loading">
        <div className="text-center">
          <Loader2 className="w-10 h-10 mx-auto mb-4 animate-spin" style={{ color: "rgba(0,229,255,0.70)" }} />
          <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.70)" }}>Setting things up for you...</div>
        </div>
      </div>
    );
  }

  const handleIntakeSkip = () => {
    if (!welcomeData) return;
    setIntakeExpanded(false);
    onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses);
  };

  if (landingData && welcomeData) {
    return (
      <PersonalizedLanding
        data={landingData}
        onSelectPrompt={(prompt) => onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses, prompt)}
        onExplore={() => onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses)}
      />
    );
  }

  if (welcomeData) {
    const showCalibOpt = welcomeData.showCalibrationOption;
    const maxW = welcomeData.personalization || showCalibOpt ? "max-w-[min(30rem,calc(100vw-1.5rem))]" : "max-w-[min(22rem,calc(100vw-1.5rem))]";

    return (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4"
        style={{ background: "rgba(4,8,14,0.96)" }}
        data-testid="modal-invite-welcome"
      >
        <div
          className={`relative w-full ${maxW} max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-xl animate-fade-up`}
          style={{
            background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
            border: "1px solid rgba(0,229,255,0.26)",
            boxShadow: "0 0 60px rgba(0,229,255,0.10), 0 0 0 1px rgba(0,229,255,0.06), inset 0 1px 0 rgba(0,229,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.40)"
          }}
        >
          {showIntake ? (
            <CalibrationIntake
              inline
              onComplete={handleIntakeComplete}
              onSkip={handleIntakeSkip}
            />
          ) : (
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
                <div className="text-[12px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.68)" }} data-testid="text-welcome-greeting">
                  {welcomeData.personalization
                    ? `${welcomeData.personalization.recipientName}, here's how this can transform your work...`
                    : "Welcome to the RESONANCE Engine."
                  }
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
            {welcomeData.personalization && (
              <div className="rounded-lg px-3.5 py-3"
                style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.12)" }}>
                <div className="text-[9px] font-mono uppercase tracking-[0.18em] mb-1.5" style={{ color: "rgba(0,229,255,0.88)" }}>Your Personalized Brief</div>
                <div className="text-[12px] font-mono leading-relaxed whitespace-pre-line" style={{ color: "rgba(229,233,240,0.78)" }} data-testid="text-welcome-pitch">
                  {welcomeData.personalization.generatedPitch}
                </div>
              </div>
            )}
            {!welcomeData.personalization && welcomeData.suggestion && !showCalibOpt && (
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

            {showCalibOpt ? (
              <div className="space-y-3 text-left">
                <div className="text-[11px] font-mono text-center" style={{ color: "rgba(229,233,240,0.55)" }}>
                  Take 60 seconds to personalize your experience — or jump straight in.
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    data-testid="button-calibrate-now"
                    onClick={() => setIntakeExpanded(prev => !prev)}
                    className="flex flex-col items-center gap-2 rounded-lg px-3 py-4 transition-all text-center"
                    style={{
                      background: intakeExpanded ? "rgba(0,229,255,0.12)" : "rgba(0,229,255,0.05)",
                      border: `1px solid ${intakeExpanded ? "rgba(0,229,255,0.50)" : "rgba(0,229,255,0.25)"}`,
                    }}
                  >
                    <Brain className="w-5 h-5" style={{ color: intakeExpanded ? "#00e5ff" : "rgba(0,229,255,0.65)" }} />
                    <div>
                      <div className="font-orbitron text-[11px] tracking-wider" style={{ color: intakeExpanded ? "#00e5ff" : "rgba(229,233,240,0.85)" }}>
                        CALIBRATE NOW
                      </div>
                      <div className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(229,233,240,0.45)" }}>
                        Personalize responses
                      </div>
                    </div>
                    {intakeExpanded ? <ChevronUp className="w-3 h-3" style={{ color: "rgba(0,229,255,0.6)" }} /> : <ChevronDown className="w-3 h-3" style={{ color: "rgba(229,233,240,0.35)" }} />}
                  </button>
                  <button
                    data-testid="button-skip-for-now"
                    onClick={() => onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses)}
                    onMouseEnter={() => setSkipHovered(true)}
                    onMouseLeave={() => setSkipHovered(false)}
                    className="flex flex-col items-center gap-2 rounded-lg px-3 py-4 transition-all text-center"
                    style={{
                      background: skipHovered ? "rgba(229,233,240,0.07)" : "rgba(229,233,240,0.03)",
                      border: `1px solid ${skipHovered ? "rgba(229,233,240,0.30)" : "rgba(229,233,240,0.18)"}`,
                    }}
                  >
                    <CheckCircle2 className="w-5 h-5" style={{ color: "rgba(229,233,240,0.55)" }} />
                    <div>
                      <div className="font-orbitron text-[11px] tracking-wider" style={{ color: "rgba(229,233,240,0.80)" }}>
                        SKIP FOR NOW
                      </div>
                      <div className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(229,233,240,0.40)" }}>
                        Use default settings
                      </div>
                    </div>
                  </button>
                </div>

                {intakeExpanded && (
                  <div
                    className="rounded-lg overflow-hidden"
                    style={{ border: "1px solid rgba(0,229,255,0.20)", background: "rgba(0,229,255,0.02)" }}
                    data-testid="section-inline-intake"
                  >
                    <CalibrationIntake
                      onComplete={handleIntakeComplete}
                      onSkip={handleIntakeSkip}
                      inline
                    />
                  </div>
                )}
              </div>
            ) : (
              <Button
                data-testid="button-welcome-begin"
                onClick={() => {
                  onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses);
                }}
                className="w-full font-orbitron text-[12px] tracking-widest"
                style={{ background: "#00e5ff", color: "#0b0f14" }}
              >
                BEGIN
              </Button>
            )}

            <div
              className="rounded-lg px-3.5 py-2.5 flex items-center gap-2.5"
              style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.12)" }}
              data-testid="banner-create-profile-cta"
            >
              <UserPlus className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.7)" }} />
              <div className="flex-1">
                <div className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.7)" }}>
                  Save your results and track sessions
                </div>
              </div>
              <Link href="/register">
                <span className="text-[10px] font-mono font-bold tracking-wider whitespace-nowrap cursor-pointer" style={{ color: "#00e5ff" }} data-testid="link-create-profile">
                  CREATE PROFILE →
                </span>
              </Link>
            </div>
            <div className="px-4 pb-3 sm:px-6 sm:pb-4 text-center">
              <div className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.62)" }}>
                Urban Wolf Protocol: Resonance v1.1
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
