import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, adminFetch } from "@/lib/queryClient";
import { api } from "@shared/routes";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, Package, Plus, Save, X, Pencil, UserPlus, CreditCard, Shield, Coins, Trash2, AlertTriangle, CheckCircle, Webhook } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

type PaypalStatus = {
  configured: boolean;
  webhookIdConfigured: boolean;
  failedTerminalCount: number;
};

type Plan = {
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
  createdAt: string;
  updatedAt: string;
};

const inputCls = "bg-white/[0.04] border border-white/10 rounded-md px-3 py-2 text-sm font-mono text-white/70 placeholder:text-white/50 focus:outline-none focus:border-amber-500/30 transition-colors w-full";

const TIER_OPTIONS = ["lite", "standard", "full", "verification"];

function PlanEditor({ plan, onClose }: { plan?: Plan; onClose: () => void }) {
  const { toast } = useToast();
  const isEdit = !!plan;

  const [name, setName] = useState(plan?.name ?? "");
  const [slug, setSlug] = useState(plan?.slug ?? "");
  const [monthlyCredits, setMonthlyCredits] = useState(String(plan?.monthlyCredits ?? 5));
  const [allowedTiers, setAllowedTiers] = useState<string[]>(plan?.allowedTiers ?? ["lite", "standard"]);
  const [rateLimitPerMinute, setRateLimitPerMinute] = useState(String(plan?.rateLimitPerMinute ?? 5));
  const [maxConcurrency, setMaxConcurrency] = useState(String(plan?.maxConcurrency ?? 1));
  const [overageRate, setOverageRate] = useState(plan?.overageRate ?? "1.0000");
  const [monthlyPrice, setMonthlyPrice] = useState(plan?.monthlyPrice ?? "0.00");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [featuresText, setFeaturesText] = useState((plan?.features ?? []).join("\n"));
  const [isActive, setIsActive] = useState(plan?.isActive ?? true);
  const [displayOrder, setDisplayOrder] = useState(String(plan?.displayOrder ?? 0));

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        name, slug,
        monthlyCredits: parseInt(monthlyCredits),
        allowedTiers,
        rateLimitPerMinute: parseInt(rateLimitPerMinute),
        maxConcurrency: parseInt(maxConcurrency),
        overageRate,
        monthlyPrice,
        description: description || null,
        features: featuresText.split("\n").map(f => f.trim()).filter(Boolean),
        isActive,
        displayOrder: parseInt(displayOrder),
      };

      const url = isEdit
        ? `/api/admin/billing/subscription-plans/${plan!.id}`
        : "/api/admin/billing/subscription-plans";
      const method = isEdit ? "PATCH" : "POST";
      const res = await adminFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({ message: "Failed" }));
        throw new Error(d.message);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.admin.billing.subscriptionPlans.list.path] });
      toast({ title: isEdit ? "Plan updated" : "Plan created" });
      onClose();
    },
    onError: (err: Error) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  function toggleTier(tier: string) {
    setAllowedTiers(prev =>
      prev.includes(tier) ? prev.filter(t => t !== tier) : [...prev, tier]
    );
  }

  return (
    <Card className="glass-panel" data-testid="panel-plan-editor">
      <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center justify-between">
        <span className="text-sm font-mono text-white/70 font-bold">
          {isEdit ? `Edit: ${plan!.name}` : "New Plan"}
        </span>
        <button onClick={onClose} className="p-1 rounded text-white/55 hover:text-white/75" data-testid="button-close-editor">
          <X className="w-4 h-4" />
        </button>
      </div>
      <CardContent className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55">Name</label>
            <input
              data-testid="input-plan-name"
              value={name}
              onChange={e => {
                setName(e.target.value);
                if (!isEdit) setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
              }}
              placeholder="e.g. Spark"
              className={inputCls}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55">Slug</label>
            <input
              data-testid="input-plan-slug"
              value={slug}
              onChange={e => setSlug(e.target.value)}
              placeholder="e.g. spark"
              className={inputCls}
              disabled={isEdit}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55">Display Order</label>
            <input
              data-testid="input-plan-display-order"
              type="number"
              value={displayOrder}
              onChange={e => setDisplayOrder(e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55">Monthly Credits</label>
            <input
              data-testid="input-plan-credits"
              type="number"
              value={monthlyCredits}
              onChange={e => setMonthlyCredits(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55">Monthly Price ($)</label>
            <input
              data-testid="input-plan-price"
              value={monthlyPrice}
              onChange={e => setMonthlyPrice(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55">Rate Limit (req/min)</label>
            <input
              data-testid="input-plan-rate"
              type="number"
              value={rateLimitPerMinute}
              onChange={e => setRateLimitPerMinute(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55">Max Concurrency</label>
            <input
              data-testid="input-plan-concurrency"
              type="number"
              value={maxConcurrency}
              onChange={e => setMaxConcurrency(e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55">Overage Rate ($/credit)</label>
            <input
              data-testid="input-plan-overage"
              value={overageRate}
              onChange={e => setOverageRate(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-white/55">Description</label>
            <input
              data-testid="input-plan-description"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Brief plan description"
              className={inputCls}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-mono text-white/55">Allowed Protocol Tiers</label>
          <div className="flex flex-wrap gap-2">
            {TIER_OPTIONS.map(tier => (
              <button
                key={tier}
                type="button"
                onClick={() => toggleTier(tier)}
                className={`px-3 py-1.5 rounded-md text-xs font-mono font-bold transition-colors border ${
                  allowedTiers.includes(tier)
                    ? "bg-green-500/15 border-green-500/30 text-green-400"
                    : "bg-white/[0.03] border-white/10 text-white/50 hover:text-white/55"
                }`}
                data-testid={`toggle-tier-${tier}`}
              >
                {tier.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-mono text-white/55">Features (one per line)</label>
          <textarea
            data-testid="input-plan-features"
            value={featuresText}
            onChange={e => setFeaturesText(e.target.value)}
            placeholder={"5 monthly credits\nLite + Standard tiers\nEmail support"}
            rows={4}
            className={`${inputCls} resize-y`}
          />
        </div>

        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={e => setIsActive(e.target.checked)}
              className="accent-green-500"
              data-testid="checkbox-plan-active"
            />
            <span className="text-xs font-mono text-white/55">Active</span>
          </label>

          <Button
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending || !name.trim() || !slug.trim()}
            className="font-mono text-xs gap-1.5"
            data-testid="button-save-plan"
          >
            {saveMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
            {isEdit ? "Update Plan" : "Create Plan"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

type OrgSubscription = {
  orgId: number;
  orgName: string;
  planSlug: string;
  planName: string;
  creditsBalance: number;
  monthlyCreditsUsed: number;
  monthlyCreditsAllowed: number;
  overageChargesAccrued: string;
  termsAccepted: boolean;
  currentPeriodStart: string | null;
};

function SubscribeOrgForm({ plans, onClose }: { plans: Plan[]; onClose: () => void }) {
  const { toast } = useToast();
  const [orgId, setOrgId] = useState("");
  const [planSlug, setPlanSlug] = useState(plans[0]?.slug || "");
  const [acceptTerms, setAcceptTerms] = useState(false);

  const subscribeMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/billing/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId: parseInt(orgId), planSlug, acceptTerms }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Failed to subscribe");
      }
      const data = await res.json();
      if (data.requiresApproval && data.approvalUrl) {
        localStorage.setItem("paypal_admin_pending_order", JSON.stringify({ orderId: data.orderId, planSlug: data.planSlug, orgId }));
        window.location.href = data.approvalUrl;
        return { ...data, redirecting: true };
      } else if (data.requiresApproval && !data.approvalUrl) {
        throw new Error("Could not get PayPal approval URL. Please try again.");
      }
      return data;
    },
    onSuccess: (data: Record<string, unknown>) => {
      if (data?.redirecting) return;
      toast({ title: "Subscription activated", description: `Org ${orgId} subscribed to ${planSlug}` });
      queryClient.invalidateQueries({ queryKey: [api.admin.billing.orgSubscriptions.list.path] });
      onClose();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  return (
    <Card className="glass-panel" style={{ border: "1px solid rgba(139,92,246,0.15)" }} data-testid="form-subscribe-org">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-mono font-bold text-white/75 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-violet-400" />
            Assign Plan to Organization
          </h3>
          <Button size="sm" variant="ghost" onClick={onClose} data-testid="button-close-subscribe">
            <X className="w-4 h-4" />
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-mono text-white/55 uppercase tracking-wider">Organization ID</label>
            <input type="number" className={inputCls} value={orgId} onChange={e => setOrgId(e.target.value)} placeholder="e.g. 1" data-testid="input-subscribe-org-id" />
          </div>
          <div>
            <label className="text-xs font-mono text-white/55 uppercase tracking-wider">Plan</label>
            <select className={inputCls} value={planSlug} onChange={e => setPlanSlug(e.target.value)} data-testid="select-subscribe-plan">
              {plans.filter(p => p.isActive).map(p => (
                <option key={p.slug} value={p.slug}>{p.name} (${parseFloat(p.monthlyPrice).toFixed(2)}/mo)</option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 cursor-pointer" data-testid="label-subscribe-terms">
          <input type="checkbox" checked={acceptTerms} onChange={e => setAcceptTerms(e.target.checked)} className="accent-cyan-500 w-4 h-4" data-testid="checkbox-subscribe-terms" />
          <span className="text-xs font-mono text-white/50">Accept Terms of Agreement on behalf of this organization</span>
        </label>

        <Button
          className="font-mono text-xs gap-1.5 w-full"
          disabled={!orgId || !planSlug || !acceptTerms || subscribeMutation.isPending}
          onClick={() => subscribeMutation.mutate()}
          data-testid="button-subscribe-org"
        >
          {subscribeMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <CreditCard className="w-3 h-3" />}
          Activate Subscription
        </Button>
      </CardContent>
    </Card>
  );
}

type CreditPack = {
  id: number;
  slug: string;
  name: string;
  credits: number;
  priceCents: number;
  isActive: boolean;
  displayOrder: number;
};

function CreditPacksSection() {
  const { toast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [newSlug, setNewSlug] = useState("");
  const [newName, setNewName] = useState("");
  const [newCredits, setNewCredits] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newActive, setNewActive] = useState(true);

  const { data: packs = [], isLoading } = useQuery<CreditPack[]>({
    queryKey: ["/api/admin/billing/credit-packs"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/billing/credit-packs");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const priceFloat = parseFloat(newPrice.trim());
      if (isNaN(priceFloat) || priceFloat <= 0) throw new Error("Price must be a positive number (e.g. 19.00)");
      const res = await adminFetch("/api/admin/billing/credit-packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: newSlug.trim(),
          name: newName.trim(),
          credits: parseInt(newCredits),
          priceCents: Math.round(priceFloat * 100),
          isActive: newActive,
          displayOrder: packs.length,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({ message: "Failed" }));
        throw new Error(d.message);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/billing/credit-packs"] });
      toast({ title: "Credit pack created" });
      setShowForm(false);
      setNewSlug(""); setNewName(""); setNewCredits(""); setNewPrice("");
    },
    onError: (err: Error) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/billing/credit-packs/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/billing/credit-packs"] });
      toast({ title: "Credit pack removed" });
    },
    onError: (err: Error) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Coins className="w-4 h-4 text-amber-400/60" />
          <span className="text-xs font-mono text-white/55 uppercase tracking-widest">Credit Packs ({packs.length})</span>
        </div>
        <Button size="sm" className="font-mono text-xs gap-1.5" onClick={() => setShowForm(!showForm)} data-testid="button-new-credit-pack">
          <Plus className="w-3.5 h-3.5" /> New Pack
        </Button>
      </div>

      {showForm && (
        <Card className="glass-panel" style={{ border: "1px solid rgba(251,191,36,0.15)" }} data-testid="form-credit-pack">
          <CardContent className="p-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-white/55">Slug</label>
                <input data-testid="input-pack-slug" value={newSlug} onChange={e => setNewSlug(e.target.value)} placeholder="starter" className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-white/55">Name</label>
                <input data-testid="input-pack-name" value={newName} onChange={e => setNewName(e.target.value)} placeholder="Starter" className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-white/55">Credits</label>
                <input data-testid="input-pack-credits" type="number" value={newCredits} onChange={e => setNewCredits(e.target.value)} placeholder="10" className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-white/55">Price ($)</label>
                <input data-testid="input-pack-price" value={newPrice} onChange={e => setNewPrice(e.target.value)} placeholder="19.00" className={inputCls} />
              </div>
            </div>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={newActive} onChange={e => setNewActive(e.target.checked)} className="accent-amber-500" data-testid="checkbox-pack-active" />
                <span className="text-xs font-mono text-white/55">Active</span>
              </label>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => setShowForm(false)} className="font-mono text-xs"><X className="w-3 h-3" /></Button>
                <Button size="sm" onClick={() => createMutation.mutate()} disabled={createMutation.isPending || !newSlug || !newName || !newCredits || !newPrice} className="font-mono text-xs gap-1.5" data-testid="button-save-credit-pack">
                  {createMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                  Create Pack
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-amber-400" /></div>
      ) : packs.length === 0 ? (
        <Card className="glass-panel">
          <CardContent className="p-6 text-center">
            <Coins className="w-6 h-6 text-white/10 mx-auto mb-2" />
            <p className="text-sm font-mono text-white/50">No credit packs yet.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {packs.map(pack => (
            <Card key={pack.id} className="glass-panel" style={{ border: "1px solid rgba(251,191,36,0.08)" }} data-testid={`card-credit-pack-${pack.slug}`}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <Coins className="w-4 h-4 text-amber-400/60 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-bold text-white/80">{pack.name}</span>
                        <Badge variant="outline" className="h-4 px-1.5 text-xs font-mono text-white/50 border-white/10">{pack.slug}</Badge>
                        <Badge variant="outline" className={`h-4 px-1.5 text-xs font-mono ${pack.isActive ? "text-green-400 border-green-500/25" : "text-red-400 border-red-500/25"}`}>
                          {pack.isActive ? "ACTIVE" : "INACTIVE"}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-xs font-mono text-white/55">
                        <span className="text-amber-400 font-bold">{pack.credits} credits</span>
                        <span>·</span>
                        <span className="text-green-400/80">${(pack.priceCents / 100).toFixed(2)}</span>
                        <span>·</span>
                        <span className="text-white/40">${(pack.priceCents / 100 / pack.credits).toFixed(2)}/cr</span>
                      </div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="font-mono text-xs text-red-400/60 hover:text-red-400 hover:bg-red-500/10"
                    onClick={() => deleteMutation.mutate(pack.id)}
                    disabled={deleteMutation.isPending}
                    data-testid={`button-delete-pack-${pack.slug}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default function BillingPlans() {
  const [showEditor, setShowEditor] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | undefined>(undefined);
  const [showSubscribeForm, setShowSubscribeForm] = useState(false);
  const [capturingPaypal, setCapturingPaypal] = useState(false);
  const { toast } = useToast();
  const paypalReturnProcessed = useRef(false);

  useEffect(() => {
    if (paypalReturnProcessed.current) return;
    const params = new URLSearchParams(window.location.search);
    const isReturn = params.get("paypal_return") === "true";
    const isCancel = params.get("paypal_cancel") === "true";
    const paypalToken = params.get("token");

    if (isCancel) {
      paypalReturnProcessed.current = true;
      localStorage.removeItem("paypal_admin_pending_order");
      toast({ title: "Payment cancelled", description: "PayPal payment was cancelled.", variant: "destructive" });
      window.history.replaceState({}, "", "/billing");
      return;
    }

    if (!isReturn || !paypalToken) return;
    paypalReturnProcessed.current = true;

    const pendingStr = localStorage.getItem("paypal_admin_pending_order");
    if (!pendingStr) {
      toast({ title: "Payment error", description: "No pending order found.", variant: "destructive" });
      window.history.replaceState({}, "", "/billing");
      return;
    }

    const pending = JSON.parse(pendingStr);
    setCapturingPaypal(true);

    (async () => {
      try {
        const captureRes = await adminFetch("/api/billing/subscribe/capture", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: pending.orderId }),
        });
        const captureData = await captureRes.json();
        if (captureData.success) {
          toast({ title: "Subscription activated", description: `Org ${pending.orgId} subscribed to ${pending.planSlug}` });
          queryClient.invalidateQueries({ queryKey: [api.admin.billing.orgSubscriptions.list.path] });
        } else {
          toast({ title: "Payment failed", description: captureData.message || "Could not complete payment.", variant: "destructive" });
        }
      } catch {
        toast({ title: "Payment error", description: "An error occurred processing the payment.", variant: "destructive" });
      } finally {
        localStorage.removeItem("paypal_admin_pending_order");
        setCapturingPaypal(false);
        window.history.replaceState({}, "", "/billing");
      }
    })();
  }, [toast]);

  const { data: plans = [], isLoading, error } = useQuery<Plan[]>({
    queryKey: [api.admin.billing.subscriptionPlans.list.path],
    queryFn: async () => {
      const res = await adminFetch(api.admin.billing.subscriptionPlans.list.path);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const { data: orgSubscriptions = [] } = useQuery<OrgSubscription[]>({
    queryKey: [api.admin.billing.orgSubscriptions.list.path],
    queryFn: async () => {
      const res = await adminFetch(api.admin.billing.orgSubscriptions.list.path);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const { data: paypalStatus } = useQuery<PaypalStatus>({
    queryKey: ["/api/admin/paypal/status"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/paypal/status");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    refetchInterval: 60_000,
  });

  function handleEdit(plan: Plan) {
    setEditingPlan(plan);
    setShowEditor(true);
  }

  function handleCloseEditor() {
    setShowEditor(false);
    setEditingPlan(undefined);
  }

  function handleNewPlan() {
    setEditingPlan(undefined);
    setShowEditor(true);
  }

  if (capturingPaypal) {
    return (
      <div className="flex items-center justify-center py-20" data-testid="billing-capturing-paypal">
        <div className="text-center space-y-4">
          <Loader2 className="w-8 h-8 animate-spin mx-auto text-violet-400" />
          <p className="text-white/70 font-mono text-sm">Processing PayPal payment...</p>
          <p className="text-white/40 font-mono text-xs">Please do not close this page.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <WolfPageHeader title="Legacy Subscription Plans" subtitle="Retained for reference only — credit packs are the active billing model" icon={Package} />
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3" data-testid="banner-legacy-plans">
        <p className="text-sm font-mono text-amber-400/90">
          <span className="font-bold">Deprecated:</span> Subscription plan management has been replaced by credit packs. This page is retained for data reference only. New users should purchase credit packs from the Pricing &amp; Credits tab.
        </p>
      </div>

      {paypalStatus && (
        <Card
          className="glass-panel"
          style={{
            border: paypalStatus.failedTerminalCount > 0
              ? "1px solid rgba(239,68,68,0.35)"
              : "1px solid rgba(74,222,128,0.2)",
            background: paypalStatus.failedTerminalCount > 0
              ? "rgba(239,68,68,0.06)"
              : "rgba(74,222,128,0.04)",
          }}
          data-testid="card-paypal-health"
        >
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2">
                <Webhook className="w-4 h-4 shrink-0" style={{ color: paypalStatus.failedTerminalCount > 0 ? "#ef4444" : "#4ade80" }} />
                <span className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: paypalStatus.failedTerminalCount > 0 ? "#ef4444" : "#4ade80" }}>
                  PayPal Health
                </span>
              </div>
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-1.5">
                  {paypalStatus.configured ? (
                    <CheckCircle className="w-3.5 h-3.5 text-green-400" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                  )}
                  <span className="text-xs font-mono" style={{ color: paypalStatus.configured ? "rgba(74,222,128,0.85)" : "rgba(239,68,68,0.85)" }}>
                    {paypalStatus.configured ? "Configured" : "Not configured"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {paypalStatus.webhookIdConfigured ? (
                    <CheckCircle className="w-3.5 h-3.5 text-green-400" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span className="text-xs font-mono" style={{ color: paypalStatus.webhookIdConfigured ? "rgba(74,222,128,0.85)" : "rgba(251,191,36,0.85)" }}>
                    {paypalStatus.webhookIdConfigured ? "Webhook ID set" : "No webhook ID"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5" data-testid="paypal-failed-terminal-count">
                  {paypalStatus.failedTerminalCount > 0 ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                      <span className="text-xs font-mono font-bold text-red-400">
                        {paypalStatus.failedTerminalCount} outstanding failure{paypalStatus.failedTerminalCount !== 1 ? "s" : ""}
                      </span>
                      <Badge
                        variant="outline"
                        className="h-4 px-1.5 text-[10px] font-mono font-bold uppercase"
                        style={{ color: "#ef4444", borderColor: "rgba(239,68,68,0.4)", background: "rgba(239,68,68,0.1)" }}
                      >
                        ACTION REQUIRED
                      </Badge>
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-3.5 h-3.5 text-green-400" />
                      <span className="text-xs font-mono text-green-400/80">None outstanding</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="glass-panel bg-gradient-to-br from-violet-500/10 to-transparent" data-testid="stat-total-plans">
          <CardContent className="p-4">
            <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Total Plans</p>
            <p className="text-2xl font-mono font-bold mt-1 text-white/90">{plans.length}</p>
          </CardContent>
        </Card>
        <Card className="glass-panel bg-gradient-to-br from-green-500/10 to-transparent" data-testid="stat-active-plans">
          <CardContent className="p-4">
            <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Active</p>
            <p className="text-2xl font-mono font-bold mt-1 text-green-400">{plans.filter(p => p.isActive).length}</p>
          </CardContent>
        </Card>
        <Card className="glass-panel bg-gradient-to-br from-amber-500/10 to-transparent" data-testid="stat-max-credits">
          <CardContent className="p-4">
            <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Max Credits</p>
            <p className="text-2xl font-mono font-bold mt-1 text-amber-400">
              {plans.length > 0 ? Math.max(...plans.map(p => p.monthlyCredits)) : 0}
            </p>
          </CardContent>
        </Card>
        <Card className="glass-panel bg-gradient-to-br from-cyan-500/10 to-transparent" data-testid="stat-price-range">
          <CardContent className="p-4">
            <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Price Range</p>
            <p className="text-lg font-mono font-bold mt-1 text-cyan-400">
              {plans.length > 0
                ? `$${Math.min(...plans.map(p => parseFloat(p.monthlyPrice))).toFixed(0)} – $${Math.max(...plans.map(p => parseFloat(p.monthlyPrice))).toFixed(0)}`
                : "$0"}
            </p>
          </CardContent>
        </Card>
      </div>

      {orgSubscriptions.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-cyan-400/60" />
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest">Active Subscriptions ({orgSubscriptions.length})</span>
          </div>
          {orgSubscriptions.map(sub => (
            <Card key={sub.orgId} className="glass-panel" style={{ border: "1px solid rgba(0,229,255,0.08)" }} data-testid={`card-org-sub-${sub.orgId}`}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-mono font-bold text-white/80">{sub.orgName}</span>
                    <Badge variant="outline" className="h-4 px-1.5 text-xs font-mono text-cyan-400/70 border-cyan-500/20">
                      {sub.planName}
                    </Badge>
                    {sub.termsAccepted && (
                      <Badge variant="outline" className="h-4 px-1.5 text-xs font-mono text-green-400/70 border-green-500/20">
                        TERMS ACCEPTED
                      </Badge>
                    )}
                  </div>
                  <span className="text-xs font-mono text-white/55">Org #{sub.orgId}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <span className="text-xs font-mono text-white/50 uppercase">Credits Used</span>
                    <p className="text-sm font-mono font-bold text-white/70">{sub.monthlyCreditsUsed} / {sub.monthlyCreditsAllowed}</p>
                  </div>
                  <div>
                    <span className="text-xs font-mono text-white/50 uppercase">Balance</span>
                    <p className="text-sm font-mono font-bold text-green-400/80">{sub.creditsBalance}</p>
                  </div>
                  <div>
                    <span className="text-xs font-mono text-white/50 uppercase">Overage Accrued</span>
                    <p className="text-sm font-mono font-bold text-amber-400/70">${parseFloat(sub.overageChargesAccrued).toFixed(2)}</p>
                  </div>
                  <div>
                    <span className="text-xs font-mono text-white/50 uppercase">Period Start</span>
                    <p className="text-xs font-mono text-white/50">{sub.currentPeriodStart ? new Date(sub.currentPeriodStart).toLocaleDateString() : "-"}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="text-xs font-mono text-white/55 uppercase tracking-widest">
          {plans.length} plan{plans.length !== 1 ? "s" : ""}
        </span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" className="font-mono text-xs gap-1.5" onClick={() => setShowSubscribeForm(!showSubscribeForm)} data-testid="button-assign-plan">
            <UserPlus className="w-3.5 h-3.5" /> Assign Plan
          </Button>
          <Button size="sm" className="font-mono text-xs gap-1.5" onClick={handleNewPlan} data-testid="button-new-plan">
            <Plus className="w-3.5 h-3.5" /> New Plan
          </Button>
        </div>
      </div>

      {showSubscribeForm && (
        <SubscribeOrgForm plans={plans} onClose={() => setShowSubscribeForm(false)} />
      )}

      {showEditor && (
        <PlanEditor plan={editingPlan} onClose={handleCloseEditor} />
      )}

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-accent" data-testid="loader-plans" /></div>
      ) : error ? (
        <Card className="glass-panel border-red-900/30">
          <CardContent className="p-6 text-center text-sm text-red-400" data-testid="error-plans">Failed to load plans.</CardContent>
        </Card>
      ) : plans.length === 0 ? (
        <Card className="glass-panel">
          <CardContent className="p-8 text-center">
            <Package className="w-8 h-8 text-white/10 mx-auto mb-3" />
            <p className="text-sm font-mono text-white/50">No subscription plans yet. Create one to get started.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {plans.map(plan => (
            <Card key={plan.id} className="glass-panel overflow-hidden" data-testid={`card-admin-plan-${plan.slug}`}>
              <div className="p-4 hover:bg-white/[0.02] transition-colors">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="font-mono text-sm font-bold text-white/80">{plan.name}</span>
                      <Badge variant="outline" className="h-4 px-1.5 text-xs font-mono text-white/55 border-white/10">
                        {plan.slug}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`h-4 px-1.5 text-xs font-mono ${
                          plan.isActive
                            ? "text-green-400 border-green-500/25 bg-green-950/20"
                            : "text-red-400 border-red-500/25 bg-red-950/20"
                        }`}
                      >
                        {plan.isActive ? "ACTIVE" : "INACTIVE"}
                      </Badge>
                    </div>
                    {plan.description && (
                      <p className="text-xs font-mono text-white/55 mb-2">{plan.description}</p>
                    )}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div>
                        <span className="text-xs font-mono text-white/50 uppercase">Price</span>
                        <p className="text-sm font-mono font-bold text-white/70">${parseFloat(plan.monthlyPrice).toFixed(2)}/mo</p>
                      </div>
                      <div>
                        <span className="text-xs font-mono text-white/50 uppercase">Credits</span>
                        <p className="text-sm font-mono font-bold text-green-400/80">{plan.monthlyCredits}</p>
                      </div>
                      <div>
                        <span className="text-xs font-mono text-white/50 uppercase">Rate Limit</span>
                        <p className="text-sm font-mono font-bold text-white/70">{plan.rateLimitPerMinute}/min</p>
                      </div>
                      <div>
                        <span className="text-xs font-mono text-white/50 uppercase">Concurrency</span>
                        <p className="text-sm font-mono font-bold text-white/70">{plan.maxConcurrency}</p>
                      </div>
                      <div>
                        <span className="text-xs font-mono text-white/50 uppercase">Overage</span>
                        <p className="text-sm font-mono font-bold text-amber-400/70">${parseFloat(plan.overageRate).toFixed(2)}/cr</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {plan.allowedTiers.map(tier => (
                        <Badge
                          key={tier}
                          variant="outline"
                          className="h-4 px-1.5 text-xs font-mono text-white/50 border-white/10"
                        >
                          {tier.toUpperCase()}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="font-mono text-xs gap-1"
                    onClick={() => handleEdit(plan)}
                    data-testid={`button-edit-plan-${plan.slug}`}
                  >
                    <Pencil className="w-3 h-3" /> Edit
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="border-t border-white/5 pt-8">
        <CreditPacksSection />
      </div>
    </div>
  );
}
