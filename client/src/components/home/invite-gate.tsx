import { useState, useEffect } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { suggestions as welcomeSuggestions } from "@/lib/suggestion-config";
import { RequestAccessDialog } from "./modals";
import { Loader2, CheckCircle2, AlertCircle, FileText, Info, UserPlus, ChevronDown, ChevronUp, Brain } from "lucide-react";
import wolfMaskPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import { CalibrationIntake, PersonalizedLanding, type CalibrationResult } from "./calibration-intake";

const GOLD = "rgba(207,164,92,";
const PANEL_BG = "linear-gradient(160deg,#0c1018 0%,#080c12 60%,#040609 100%)";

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
      style={{ background: "rgba(4,6,9,0.97)" }}
      data-testid="view-certificate-only"
    >
      <div
        className="relative w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-sm animate-fade-up"
        style={{
          background: PANEL_BG,
          border: `1px solid ${GOLD}0.26)`,
          boxShadow: `0 0 60px ${GOLD}0.08), inset 0 1px 0 ${GOLD}0.08), inset 0 -1px 0 rgba(0,0,0,0.40)`,
        }}
      >
        <div className="px-5 py-6 sm:px-8 sm:py-8">
          <div className="text-center mb-6">
            <div className="flex justify-center mb-4">
              <div
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-sm flex items-center justify-center"
                style={{
                  border: `2px solid ${GOLD}0.45)`,
                  boxShadow: `0 0 24px ${GOLD}0.15), inset 0 0 12px ${GOLD}0.06)`,
                  background: `${GOLD}0.06)`,
                }}
              >
                <FileText className="w-7 h-7 sm:w-8 sm:h-8" style={{ color: `${GOLD}0.80)` }} />
              </div>
            </div>
            <div className="font-orbitron text-[12px] tracking-[0.25em] uppercase leading-none mb-1.5" style={{ color: `${GOLD}0.88)` }}>
              urbanwolfprotocol.com
            </div>
            <div className="font-orbitron text-base sm:text-lg tracking-[0.12em] leading-tight mb-1" style={{ color: "rgba(229,233,240,0.90)" }}>
              EXECUTION CERTIFICATE
            </div>
            <div className="text-[12px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.50)" }}>
              Your invite code has been fully used. Your certificate is below.
            </div>
          </div>

          {isPending ? (
            <div className="rounded-sm px-4 py-6 text-center" style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.15)` }}>
              <Loader2 className="w-8 h-8 mx-auto mb-3 animate-spin" style={{ color: `${GOLD}0.70)` }} />
              <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.70)" }} data-testid="text-certificate-pending">
                Your session is still processing. The certificate will be available once the analysis is complete.
              </div>
              <div className="text-[11px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.40)" }}>
                Status: {data.sessionStatus?.toUpperCase()}
              </div>
            </div>
          ) : data.certificate ? (
            <>
              <div
                className="rounded-sm overflow-hidden mb-5"
                style={{ border: `1px solid ${GOLD}0.15)`, background: "rgba(6,8,12,0.80)" }}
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
                <button
                  onClick={handleDownload}
                  className="flex items-center gap-2 px-8 py-2.5 rounded-sm font-orbitron text-[11px] tracking-widest transition-all hover:opacity-80"
                  style={{
                    background: `linear-gradient(135deg, ${GOLD}0.22) 0%, ${GOLD}0.14) 100%)`,
                    border: `1px solid ${GOLD}0.45)`,
                    color: `${GOLD}0.92)`,
                  }}
                  data-testid="button-download-certificate"
                >
                  <FileText className="w-4 h-4" />
                  DOWNLOAD CERTIFICATE
                </button>
                <button
                  onClick={() => { window.history.pushState({}, "", "/profile"); window.dispatchEvent(new PopStateEvent("popstate")); }}
                  className="flex items-center gap-2 px-6 py-2.5 rounded-sm font-orbitron text-[11px] tracking-widest transition-all hover:opacity-80"
                  style={{ background: `${GOLD}0.08)`, border: `1px solid ${GOLD}0.28)`, color: `${GOLD}0.75)` }}
                  data-testid="button-view-profile"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/>
                  </svg>
                  VIEW PROFILE
                </button>
              </div>
            </>
          ) : (
            <div className="rounded-sm px-4 py-6 text-center" style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.15)` }}>
              <AlertCircle className="w-8 h-8 mx-auto mb-3" style={{ color: "rgba(229,233,240,0.40)" }} />
              <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.60)" }} data-testid="text-certificate-unavailable">
                No session record found for this invite code. The execution certificate is not available.
              </div>
              <button
                onClick={() => { window.history.pushState({}, "", "/profile"); window.dispatchEvent(new PopStateEvent("popstate")); }}
                className="flex items-center justify-center gap-2 mx-auto mt-4 px-6 py-2.5 rounded-sm font-orbitron text-[11px] tracking-widest transition-all hover:opacity-80"
                style={{ background: `${GOLD}0.08)`, border: `1px solid ${GOLD}0.28)`, color: `${GOLD}0.75)` }}
                data-testid="button-view-profile-no-cert"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/>
                </svg>
                VIEW PROFILE
              </button>
            </div>
          )}

          <div className="mt-6 text-center">
            <div className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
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
          setCertificateOnlyData({ certificate: data.certificate || null, sessionStatus: data.sessionStatus || null });
        } else if (data.expired) {
          setError("This invite code has expired.");
        } else if (data.certificateOnly) {
          setCertificateOnlyData({ certificate: data.certificate || null, sessionStatus: data.sessionStatus || null });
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
      <div className="fixed inset-0 z-[60] flex items-center justify-center" style={{ background: "rgba(4,6,9,0.97)" }} data-testid="modal-intake-loading">
        <div className="text-center">
          <Loader2 className="w-10 h-10 mx-auto mb-4 animate-spin" style={{ color: `${GOLD}0.70)` }} />
          <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>Setting things up for you...</div>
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
        style={{ background: "rgba(4,6,9,0.96)" }}
        data-testid="modal-invite-welcome"
      >
        <div
          className={`relative w-full ${maxW} max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-sm animate-fade-up`}
          style={{
            background: PANEL_BG,
            border: `1px solid ${GOLD}0.26)`,
            boxShadow: `0 0 60px ${GOLD}0.08), inset 0 1px 0 ${GOLD}0.08), inset 0 -1px 0 rgba(0,0,0,0.40)`,
          }}
        >
          <div className="px-4 py-5 sm:px-6 sm:py-7 text-center space-y-4 sm:space-y-5">
            <div className="flex justify-center">
              <div
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-sm flex items-center justify-center"
                style={{
                  border: `2px solid rgba(34,197,94,0.45)`,
                  boxShadow: `0 0 24px rgba(34,197,94,0.15), inset 0 0 12px rgba(34,197,94,0.06)`,
                  background: `rgba(34,197,94,0.06)`,
                }}
              >
                <CheckCircle2 className="w-7 h-7 sm:w-8 sm:h-8" style={{ color: "rgba(34,197,94,0.80)" }} />
              </div>
            </div>
            <div>
              <div className="font-orbitron text-[12px] tracking-[0.25em] uppercase leading-none mb-1.5" style={{ color: `${GOLD}0.88)` }}>
                urbanwolfprotocol.com
              </div>
              <div className="font-orbitron text-base sm:text-lg tracking-[0.12em] leading-tight mb-1" style={{ color: "rgba(229,233,240,0.90)" }}>
                ACCESS GRANTED
              </div>
              <div className="text-[12px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.65)" }} data-testid="text-welcome-greeting">
                {welcomeData.personalization
                  ? `${welcomeData.personalization.recipientName}, here's how this can transform your work...`
                  : "Welcome to the RESONANCE Engine."
                }
              </div>
            </div>
            <div
              className="rounded-sm px-3.5 py-2.5"
              style={{ background: `${GOLD}0.05)`, border: `1px solid ${GOLD}0.15)` }}
            >
              <div className="text-[9px] font-mono uppercase tracking-[0.18em] mb-1" style={{ color: `${GOLD}0.85)` }}>Code Status</div>
              <div className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.90)" }} data-testid="text-welcome-remaining">
                {welcomeData.remainingUses > 0
                  ? <>{welcomeData.remainingUses} use{welcomeData.remainingUses !== 1 ? "s" : ""} remaining on your code</>
                  : welcomeData.remainingUses === 0
                    ? <>This was the last use of your code</>
                    : <>Code redeemed successfully</>
                }
              </div>
              <div className="text-[11px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.45)" }} data-testid="text-welcome-expires">
                {welcomeData.expiresAt ? (
                  <>Valid until {new Date(welcomeData.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</>
                ) : (
                  <>No expiration</>
                )}
              </div>
            </div>
            {welcomeData.personalization && (
              <div
                className="rounded-sm px-3.5 py-3"
                style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.12)` }}
              >
                <div className="text-[9px] font-mono uppercase tracking-[0.18em] mb-1.5" style={{ color: `${GOLD}0.82)` }}>Your Personalized Brief</div>
                <div className="text-[12px] font-mono leading-relaxed whitespace-pre-line" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-welcome-pitch">
                  {welcomeData.personalization.generatedPitch}
                </div>
              </div>
            )}
            {!welcomeData.personalization && welcomeData.suggestion && !showCalibOpt && (
              <div
                className="rounded-sm px-3.5 py-3"
                style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.12)` }}
              >
                <div className="text-[9px] font-mono uppercase tracking-[0.18em] mb-1.5" style={{ color: `${GOLD}0.82)` }}>Try This</div>
                <div className="text-[13px] font-mono leading-relaxed italic" style={{ color: `${GOLD}0.70)` }} data-testid="text-welcome-suggestion">
                  "{welcomeData.suggestion.main}"
                </div>
                <div className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.65)" }}>
                  {welcomeData.suggestion.category}
                </div>
              </div>
            )}

            {showCalibOpt ? (
              <div className="space-y-3 text-left">
                <div className="text-[11px] font-mono text-center" style={{ color: "rgba(229,233,240,0.50)" }}>
                  Take 60 seconds to personalize your experience — or jump straight in.
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    data-testid="button-calibrate-now"
                    onClick={() => setIntakeExpanded(prev => !prev)}
                    className="flex flex-col items-center gap-2 rounded-sm px-3 py-4 transition-all text-center"
                    style={{
                      background: intakeExpanded ? `${GOLD}0.12)` : `${GOLD}0.05)`,
                      border: `1px solid ${intakeExpanded ? GOLD + "0.50)" : GOLD + "0.22)"}`,
                    }}
                  >
                    <Brain className="w-5 h-5" style={{ color: intakeExpanded ? `${GOLD}0.90)` : `${GOLD}0.60)` }} />
                    <div>
                      <div className="font-orbitron text-[11px] tracking-wider" style={{ color: intakeExpanded ? `${GOLD}0.92)` : "rgba(229,233,240,0.82)" }}>
                        CALIBRATE NOW
                      </div>
                      <div className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(229,233,240,0.40)" }}>
                        Personalize responses
                      </div>
                    </div>
                    {intakeExpanded
                      ? <ChevronUp className="w-3 h-3" style={{ color: `${GOLD}0.55)` }} />
                      : <ChevronDown className="w-3 h-3" style={{ color: "rgba(229,233,240,0.30)" }} />
                    }
                  </button>
                  <button
                    data-testid="button-skip-for-now"
                    onClick={() => onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses)}
                    onMouseEnter={() => setSkipHovered(true)}
                    onMouseLeave={() => setSkipHovered(false)}
                    className="flex flex-col items-center gap-2 rounded-sm px-3 py-4 transition-all text-center"
                    style={{
                      background: skipHovered ? "rgba(229,233,240,0.07)" : "rgba(229,233,240,0.03)",
                      border: `1px solid ${skipHovered ? "rgba(229,233,240,0.28)" : "rgba(229,233,240,0.14)"}`,
                    }}
                  >
                    <CheckCircle2 className="w-5 h-5" style={{ color: "rgba(229,233,240,0.50)" }} />
                    <div>
                      <div className="font-orbitron text-[11px] tracking-wider" style={{ color: "rgba(229,233,240,0.78)" }}>
                        SKIP FOR NOW
                      </div>
                      <div className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(229,233,240,0.38)" }}>
                        Use default settings
                      </div>
                    </div>
                  </button>
                </div>

                {intakeExpanded && (
                  <div
                    className="rounded-sm overflow-hidden"
                    style={{ border: `1px solid ${GOLD}0.18)`, background: `${GOLD}0.02)` }}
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
              <button
                data-testid="button-welcome-begin"
                onClick={() => {
                  onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses);
                }}
                className="w-full py-2.5 rounded-sm font-orbitron text-[12px] tracking-widest uppercase transition-all hover:opacity-85"
                style={{
                  background: `linear-gradient(135deg, ${GOLD}0.22) 0%, ${GOLD}0.14) 100%)`,
                  border: `1px solid ${GOLD}0.45)`,
                  color: `${GOLD}0.92)`,
                  boxShadow: `0 0 16px ${GOLD}0.10)`,
                }}
              >
                BEGIN
              </button>
            )}

            <div
              className="rounded-sm px-3.5 py-2.5 flex items-center gap-2.5"
              style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.12)` }}
              data-testid="banner-create-profile-cta"
            >
              <UserPlus className="w-4 h-4 shrink-0" style={{ color: `${GOLD}0.65)` }} />
              <div className="flex-1">
                <div className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>
                  Save your results and track sessions
                </div>
              </div>
              <Link href="/register">
                <span className="text-[10px] font-mono font-bold tracking-wider whitespace-nowrap cursor-pointer" style={{ color: `${GOLD}0.88)` }} data-testid="link-create-profile">
                  CREATE PROFILE →
                </span>
              </Link>
            </div>
            <div className="px-4 pb-3 sm:px-6 sm:pb-4 text-center">
              <div className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.45)" }}>
                Urban Wolf Protocol: Resonance v1.1
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(4,6,9,0.94)" }}
      data-testid="modal-invite-gate"
      onClick={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div
        className="relative w-full max-w-md max-h-[calc(100dvh-2rem)] flex flex-col rounded-sm animate-fade-up"
        style={{
          background: PANEL_BG,
          border: `1px solid ${GOLD}0.22)`,
          boxShadow: `0 0 80px ${GOLD}0.08), inset 0 1px 0 ${GOLD}0.08)`,
        }}
      >
        <div
          className="px-5 py-4 sm:px-6 sm:py-5 shrink-0 flex items-center justify-between"
          style={{ borderBottom: `1px solid ${GOLD}0.10)` }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-sm overflow-hidden shrink-0"
              style={{ border: `1.5px solid ${GOLD}0.35)`, boxShadow: `0 0 20px ${GOLD}0.12)` }}
            >
              <img
                src={wolfMaskPath}
                alt="Urban Wolf Protocol"
                style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 25%", filter: "brightness(0.75) saturate(0.85)" }}
              />
            </div>
            <div>
              <div className="font-orbitron text-sm tracking-wider" style={{ color: "rgba(229,233,240,0.90)" }}>
                Invite Only Access
              </div>
              <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.50)" }}>
                Enter your code to start analyzing
              </div>
            </div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-sm flex items-center justify-center hover:bg-white/5 transition-colors"
              data-testid="button-close-invite-gate"
              aria-label="Close"
            >
              <span className="text-lg" style={{ color: "rgba(229,233,240,0.45)" }}>×</span>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6 space-y-4">
          <div className="space-y-4">
            <input
              data-testid="input-invite-code"
              type="text"
              value={code}
              onChange={e => setCode(e.target.value)}
              onKeyDown={e => e.key === "Enter" && termsChecked && handleRedeem()}
              placeholder="Enter invite code"
              maxLength={64}
              className="w-full rounded-sm px-5 py-3.5 text-center font-mono tracking-wider focus:outline-none transition-colors text-base"
              style={{
                background: "rgba(4,6,9,0.80)",
                border: `1px solid ${GOLD}0.20)`,
                color: "rgba(229,233,240,0.92)",
                fontSize: "16px",
              }}
              onFocus={e => { e.currentTarget.style.borderColor = `${GOLD}0.65)`; }}
              onBlur={e => { e.currentTarget.style.borderColor = `${GOLD}0.20)`; }}
              autoComplete="off"
              spellCheck={false}
            />
            {error && (
              <div className="flex items-center gap-2.5 text-sm font-mono rounded-sm px-4 py-3" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.22)", color: "rgba(239,68,68,0.82)" }} data-testid="text-invite-error">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}
            {showTermsConsent && (
              <label
                className="flex items-start gap-3 cursor-pointer select-none rounded-sm px-3 py-2.5"
                style={{ background: `${GOLD}0.03)`, border: `1px solid ${GOLD}0.10)` }}
              >
                <input
                  type="checkbox"
                  checked={termsChecked}
                  onChange={e => setTermsChecked(e.target.checked)}
                  className="mt-0.5 w-4 h-4 shrink-0"
                  data-testid="checkbox-terms-consent"
                />
                <span className="text-[11px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.58)" }}>
                  I agree to the <a href="/terms" className="underline" style={{ color: `${GOLD}0.70)` }} target="_blank">Terms of Use</a>, <a href="/privacy" className="underline" style={{ color: `${GOLD}0.70)` }} target="_blank">Privacy Policy</a>, and <a href="/ai-disclosure" className="underline" style={{ color: `${GOLD}0.70)` }} target="_blank">AI & Data Disclosure</a>. All outputs are AI-generated and may be inaccurate.
                </span>
              </label>
            )}
            <button
              data-testid="button-unlock-access"
              onClick={handleRedeem}
              disabled={loading || code.trim().length < 4 || !termsChecked}
              className="w-full py-3 rounded-sm font-orbitron text-sm tracking-widest uppercase transition-all disabled:opacity-40"
              style={{
                background: termsChecked
                  ? `linear-gradient(135deg, ${GOLD}0.22) 0%, ${GOLD}0.14) 100%)`
                  : `${GOLD}0.06)`,
                border: `1px solid ${termsChecked ? GOLD + "0.45)" : GOLD + "0.18)"}`,
                color: `${GOLD}0.92)`,
                boxShadow: termsChecked ? `0 0 16px ${GOLD}0.10)` : "none",
              }}
            >
              {loading
                ? <span className="flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Verifying...</span>
                : "UNLOCK ACCESS"
              }
            </button>
          </div>

          <div className="space-y-2.5">
            <button
              data-testid="button-request-access-gate"
              onClick={() => setRequestAccessOpen(true)}
              aria-label="Request an invite code"
              className="w-full py-3 rounded-sm font-mono text-sm tracking-wider transition-all hover:opacity-80"
              style={{ borderColor: `${GOLD}0.22)`, color: `${GOLD}0.72)`, background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.22)` }}
            >
              Don't have a code? Request Access
            </button>
            <div className="flex items-center justify-center gap-3">
              <Link href="/login" data-testid="link-login-header">
                <span className="font-mono text-[11px] tracking-wider cursor-pointer hover:underline" style={{ color: `${GOLD}0.58)` }}>
                  Sign In
                </span>
              </Link>
              <span style={{ color: "rgba(229,233,240,0.20)" }}>·</span>
              <Link href="/forgot-password" data-testid="link-forgot-password">
                <span className="font-mono text-[11px] tracking-wider cursor-pointer hover:underline" style={{ color: "rgba(229,233,240,0.40)" }}>
                  Forgot password?
                </span>
              </Link>
            </div>
            <div className="text-[10px] font-mono text-center" style={{ color: "rgba(229,233,240,0.35)" }} data-testid="text-invite-expiry-note">
              Invite codes are valid for 5 days. Single-use codes are removed 24h after use.
            </div>
          </div>
        </div>
      </div>
      <RequestAccessDialog open={requestAccessOpen} onOpenChange={setRequestAccessOpen} />
    </div>
  );
}
