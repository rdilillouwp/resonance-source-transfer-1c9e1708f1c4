import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, adminFetch } from "@/lib/queryClient";
import { api, buildUrl } from "@shared/routes";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, Building2, Plus, Eye, CreditCard, Users, X } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";
import { format } from "date-fns";
import { useLocation } from "wouter";

type Org = {
  id: number;
  name: string;
  slug: string;
  planName: string;
  creditBalance: string;
  contactEmail: string | null;
  notes: string | null;
  status: string;
  createdAt: string;
};

type OrgSortKey = "name" | "slug" | "planName" | "creditBalance" | "status" | "createdAt";

const comparators: Record<OrgSortKey, (a: Org, b: Org) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  slug: (a, b) => a.slug.localeCompare(b.slug),
  planName: (a, b) => a.planName.localeCompare(b.planName),
  creditBalance: (a, b) => parseFloat(a.creditBalance) - parseFloat(b.creditBalance),
  status: (a, b) => a.status.localeCompare(b.status),
  createdAt: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
};

const sortBtnClass = "text-xs font-mono text-white/55 uppercase cursor-pointer select-none hover:text-white/65 transition-colors whitespace-nowrap inline-flex items-center gap-1";
const inputCls = "bg-white/[0.04] border border-white/10 rounded-md px-3 py-2.5 text-sm font-mono text-white/70 placeholder:text-white/50 focus:outline-none focus:border-amber-500/30 transition-colors w-full";

