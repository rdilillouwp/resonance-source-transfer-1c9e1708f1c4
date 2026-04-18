import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiRequest, queryClient, getQueryFn } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { SessionTimestamps } from "@/components/session-timestamps";
import {
  User, ArrowLeft, Clock, CheckCircle2, Lock, AlertCircle,
  Loader2, Send, ShoppingCart, Eye, CreditCard, Package, Brain,
  Shield, Mail, KeyRound, LogOut, XCircle, Gift, Copy, Link, Star, UserPlus, Target, Zap,
} from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";
import { CalibrationIntake, type CalibrationResult } from "@/components/home/calibration-intake";

interface ProfileSession {
  id: number;
  status: string;
  provider: string;
  routeProfile: string | null;
  createdAt: string;
  updatedAt: string;
  completedCount: number;
}

interface ProfileData {
  code: string;
  label: string | null;
  maxUses: number;
  useCount: number;
  remainingUses: number;
  createdAt: string;
  expiresAt: string | null;
  sessions: ProfileSession[];
  paypalConfigured: boolean;
  isMember?: boolean;
}

function ExpiryCountdown({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const exp = new Date(expiresAt).getTime();
  const diff = exp - now;
  const expired = diff <= 0;
  let countdown = "Expired";
  if (!expired) {
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    if (days > 0) countdown = `${days}d ${hours}h left`;
    else if (hours > 0) countdown = `${hours}h ${minutes}m left`;
    else countdown = `${minutes}m left`;
  }
  return (
    <div data-testid="text-code-expires">
      <div className="text-sm font-mono font-bold" style={{ color: expired ? "#ef4444" : "#4ade80" }}>
        {countdown}
      </div>
      <div className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(255,255,255,0.4)" }}>
        {new Date(expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
      </div>
    </div>
  );
}

const CREDIT_TIERS = [
  { slug: "lite", name: "Lite", credits: 1, price: "4.99", description: "Single analysis credit" },
  { slug: "standard", name: "Standard", credits: 3, price: "12.99", description: "Multi-analysis pack" },
  { slug: "full", name: "Full", credits: 5, price: "19.99", description: "Extended analysis suite" },
  { slug: "verification", name: "Verification", credits: 8, price: "29.99", description: "Complete verification package" },
];

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { color: string; bg: string; border: string; label: string; icon: typeof CheckCircle2 }> = {
    completed: { color: "#00e5ff", bg: "rgba(0,229,255,0.12)", border: "rgba(0,229,255,0.3)", label: "COMPLETED", icon: CheckCircle2 },
    running: { color: "#fbbf24", bg: "rgba(251,191,36,0.12)", border: "rgba(251,191,36,0.3)", label: "RUNNING", icon: Loader2 },
    hardlocked: { color: "#ef4444", bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.3)", label: "BLOCKED", icon: Lock },
    cancelled: { color: "#9ca3af", bg: "rgba(156,163,175,0.12)", border: "rgba(156,163,175,0.3)", label: "CANCELLED", icon: AlertCircle },
  };
  const c = config[status] || config.cancelled;
  const Icon = c.icon;
  return (
    <span
      className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-2 py-0.5 rounded-full"
      style={{ background: c.bg, border: `1px solid ${c.border}`, color: c.color }}
      data-testid={`badge-status-${status}`}
    >
      <Icon className={`w-3 h-3 ${status === "running" ? "animate-spin" : ""}`} />
      {c.label}
    </span>
  );
}

function SectionPanel({ title, icon: Icon, children }: { title: string; icon: typeof User; children: React.ReactNode }) {
  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{
        background: "rgba(6,9,16,0.85)",
        border: "1px solid rgba(0,229,255,0.12)",
        boxShadow: "0 0 20px rgba(0,0,0,0.3)",
      }}
    >
      <div
        className="px-5 py-3 flex items-center gap-2"
        style={{ borderBottom: "1px solid rgba(0,229,255,0.12)", background: "rgba(0,229,255,0.03)" }}
      >
        <Icon className="w-4 h-4" style={{ color: "rgba(0,229,255,0.9)" }} />
        <span className="text-xs font-mono uppercase tracking-widest font-semibold" style={{ color: "rgba(0,229,255,0.9)" }}>
          {title}
        </span>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

function AccountSection() {
  const { user, logout, refresh } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [showRecoveryCodes, setShowRecoveryCodes] = useState(false);

  const setup2FAMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/2fa/setup");
      return res.json();
    },
  });

  const verify2FAMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest("POST", "/api/auth/2fa/verify", { code });
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: "2FA Enabled", description: "Two-factor authentication has been enabled." });
      setShowRecoveryCodes(true);
      refresh();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: "Could not set up 2FA. Please try again.", variant: "destructive" });
    },
  });

  const disable2FAMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest("POST", "/api/auth/2fa/disable", { code });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "2FA Disabled", description: "Two-factor authentication has been disabled." });
      setup2FAMutation.reset();
      refresh();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: "Could not disable 2FA. Please try again.", variant: "destructive" });
    },
  });

  const resendVerificationMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/resend-verification");
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Verification Sent", description: "A verification email has been sent." });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: "Could not send verification. Please try again.", variant: "destructive" });
    },
  });

  const [totpCode, setTotpCode] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const setPasswordMutation = useMutation({
    mutationFn: async (password: string) => {
      const res = await apiRequest("POST", "/api/auth/set-password", { password });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Password Set", description: "You can now sign in with your email and password." });
      setNewPassword("");
      setConfirmPassword("");
      refresh();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: "Could not set password. Please try again.", variant: "destructive" });
    },
  });

  if (!user) return null;

  return (
    <>
      <SectionPanel title="Account" icon={User}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div>
              <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Email</div>
              <div className="text-sm font-mono" style={{ color: "rgba(0,229,255,0.9)" }} data-testid="text-account-email">{user.email}</div>
            </div>
            <div>
              <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Name</div>
              <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="text-account-name">{user.displayName || "Not set"}</div>
            </div>
            <div>
              <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Role</div>
              <div className="text-sm font-mono font-bold" style={{ color: user.role === "admin" ? "#fbbf24" : "#4ade80" }} data-testid="text-account-role">
                {user.role.toUpperCase()}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1.5">
              {user.emailVerified ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full" style={{ background: "rgba(34,197,94,0.12)", border: "1px solid rgba(34,197,94,0.3)", color: "#4ade80" }} data-testid="badge-email-verified">
                  <CheckCircle2 className="w-3 h-3" /> Verified
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full" style={{ background: "rgba(251,191,36,0.12)", border: "1px solid rgba(251,191,36,0.3)", color: "#fbbf24" }} data-testid="badge-email-unverified">
                    <AlertCircle className="w-3 h-3" /> Unverified
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => resendVerificationMutation.mutate()}
                    disabled={resendVerificationMutation.isPending}
                    className="text-[11px] font-mono h-6 px-2"
                    data-testid="button-resend-verification"
                  >
                    {resendVerificationMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Mail className="w-3 h-3 mr-1" />}
                    Resend
                  </Button>
                </>
              )}
            </div>
            {user.oauthProvider && (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full" style={{ background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.2)", color: "rgba(0,229,255,0.8)" }}>
                <Shield className="w-3 h-3" /> {user.oauthProvider.charAt(0).toUpperCase() + user.oauthProvider.slice(1)}
              </span>
            )}
          </div>

          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={async () => { await logout(); setLocation("/"); }}
              className="font-mono text-xs"
              data-testid="button-logout"
            >
              <LogOut className="w-3 h-3 mr-1" /> Sign Out
            </Button>
          </div>

          {/* Task #766: account-wide default for whether new sessions are
              publicly viewable at /v/{verificationId}. Each session can still
              override this, but this controls the starting value. */}
          <DefaultSessionVisibility />
        </div>
      </SectionPanel>

      {user.oauthProvider && !user.hasPassword && (
        <SectionPanel title="Set Password" icon={Lock}>
          <div className="space-y-3">
            <p className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
              Set a password to enable email/password sign-in alongside your OAuth account.
            </p>
            <Input
              data-testid="input-new-password"
              type="password"
              placeholder="New password (min 8 characters)"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              className="bg-black/50 font-mono text-sm"
            />
            <Input
              data-testid="input-confirm-password"
              type="password"
              placeholder="Confirm password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              className="bg-black/50 font-mono text-sm"
            />
            <Button
              data-testid="button-set-password"
              size="sm"
              onClick={() => {
                if (newPassword.length < 8) {
                  toast({ title: "Error", description: "Password must be at least 8 characters.", variant: "destructive" });
                  return;
                }
                if (newPassword !== confirmPassword) {
                  toast({ title: "Error", description: "Passwords do not match.", variant: "destructive" });
                  return;
                }
                setPasswordMutation.mutate(newPassword);
              }}
              disabled={!newPassword || !confirmPassword || setPasswordMutation.isPending}
              className="font-mono text-xs"
            >
              {setPasswordMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Lock className="w-3 h-3 mr-1" />}
              Set Password
            </Button>
          </div>
        </SectionPanel>
      )}

      {user.requires2FASetup && (
        <div className="rounded-xl p-4" style={{ background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.3)" }}>
          <div className="flex items-center gap-2 mb-1">
            <Shield className="w-4 h-4" style={{ color: "#fbbf24" }} />
            <span className="text-sm font-mono font-bold" style={{ color: "#fbbf24" }}>2FA Recommended for Admin Accounts</span>
          </div>
          <p className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
            As an admin, you are strongly encouraged to enable two-factor authentication below.
          </p>
        </div>
      )}

      <SectionPanel title="Two-Factor Authentication" icon={KeyRound}>
        {user.totpEnabled ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full" style={{ background: "rgba(34,197,94,0.12)", border: "1px solid rgba(34,197,94,0.3)", color: "#4ade80" }} data-testid="badge-2fa-enabled">
                <Shield className="w-3 h-3" /> 2FA Enabled
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Input
                data-testid="input-disable-2fa"
                type="text"
                placeholder="Enter TOTP or recovery code"
                value={disableCode}
                onChange={e => setDisableCode(e.target.value)}
                className="bg-black/50 font-mono text-xs max-w-[200px]"
                maxLength={20}
              />
              <Button
                variant="destructive"
                size="sm"
                onClick={() => { disable2FAMutation.mutate(disableCode); setDisableCode(""); }}
                disabled={!disableCode || disable2FAMutation.isPending}
                className="font-mono text-xs"
                data-testid="button-disable-2fa"
              >
                {disable2FAMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <XCircle className="w-3 h-3 mr-1" />}
                Disable
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {!setup2FAMutation.data ? (
              <div>
                <p className="text-xs font-mono mb-3" style={{ color: "rgba(255,255,255,0.5)" }}>
                  Add two-factor security with a TOTP authenticator app.
                </p>
                <Button
                  size="sm"
                  onClick={() => setup2FAMutation.mutate()}
                  disabled={setup2FAMutation.isPending}
                  className="font-mono text-xs"
                  style={{ background: "rgba(0,229,255,0.15)", border: "1px solid rgba(0,229,255,0.3)", color: "#00e5ff" }}
                  data-testid="button-setup-2fa"
                >
                  {setup2FAMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Shield className="w-3 h-3 mr-1" />}
                  Set Up 2FA
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
                  Scan this QR code with your authenticator app, then enter the code below.
                </p>
                <div className="flex justify-center">
                  <img
                    src={setup2FAMutation.data.qrCode}
                    alt="2FA QR Code"
                    className="rounded-lg"
                    style={{ border: "1px solid rgba(0,229,255,0.2)" }}
                    data-testid="img-2fa-qr"
                  />
                </div>
                <div className="text-center">
                  <span className="text-[10px] font-mono break-all" style={{ color: "rgba(255,255,255,0.3)" }}>
                    Secret: {setup2FAMutation.data.secret}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    data-testid="input-verify-2fa"
                    type="text"
                    placeholder="6-digit code"
                    value={totpCode}
                    onChange={e => setTotpCode(e.target.value)}
                    className="bg-black/50 font-mono text-xs text-center tracking-widest max-w-[150px]"
                    maxLength={6}
                  />
                  <Button
                    size="sm"
                    onClick={() => { verify2FAMutation.mutate(totpCode); setTotpCode(""); }}
                    disabled={totpCode.length < 6 || verify2FAMutation.isPending}
                    className="font-mono text-xs"
                    data-testid="button-verify-2fa"
                  >
                    {verify2FAMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : "Verify"}
                  </Button>
                </div>
                {showRecoveryCodes && verify2FAMutation.data?.recoveryCodes && (
                  <div className="rounded-lg p-3" style={{ background: "rgba(251,191,36,0.06)", border: "1px solid rgba(251,191,36,0.2)" }}>
                    <p className="text-[11px] font-mono font-bold mb-2" style={{ color: "#fbbf24" }}>
                      Recovery Codes - Save these somewhere safe!
                    </p>
                    <div className="grid grid-cols-2 gap-1">
                      {verify2FAMutation.data.recoveryCodes.map((code: string, i: number) => (
                        <div key={i} className="text-xs font-mono px-2 py-1 rounded" style={{ background: "rgba(0,0,0,0.3)", color: "rgba(255,255,255,0.7)" }} data-testid={`text-recovery-code-${i}`}>
                          {code}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </SectionPanel>
    </>
  );
}

interface RewardsData {
  claimed: { rewardType: string; grantedAt: string }[];
  referralSlug: string | null;
  referralLink: string | null;
  status: {
    hasAccount: boolean;
    emailVerified: boolean;
    hasCompletedRun: boolean;
    hasReview: boolean;
  };
}

function OutcomeAccuracySection() {
  const accuracyQuery = useQuery<{
    total: number;
    spotOn: number;
    partiallyRight: number;
    missedTheMark: number;
    tooEarly: number;
    accuracyRate: number;
  }>({
    queryKey: ["/api/public/outcome-accuracy"],
    retry: false,
  });

  if (accuracyQuery.isLoading) {
    return (
      <SectionPanel title="Outcome Accuracy" icon={Target}>
        <div className="flex items-center gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
          <Loader2 className="w-3 h-3 animate-spin" /> Loading accuracy data...
        </div>
      </SectionPanel>
    );
  }

  if (accuracyQuery.isError || !accuracyQuery.data || accuracyQuery.data.total === 0) return null;

  const stats = accuracyQuery.data;
  const ratable = stats.spotOn + stats.partiallyRight + stats.missedTheMark;
  const accuracyColor = stats.accuracyRate >= 75 ? "#22c55e" : stats.accuracyRate >= 50 ? "#f59e0b" : "#ef4444";

  return (
    <SectionPanel title="Outcome Accuracy" icon={Target}>
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex flex-col items-center justify-center w-20 h-20 rounded-full shrink-0" style={{
            background: `${accuracyColor}10`,
            border: `2px solid ${accuracyColor}40`,
          }} data-testid="outcome-accuracy-gauge">
            <span className="text-xl font-mono font-bold" style={{ color: accuracyColor }}>{stats.accuracyRate}%</span>
            <span className="text-[9px] font-mono uppercase" style={{ color: `${accuracyColor}80` }}>Accuracy</span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-mono mb-2" style={{ color: "rgba(255,255,255,0.5)" }}>
              Based on {ratable} rated outcome{ratable !== 1 ? "s" : ""} ({stats.tooEarly} pending)
            </p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: "Spot On", count: stats.spotOn, color: "#22c55e" },
                { label: "Partial", count: stats.partiallyRight, color: "#f59e0b" },
                { label: "Missed", count: stats.missedTheMark, color: "#ef4444" },
              ].map(({ label, count, color }) => (
                <div key={label} className="text-center px-2 py-1.5 rounded-lg" style={{
                  background: `${color}08`,
                  border: `1px solid ${color}20`,
                }} data-testid={`outcome-stat-${label.toLowerCase().replace(/\s/g, "-")}`}>
                  <div className="text-sm font-mono font-bold" style={{ color }}>{count}</div>
                  <div className="text-[10px] font-mono uppercase" style={{ color: `${color}80` }}>{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </SectionPanel>
  );
}

function CalibrationSection() {
  const [showIntake, setShowIntake] = useState(false);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  const calibrationQuery = useQuery<{
    enabled: boolean;
    profile: { identityTier: string; decisionStyle: string; tonePrimary: string; contextPrimary: string } | null;
    completedSessionCount: number;
  }>({
    queryKey: ["/api/public/calibration-profile"],
    retry: false,
  });

  const data = calibrationQuery.data;
  if (calibrationQuery.isLoading) return null;
  if (!data || !data.enabled) return null;

  const profile = data.profile;
  const completed = !!profile;

  const TIER_LABELS: Record<string, string> = {
    T7: "Execution-Driven", "T7/T3": "Systems & Execution", T2: "Human-Centered", T3: "Abstract & Pattern", T5: "High Intensity",
  };
  const TONE_LABELS: Record<string, string> = {
    A: "Clean / Direct", B: "Logical / Structured", C: "Reflective / Personal", D: "Pattern / Insight", E: "Raw / Unfiltered",
  };

  const handleComplete = async (result: CalibrationResult) => {
    setSaving(true);
    try {
      await fetch("/api/public/calibration-profile", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result),
      });
      toast({ title: "Calibration Saved", description: "Your profile has been personalized." });
      queryClient.invalidateQueries({ queryKey: ["/api/public/calibration-profile"] });
    } catch {
      toast({ title: "Error", description: "Could not save calibration. Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
      setShowIntake(false);
    }
  };

  return (
    <>
      {showIntake && (
        <CalibrationIntake
          onComplete={handleComplete}
          onSkip={() => setShowIntake(false)}
        />
      )}
      <SectionPanel title="Calibration Profile" icon={Brain}>
        {saving ? (
          <div className="flex items-center gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
            <Loader2 className="w-3 h-3 animate-spin" /> Saving your calibration...
          </div>
        ) : completed && profile ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {profile.identityTier && (
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Identity Tier</div>
                  <div className="text-sm font-mono font-bold" style={{ color: "#00e5ff" }} data-testid="text-calibration-tier">{profile.identityTier}</div>
                  <div className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>{TIER_LABELS[profile.identityTier] || ""}</div>
                </div>
              )}
              {profile.decisionStyle && (
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Decision Style</div>
                  <div className="text-sm font-mono font-bold" style={{ color: "rgba(229,233,240,0.85)" }} data-testid="text-calibration-style">{profile.decisionStyle}</div>
                </div>
              )}
              {profile.tonePrimary && (
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Response Tone</div>
                  <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-calibration-tone">{TONE_LABELS[profile.tonePrimary] || profile.tonePrimary}</div>
                </div>
              )}
              {profile.contextPrimary && (
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Primary Context</div>
                  <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-calibration-context">{profile.contextPrimary}</div>
                </div>
              )}
            </div>
            <Button
              size="sm"
              onClick={() => setShowIntake(true)}
              className="font-mono text-xs"
              style={{ background: "rgba(0,229,255,0.10)", border: "1px solid rgba(0,229,255,0.25)", color: "#00e5ff" }}
              data-testid="button-retake-calibration"
            >
              <Brain className="w-3 h-3 mr-1" /> Retake Assessment
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
              Take the 60-second calibration to personalize how the engine responds to you.
            </p>
            <Button
              size="sm"
              onClick={() => setShowIntake(true)}
              className="font-mono text-xs"
              style={{ background: "#00e5ff", color: "#0b0f14" }}
              data-testid="button-take-calibration"
            >
              <Brain className="w-3 h-3 mr-1" /> Take Assessment
            </Button>
          </div>
        )}
      </SectionPanel>
    </>
  );
}

function RewardsSection() {
  const { toast } = useToast();
  const rewardsQuery = useQuery<RewardsData>({
    queryKey: ["/api/public/rewards"],
    retry: false,
  });

  if (rewardsQuery.isLoading) {
    return (
      <SectionPanel title="Rewards" icon={Gift}>
        <div className="flex items-center gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
          <Loader2 className="w-3 h-3 animate-spin" /> Loading rewards...
        </div>
      </SectionPanel>
    );
  }

  if (rewardsQuery.isError || !rewardsQuery.data) return null;

  const rewards = rewardsQuery.data;
  const claimedTypes = new Set(rewards.claimed.map(c => c.rewardType));

  const rewardItems = [
    {
      type: "verified_profile",
      label: "Verify Email",
      description: "Verify your email address to earn a bonus use",
      icon: Mail,
      completed: claimedTypes.has("verified_profile"),
      eligible: rewards.status.hasAccount && !rewards.status.emailVerified && !claimedTypes.has("verified_profile"),
    },
    {
      type: "review",
      label: "Leave a Review",
      description: "Submit feedback after a completed run",
      icon: Star,
      completed: claimedTypes.has("review"),
      eligible: rewards.status.hasCompletedRun && !claimedTypes.has("review"),
    },
    {
      type: "referral",
      label: "Refer a Friend",
      description: "Share your referral link and earn a bonus use when they complete a run",
      icon: UserPlus,
      completed: claimedTypes.has("referral"),
      eligible: !claimedTypes.has("referral"),
    },
  ];

  const totalEarned = rewards.claimed.length;

  return (
    <SectionPanel title="Rewards" icon={Gift}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="text-xs font-mono uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.4)" }}>
            Bonus Uses Earned
          </div>
          <span className="text-sm font-mono font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(74,222,128,0.12)", border: "1px solid rgba(74,222,128,0.3)", color: "#4ade80" }} data-testid="text-rewards-earned">
            +{totalEarned}
          </span>
        </div>

        <div className="space-y-2">
          {rewardItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.type}
                className="flex items-center gap-3 px-4 py-3 rounded-lg"
                style={{
                  background: item.completed ? "rgba(74,222,128,0.04)" : "rgba(255,255,255,0.02)",
                  border: `1px solid ${item.completed ? "rgba(74,222,128,0.15)" : "rgba(0,229,255,0.08)"}`,
                }}
                data-testid={`reward-item-${item.type}`}
              >
                <div
                  className="w-8 h-8 rounded-md flex items-center justify-center shrink-0"
                  style={{
                    background: item.completed ? "rgba(74,222,128,0.1)" : "rgba(0,229,255,0.06)",
                    border: `1px solid ${item.completed ? "rgba(74,222,128,0.25)" : "rgba(0,229,255,0.15)"}`,
                  }}
                >
                  {item.completed ? (
                    <CheckCircle2 className="w-4 h-4" style={{ color: "#4ade80" }} />
                  ) : (
                    <Icon className="w-4 h-4" style={{ color: "rgba(0,229,255,0.7)" }} />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-mono font-bold" style={{ color: item.completed ? "#4ade80" : "rgba(255,255,255,0.8)" }}>
                    {item.label}
                    {item.completed && (
                      <span className="ml-2 text-[10px] font-normal" style={{ color: "rgba(74,222,128,0.6)" }}>+1 USE EARNED</span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
                    {item.description}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {rewards.referralLink && (
          <div className="rounded-lg p-4" style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.12)" }}>
            <div className="flex items-center gap-2 mb-2">
              <Link className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.8)" }} />
              <span className="text-xs font-mono uppercase tracking-widest font-semibold" style={{ color: "rgba(0,229,255,0.8)" }}>
                Your Referral Link
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div
                className="flex-1 text-[11px] font-mono px-3 py-2 rounded truncate"
                style={{ background: "rgba(0,0,0,0.3)", border: "1px solid rgba(0,229,255,0.1)", color: "rgba(0,229,255,0.7)" }}
                data-testid="text-referral-link"
              >
                {rewards.referralLink}
              </div>
              <Button
                size="sm"
                onClick={() => {
                  navigator.clipboard.writeText(rewards.referralLink!);
                  toast({ title: "Copied!", description: "Referral link copied to clipboard." });
                }}
                className="font-mono text-[11px] shrink-0"
                style={{ background: "rgba(0,229,255,0.1)", border: "1px solid rgba(0,229,255,0.25)", color: "#00e5ff" }}
                data-testid="button-copy-referral"
              >
                <Copy className="w-3 h-3 mr-1" />
                Copy
              </Button>
            </div>
            <p className="text-[10px] font-mono mt-2" style={{ color: "rgba(255,255,255,0.3)" }}>
              Share this link. When your referral completes their first run, you both earn a bonus use.
            </p>
          </div>
        )}
      </div>
    </SectionPanel>
  );
}

interface CalibrationProfileResponse {
  enabled: boolean;
  profile: {
    identityTier?: string;
    decisionStyle?: string;
    tonePrimary?: string;
    contextPrimary?: string;
  } | null;
}

interface CreditPack {
  id: number;
  slug: string;
  name: string;
  credits: number;
  priceCents: number;
  isActive: boolean;
  displayOrder: number;
}

function RunsSection() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [purchasingSlug, setPurchasingSlug] = useState<string | null>(null);

  const balanceQuery = useQuery<{ balance: number }>({
    queryKey: ["/api/public/account/balance"],
    enabled: !!user,
  });

  const packsQuery = useQuery<CreditPack[]>({
    queryKey: ["/api/public/credit-packs"],
    enabled: !!user,
  });

  const purchaseMutation = useMutation({
    mutationFn: async (slug: string) => {
      setPurchasingSlug(slug);
      const createRes = await apiRequest("POST", "/api/public/purchase-credits/create-order", { tier: slug });
      const orderData = await createRes.json();
      const captureRes = await apiRequest("POST", "/api/public/purchase-credits/capture-order", { orderId: orderData.orderId });
      return captureRes.json();
    },
    onSuccess: (data) => {
      toast({ title: "Purchase Complete", description: `${data.credits} run${data.credits !== 1 ? "s" : ""} added to your balance.` });
      queryClient.invalidateQueries({ queryKey: ["/api/public/account/balance"] });
      setPurchasingSlug(null);
    },
    onError: () => {
      toast({ title: "Purchase Failed", description: "Could not complete purchase. Please try again.", variant: "destructive" });
      setPurchasingSlug(null);
    },
  });

  if (!user) return null;

  const packs = (packsQuery.data ?? []).filter(p => p.isActive);
  const balance = balanceQuery.data?.balance ?? 0;
  const paypalConfigured = packs.length > 0;

  return (
    <SectionPanel title="Runs" icon={Zap}>
      <div className="flex items-center gap-3 mb-4">
        <div className="flex-1">
          <div className="text-[11px] font-mono uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.4)" }}>
            Available Runs
          </div>
          {balanceQuery.isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(74,222,128,0.6)" }} />
          ) : (
            <div className="text-2xl font-mono font-bold" style={{ color: balance > 0 ? "#4ade80" : "#ef4444" }} data-testid="text-run-balance">
              {balance}
            </div>
          )}
        </div>
        {balance === 0 && (
          <div
            className="rounded px-3 py-1.5 text-[11px] font-mono"
            style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.25)", color: "rgba(239,68,68,0.8)" }}
          >
            No runs remaining
          </div>
        )}
      </div>

      {paypalConfigured && (
        <>
          <p className="text-xs font-mono mb-4" style={{ color: "rgba(255,255,255,0.4)" }}>
            Each run costs 1 credit regardless of complexity. Purchase a pack to add runs to your account.
          </p>
          {packsQuery.isLoading ? (
            <div className="flex items-center gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
              <Loader2 className="w-3 h-3 animate-spin" /> Loading packs...
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {packs.sort((a, b) => a.displayOrder - b.displayOrder).map((pack) => (
                <div
                  key={pack.slug}
                  className="rounded-lg p-4 flex flex-col gap-2"
                  style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(74,222,128,0.12)" }}
                  data-testid={`card-pack-${pack.slug}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold uppercase" style={{ color: "rgba(74,222,128,0.9)" }}>
                      {pack.name}
                    </span>
                    <span className="text-xs font-mono font-bold" style={{ color: "#4ade80" }}>
                      ${(pack.priceCents / 100).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[12px] font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
                    <Package className="w-3 h-3" />
                    {pack.credits} run{pack.credits !== 1 ? "s" : ""}
                  </div>
                  <Button
                    onClick={() => purchaseMutation.mutate(pack.slug)}
                    disabled={purchaseMutation.isPending}
                    className="mt-1 font-mono text-[12px] uppercase tracking-wider h-8"
                    style={{
                      background: purchasingSlug === pack.slug ? "rgba(74,222,128,0.25)" : "rgba(74,222,128,0.1)",
                      border: "1px solid rgba(74,222,128,0.25)",
                      color: "#4ade80",
                    }}
                    data-testid={`button-buy-pack-${pack.slug}`}
                  >
                    {purchasingSlug === pack.slug && purchaseMutation.isPending ? (
                      <Loader2 className="w-3 h-3 animate-spin mr-1" />
                    ) : (
                      <ShoppingCart className="w-3 h-3 mr-1" />
                    )}
                    Purchase
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </SectionPanel>
  );
}

function CalibrationAssessmentSection() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [showIntake, setShowIntake] = useState(false);
  const [saving, setSaving] = useState(false);

  const calibrationQuery = useQuery<CalibrationProfileResponse>({
    queryKey: ["/api/public/calibration-profile"],
    retry: false,
    enabled: !!user,
  });

  const handleComplete = async (result: CalibrationResult) => {
    setSaving(true);
    try {
      const res = await fetch("/api/public/calibration-profile", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result),
      });
      if (res.ok || res.status === 409) {
        queryClient.invalidateQueries({ queryKey: ["/api/public/calibration-profile"] });
        toast({ title: "Calibration Saved", description: "Your preferences have been updated." });
      } else {
        toast({ title: "Error", description: "Could not save calibration. Please try again.", variant: "destructive" });
      }
    } catch {
      toast({ title: "Error", description: "Connection error. Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
      setShowIntake(false);
    }
  };

  if (!user) return null;

  if (calibrationQuery.isLoading) {
    return (
      <SectionPanel title="Calibration" icon={Brain}>
        <div className="flex items-center gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
          <Loader2 className="w-3 h-3 animate-spin" /> Loading calibration data...
        </div>
      </SectionPanel>
    );
  }

  if (calibrationQuery.isError || !calibrationQuery.data?.enabled) return null;

  const profile = calibrationQuery.data?.profile;
  const completed = !!profile;

  return (
    <SectionPanel title="Calibration" icon={Brain}>
      {saving ? (
        <div className="flex items-center gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
          <Loader2 className="w-3 h-3 animate-spin" /> Saving your calibration...
        </div>
      ) : showIntake ? (
        <div data-testid="section-profile-intake">
          <CalibrationIntake onComplete={handleComplete} onSkip={() => setShowIntake(false)} inline />
        </div>
      ) : completed && profile ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {profile.identityTier && (
              <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.15)" }}>
                <div className="text-[10px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.7)" }}>Identity Tier</div>
                <div className="text-sm font-mono font-bold" style={{ color: "#00e5ff" }} data-testid="text-calibration-tier">{profile.identityTier}</div>
              </div>
            )}
            {profile.decisionStyle && (
              <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.15)" }}>
                <div className="text-[10px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.7)" }}>Decision Style</div>
                <div className="text-sm font-mono font-bold" style={{ color: "rgba(229,233,240,0.85)" }} data-testid="text-calibration-style">{profile.decisionStyle}</div>
              </div>
            )}
            {profile.tonePrimary && (
              <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.15)" }}>
                <div className="text-[10px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.7)" }}>Tone Style</div>
                <div className="text-sm font-mono font-bold" style={{ color: "rgba(229,233,240,0.85)" }} data-testid="text-calibration-tone">Style {profile.tonePrimary}</div>
              </div>
            )}
            {profile.contextPrimary && (
              <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.15)" }}>
                <div className="text-[10px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.7)" }}>Primary Context</div>
                <div className="text-sm font-mono font-bold" style={{ color: "rgba(229,233,240,0.85)" }} data-testid="text-calibration-context">{profile.contextPrimary}</div>
              </div>
            )}
          </div>
          <Button
            onClick={() => setShowIntake(true)}
            size="sm"
            className="font-mono text-xs"
            style={{ background: "rgba(0,229,255,0.10)", border: "1px solid rgba(0,229,255,0.25)", color: "#00e5ff" }}
            data-testid="button-retake-calibration"
          >
            <Brain className="w-3 h-3 mr-1.5" />
            Retake Assessment
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
            Personalize how responses are tailored to you by completing the calibration assessment.
          </p>
          <Button
            onClick={() => setShowIntake(true)}
            size="sm"
            className="font-mono text-xs"
            style={{ background: "rgba(0,229,255,0.15)", border: "1px solid rgba(0,229,255,0.3)", color: "#00e5ff" }}
            data-testid="button-take-calibration"
          >
            <Brain className="w-3 h-3 mr-1.5" />
            Take Assessment
          </Button>
        </div>
      )}
    </SectionPanel>
  );
}

// Task #766: Account-wide default for new sessions' public visibility.
// Reads/writes /api/public/account/visibility. Rendered inside the Account
// SectionPanel above so users can opt-in/out of public links by default.
function DefaultSessionVisibility() {
  const { toast } = useToast();
  const visibilityQuery = useQuery<{ defaultSessionPublic: boolean }>({
    queryKey: ["/api/public/account/visibility"],
    retry: false,
  });
  const setMutation = useMutation({
    mutationFn: async (next: boolean) => {
      const res = await apiRequest("PATCH", "/api/public/account/visibility", { defaultSessionPublic: next });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/public/account/visibility"] });
      toast({ title: "Default updated", description: "New runs will use this visibility setting." });
    },
    onError: (err: Error) => {
      toast({ title: "Could not update setting", description: String(err?.message || err), variant: "destructive" });
    },
  });

  const current = visibilityQuery.data?.defaultSessionPublic;
  const isLoading = visibilityQuery.isLoading || setMutation.isPending;

  return (
    <div className="border-t border-white/10 pt-4 mt-2">
      <div className="text-[12px] font-mono uppercase tracking-widest mb-2" style={{ color: "rgba(255,255,255,0.4)" }}>
        Default link visibility
      </div>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="text-xs font-mono max-w-md" style={{ color: "rgba(255,255,255,0.6)" }}>
          When on, new runs are reachable at <span className="font-bold">/v/{`{verificationId}`}</span> without sign-in.
          You can still flip individual runs to private from the session view.
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={isLoading || current === undefined}
          onClick={() => setMutation.mutate(!current)}
          className="font-mono text-xs min-w-[120px]"
          data-testid="button-default-visibility"
        >
          {current === undefined ? "…" : current ? "Public by default" : "Private by default"}
        </Button>
      </div>
    </div>
  );
}

export default function ProfilePage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const [requestForm, setRequestForm] = useState({ fullName: "", email: "", reason: "", requestedUses: 1 });
  const [purchasingTier, setPurchasingTier] = useState<string | null>(null);

  const profileQuery = useQuery<ProfileData>({
    queryKey: ["/api/public/profile"],
    retry: false,
  });

  const requestMutation = useMutation({
    mutationFn: async (data: { fullName: string; email: string; reason: string; requestedUses: number }) => {
      const res = await apiRequest("POST", "/api/public/request-uses", data);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Request Submitted", description: "Your request for additional uses has been submitted for review." });
      setRequestForm({ fullName: "", email: "", reason: "", requestedUses: 1 });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: "Could not submit request. Please try again.", variant: "destructive" });
    },
  });

  const purchaseMutation = useMutation({
    mutationFn: async (tier: string) => {
      setPurchasingTier(tier);
      const createRes = await apiRequest("POST", "/api/public/purchase-credits/create-order", { tier });
      const orderData = await createRes.json();

      const captureRes = await apiRequest("POST", "/api/public/purchase-credits/capture-order", {
        orderId: orderData.orderId,
      });
      return captureRes.json();
    },
    onSuccess: (data) => {
      toast({ title: "Purchase Complete", description: `${data.credits} credits added. You now have ${data.remainingUses} remaining uses.` });
      queryClient.invalidateQueries({ queryKey: ["/api/public/profile"] });
      setPurchasingTier(null);
    },
    onError: (err: Error) => {
      toast({ title: "Purchase Failed", description: "Could not complete purchase. Please try again.", variant: "destructive" });
      setPurchasingTier(null);
    },
  });

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestForm.fullName || !requestForm.email || requestForm.reason.length < 10) return;
    requestMutation.mutate(requestForm);
  };

  if (profileQuery.isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#060910" }}>
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: "rgba(0,229,255,0.7)" }} />
      </div>
    );
  }

  const hasInviteProfile = !profileQuery.isError && profileQuery.data;
  const hasAccount = !!user;

  if (!hasInviteProfile && !hasAccount) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4" style={{ background: "#060910" }}>
        <AlertCircle className="w-10 h-10" style={{ color: "rgba(239,68,68,0.7)" }} />
        <p className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.6)" }} data-testid="text-profile-error">
          Please sign in or enter your invite code to access your profile.
        </p>
        <div className="flex gap-3">
          <Button
            onClick={() => setLocation("/login")}
            className="font-mono text-xs"
            data-testid="button-go-login"
          >
            Sign In
          </Button>
          <Button
            onClick={() => setLocation("/")}
            variant="outline"
            className="font-mono text-xs"
            data-testid="button-back-home"
          >
            <ArrowLeft className="w-3 h-3 mr-1" /> Back to Home
          </Button>
        </div>
      </div>
    );
  }

  const profile = profileQuery.data;

  return (
    <div className="min-h-screen" style={{ background: "#060910" }}>
      <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
        <div className="absolute inset-0 neural-grid" />
      </div>

      <div className="relative z-10 max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-center gap-3 mb-8">
          <button
            onClick={() => setLocation("/")}
            className="flex items-center gap-1.5 text-xs font-mono transition-colors"
            style={{ color: "rgba(0,229,255,0.7)" }}
            data-testid="button-back-home-header"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            HOME
          </button>
          <div className="h-4 w-px" style={{ background: "rgba(0,229,255,0.2)" }} />
          <div className="flex items-center gap-2">
            <User className="w-4 h-4" style={{ color: "rgba(0,229,255,0.9)" }} />
            <span className="text-sm font-mono font-bold uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.9)" }} data-testid="text-profile-title">
              My Profile
            </span>
          </div>
        </div>

        <div className="grid gap-6">
          {hasAccount && <AccountSection />}

          {hasAccount && <RunsSection />}

          {hasAccount && <CalibrationAssessmentSection />}

          {profile && <RewardsSection />}

          {profile && <OutcomeAccuracySection />}

          <CalibrationSection />

          {profile && (
            <>
              <SectionPanel title="Code Information" icon={CreditCard}>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                  <div>
                    <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Code</div>
                    <div className="text-sm font-mono font-bold" style={{ color: "rgba(0,229,255,0.9)" }} data-testid="text-invite-code">{profile.code}</div>
                  </div>
                  <div>
                    <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Label</div>
                    <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="text-code-label">{profile.label || "No label"}</div>
                  </div>
                  <div>
                    <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Sessions Used</div>
                    <div className="text-sm font-mono font-bold" style={{ color: profile.remainingUses > 0 ? "#4ade80" : "#ef4444" }} data-testid="text-session-fraction">
                      {profile.useCount}/{profile.maxUses}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Sessions Run</div>
                    <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="text-session-count">{profile.sessions.length}</div>
                  </div>
                  <div>
                    <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Expires</div>
                    {profile.expiresAt ? (
                      <ExpiryCountdown expiresAt={profile.expiresAt} />
                    ) : (
                      <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="text-code-expires">No expiration</div>
                    )}
                  </div>
                </div>

                {!hasAccount && (
                  <div
                    className="mt-4 rounded-lg px-4 py-3 flex items-start gap-3"
                    style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.18)" }}
                    data-testid="banner-create-account"
                  >
                    <UserPlus className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "rgba(0,229,255,0.8)" }} />
                    <div className="flex-1">
                      <div className="text-xs font-mono font-bold mb-1" style={{ color: "rgba(0,229,255,0.9)" }}>Create a free account</div>
                      <div className="text-[11px] font-mono mb-2" style={{ color: "rgba(229,233,240,0.6)" }}>
                        Save your results, track sessions, and keep access beyond your code's expiration.
                      </div>
                      <Button
                        onClick={() => setLocation("/register")}
                        size="sm"
                        className="font-mono text-[11px] h-7 px-3"
                        style={{ background: "rgba(0,229,255,0.15)", color: "#00e5ff", border: "1px solid rgba(0,229,255,0.3)" }}
                        data-testid="button-create-account-cta"
                      >
                        Create Account
                      </Button>
                    </div>
                  </div>
                )}
              </SectionPanel>

              <button
                onClick={() => setLocation("/memory")}
                className="w-full flex items-center gap-3 rounded-lg px-5 py-4 transition-all text-left"
                style={{
                  background: "rgba(147,51,234,0.04)",
                  border: "1px solid rgba(147,51,234,0.12)",
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.background = "rgba(147,51,234,0.08)";
                  e.currentTarget.style.borderColor = "rgba(147,51,234,0.25)";
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.background = "rgba(147,51,234,0.04)";
                  e.currentTarget.style.borderColor = "rgba(147,51,234,0.12)";
                }}
                data-testid="link-my-memory"
              >
                <Brain className="w-5 h-5" style={{ color: "rgba(147,51,234,0.7)" }} />
                <div className="flex-1">
                  <div className="text-sm font-bold" style={{ color: "rgba(147,51,234,0.9)" }}>My Memory</div>
                  <div className="text-[11px]" style={{ color: "rgba(255,255,255,0.35)" }}>Cross-run intelligence and pattern recognition</div>
                </div>
                <ArrowLeft className="w-4 h-4 rotate-180" style={{ color: "rgba(147,51,234,0.4)" }} />
              </button>

              <SectionPanel title="Session History" icon={Clock}>
                {profile.sessions.length === 0 ? (
                  <p className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }} data-testid="text-no-sessions">
                    No sessions yet. Submit content for analysis and your past results will appear here.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {profile.sessions.map((session) => (
                      <button
                        key={session.id}
                        onClick={() => setLocation(`/session/${session.id}/view`)}
                        className="w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-all text-left"
                        style={{
                          background: "rgba(255,255,255,0.02)",
                          border: "1px solid rgba(0,229,255,0.08)",
                        }}
                        onMouseEnter={e => {
                          e.currentTarget.style.background = "rgba(0,229,255,0.06)";
                          e.currentTarget.style.borderColor = "rgba(0,229,255,0.2)";
                        }}
                        onMouseLeave={e => {
                          e.currentTarget.style.background = "rgba(255,255,255,0.02)";
                          e.currentTarget.style.borderColor = "rgba(0,229,255,0.08)";
                        }}
                        data-testid={`button-session-${session.id}`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.8)" }}>
                              #{session.id}
                            </span>
                            <StatusBadge status={session.status} />
                          </div>
                          <div className="flex items-center gap-3 text-[12px] font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
                            <span>{session.provider}</span>
                            <span>·</span>
                            <SessionTimestamps
                              startTime={session.createdAt}
                              endTime={session.updatedAt}
                              isRunning={session.status === "in_progress"}
                              compact
                            />
                            {session.routeProfile && (
                              <>
                                <span>·</span>
                                <span>{session.routeProfile}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <Eye className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.5)" }} />
                      </button>
                    ))}
                  </div>
                )}
              </SectionPanel>

              <SectionPanel title="Request More Uses" icon={Send}>
                <form onSubmit={handleRequestSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[12px] font-mono uppercase tracking-widest mb-1 block" style={{ color: "rgba(255,255,255,0.4)" }}>
                        Full Name
                      </label>
                      <Input
                        value={requestForm.fullName}
                        onChange={e => setRequestForm(f => ({ ...f, fullName: e.target.value }))}
                        placeholder="Your name"
                        className="font-mono text-xs bg-transparent border-white/10 text-white/80 placeholder:text-white/20"
                        data-testid="input-request-name"
                      />
                    </div>
                    <div>
                      <label className="text-[12px] font-mono uppercase tracking-widest mb-1 block" style={{ color: "rgba(255,255,255,0.4)" }}>
                        Email
                      </label>
                      <Input
                        type="text"
                        inputMode="email"
                        autoComplete="email"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={requestForm.email}
                        onChange={e => setRequestForm(f => ({ ...f, email: e.target.value }))}
                        placeholder="your@email.com"
                        className="font-mono text-xs bg-transparent border-white/10 text-white/80 placeholder:text-white/20"
                        data-testid="input-request-email"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[12px] font-mono uppercase tracking-widest mb-1 block" style={{ color: "rgba(255,255,255,0.4)" }}>
                      How Many Additional Uses
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={requestForm.requestedUses}
                      onChange={e => setRequestForm(f => ({ ...f, requestedUses: Math.max(1, Math.min(100, parseInt(e.target.value) || 1)) }))}
                      className="font-mono text-xs bg-transparent border-white/10 text-white/80 placeholder:text-white/20 w-32"
                      data-testid="input-request-uses-count"
                    />
                  </div>
                  <div>
                    <label className="text-[12px] font-mono uppercase tracking-widest mb-1 block" style={{ color: "rgba(255,255,255,0.4)" }}>
                      Reason
                    </label>
                    <Textarea
                      value={requestForm.reason}
                      onChange={e => setRequestForm(f => ({ ...f, reason: e.target.value }))}
                      placeholder="Why do you need more uses? (minimum 10 characters)"
                      rows={3}
                      className="font-mono text-xs bg-transparent border-white/10 text-white/80 placeholder:text-white/20 resize-none"
                      data-testid="input-request-reason"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={requestMutation.isPending || !requestForm.fullName || !requestForm.email || requestForm.reason.length < 10}
                    className="font-mono text-xs uppercase tracking-wider"
                    style={{ background: "rgba(0,229,255,0.15)", border: "1px solid rgba(0,229,255,0.3)", color: "#00e5ff" }}
                    data-testid="button-submit-request"
                  >
                    {requestMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Send className="w-3 h-3 mr-1" />}
                    Submit Request
                  </Button>
                </form>
              </SectionPanel>

              {profile.paypalConfigured && (
                <SectionPanel title="Buy Credits" icon={ShoppingCart}>
                  <p className="text-xs font-mono mb-4" style={{ color: "rgba(255,255,255,0.5)" }} data-testid="text-buy-credits-description">
                    Purchase additional credits to increase your available uses. Credits are applied to your invite code immediately.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {CREDIT_TIERS.map((tier) => (
                      <div
                        key={tier.slug}
                        className="rounded-lg p-4 flex flex-col gap-2"
                        style={{
                          background: "rgba(255,255,255,0.02)",
                          border: "1px solid rgba(0,229,255,0.1)",
                        }}
                        data-testid={`card-tier-${tier.slug}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-mono font-bold uppercase" style={{ color: "rgba(0,229,255,0.9)" }}>
                            {tier.name}
                          </span>
                          <span className="text-xs font-mono font-bold" style={{ color: "#4ade80" }}>
                            ${tier.price}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[12px] font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
                          <Package className="w-3 h-3" />
                          {tier.credits} credit{tier.credits > 1 ? "s" : ""} · {tier.description}
                        </div>
                        <Button
                          onClick={() => purchaseMutation.mutate(tier.slug)}
                          disabled={purchaseMutation.isPending}
                          className="mt-1 font-mono text-[12px] uppercase tracking-wider h-8"
                          style={{
                            background: purchasingTier === tier.slug ? "rgba(0,229,255,0.25)" : "rgba(0,229,255,0.1)",
                            border: "1px solid rgba(0,229,255,0.25)",
                            color: "#00e5ff",
                          }}
                          data-testid={`button-buy-${tier.slug}`}
                        >
                          {purchasingTier === tier.slug && purchaseMutation.isPending ? (
                            <Loader2 className="w-3 h-3 animate-spin mr-1" />
                          ) : (
                            <ShoppingCart className="w-3 h-3 mr-1" />
                          )}
                          Purchase
                        </Button>
                      </div>
                    ))}
                  </div>
                </SectionPanel>
              )}
            </>
          )}
        </div>

        <LegalFooterLinks />
        <PatentNoticeFooter />
      </div>
    </div>
  );
}
