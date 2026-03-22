import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { SessionTimestamps } from "@/components/session-timestamps";
import {
  User, ArrowLeft, Clock, CheckCircle2, Lock, AlertCircle,
  Loader2, Send, ShoppingCart, Eye, CreditCard, Package, Brain,
} from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";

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
  sessions: ProfileSession[];
  paypalConfigured: boolean;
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

export default function ProfilePage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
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
      toast({ title: "Error", description: err.message, variant: "destructive" });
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
      toast({ title: "Purchase Failed", description: err.message, variant: "destructive" });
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

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4" style={{ background: "#060910" }}>
        <AlertCircle className="w-10 h-10" style={{ color: "rgba(239,68,68,0.7)" }} />
        <p className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.6)" }} data-testid="text-profile-error">
          Please enter your invite code first to access your profile.
        </p>
        <Button
          onClick={() => setLocation("/")}
          variant="outline"
          className="font-mono text-xs"
          data-testid="button-back-home"
        >
          <ArrowLeft className="w-3 h-3 mr-1" /> Back to Home
        </Button>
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
          <SectionPanel title="Code Information" icon={CreditCard}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Code</div>
                <div className="text-sm font-mono font-bold" style={{ color: "rgba(0,229,255,0.9)" }} data-testid="text-invite-code">{profile.code}</div>
              </div>
              <div>
                <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>Label</div>
                <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.7)" }} data-testid="text-code-label">{profile.label || "—"}</div>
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
            </div>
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
                No sessions yet. Run the protocol to see your history here.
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
                    type="email"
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
        </div>

        <LegalFooterLinks />
        <PatentNoticeFooter />
      </div>
    </div>
  );
}