function OrgDetailPanel({ orgId, onClose }: { orgId: number; onClose: () => void }) {
  const { data, isLoading } = useQuery<{
    org: Org;
    keys: any[];
    events: any[];
    ledger: any[];
  }>({
    queryKey: [api.admin.billing.orgs.get.path, orgId],
    queryFn: async () => {
      const res = await adminFetch(buildUrl(api.admin.billing.orgs.get.path, { id: orgId }));
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  if (isLoading) return (
    <div className="glass-panel rounded-xl p-4 space-y-4" data-testid="skeleton-billing-org-detail">
      <div className="flex items-center gap-3 border-b border-white/5 pb-3">
        <Skeleton className="h-5 w-5 rounded" />
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-4 w-16 ml-auto" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-black/20 rounded-lg border border-white/5 p-3 space-y-2">
            <Skeleton className="h-2 w-12" />
            <Skeleton className="h-5 w-20" />
          </div>
        ))}
      </div>
      <Skeleton className="h-32 w-full rounded-lg" />
    </div>
  );

  if (!data) return null;
  const { org, keys, events, ledger } = data;

  return (
    <Card className="glass-panel overflow-hidden" data-testid="panel-org-detail">
      <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-amber-400/60" />
          <span className="text-sm font-mono text-white/70 font-bold">{org.name}</span>
          <Badge variant="outline" className="h-4 px-1.5 text-xs font-mono text-white/55 border-white/10">{org.slug}</Badge>
        </div>
        <button onClick={onClose} className="p-1 rounded text-white/55 hover:text-white/75" data-testid="button-close-org-detail">
          <X className="w-4 h-4" />
        </button>
      </div>
      <CardContent className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-black/20 rounded-lg border border-white/5 p-3">
            <span className="text-xs font-mono text-white/55 uppercase">Plan</span>
            <p className="text-sm font-mono font-bold text-white/70 mt-1" data-testid="text-org-plan">{org.planName}</p>
          </div>
          <div className="bg-black/20 rounded-lg border border-white/5 p-3">
            <span className="text-xs font-mono text-white/55 uppercase">Credits</span>
            <p className="text-sm font-mono font-bold text-green-400/80 mt-1" data-testid="text-org-credits">{parseFloat(org.creditBalance).toFixed(2)}</p>
          </div>
          <div className="bg-black/20 rounded-lg border border-white/5 p-3">
            <span className="text-xs font-mono text-white/55 uppercase">API Keys</span>
            <p className="text-sm font-mono font-bold text-white/70 mt-1" data-testid="text-org-keys-count">{keys.length}</p>
          </div>
          <div className="bg-black/20 rounded-lg border border-white/5 p-3">
            <span className="text-xs font-mono text-white/55 uppercase">Status</span>
            <p className="text-sm font-mono font-bold text-white/70 mt-1" data-testid="text-org-status">{org.status}</p>
          </div>
        </div>

        {org.contactEmail && (
          <p className="text-xs font-mono text-white/55">Contact: {org.contactEmail}</p>
        )}

        {keys.length > 0 && (
          <div>
            <h4 className="text-xs font-mono text-white/55 uppercase tracking-wider mb-2">API Keys</h4>
            <div className="space-y-1">
              {keys.map((k: any) => (
                <div key={k.id} className="flex items-center justify-between bg-black/20 rounded px-3 py-2 border border-white/5" data-testid={`row-org-key-${k.id}`}>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-white/65">{k.keyPrefix}...****</span>
                    <Badge variant="outline" className={`h-4 px-1 text-xs font-mono ${k.status === "active" ? "text-green-400 border-green-500/25" : "text-red-400 border-red-500/25"}`}>
                      {k.status.toUpperCase()}
                    </Badge>
                  </div>
                  <span className="text-xs font-mono text-white/50">{k.label || "-"}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {ledger.length > 0 && (
          <div>
            <h4 className="text-xs font-mono text-white/55 uppercase tracking-wider mb-2">Recent Ledger</h4>
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {ledger.slice(0, 10).map((e: any) => (
                <div key={e.id} className="flex items-center justify-between bg-black/20 rounded px-3 py-1.5 border border-white/5 text-xs font-mono" data-testid={`row-org-ledger-${e.id}`}>
                  <span className="text-white/55">{e.description || e.type}</span>
                  <span className={Number(e.amount) >= 0 ? "text-green-400/70" : "text-red-400/70"}>
                    {Number(e.amount) >= 0 ? "+" : ""}{Number(e.amount).toFixed(0)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {events.length > 0 && (
          <div>
            <h4 className="text-xs font-mono text-white/55 uppercase tracking-wider mb-2">Recent Events</h4>
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {events.slice(0, 10).map((e: any) => (
                <div key={e.id} className="flex items-center justify-between bg-black/20 rounded px-3 py-1.5 border border-white/5 text-xs font-mono" data-testid={`row-org-event-${e.id}`}>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="h-4 px-1 text-xs text-white/55 border-white/10">charge</Badge>
                    <span className="text-white/50">{e.creditsCharged} credits</span>
                  </div>
                  <span className="text-white/50">{format(new Date(e.createdAt), "MMM d HH:mm")}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function BillingOrgs() {
  const { toast } = useToast();
  const [showCreate, setShowCreate] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [planName, setPlanName] = useState("free");
  const [contactEmail, setContactEmail] = useState("");

  const { data: orgs = [], isLoading, error } = useQuery<Org[]>({
    queryKey: [api.admin.billing.orgs.list.path],
    queryFn: async () => {
      const res = await adminFetch(api.admin.billing.orgs.list.path);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/billing/orgs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, planName, contactEmail: contactEmail || undefined }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({ message: "Failed" }));
        throw new Error(d.message);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.admin.billing.orgs.list.path] });
      setName(""); setSlug(""); setPlanName("free"); setContactEmail("");
      setShowCreate(false);
      toast({ title: "Organization created" });
    },
    onError: (err: Error) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const { sortedData, sortConfig, toggleSort } = useSortableTable<Org, OrgSortKey>(
    orgs, "createdAt", "desc", comparators
  );

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <WolfPageHeader title="Organizations" subtitle="Manage API billing organizations" icon={Building2} />

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <Card className="glass-panel bg-gradient-to-br from-violet-500/10 to-transparent" data-testid="stat-total-orgs">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-violet-500/10 border border-violet-500/20">
              <Building2 className="w-4 h-4 text-violet-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Total Orgs</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-white/90">{orgs.length}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="glass-panel bg-gradient-to-br from-green-500/10 to-transparent" data-testid="stat-active-orgs">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-green-500/10 border border-green-500/20">
              <Users className="w-4 h-4 text-green-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Active</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-green-400">{orgs.filter(o => o.status === "active").length}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="glass-panel bg-gradient-to-br from-amber-500/10 to-transparent" data-testid="stat-total-credits">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-amber-500/10 border border-amber-500/20">
              <CreditCard className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Total Credits</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-amber-400">
                {orgs.reduce((s, o) => s + parseFloat(o.creditBalance), 0).toFixed(2)}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center justify-between">
        <span className="text-xs font-mono text-white/55 uppercase tracking-widest">
          {orgs.length} organization{orgs.length !== 1 ? "s" : ""}
        </span>
        <Button size="sm" className="font-mono text-xs gap-1.5" onClick={() => setShowCreate(!showCreate)} data-testid="button-toggle-create-org">
          <Plus className="w-3.5 h-3.5" />{showCreate ? "Cancel" : "New Org"}
        </Button>
      </div>

      {showCreate && (
        <Card className="glass-panel" data-testid="panel-create-org">
          <CardContent className="p-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-white/55">Name</label>
                <input data-testid="input-org-name" value={name} onChange={e => { setName(e.target.value); if (!slug) setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-")); }} placeholder="Acme Corp" className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-white/55">Slug</label>
                <input data-testid="input-org-slug" value={slug} onChange={e => setSlug(e.target.value)} placeholder="acme-corp" className={inputCls} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-white/55">Plan</label>
                <input data-testid="input-org-plan" value={planName} onChange={e => setPlanName(e.target.value)} placeholder="free" className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-white/55">Contact Email</label>
                <input data-testid="input-org-email" value={contactEmail} onChange={e => setContactEmail(e.target.value)} placeholder="admin@example.com" className={inputCls} />
              </div>
            </div>
            <Button data-testid="button-create-org" disabled={createMutation.isPending || !name.trim() || !slug.trim()} onClick={() => createMutation.mutate()} className="font-mono text-xs">
              {createMutation.isPending ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Creating...</> : "Create Organization"}
            </Button>
          </CardContent>
        </Card>
      )}

      {selectedOrg !== null && (
        <OrgDetailPanel orgId={selectedOrg} onClose={() => setSelectedOrg(null)} />
      )}

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-accent" data-testid="loader-orgs" /></div>
      ) : error ? (
        <Card className="glass-panel border-red-900/30">
          <CardContent className="p-6 text-center text-sm text-red-400" data-testid="error-orgs">Failed to load organizations.</CardContent>
        </Card>
      ) : (
        <Card className="glass-panel overflow-hidden" data-testid="table-orgs">
          <div className="overflow-x-auto">
            <div className="min-w-[600px]">
              <div className="grid grid-cols-6 px-4 py-2 bg-black/30 border-b border-white/5">
                <button className={sortBtnClass} onClick={() => toggleSort("name")} data-testid="sort-org-name">Name{sortIndicator("name", sortConfig)}</button>
                <button className={sortBtnClass} onClick={() => toggleSort("slug")} data-testid="sort-org-slug">Slug{sortIndicator("slug", sortConfig)}</button>
                <button className={sortBtnClass} onClick={() => toggleSort("planName")} data-testid="sort-org-plan">Plan{sortIndicator("planName", sortConfig)}</button>
                <button className={`${sortBtnClass} justify-end`} onClick={() => toggleSort("creditBalance")} data-testid="sort-org-credits">Credits{sortIndicator("creditBalance", sortConfig)}</button>
                <button className={sortBtnClass} onClick={() => toggleSort("status")} data-testid="sort-org-status">Status{sortIndicator("status", sortConfig)}</button>
                <button className={`${sortBtnClass} justify-end`} onClick={() => toggleSort("createdAt")} data-testid="sort-org-created">Created{sortIndicator("createdAt", sortConfig)}</button>
              </div>
              {sortedData.length === 0 ? (
                <div className="flex flex-col items-center py-10 gap-2">
                  <Building2 className="w-6 h-6 text-white/8" />
                  <p className="text-sm text-white/50 font-mono">No organizations yet.</p>
                </div>
              ) : sortedData.map((org, i) => (
                <div
                  key={org.id}
                  className={`grid grid-cols-6 px-4 py-2.5 border-b border-white/5 text-sm font-mono transition-colors cursor-pointer ${i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"} hover:bg-white/[0.04]`}
                  onClick={() => setSelectedOrg(selectedOrg === org.id ? null : org.id)}
                  data-testid={`row-org-${org.id}`}
                >
                  <span className="text-white/70 font-bold truncate">{org.name}</span>
                  <span className="text-white/55 truncate">{org.slug}</span>
                  <span className="text-white/55">{org.planName}</span>
                  <span className="text-green-400/80 text-right">{parseFloat(org.creditBalance).toFixed(2)}</span>
                  <span>
                    <Badge variant="outline" className={`h-4 px-1.5 text-xs font-mono ${org.status === "active" ? "text-green-400 border-green-500/25 bg-green-950/30" : "text-red-400 border-red-500/25 bg-red-950/30"}`}>
                      {org.status.toUpperCase()}
                    </Badge>
                  </span>
                  <span className="text-white/50 text-right">{format(new Date(org.createdAt), "MMM d, yyyy")}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
