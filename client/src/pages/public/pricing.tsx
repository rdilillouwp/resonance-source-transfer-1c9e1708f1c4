import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { Loader2, Check, Zap, Layers, Shield, ArrowLeft, Crown, Sparkles, Target, CreditCard, AlertCircle, TrendingUp, Ban, ArrowRight } from "lucide-react";
import { useState, useEffect, useRef, type CSSProperties } from "react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";
import { PublicSidebar } from "@/components/home/public-sidebar";
import { InviteGate } from "@/components/home/invite-gate";
import type { Section } from "@/components/home/types";

type PaypalHealth = {
  configured: boolean;
  apiReachable: boolean;
  webhookConfigured: boolean;
};

type AuthStatus = {
  authenticated: boolean;
  sessionId?: number;
};

type SubscriptionPlan = {
  id: number;
  name: string;
  slug: string;
  monthlyCredits: number;
  allowedTiers: string[];
  rateLimitPerMinute: number;
  maxConcurrency: number;
  overageRate: string;
  monthlyPrice: string;
  description: string | null;
  features: string[];
  isActive: boolean;
  displayOrder: number;
};

type OrgSubscriptionStatus = {
  org: {
    id: number;
    name: string;
    subscriptionPlanSlug: string | null;
    termsAcceptedAt: string | null;
    monthlyCreditsUsed: number;
    overageChargesAccrued: string;
    currentPeriodStart: string | null;
  };
  plan: SubscriptionPlan | null;
  creditsBalance: number;
  monthlyCreditsUsed: number;
  overageChargesAccrued: string;
};

type MySubscriptionResponse = {
  subscribed: boolean;
  org?: any;
  plan?: SubscriptionPlan;
  creditsBalance?: number;
  monthlyCreditsUsed?: number;
  overageChargesAccrued?: string;
};

const PLAN_STYLES: Record<string, { gradient: string; accent: string; icon: typeof Zap; badge?: string }> = {
  spark: {
    gradient: "from-amber-500/15 via-orange-500/10 to-transparent",
    accent: "text-amber-400",
    icon: Sparkles,
  },
  arc: {
    gradient: "from-violet-500/15 via-blue-500/10 to-transparent",
    accent: "text-violet-400",
    icon: Target,
    badge: "Popular",
  },
  resonance: {
    gradient: "from-cyan-500/15 via-teal-500/10 to-transparent",
    accent: "text-cyan-400",
    icon: Crown,
    badge: "Best Value",
  },
};

const TIER_LABELS: Record<string, string> = {
  lite: "Lite",
  standard: "Standard",
  full: "Full",
  verification: "Verification",
};

const TIER_CREDITS: Record<string, number> = {
  lite: 1,
  standard: 3,
  full: 5,
  verification: 8,
};

