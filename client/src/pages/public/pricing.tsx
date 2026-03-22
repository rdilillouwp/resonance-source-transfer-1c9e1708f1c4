import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, Check, Zap, Layers, Shield, ArrowLeft, Crown, Sparkles, Target, CreditCard, AlertCircle, TrendingUp } from "lucide-react";
import { useState } from "react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";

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

function PlanCard({ plan, currentPlanSlug, onSubscribe, isSubscribing }: { plan: SubscriptionPlan; currentPlanSlug?: string | null; onSubscribe: (slug: string) => void; isSubscribing: boolean }) {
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
            <span className="text-[12px] font-mono text-white/40 uppercase tracking-wider">Protocol Tiers</span>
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
            background: plan.slug === "resonance"
              ? "rgba(0,229,255,0.15)"
              : plan.slug === "arc"
                ? "rgba(139,92,246,0.15)"
                : "rgba(245,158,11,0.15)",
            border: `1px solid ${plan.slug === "resonance"
              ? "rgba(0,229,255,0.25)"
              : plan.slug === "arc"
                ? "rgba(139,92,246,0.25)"
                : "rgba(245,158,11,0.25)"}`,
            color: plan.slug === "resonance"
              ? "rgba(0,229,255,0.85)"
              : plan.slug === "arc"
                ? "rgba(139,92,246,0.85)"
                : "rgba(245,158,11,0.85)",
          }}
          onClick={() => onSubscribe(plan.slug)}
          disabled={isCurrentPlan || isSubscribing}
          data-testid={`button-subscribe-${plan.slug}`}
        >
          {isSubscribing ? (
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
              <td className="px-4 py-2.5 text-xs font-mono text-white/55">Protocol Tiers</td>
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
                      <span className="text-white/15">—</span>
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

  const { data: plans = [], isLoading } = useQuery<SubscriptionPlan[]>({
    queryKey: ["/api/public/subscription-plans"],
  });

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

  const subscribeMutation = useMutation({
    mutationFn: async (planSlug: string) => {
      const res = await apiRequest("POST", "/api/public/subscribe", {
        planSlug,
      });
      return res.json();
    },
    onSuccess: async (data) => {
      if (data.requiresCapture && data.orderId) {
        try {
          const captureRes = await apiRequest("POST", "/api/public/subscribe/capture", {
            orderId: data.orderId,
          });
          const captureData = await captureRes.json();
          if (captureData.success) {
            toast({ title: "Subscription activated!", description: `You are now on the ${data.planName} plan.` });
          } else {
            toast({ title: "Payment processing", description: "Your PayPal payment is being processed. Subscription will activate once confirmed.", variant: "destructive" });
          }
        } catch {
          toast({ title: "Payment pending", description: "PayPal payment requires approval. Please check your PayPal account.", variant: "destructive" });
        }
      } else if (data.success) {
        toast({ title: "Subscription activated!", description: `You are now on the ${data.plan?.name || "selected"} plan.` });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/public/my-subscription"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/billing/org-subscriptions"] });
      setSubscribingPlan(null);
    },
    onError: (err: any) => {
      toast({ title: "Subscription failed", description: err.message || "Please try again.", variant: "destructive" });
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

  return (
    <div
      className="min-h-screen"
      style={{ background: "linear-gradient(180deg, #06080c 0%, #0a0e14 40%, #0d1117 100%)" }}
      data-testid="page-pricing"
    >
      <div className="max-w-6xl mx-auto px-4 py-12">
        <button
          onClick={() => setLocation("/")}
          className="flex items-center gap-1.5 text-[12px] font-mono text-white/40 hover:text-white/65 transition-colors mb-8"
          data-testid="button-back-home"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </button>

        <div className="text-center mb-12">
          <div className="flex items-center justify-center gap-2 mb-3">
            <Shield className="w-5 h-5" style={{ color: "rgba(0,229,255,0.6)" }} />
            <span className="text-[12px] font-mono uppercase tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.5)" }}>
              Pricing Plans
            </span>
          </div>
          <h1
            className="text-4xl font-mono font-bold mb-3"
            style={{ color: "rgba(255,255,255,0.9)" }}
            data-testid="text-pricing-title"
          >
            Choose Your Plan
          </h1>
          <p className="text-sm font-mono text-white/45 max-w-lg mx-auto">
            Select the plan that fits your analysis needs. All plans include automatic
            overage billing via PayPal so your work never stops.
          </p>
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
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
              {plans.map(plan => (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  currentPlanSlug={subscriptionStatus?.org?.subscriptionPlanSlug}
                  onSubscribe={handleSubscribe}
                  isSubscribing={subscribingPlan === plan.slug}
                />
              ))}
            </div>

            <ComparisonTable plans={plans} />

            <div className="mt-8 text-center space-y-3">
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

            <LegalFooterLinks />
            <PatentNoticeFooter />
          </>
        )}
      </div>
    </div>
  );
}