function CurrentPlanBanner({ status }: { status: OrgSubscriptionStatus }) {
  const { org, plan, creditsBalance, monthlyCreditsUsed, overageChargesAccrued } = status;
  if (!plan) return null;

  const style = PLAN_STYLES[plan.slug] || PLAN_STYLES.spark;
  const Icon = style.icon;
  const creditsRemaining = Math.max(0, plan.monthlyCredits - monthlyCreditsUsed);
  const usagePercent = plan.monthlyCredits > 0 ? Math.min(100, (monthlyCreditsUsed / plan.monthlyCredits) * 100) : 0;
  const overageAmount = parseFloat(overageChargesAccrued);

  return (
    <Card
      className="glass-panel mb-8 overflow-hidden"
      style={{ border: "1px solid rgba(0,229,255,0.15)" }}
      data-testid="card-current-plan"
    >
      <CardContent className="p-6">
        <div className="flex items-center gap-2 mb-4">
          <CreditCard className="w-4 h-4" style={{ color: "rgba(0,229,255,0.6)" }} />
          <span className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.6)" }}>
            Your Current Plan
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-black/30 rounded-lg p-4 border border-white/5">
            <div className="flex items-center gap-2 mb-2">
              <Icon className={`w-5 h-5 ${style.accent}`} />
              <span className="text-lg font-mono font-bold text-white/90" data-testid="text-current-plan-name">{plan.name}</span>
            </div>
            <span className="text-xs font-mono text-white/40">${parseFloat(plan.monthlyPrice).toFixed(2)}/month</span>
            {!org.termsAcceptedAt && (
              <div className="flex items-center gap-1 mt-2">
                <AlertCircle className="w-3 h-3 text-yellow-400" />
                <span className="text-[12px] font-mono text-yellow-400">Terms not accepted</span>
              </div>
            )}
          </div>

          <div className="bg-black/30 rounded-lg p-4 border border-white/5">
            <span className="text-[12px] font-mono text-white/40 uppercase tracking-wider">Credits Used</span>
            <div className="mt-1">
              <span className="text-2xl font-mono font-bold text-white/85" data-testid="text-credits-used">{monthlyCreditsUsed}</span>
              <span className="text-xs font-mono text-white/35"> / {plan.monthlyCredits}</span>
            </div>
            <div className="w-full bg-white/5 rounded-full h-1.5 mt-2">
              <div
                className="h-1.5 rounded-full transition-all"
                style={{
                  width: `${usagePercent}%`,
                  background: usagePercent > 90 ? "rgba(239,68,68,0.7)" : usagePercent > 70 ? "rgba(234,179,8,0.7)" : "rgba(0,229,255,0.5)",
                }}
                data-testid="bar-credits-usage"
              />
            </div>
          </div>

          <div className="bg-black/30 rounded-lg p-4 border border-white/5">
            <span className="text-[12px] font-mono text-white/40 uppercase tracking-wider">Credits Remaining</span>
            <div className="mt-1">
              <span className="text-2xl font-mono font-bold" data-testid="text-credits-remaining"
                style={{ color: creditsRemaining > 0 ? "rgba(74,222,128,0.85)" : "rgba(239,68,68,0.85)" }}
              >
                {creditsRemaining}
              </span>
            </div>
            <span className="text-[12px] font-mono text-white/30">Balance: {creditsBalance}</span>
          </div>

          <div className="bg-black/30 rounded-lg p-4 border border-white/5">
            <span className="text-[12px] font-mono text-white/40 uppercase tracking-wider">Overage Charges</span>
            <div className="mt-1">
              <span className="text-2xl font-mono font-bold" data-testid="text-overage-charges"
                style={{ color: overageAmount > 0 ? "rgba(234,179,8,0.85)" : "rgba(255,255,255,0.6)" }}
              >
                ${overageAmount.toFixed(2)}
              </span>
            </div>
            {overageAmount > 0 && (
              <div className="flex items-center gap-1 mt-1">
                <TrendingUp className="w-3 h-3 text-yellow-400/60" />
                <span className="text-[12px] font-mono text-yellow-400/60">At ${parseFloat(plan.overageRate).toFixed(2)}/credit</span>
              </div>
            )}
          </div>
        </div>

        {org.currentPeriodStart && (
          <p className="text-[12px] font-mono text-white/25 mt-3">
            Current billing period started: {new Date(org.currentPeriodStart).toLocaleDateString()}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function PlanCard({ plan, currentPlanSlug, onSubscribe, isSubscribing, paypalUnavailable }: { plan: SubscriptionPlan; currentPlanSlug?: string | null; onSubscribe: (slug: string) => void; isSubscribing: boolean; paypalUnavailable?: boolean }) {
  const style = PLAN_STYLES[plan.slug] || PLAN_STYLES.spark;
  const Icon = style.icon;
  const isCurrentPlan = currentPlanSlug === plan.slug;

  return (
    <Card
      className={`glass-panel bg-gradient-to-br ${style.gradient} relative overflow-hidden transition-all hover:scale-[1.02] hover:shadow-lg`}
      style={{ border: isCurrentPlan ? "2px solid rgba(0,229,255,0.4)" : "1px solid rgba(255,255,255,0.08)" }}
      data-testid={`card-plan-${plan.slug}`}
    >
      {isCurrentPlan && (
        <div className="absolute top-3 left-3">
          <Badge
            className="text-[12px] font-mono font-bold px-2 py-0.5 border-0"
            style={{ background: "rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.85)" }}
            data-testid={`badge-current-${plan.slug}`}
          >
            Current Plan
          </Badge>
        </div>
      )}
      {style.badge && !isCurrentPlan && (
        <div className="absolute top-3 right-3">
          <Badge
            className="text-[12px] font-mono font-bold px-2 py-0.5 border-0"
            style={{
              background: plan.slug === "resonance" ? "rgba(0,229,255,0.15)" : "rgba(139,92,246,0.15)",
              color: plan.slug === "resonance" ? "rgba(0,229,255,0.85)" : "rgba(139,92,246,0.85)",
            }}
            data-testid={`badge-plan-${plan.slug}`}
          >
            {style.badge}
          </Badge>
        </div>
      )}

      <CardContent className="p-6 flex flex-col h-full">
        <div className="flex items-center gap-2.5 mb-3">
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center"
            style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)" }}
          >
            <Icon className={`w-5 h-5 ${style.accent}`} />
          </div>
          <div>
            <h3 className="text-lg font-mono font-bold text-white/90" data-testid={`text-plan-name-${plan.slug}`}>{plan.name}</h3>
          </div>
        </div>

        <div className="mb-4">
          <div className="flex items-baseline gap-1">
            <span className={`text-3xl font-mono font-bold ${style.accent}`} data-testid={`text-plan-price-${plan.slug}`}>
              ${parseFloat(plan.monthlyPrice).toFixed(2)}
            </span>
            <span className="text-xs font-mono text-white/35">/month</span>
          </div>
          {plan.description && (
            <p className="text-[12px] font-mono text-white/45 mt-1.5" data-testid={`text-plan-desc-${plan.slug}`}>{plan.description}</p>
          )}
        </div>

        <div className="space-y-3 mb-5 flex-1">
          <div className="bg-black/20 rounded-lg border border-white/5 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[12px] font-mono text-white/40 uppercase tracking-wider">Monthly Credits</span>
              <span className="text-sm font-mono font-bold text-white/80" data-testid={`text-plan-credits-${plan.slug}`}>{plan.monthlyCredits}</span>
            </div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[12px] font-mono text-white/40 uppercase tracking-wider">Rate Limit</span>
              <span className="text-sm font-mono font-bold text-white/80" data-testid={`text-plan-rate-${plan.slug}`}>{plan.rateLimitPerMinute} req/min</span>
            </div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[12px] font-mono text-white/40 uppercase tracking-wider">Concurrency</span>
              <span className="text-sm font-mono font-bold text-white/80" data-testid={`text-plan-concurrency-${plan.slug}`}>{plan.maxConcurrency}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-mono text-white/40 uppercase tracking-wider">Overage Rate</span>
              <span className="text-sm font-mono font-bold text-white/80" data-testid={`text-plan-overage-${plan.slug}`}>${parseFloat(plan.overageRate).toFixed(2)}/credit</span>
            </div>
          </div>

          <div>
            <span className="text-[12px] font-mono text-white/40 uppercase tracking-wider">Depth Options</span>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {plan.allowedTiers.map(tier => (
                <Badge
                  key={tier}
                  variant="outline"
                  className="text-[12px] font-mono px-2 py-0.5 border-white/10 text-white/60"
                  data-testid={`badge-tier-${plan.slug}-${tier}`}
                >
                  {TIER_LABELS[tier] || tier} ({TIER_CREDITS[tier] || "?"} cr)
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 pt-2">
            {plan.features.map((feature, i) => (
              <div key={i} className="flex items-start gap-2">
                <Check className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${style.accent}`} />
                <span className="text-[12px] font-mono text-white/55">{feature}</span>
              </div>
            ))}
          </div>
        </div>

        <Button
          className="w-full font-mono text-xs tracking-wide"
          style={{
            background: paypalUnavailable
              ? "rgba(255,255,255,0.05)"
              : plan.slug === "resonance"
                ? "rgba(0,229,255,0.15)"
                : plan.slug === "arc"
                  ? "rgba(139,92,246,0.15)"
                  : "rgba(245,158,11,0.15)",
            border: `1px solid ${paypalUnavailable
              ? "rgba(255,255,255,0.08)"
              : plan.slug === "resonance"
                ? "rgba(0,229,255,0.25)"
                : plan.slug === "arc"
                  ? "rgba(139,92,246,0.25)"
                  : "rgba(245,158,11,0.25)"}`,
            color: paypalUnavailable
              ? "rgba(255,255,255,0.3)"
              : plan.slug === "resonance"
                ? "rgba(0,229,255,0.85)"
                : plan.slug === "arc"
                  ? "rgba(139,92,246,0.85)"
                  : "rgba(245,158,11,0.85)",
          }}
          onClick={() => onSubscribe(plan.slug)}
          disabled={isCurrentPlan || isSubscribing || paypalUnavailable}
          data-testid={`button-subscribe-${plan.slug}`}
        >
          {paypalUnavailable ? (
            <span className="flex items-center gap-2"><Ban className="w-3 h-3" /> Payments temporarily unavailable</span>
          ) : isSubscribing ? (
            <span className="flex items-center gap-2"><Loader2 className="w-3 h-3 animate-spin" /> Processing...</span>
          ) : isCurrentPlan ? "Current Plan" : `Subscribe to ${plan.name}`}
        </Button>
      </CardContent>
    </Card>
  );
}

function ComparisonTable({ plans }: { plans: SubscriptionPlan[] }) {
  return (
    <Card
      className="glass-panel overflow-hidden"
      style={{ border: "1px solid rgba(255,255,255,0.06)" }}
      data-testid="table-plan-comparison"
    >
      <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
        <Layers className="w-4 h-4 text-white/35" />
        <span className="text-sm font-mono text-white/75">Plan Comparison</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px]">
          <thead>
            <tr className="border-b border-white/5 bg-black/20">
              <th className="text-left px-4 py-3 text-[12px] font-mono text-white/40 uppercase tracking-wider">Feature</th>
              {plans.map(plan => (
                <th key={plan.slug} className="text-center px-4 py-3 text-[12px] font-mono text-white/60 uppercase tracking-wider">
                  {plan.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            <tr className="hover:bg-white/[0.02]">
              <td className="px-4 py-2.5 text-xs font-mono text-white/55">Monthly Price</td>
              {plans.map(plan => (
                <td key={plan.slug} className="px-4 py-2.5 text-center text-xs font-mono font-bold text-white/75">
                  ${parseFloat(plan.monthlyPrice).toFixed(2)}
                </td>
              ))}
            </tr>
            <tr className="hover:bg-white/[0.02]">
              <td className="px-4 py-2.5 text-xs font-mono text-white/55">Monthly Credits</td>
              {plans.map(plan => (
                <td key={plan.slug} className="px-4 py-2.5 text-center text-xs font-mono font-bold text-green-400/80">
                  {plan.monthlyCredits}
                </td>
              ))}
            </tr>
            <tr className="hover:bg-white/[0.02]">
              <td className="px-4 py-2.5 text-xs font-mono text-white/55">Depth Options</td>
              {plans.map(plan => (
                <td key={plan.slug} className="px-4 py-2.5 text-center text-xs font-mono text-white/60">
                  {plan.allowedTiers.map(t => TIER_LABELS[t] || t).join(", ")}
                </td>
              ))}
            </tr>
            <tr className="hover:bg-white/[0.02]">
              <td className="px-4 py-2.5 text-xs font-mono text-white/55">Rate Limit</td>
              {plans.map(plan => (
                <td key={plan.slug} className="px-4 py-2.5 text-center text-xs font-mono text-white/60">
                  {plan.rateLimitPerMinute} req/min
                </td>
              ))}
            </tr>
            <tr className="hover:bg-white/[0.02]">
              <td className="px-4 py-2.5 text-xs font-mono text-white/55">Concurrency</td>
              {plans.map(plan => (
                <td key={plan.slug} className="px-4 py-2.5 text-center text-xs font-mono text-white/60">
                  {plan.maxConcurrency}
                </td>
              ))}
            </tr>
            <tr className="hover:bg-white/[0.02]">
              <td className="px-4 py-2.5 text-xs font-mono text-white/55">Overage Rate</td>
              {plans.map(plan => (
                <td key={plan.slug} className="px-4 py-2.5 text-center text-xs font-mono text-white/60">
                  ${parseFloat(plan.overageRate).toFixed(2)}/credit
                </td>
              ))}
            </tr>
            {["lite", "standard", "full", "verification"].map(tier => (
              <tr key={tier} className="hover:bg-white/[0.02]">
                <td className="px-4 py-2.5 text-xs font-mono text-white/55">{TIER_LABELS[tier]} Tier</td>
                {plans.map(plan => (
                  <td key={plan.slug} className="px-4 py-2.5 text-center">
                    {plan.allowedTiers.includes(tier) ? (
                      <Check className="w-4 h-4 text-green-400/70 mx-auto" />
                    ) : (
                      <span className="text-white/15"></span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default function PricingPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [subscribingPlan, setSubscribingPlan] = useState<string | null>(null);
  const [showInviteGateModal, setShowInviteGateModal] = useState(false);

  const { data: plans = [], isLoading } = useQuery<SubscriptionPlan[]>({
    queryKey: ["/api/public/subscription-plans"],
  });

  const { data: paypalHealth, isError: paypalHealthError } = useQuery<PaypalHealth>({
    queryKey: ["/api/public/paypal-health"],
    staleTime: 60000,
    retry: 1,
  });
  const paypalUnavailable = !paypalHealth || paypalHealthError || !paypalHealth.configured || !paypalHealth.apiReachable || !paypalHealth.webhookConfigured;

  const { data: authStatus } = useQuery<AuthStatus>({
    queryKey: ["/api/public/auth-status"],
  });
  const hasSession = authStatus?.authenticated === true;

  const { data: mySubscription } = useQuery<MySubscriptionResponse>({
    queryKey: ["/api/public/my-subscription"],
    enabled: hasSession,
    retry: false,
  });

  const { data: termsStatus } = useQuery<{ accepted: boolean; acceptedAt: string | null }>({
    queryKey: ["/api/public/terms-status"],
    enabled: hasSession,
    retry: false,
  });
  const termsAccepted = termsStatus?.accepted === true;

  const handleAnalyzeCta = () => {
    if (hasSession) {
      setLocation("/");
    } else {
      setShowInviteGateModal(true);
    }
  };

  const handleLogout = async () => {
    try {
      const csrfMatch = document.cookie.match(/(?:^|;\s*)resonance_csrf=([^;]*)/);
      const csrf = csrfMatch ? decodeURIComponent(csrfMatch[1]) : undefined;
      await fetch("/api/public/logout", { method: "POST", headers: csrf ? { "x-csrf-token": csrf } : {}, credentials: "include" });
    } catch {}
    setLocation("/");
  };

  const [capturingPaypal, setCapturingPaypal] = useState(false);
  const paypalReturnProcessed = useRef(false);

  useEffect(() => {
    if (paypalReturnProcessed.current) return;
    const params = new URLSearchParams(window.location.search);
    const isReturn = params.get("paypal_return") === "true";
    const isCancel = params.get("paypal_cancel") === "true";
    const paypalToken = params.get("token");

    if (isCancel) {
      paypalReturnProcessed.current = true;
      localStorage.removeItem("paypal_pending_order");
      toast({ title: "Payment cancelled", description: "You cancelled the PayPal payment.", variant: "destructive" });
      window.history.replaceState({}, "", "/pricing");
      return;
    }

    if (!isReturn || !paypalToken) return;
    paypalReturnProcessed.current = true;

    const pendingStr = localStorage.getItem("paypal_pending_order");
    if (!pendingStr) {
      toast({ title: "Payment error", description: "No pending order found. Please try again.", variant: "destructive" });
      window.history.replaceState({}, "", "/pricing");
      return;
    }

    const pending = JSON.parse(pendingStr);
    setCapturingPaypal(true);

    (async () => {
      try {
        const captureRes = await apiRequest("POST", "/api/public/subscribe/capture", {
          orderId: pending.orderId,
        });
        const captureData = await captureRes.json();
        if (captureData.success) {
          toast({ title: "Subscription activated!", description: `You are now on the ${pending.planName} plan.` });
          queryClient.invalidateQueries({ queryKey: ["/api/public/my-subscription"] });
          queryClient.invalidateQueries({ queryKey: ["/api/admin/billing/org-subscriptions"] });
        } else {
          toast({ title: "Payment failed", description: captureData.message || "Could not complete the payment. Please try again.", variant: "destructive" });
        }
      } catch {
        toast({ title: "Payment error", description: "An error occurred while processing your payment. Please contact support.", variant: "destructive" });
      } finally {
        localStorage.removeItem("paypal_pending_order");
        setCapturingPaypal(false);
        window.history.replaceState({}, "", "/pricing");
      }
    })();
  }, [toast]);

  const subscribeMutation = useMutation({
    mutationFn: async (planSlug: string) => {
      const res = await apiRequest("POST", "/api/public/subscribe", {
        planSlug,
      });
      return res.json();
    },
    onSuccess: async (data) => {
      if (data.requiresApproval && data.approvalUrl) {
        localStorage.setItem("paypal_pending_order", JSON.stringify({ orderId: data.orderId, planName: data.planName }));
        window.location.href = data.approvalUrl;
        return;
      } else if (data.requiresApproval && !data.approvalUrl) {
        toast({ title: "Payment error", description: "Could not get PayPal approval URL. Please try again.", variant: "destructive" });
        setSubscribingPlan(null);
        return;
      } else if (data.success) {
        toast({ title: "Subscription activated!", description: `You are now on the ${data.plan?.name || "selected"} plan.` });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/public/my-subscription"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/billing/org-subscriptions"] });
      setSubscribingPlan(null);
    },
    onError: (err: any) => {
      toast({ title: "Subscription failed", description: "Please try again.", variant: "destructive" });
      setSubscribingPlan(null);
    },
  });

  const handleSubscribe = (planSlug: string) => {
    if (!hasSession || !termsAccepted) {
      setLocation(`/terms?plan=${planSlug}`);
      return;
    }
    setSubscribingPlan(planSlug);
    subscribeMutation.mutate(planSlug);
  };

  let subscriptionStatus: OrgSubscriptionStatus | undefined;

  if (mySubscription?.subscribed && mySubscription.plan) {
    subscriptionStatus = {
      org: {
        id: mySubscription.org?.id || 0,
        name: mySubscription.org?.name || "",
        subscriptionPlanSlug: mySubscription.plan.slug,
        termsAcceptedAt: mySubscription.org?.termsAcceptedAt || null,
        monthlyCreditsUsed: mySubscription.monthlyCreditsUsed || 0,
        overageChargesAccrued: mySubscription.overageChargesAccrued || "0",
        currentPeriodStart: mySubscription.org?.currentPeriodStart || null,
      },
      plan: mySubscription.plan,
      creditsBalance: mySubscription.creditsBalance || 0,
      monthlyCreditsUsed: mySubscription.monthlyCreditsUsed || 0,
      overageChargesAccrued: mySubscription.overageChargesAccrued || "0",
    };
  }

  if (capturingPaypal) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ background: "linear-gradient(180deg, #06080c 0%, #0a0e14 40%, #0d1117 100%)" }}
        data-testid="page-pricing-capturing"
      >
        <div className="text-center space-y-4">
          <Loader2 className="w-8 h-8 animate-spin mx-auto" style={{ color: "rgba(0,229,255,0.7)" }} />
          <p className="text-white/70 font-mono text-sm">Processing your PayPal payment...</p>
          <p className="text-white/40 font-mono text-xs">Please do not close this page.</p>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider style={{ "--sidebar-width": "13rem" } as CSSProperties}>
      <div className="flex min-h-screen w-full" style={{ background: "linear-gradient(180deg, #06080c 0%, #0a0e14 40%, #0d1117 100%)" }}>
        <PublicSidebar
          activeSection={"runtime" as Section}
          onSelect={() => setLocation("/")}
          onCogClick={() => setLocation("/")}
          onApiAccessClick={() => {}}
          isAuthenticated={hasSession}
          onLogout={handleLogout}
        />

        <SidebarInset className="flex flex-col flex-1 min-h-0 overflow-hidden" data-testid="page-pricing">
          <header className="flex items-center justify-between px-4 pr-[6.5rem] sm:pr-4 py-2.5 shrink-0 backdrop-blur-sm"
            style={{ background: "rgba(8,11,16,0.90)", borderBottom: "1px solid rgba(0,229,255,0.10)" }}>
            <div className="flex items-center gap-3">
              <SidebarTrigger style={{ color: "rgba(0,229,255,0.3)" }} className="hover:text-[#00e5ff]/60 transition-colors" data-testid="button-sidebar-toggle" />
              <div className="h-4 w-px" style={{ background: "rgba(0,229,255,0.12)" }} />
              <div className="font-orbitron text-[12px] uppercase tracking-[0.2em] hidden sm:block" style={{ color: "rgba(0,229,255,0.95)" }}>
                Pricing
              </div>
            </div>
            <button
              onClick={handleAnalyzeCta}
              data-testid="button-analyze-cta-header"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg font-mono text-[12px] font-semibold tracking-wide transition-all duration-200"
              style={{ border: "1px solid rgba(0,229,255,0.25)", color: "rgba(0,229,255,0.90)", background: "rgba(0,229,255,0.06)" }}
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "rgba(0,229,255,0.12)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "rgba(0,229,255,0.06)"; }}
            >
              Analyze <ArrowRight className="w-3 h-3" />
            </button>
          </header>

          <main className="flex-1 overflow-y-auto scrollbar-thin">
            <div className="max-w-6xl mx-auto px-4 py-12">
              <div className="text-center mb-12">
                <div className="flex items-center justify-center gap-2 mb-3">
                  <Shield className="w-5 h-5" style={{ color: "rgba(0,229,255,0.6)" }} />
                  <span className="text-[12px] font-mono uppercase tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.5)" }}>
                    Pricing Plans
                  </span>
                </div>
                <h1
                  className="text-2xl sm:text-4xl font-mono font-bold mb-3"
                  style={{ color: "rgba(255,255,255,0.9)" }}
                  data-testid="text-pricing-title"
                >
                  Use this when getting it wrong would cost you.
                </h1>
                <div className="text-sm font-mono text-white/45 max-w-lg mx-auto text-left mt-4 space-y-1">
                  <p className="text-white/55 mb-2">Use this before decisions like:</p>
                  <ul className="space-y-1 ml-4">
                    <li className="flex items-start gap-2"><span style={{ color: "rgba(0,229,255,0.6)" }}>—</span><span>moving forward with a deal</span></li>
                    <li className="flex items-start gap-2"><span style={{ color: "rgba(0,229,255,0.6)" }}>—</span><span>taking a role or walking away</span></li>
                    <li className="flex items-start gap-2"><span style={{ color: "rgba(0,229,255,0.6)" }}>—</span><span>handling a situation with no obvious right answer</span></li>
                  </ul>
                  <p className="mt-3">If the outcome matters, this is where you check your thinking before you commit.</p>
                </div>
              </div>

              {subscriptionStatus?.plan && (
                <CurrentPlanBanner status={subscriptionStatus} />
              )}

              {isLoading ? (
                <div className="flex justify-center py-20">
                  <Loader2 className="w-8 h-8 animate-spin" style={{ color: "rgba(0,229,255,0.5)" }} data-testid="loader-pricing" />
                </div>
              ) : plans.length === 0 ? (
                <div className="text-center py-20">
                  <p className="text-sm font-mono text-white/35" data-testid="text-no-plans">No plans available at the moment.</p>
                </div>
              ) : (
                <>
                  {paypalUnavailable && (
                    <Card
                      className="glass-panel mb-8 overflow-hidden"
                      style={{ border: "1px solid rgba(239,68,68,0.25)" }}
                      data-testid="card-paypal-unavailable"
                    >
                      <CardContent className="p-4 flex items-center gap-3">
                        <AlertCircle className="w-5 h-5 shrink-0" style={{ color: "rgba(239,68,68,0.7)" }} />
                        <div>
                          <p className="text-sm font-mono font-bold" style={{ color: "rgba(239,68,68,0.85)" }}>
                            Payments temporarily unavailable
                          </p>
                          <p className="text-xs font-mono text-white/45 mt-0.5">
                            Our payment system is currently experiencing issues. Please try again later.
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
                    {plans.map(plan => (
                      <PlanCard
                        key={plan.id}
                        plan={plan}
                        currentPlanSlug={subscriptionStatus?.org?.subscriptionPlanSlug}
                        onSubscribe={handleSubscribe}
                        isSubscribing={subscribingPlan === plan.slug}
                        paypalUnavailable={paypalUnavailable}
                      />
                    ))}
                  </div>

                  <ComparisonTable plans={plans} />

                  <div className="mt-10 flex flex-col items-center gap-4">
                    <button
                      onClick={handleAnalyzeCta}
                      data-testid="button-analyze-cta-bottom"
                      className="inline-flex items-center gap-2 px-8 py-3 rounded-lg font-mono text-[13px] font-semibold tracking-wide transition-all duration-200 hover:scale-[1.02]"
                      style={{
                        background: "rgba(0,229,255,0.08)",
                        border: "1px solid rgba(0,229,255,0.30)",
                        color: "rgba(0,229,255,0.92)",
                        boxShadow: "0 0 20px rgba(0,229,255,0.06)",
                      }}
                      onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "rgba(0,229,255,0.14)"; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "rgba(0,229,255,0.08)"; }}
                    >
                      Start an analysis <ArrowRight className="w-4 h-4" />
                    </button>
                    <div className="text-center space-y-2">
                      <p className="text-[12px] font-mono text-white/35">
                        All plans include automatic overage billing via PayPal.
                        Credits reset monthly. Overages are auto-charged at your plan's rate.
                      </p>
                      <button
                        onClick={() => setLocation("/terms")}
                        className="text-[12px] font-mono hover:underline transition-colors"
                        style={{ color: "rgba(0,229,255,0.5)" }}
                        data-testid="link-terms"
                      >
                        View Terms of Use
                      </button>
                    </div>
                  </div>

                  <LegalFooterLinks />
                  <PatentNoticeFooter />
                </>
              )}
            </div>
          </main>
        </SidebarInset>
      </div>

      {showInviteGateModal && !hasSession && (
        <InviteGate
          onUnlocked={() => {
            setShowInviteGateModal(false);
            setLocation("/");
          }}
          onClose={() => setShowInviteGateModal(false)}
          showTermsConsent={true}
        />
      )}
    </SidebarProvider>
  );
}
